"use client";

import React, { useState } from "react";
import { useAuth } from "../context/AuthContext";
import { Mail, Key, Loader2, AlertCircle, ArrowRight, Eye, EyeOff, X } from "lucide-react";
import SolanaLogo from "./SolanaLogo";
import EntryDialog from "./EntryDialog";
import styles from "./EntryDialog.module.css";

function getAuthError(error: unknown) {
  if (!error || typeof error !== "object") return { code: "", message: "" };
  return {
    code: "code" in error && typeof error.code === "string" ? error.code : "",
    message: "message" in error && typeof error.message === "string" ? error.message : "",
  };
}

export default function AuthModal({
  onClose,
  onOpenLegal,
  initialMode = "signup",
  guestMode = false,
}: {
  guestMode?: boolean;
  onClose?: () => void;
  onOpenLegal?: (kind: "privacy" | "terms") => void;
  initialMode?: "signin" | "signup";
}) {
  const { loginWithGoogle, loginWithEmail, signUpWithEmail, resetPassword } = useAuth();

  const [mode, setMode] = useState<"signin" | "signup">(initialMode);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [statusMsg, setStatusMsg] = useState("");

  const handleSubmitEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password.trim()) {
      setErrorMsg("Please enter both email and password.");
      return;
    }
    setLoading(true);
    setErrorMsg("");
    setStatusMsg("");
    try {
      if (mode === "signup") {
        await signUpWithEmail(email.trim(), password);
      } else {
        await loginWithEmail(email.trim(), password);
      }
    } catch (err: unknown) {
      console.error("Auth error:", err);
      const { code, message } = getAuthError(err);
      if (code === "auth/email-already-in-use") {
        setErrorMsg("Email already in use. Try signing in.");
      } else if (code === "auth/wrong-password" || code === "auth/user-not-found" || code === "auth/invalid-credential") {
        setErrorMsg("Invalid email or password.");
      } else if (code === "auth/weak-password") {
        setErrorMsg("Password should be at least 6 characters.");
      } else if (code === "auth/configuration-not-found") {
        setErrorMsg("Authentication method not enabled in Firebase Console. (Go to Firebase Console -> Authentication -> Sign-in method and enable Email/Google).");
      } else {
        setErrorMsg(message || "Failed to authenticate.");
      }
    }
    setLoading(false);
  };

  const handleSocialLogin = async () => {
    setLoading(true);
    setErrorMsg("");
    setStatusMsg("");
    try {
      await loginWithGoogle(guestMode);
    } catch (err: unknown) {
      const { code } = getAuthError(err);
      if (code === "auth/configuration-not-found") {
        setErrorMsg("Google Sign-In is not enabled for this Firebase project. Enable Google under Authentication → Sign-in method.");
      } else if (code === "auth/unauthorized-domain") {
        setErrorMsg("This site is not an authorized Firebase sign-in domain. Add the current domain under Firebase Authentication → Settings → Authorized domains.");
      } else if (code === "auth/operation-not-allowed") {
        setErrorMsg("Google Sign-In is disabled in Firebase. Enable the Google provider and save it.");
      } else if (code === "auth/popup-blocked") {
        setErrorMsg("Allow pop-ups for this site and try Google again, or use email. Keep this tab open to preserve your guest trades.");
      } else if (code === "auth/popup-closed-by-user") {
        setStatusMsg("Google sign-in was closed. Select Continue with Google to try again.");
      } else {
        setErrorMsg("Google sign-in couldn't finish. Try again or use email.");
      }
    }
    setLoading(false);
  };

  const handlePasswordReset = async () => {
    const cleanEmail = email.trim();
    if (!cleanEmail) {
      setErrorMsg("Enter your email address first, then choose Forgot password.");
      return;
    }
    setLoading(true);
    setErrorMsg("");
    setStatusMsg("");
    try {
      await resetPassword(cleanEmail);
      setStatusMsg("Password reset email sent. Check your inbox and spam folder.");
    } catch (err: unknown) {
      const { message } = getAuthError(err);
      setErrorMsg(message || "The password reset email could not be sent.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <EntryDialog kind="auth" onClose={onClose}>
      <div className={`public-auth-modal ${styles.formPanel}`}>
        {onClose && <button type="button" onClick={onClose} aria-label="Close sign-in" className={styles.close}><X size={18}/></button>}
        {/* Header Branding */}
        <div className="text-center space-y-2">
          <div className="mx-auto grid h-16 w-16 place-items-center rounded-full border border-neutral-700 bg-black shadow-inner">
            <SolanaLogo size={30} />
          </div>
          <h2 id="auth-modal-title" className="text-xl font-bold tracking-tight">Memecoin Trade Journal</h2>
          <p className="text-xs text-neutral-400">
            {mode === "signup"
              ? "Create your account to start tracking trades securely."
              : "Welcome back. Sign in to access your journal."}
          </p>
        </div>

        {errorMsg && (
          <div role="alert" className="flex items-center gap-2 p-3 bg-rose-500/10 border border-rose-500/20 text-rose-300 text-xs rounded-xl">
            <AlertCircle size={14} className="shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {statusMsg && (
          <div role="status" className="flex items-center gap-2 rounded-xl border border-emerald-500/20 bg-emerald-500/10 p-3 text-xs text-emerald-300">
            <span>{statusMsg}</span>
          </div>
        )}

        {/* Social Buttons */}
        <div className="space-y-2.5">
          <button
            type="button"
            disabled={loading}
            onClick={handleSocialLogin}
            className="google-auth-button w-full flex items-center justify-center gap-3 px-4 py-2.5 bg-white text-neutral-900 hover:bg-neutral-100 rounded-xl text-sm font-semibold shadow-xs transition-colors disabled:opacity-50 cursor-pointer"
          >
            <svg className="w-4 h-4" viewBox="0 0 24 24">
              <path
                fill="#4285F4"
                d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
              />
              <path
                fill="#34A853"
                d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
              />
              <path
                fill="#FBBC05"
                d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
              />
              <path
                fill="#EA4335"
                d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
              />
            </svg>
            <span>Continue with Google</span>
          </button>

        </div>

        <div className={styles.divider}>Or with email</div>

        {/* Email & Password Form */}
        <form onSubmit={handleSubmitEmail} className="space-y-3">
          <div className="space-y-1">
            <label htmlFor="auth-email" className="text-xs text-slate-300 font-medium">Email address</label>
            <div className="relative">
              <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                id="auth-email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="trader@solana.com"
                className={styles.field}
              />
            </div>
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <label htmlFor="auth-password" className="text-xs text-slate-300 font-medium">Password</label>
              {mode === "signin" && (
                <button type="button" onClick={handlePasswordReset} className="text-xs text-[#88c5ff] hover:underline">
                  Forgot password?
                </button>
              )}
            </div>
            <div className="relative">
              <Key className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                id="auth-password"
                type={showPassword ? "text" : "password"}
                autoComplete={mode === "signup" ? "new-password" : "current-password"}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••••••"
                className={styles.field}
              />
              <button type="button" onClick={() => setShowPassword((shown) => !shown)} aria-label={showPassword ? "Hide password" : "Show password"} aria-pressed={showPassword} className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:bg-white/5 hover:text-white">
                {showPassword ? <EyeOff size={16}/> : <Eye size={16}/>}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full mt-2 flex items-center justify-center gap-2 px-4 py-2.5 bg-[#2164df] hover:bg-[#1857ca] text-white rounded-xl text-sm font-semibold transition-colors disabled:opacity-50 cursor-pointer shadow-md"
          >
            {loading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <>
                <span>{mode === "signup" ? "Create Free Account" : "Sign In to Journal"}</span>
                <ArrowRight size={14} />
              </>
            )}
          </button>
        </form>

        {/* Toggle Mode Footer */}
        <div className="text-center pt-2 border-t border-neutral-800">
          {mode === "signup" ? (
            <p className="text-xs text-neutral-400">
              Already have an account?{" "}
              <button
                type="button"
                onClick={() => {
                  setMode("signin");
                  setErrorMsg("");
                  setStatusMsg("");
                }}
                className="text-[#88c5ff] font-semibold hover:underline cursor-pointer"
              >
                Sign In
              </button>
            </p>
          ) : (
            <p className="text-xs text-neutral-400">
              Don&apos;t have an account yet?{" "}
              <button
                type="button"
                onClick={() => {
                  setMode("signup");
                  setErrorMsg("");
                  setStatusMsg("");
                }}
                className="text-[#88c5ff] font-semibold hover:underline cursor-pointer"
              >
                Create Account
              </button>
            </p>
          )}
        </div>

        <p className="text-center text-[11px] leading-4 text-slate-400">
          By creating an account or continuing to use the journal, you acknowledge the{" "}
          <button type="button" onClick={() => onOpenLegal?.("terms")} className="text-neutral-300 underline underline-offset-2">Terms</button>
          {" "}and{" "}
          <button type="button" onClick={() => onOpenLegal?.("privacy")} className="text-neutral-300 underline underline-offset-2">Privacy notice</button>.
        </p>
      </div>
    </EntryDialog>
  );
}
