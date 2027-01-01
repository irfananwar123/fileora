"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  addRecentFile,
  clearPendingFiles,
  clearRecentFiles,
  downloadBlob,
  estimateRoute,
  listRecentFiles,
  stashPendingFiles,
  takePendingFiles,
  type RecentItem,
} from "@/lib/client/fileStore";
import {
  clearServerSessionCache,
  FREE_PLAN,
  getServerSession,
  planForUser,
  type PlanInfo,
  type ServerUser,
} from "@/lib/client/serverJobs";
import { mobileLogin, mobileLogout, mobileRegister } from "@/lib/client/mobileAuth";
import { isNativeApp, navigateTo } from "@/lib/client/runtime";
import { adBlockDetector } from "@/lib/client/adblockDetector";
import type { ResultFile } from "@/lib/types";

export type QueueStatus = "queued" | "processing" | "done" | "error";

export type QueueItem = {
  id: string;
  toolId: string;
  toolName: string;
  fileName: string;
  size: number;
  status: QueueStatus;
  progress: number;
  message: string;
  result?: { name: string; blob: Blob; size: number; mime: string };
  error?: string;
  addedAt: number;
};

export type ToastTone = "default" | "success" | "error";
type Toast = { id: string; message: string; tone: ToastTone };

export type SignInGateRequest = {
  toolId: string;
  toolName: string;
  files: File[];
  mode: "upload" | "run";
  reason?: string;
};

export type SignInGateState = SignInGateRequest & {
  fileNames: string[];
};

type StudioContextValue = {
  theme: "light" | "dark";
  toggleTheme: () => void;
  paletteOpen: boolean;
  setPaletteOpen: (open: boolean) => void;
  drawerOpen: boolean;
  setDrawerOpen: (open: boolean) => void;
  isDragging: boolean;
  queue: QueueItem[];
  queueStart: (input: { toolId: string; toolName: string; fileName: string; size: number }) => string;
  queueUpdate: (id: string, patch: Partial<QueueItem>) => void;
  queueComplete: (id: string, result: { name: string; blob: Blob; size: number; mime: string }) => void;
  queueFail: (id: string, error: string) => void;
  removeQueueItem: (id: string) => void;
  clearFinishedQueue: () => void;
  toasts: Toast[];
  toast: (message: string, tone?: ToastTone) => void;
  recent: RecentItem[];
  refreshRecent: () => void;
  rememberFile: (input: { file: File; toolId: string; role: "input" | "output"; beforeBytes?: number }) => void;
  clearRecent: () => void;
  routeFiles: (files: File[], navigate?: boolean) => { toolId: string; reason: string };
  setPageDropHandler: (handler: ((files: File[]) => void) | null) => void;
  consumePending: () => Promise<File[]>;
  downloadResult: (result: Pick<ResultFile, "name"> & { blob: Blob }) => void;
  account: ServerUser;
  accountReady: boolean;
  plan: PlanInfo;
  refreshAccount: () => void;
  signOut: () => void;
  nativeApp: boolean;
  authOpen: boolean;
  openAuth: () => void;
  closeAuth: () => void;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (name: string, email: string, password: string) => Promise<void>;
  signInGate: SignInGateState | null;
  openSignInGate: (request: SignInGateRequest) => void;
  closeSignInGate: () => void;
};

const StudioContext = createContext<StudioContextValue | null>(null);

