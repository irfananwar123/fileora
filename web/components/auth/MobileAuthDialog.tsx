"use client";

import { useEffect, useId, useState } from "react";
import {
  ArrowRight,
  Check,
  Eye,
  EyeOff,
  KeyRound,
  LockKeyhole,
  LogIn,
  Mail,
  ShieldCheck,
  UserPlus,
  UserRound,
  X,
} from "lucide-react";
import { useStudio } from "@/components/providers/StudioProvider";

type Mode = "signin" | "signup";

function passwordChecks(password: string) {
  return [
    { label: "8+ characters", ok: password.length >= 8 },
    { label: "A letter", ok: /[A-Za-z]/.test(password) },
    { label: "A number", ok: /\d/.test(password) },
  ];
}

export default function MobileAuthDialog() {
  const { authOpen, closeAuth, signIn, signUp } = useStudio();
  const [mode, setMode] = useState<Mode>("signin");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const titleId = useId();
  const checks = passwordChecks(password);
  const strongPassword = checks.every((check) => check.ok);
  const strength = checks.filter((check) => check.ok).length;

  useEffect(() => {
    if (!authOpen) return;
    setError(null);
    setShowPassword(false);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) closeAuth();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [authOpen, busy, closeAuth]);

  if (!authOpen) return null;

  const switchMode = (next: Mode) => {
    if (busy || next === mode) return;
    setMode(next);
    setError(null);
    setShowPassword(false);
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    const cleanName = name.trim();
    const cleanEmail = email.trim();
    if (mode === "signup") {
      if (cleanName.length < 2) {
        setError("Please enter your name.");
        return;
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        setError("Please enter a valid email address.");
        return;
      }
      if (!strongPassword) {
        setError("Use at least 8 characters with a letter and a number.");
        return;
      }
    }
    setBusy(true);
    try {
      if (mode === "signup") {
        await signUp(cleanName, cleanEmail, password);
        setName("");
      } else {
        await signIn(cleanEmail, password);
      }
      setPassword("");
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : mode === "signup"
            ? "We could not create your account. Try again."
            : "Sign-in failed. Try again.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="modal-backdrop upgrade-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) closeAuth();
      }}
    >
      <form className="upgrade-modal mobile-auth" onSubmit={submit} noValidate data-adblock-protect="true">
        <button
          type="button"
          className="icon-btn upgrade-modal__close"
          aria-label="Close"
          onClick={closeAuth}
          disabled={busy}
        >
          <X size={16} />
        </button>

        <div className="mobile-auth__hero">
          <span className="eyebrow eyebrow--lime">
            <ShieldCheck size={12} aria-hidden="true" /> Secure mobile account
          </span>
          <h2 id={titleId} className="upgrade-modal__title">
            {mode === "signup" ? "Create your File to PDF account." : "Welcome back."}
          </h2>
          <p className="upgrade-modal__text">
            {mode === "signup"
              ? "Unlock server tools, synced history and your plan in under a minute."
              : "Sign in to unlock the full tool library, sync history and manage your plan."}
          </p>
        </div>

        <div className="mobile-auth__tabs" role="tablist" aria-label="Account access">
          <button
            type="button"
            role="tab"
            aria-selected={mode === "signin"}
            className={`mobile-auth__tab${mode === "signin" ? " is-active" : ""}`}
            onClick={() => switchMode("signin")}
            disabled={busy}
          >
            <LogIn size={14} aria-hidden="true" /> Sign in
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "signup"}
            className={`mobile-auth__tab${mode === "signup" ? " is-active" : ""}`}
            onClick={() => switchMode("signup")}
            disabled={busy}
          >
            <UserPlus size={14} aria-hidden="true" /> Create account
          </button>
        </div>

        {mode === "signup" ? (
          <label className="field mobile-auth__field">
            <span className="field__label">Full name</span>
            <span className="mobile-auth__control">
              <UserRound size={15} aria-hidden="true" />
              <input
                className="input"
                type="text"
                name="name"
                autoComplete="name"
                placeholder="Alex Morgan"
                required
                minLength={2}
                maxLength={100}
                autoFocus
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            </span>
          </label>
        ) : null}

        <label className="field mobile-auth__field">
          <span className="field__label">Email address</span>
          <span className="mobile-auth__control">
            <Mail size={15} aria-hidden="true" />
            <input
              className="input"
              type="email"
              name="email"
              autoComplete="email"
              inputMode="email"
              placeholder="you@example.com"
              required
              autoFocus={mode === "signin"}
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          </span>
        </label>

        <label className="field mobile-auth__field">
          <span className="field__label">
            Password
            {mode === "signup" ? (
              <button
                type="button"
                className="mobile-auth__toggle"
                onClick={() => setShowPassword((value) => !value)}
                aria-label={showPassword ? "Hide password" : "Show password"}
              >
                {showPassword ? <EyeOff size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />}
                {showPassword ? "Hide" : "Show"}
              </button>
            ) : null}
          </span>
          <span className="mobile-auth__control">
            <LockKeyhole size={15} aria-hidden="true" />
            <input
              className="input"
              type={mode === "signup" && showPassword ? "text" : "password"}
              name="password"
              autoComplete={mode === "signup" ? "new-password" : "current-password"}
              placeholder={mode === "signup" ? "At least 8 characters" : "Your password"}
              required
              minLength={mode === "signup" ? 8 : undefined}
              maxLength={128}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </span>
        </label>

        {mode === "signup" ? (
          <div className="mobile-auth__strength" data-strength={strength} aria-live="polite">
            <span className="mobile-auth__meter" aria-hidden="true">
              {checks.map((check) => (
                <i key={check.label} data-on={check.ok} />
              ))}
            </span>
            <span className="mobile-auth__checks">
              {checks.map((check) => (
                <span key={check.label} data-on={check.ok}>
                  <Check size={11} aria-hidden="true" /> {check.label}
                </span>
              ))}
            </span>
          </div>
        ) : null}

        {error ? (
          <p className="upgrade-modal__reason" role="alert">
            {error}
          </p>
        ) : null}

        <button type="submit" className="btn btn--primary mobile-auth__submit" disabled={busy}>
          {mode === "signup" ? <UserPlus size={15} aria-hidden="true" /> : <KeyRound size={15} aria-hidden="true" />}
          {busy
            ? mode === "signup"
              ? "Creating account…"
              : "Signing in…"
            : mode === "signup"
              ? "Create free account"
              : "Sign in"}
          {!busy ? <ArrowRight size={15} aria-hidden="true" /> : null}
        </button>

        <div className="upgrade-modal__actions mobile-auth__foot">
          <button type="button" className="btn" onClick={closeAuth} disabled={busy}>
            Not now
          </button>
          <p>
            {mode === "signup" ? "Already have an account?" : "New to File to PDF?"}{" "}
            <button
              type="button"
              className="text-link"
              onClick={() => switchMode(mode === "signup" ? "signin" : "signup")}
              disabled={busy}
            >
              {mode === "signup" ? "Sign in" : "Create one"}
            </button>
          </p>
        </div>

        <p className="mobile-auth__trust">
          <ShieldCheck size={13} aria-hidden="true" />
          Protected by Android Keystore and Argon2id password hashing. Files stay private.
        </p>
      </form>
    </div>
  );
}
