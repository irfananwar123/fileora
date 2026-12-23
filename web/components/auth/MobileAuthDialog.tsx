"use client";

import { useEffect, useState } from "react";
import { LogIn, ShieldCheck, X } from "lucide-react";
import { useStudio } from "@/components/providers/StudioProvider";

export default function MobileAuthDialog() {
  const { authOpen, closeAuth, signIn } = useStudio();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!authOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeAuth();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [authOpen, closeAuth]);

  if (!authOpen) return null;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await signIn(email.trim(), password);
      setEmail("");
      setPassword("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign-in failed. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="modal-backdrop upgrade-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="mobile-auth-title"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) closeAuth();
      }}
    >
      <form className="upgrade-modal mobile-auth" onSubmit={submit}>
        <button type="button" className="icon-btn upgrade-modal__close" aria-label="Close sign-in" onClick={closeAuth}>
          <X size={16} />
        </button>
        <span className="eyebrow eyebrow--lime">
          <ShieldCheck size={12} aria-hidden="true" /> Secure mobile session
        </span>
        <h2 id="mobile-auth-title" className="upgrade-modal__title">
          Sign in to Fileora.
        </h2>
        <p className="upgrade-modal__text">
          Your refresh token is kept in Android Keystore-backed storage. Access tokens stay in memory.
        </p>
        <label className="field">
          <span className="field__label">Email</span>
          <input
            className="input"
            type="email"
            autoComplete="email"
            inputMode="email"
            required
            autoFocus
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
        </label>
        <label className="field">
          <span className="field__label">Password</span>
          <input
            className="input"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </label>
        {error ? (
          <p className="upgrade-modal__reason" role="alert">
            {error}
          </p>
        ) : null}
        <div className="upgrade-modal__actions">
          <button type="submit" className="btn btn--primary" disabled={busy}>
            <LogIn size={15} aria-hidden="true" /> {busy ? "Signing in…" : "Sign in"}
          </button>
          <button type="button" className="btn" onClick={closeAuth} disabled={busy}>
            Not now
          </button>
        </div>
      </form>
    </div>
  );
}