function uid(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function hasFiles(event: DragEvent): boolean {
  const types = event.dataTransfer?.types;
  if (!types) return false;
  for (let index = 0; index < types.length; index += 1) {
    if (types[index] === "Files") return true;
  }
  return false;
}

export function StudioProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [recent, setRecent] = useState<RecentItem[]>([]);
  const [account, setAccount] = useState<ServerUser>(null);
  const [accountReady, setAccountReady] = useState(false);
  const [plan, setPlan] = useState<PlanInfo>(FREE_PLAN);
  const [csrfToken, setCsrfToken] = useState("");
  const [authOpen, setAuthOpen] = useState(false);
  const [signInGate, setSignInGate] = useState<SignInGateState | null>(null);
  // Start false so the Android WebView hydrates exactly like the prerendered
  // HTML, then switch to the native UI after mount.
  const [nativeApp, setNativeApp] = useState(false);

  useEffect(() => {
    setNativeApp(isNativeApp());
  }, []);
  const dropHandlerRef = useRef<((files: File[]) => void) | null>(null);
  const dragDepth = useRef(0);
  const navigateTimer = useRef<number | null>(null);

  /* --------------------------------- theme -------------------------------- */
  useEffect(() => {
    try {
      const stored = window.localStorage.getItem("fileora-studio-theme");
      const initial = stored === "dark" || stored === "light" ? stored : "light";
      setTheme(initial);
      document.documentElement.dataset.theme = initial;
    } catch {
      /* storage may be blocked */
    }
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme((current) => {
      const next = current === "light" ? "dark" : "light";
      try {
        window.localStorage.setItem("fileora-studio-theme", next);
      } catch {
        /* ignore */
      }
      document.documentElement.dataset.theme = next;
      return next;
    });
  }, []);

  /* --------------------------------- toasts -------------------------------- */
  const toast = useCallback((message: string, tone: ToastTone = "default") => {
    const id = uid();
    setToasts((current) => [...current.slice(-2), { id, message, tone }]);
    window.setTimeout(() => {
      setToasts((current) => current.filter((entry) => entry.id !== id));
    }, 3600);
  }, []);

  /* --------------------------------- queue --------------------------------- */
  const queueStart = useCallback<StudioContextValue["queueStart"]>((input) => {
    const id = uid();
    setQueue((current) => [
      ...current.slice(-11),
      {
        id,
        toolId: input.toolId,
        toolName: input.toolName,
        fileName: input.fileName,
        size: input.size,
        status: "processing",
        progress: 2,
        message: "Starting processing engine…",
        addedAt: Date.now(),
      },
    ]);
    return id;
  }, []);

  const queueUpdate = useCallback<StudioContextValue["queueUpdate"]>((id, patch) => {
    setQueue((current) => current.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  }, []);

  const queueComplete = useCallback<StudioContextValue["queueComplete"]>((id, result) => {
    setQueue((current) =>
      current.map((item) => (item.id === id ? { ...item, status: "done", progress: 100, message: "Finished", result } : item)),
    );
  }, []);

  const queueFail = useCallback<StudioContextValue["queueFail"]>((id, error) => {
    setQueue((current) => current.map((item) => (item.id === id ? { ...item, status: "error", message: error, error } : item)));
  }, []);

  const removeQueueItem = useCallback((id: string) => {
    setQueue((current) => current.filter((item) => item.id !== id));
  }, []);

  const clearFinishedQueue = useCallback(() => {
    setQueue((current) => current.filter((item) => item.status === "processing" || item.status === "queued"));
  }, []);

  /* --------------------------------- recent -------------------------------- */
  const refreshRecent = useCallback(() => {
    void listRecentFiles().then((items) => setRecent(items));
  }, []);

  useEffect(() => {
    refreshRecent();
  }, [refreshRecent]);

  const rememberFile = useCallback<StudioContextValue["rememberFile"]>(
    (input) => {
      void addRecentFile(input).then((items) => setRecent(items));
    },
    [],
  );

  const clearRecent = useCallback(() => {
    void clearRecentFiles().then(() => setRecent([]));
  }, []);

  const downloadResult = useCallback<StudioContextValue["downloadResult"]>(
    (result) => {
      void downloadBlob(result.blob, result.name).catch((error) => {
        toast(error instanceof Error ? error.message : "The file could not be saved.", "error");
      });
    },
    [toast],
  );

  /* -------------------------------- account -------------------------------- */
  const refreshAccount = useCallback(() => {
    setAccountReady(false);
    void getServerSession(true).then((session) => {
      setAccount(session.user);
      setPlan(session.plan ?? FREE_PLAN);
      setCsrfToken(session.csrfToken);
      setAccountReady(true);
    });
  }, []);

  useEffect(() => {
    refreshAccount();
  }, [refreshAccount]);

  const signOut = useCallback(() => {
    clearServerSessionCache();
    if (nativeApp) {
      void mobileLogout().then(() => {
        setAccount(null);
        setPlan(FREE_PLAN);
        setAccountReady(true);
        toast("Signed out.");
      });
      return;
    }
    // Real form POST so Flask clears the session cookie and redirects home.
    const form = document.createElement("form");
    form.method = "POST";
    form.action = "/logout";
    form.style.display = "none";
    if (csrfToken) {
      const input = document.createElement("input");
      input.type = "hidden";
      input.name = "csrf_token";
      input.value = csrfToken;
      form.appendChild(input);
    }
    document.body.appendChild(form);
    form.submit();
  }, [csrfToken, nativeApp, toast]);

  const openAuth = useCallback(() => {
    // The non-dismissible ad-block gate owns the screen while a blocker is on.
    if (adBlockDetector.getSnapshot().blocked) return;
    setAuthOpen(true);
  }, []);
  const closeAuth = useCallback(() => setAuthOpen(false), []);
  const openSignInGate = useCallback((request: SignInGateRequest) => {
    setSignInGate({ ...request, fileNames: request.files.map((file) => file.name) });
  }, []);
  const closeSignInGate = useCallback(() => {
    clearPendingFiles();
    setSignInGate(null);
  }, []);
  const signIn = useCallback(async (email: string, password: string) => {
    // Ad-block gate: free/guest sessions cannot authenticate while a blocker
    // is active. Paid sessions have the detector disarmed and pass through.
    if (!(await adBlockDetector.ensureAllowed())) {
      throw new Error("Ad blocker detected. Disable it for this site, then try again.");
    }
    const user = await mobileLogin(email, password);
    clearServerSessionCache();
    setAccount(user);
    setPlan(planForUser(user));
    setCsrfToken("");
    setAccountReady(true);
    setAuthOpen(false);
  }, []);
  const signUp = useCallback(async (name: string, email: string, password: string) => {
    if (!(await adBlockDetector.ensureAllowed())) {
      throw new Error("Ad blocker detected. Disable it for this site, then try again.");
    }
    const user = await mobileRegister(name, email, password);
    clearServerSessionCache();
    setAccount(user);
    setPlan(planForUser(user));
    setCsrfToken("");
    setAccountReady(true);
    setAuthOpen(false);
  }, []);

  /* ------------------------------ auto-routing ------------------------------ */
  const routeFiles = useCallback<StudioContextValue["routeFiles"]>((files, navigate = true) => {
    const route = estimateRoute(files);
    stashPendingFiles(files);
    if (navigate && typeof window !== "undefined") {
      if (navigateTimer.current) window.clearTimeout(navigateTimer.current);
      navigateTimer.current = window.setTimeout(() => {
        navigateTo(`/${route.toolId}`);
      }, 420);
    }
    return route;
  }, []);

  const consumePending = useCallback(async () => {
    try {
      return await takePendingFiles();
    } catch {
      return [];
    }
  }, []);

  const setPageDropHandler = useCallback((handler: ((files: File[]) => void) | null) => {
    dropHandlerRef.current = handler;
  }, []);

  /* --------------------------- global drag + drop --------------------------- */
  useEffect(() => {
    let clearTimer: number | null = null;
    const handleEnter = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      dragDepth.current += 1;
      if (clearTimer) window.clearTimeout(clearTimer);
      setIsDragging(true);
    };
    const handleOver = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
      setIsDragging(true);
    };
    const handleLeave = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      dragDepth.current = Math.max(0, dragDepth.current - 1);
      if (event.relatedTarget === null || dragDepth.current === 0) {
        if (clearTimer) window.clearTimeout(clearTimer);
        clearTimer = window.setTimeout(() => {
          dragDepth.current = 0;
          setIsDragging(false);
        }, 160);
      }
    };
    const handleDrop = (event: DragEvent) => {
      dragDepth.current = 0;
      setIsDragging(false);
      if (event.defaultPrevented) return;
      const files = Array.from(event.dataTransfer?.files ?? []);
      if (!files.length) return;
      event.preventDefault();
      const handler = dropHandlerRef.current;
      if (handler) handler(files);
      else routeFiles(files, true);
    };
    window.addEventListener("dragenter", handleEnter);
    window.addEventListener("dragover", handleOver);
    window.addEventListener("dragleave", handleLeave);
    window.addEventListener("drop", handleDrop);
    return () => {
      if (clearTimer) window.clearTimeout(clearTimer);
      window.removeEventListener("dragenter", handleEnter);
      window.removeEventListener("dragover", handleOver);
      window.removeEventListener("dragleave", handleLeave);
      window.removeEventListener("drop", handleDrop);
    };
  }, [routeFiles]);

  /* ------------------------------ keyboard cmd+k ----------------------------- */
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPaletteOpen((open) => !open);
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);

  const value = useMemo<StudioContextValue>(
    () => ({
      theme,
      toggleTheme,
      paletteOpen,
      setPaletteOpen,
      drawerOpen,
      setDrawerOpen,
      isDragging,
      queue,
      queueStart,
      queueUpdate,
      queueComplete,
      queueFail,
      removeQueueItem,
      clearFinishedQueue,
      toasts,
      toast,
      recent,
      refreshRecent,
      rememberFile,
      clearRecent,
      routeFiles,
      setPageDropHandler,
      consumePending,
      downloadResult,
      account,
      accountReady,
      plan,
      refreshAccount,
      signOut,
      nativeApp,
      authOpen,
      openAuth,
      closeAuth,
      signIn,
      signUp,
      signInGate,
      openSignInGate,
      closeSignInGate,
    }),
    [
      theme, toggleTheme, paletteOpen, drawerOpen, isDragging, queue, queueStart, queueUpdate,
      queueComplete, queueFail, removeQueueItem, clearFinishedQueue, toasts, toast, recent,
      refreshRecent, rememberFile, clearRecent, routeFiles, setPageDropHandler, consumePending, downloadResult,
      account, accountReady, plan, refreshAccount, signOut, nativeApp, authOpen, openAuth, closeAuth, signIn, signUp,
      signInGate, openSignInGate, closeSignInGate,
    ],
  );

  return <StudioContext.Provider value={value}>{children}</StudioContext.Provider>;
}

export function useStudio(): StudioContextValue {
  const context = useContext(StudioContext);
  if (!context) throw new Error("useStudio must be used inside StudioProvider");
  return context;
}
