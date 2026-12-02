"use client";

import { useState } from "react";
import {
  readableFirebaseError,
  registerWithInstitutionalEmail,
  requestPasswordReset,
  signInWithInstitutionalEmail,
} from "./firebase";

type AuthMode = "sign-in" | "register";

export default function AuthPanel({
  onBrowse,
  message,
  setMessage,
}: {
  onBrowse: () => void;
  message: string;
  setMessage: (value: string) => void;
}) {
  const [mode, setMode] = useState<AuthMode>("sign-in");
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      if (mode === "register") {
        await registerWithInstitutionalEmail(email, password, displayName);
        setMode("sign-in");
        setPassword("");
        setMessage(
          "Verification sent. Open the message in your inbox (including junk), verify the address, then return here to sign in.",
        );
      } else {
        await signInWithInstitutionalEmail(email, password);
      }
    } catch (error) {
      setMessage(readableFirebaseError(error));
    } finally {
      setBusy(false);
    }
  };

  const resetPassword = async () => {
    if (!email.trim()) {
      setMessage("Enter your account email first, then choose Reset password.");
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      await requestPasswordReset(email);
      setMessage("Reset requested. If this address has a DC Central sign-in, check its inbox and junk folder for the reset link. If it never arrives, ask a faculty director to check the account email.");
    } catch (error) {
      setMessage(readableFirebaseError(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="auth-page">
      <section className="auth-identity">
        <img src="/brand/digital-corps-white.png" alt="Digital Corps" />
        <span className="eyebrow">DC Central</span>
        <h1>Learn. Work. Connect.</h1>
        <p>
          Your Digital Corps home for onboarding, tutorials, badges, projects,
          hours, team expertise, and meeting availability.
        </p>
        <div className="auth-pill-row">
          <span>96 learning activities</span>
          <span>Team workspace</span>
          <span>Verified skills</span>
        </div>
      </section>

      <section className="auth-card" aria-labelledby="auth-heading">
        <div className="auth-tabs" role="tablist" aria-label="Account access">
          <button
            type="button"
            role="tab"
            aria-selected={mode === "sign-in"}
            className={mode === "sign-in" ? "active" : ""}
            onClick={() => {
              setMode("sign-in");
              setMessage("");
            }}
          >
            Sign in
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "register"}
            className={mode === "register" ? "active" : ""}
            onClick={() => {
              setMode("register");
              setMessage("");
            }}
          >
            Create password
          </button>
        </div>

        <div className="auth-card-heading">
          <span className="eyebrow">
            {mode === "sign-in" ? "Welcome back" : "Join Digital Corps"}
          </span>
          <h2 id="auth-heading">
            {mode === "sign-in"
              ? "Sign in to your tracker"
              : "Activate your account"}
          </h2>
          <p>
            {mode === "sign-in"
              ? "Use the email and password you created for this app. If your email is unverified, signing in attempts to resend verification."
              : "Verified @live.bemidjistate.edu and @go.minnstate.edu addresses join automatically as mentees. Other addresses need faculty-director approval. Choose your own password; this does not use MinnState or Outlook sign-in."}
          </p>
        </div>

        <form onSubmit={submit}>
          {mode === "register" ? (
            <label>
              <span>Your name</span>
              <input
                type="text"
                autoComplete="name"
                maxLength={160}
                value={displayName}
                onChange={(event) => setDisplayName(event.target.value)}
                required
              />
            </label>
          ) : null}
          <label>
            <span>Email address</span>
            <input
              type="email"
              maxLength={254}
              autoComplete="username"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
            />
          </label>
          <label>
            <span>Password</span>
            <input
              type="password"
              autoComplete={mode === "sign-in" ? "current-password" : "new-password"}
              minLength={6}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />
          </label>
          {message ? <p className="auth-message" role="status">{message}</p> : null}
          <button className="auth-submit" type="submit" disabled={busy}>
            {busy
              ? "Working…"
              : mode === "sign-in"
                ? "Sign in"
                : "Create account & verify email"}
          </button>
        </form>

        <div className="auth-card-actions">
          {mode === "sign-in" ? (
            <button type="button" onClick={resetPassword} disabled={busy}>
              Reset password
            </button>
          ) : (
            <span>Verify your email, then return to Sign in. Already created a password? Use Sign in instead of registering again. Mentor and director roles are assigned only by faculty directors.</span>
          )}
          <button type="button" onClick={onBrowse}>Browse public resources</button>
        </div>
      </section>
    </main>
  );
}
