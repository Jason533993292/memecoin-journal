"use client";

import React, { createContext, useContext, useEffect, useState } from "react";
import { rememberRedirect } from "@/lib/signInIntent";
import {
  auth,
  googleProvider,
  getRedirectResult,
  signInWithPopup,
  signInWithRedirect,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signOut,
  onAuthStateChanged,
  User,
} from "../lib/firebase";
import { readTransientGuestTrades } from "../lib/guestSession";

interface AuthContextType {
  user: User | null;
  investingEnabled: boolean;
  loading: boolean;
  backendSetupError: boolean;
  retryBackendSetup: () => void;
  googleRedirectFailed: boolean;
  loginWithGoogle: (guestMode?: boolean) => Promise<void>;
  loginWithEmail: (email: string, pass: string) => Promise<void>;
  signUpWithEmail: (email: string, pass: string) => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  resendVerification: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  investingEnabled: false,
  loading: true,
  backendSetupError: false,
  retryBackendSetup: () => {},
  googleRedirectFailed: false,
  loginWithGoogle: async () => {},
  loginWithEmail: async () => {},
  signUpWithEmail: async () => {},
  resetPassword: async () => {},
  resendVerification: async () => {},
  logout: async () => {},
});

export const AuthProvider = ({ children }: { children: React.ReactNode }) => {
  const [previewOwner, setPreviewOwner] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [backendSetupError, setBackendSetupError] = useState(false);
  const [googleRedirectFailed, setGoogleRedirectFailed] = useState(false);
  const [retryCount, setRetryCount] = useState(0);

  const retryBackendSetup = () => {
    setBackendSetupError(false);
    setLoading(true);
    setRetryCount((count) => count + 1);
  };

  useEffect(() => {
    // Complete a Google redirect before relying on the restored Auth session.
    // Without this call, a redirect can return to the sign-in screen without
    // surfacing the provider result to Firebase Auth.
    void getRedirectResult(auth).catch(() => setGoogleRedirectFailed(true));
  }, []);

  useEffect(() => {
    let active = true;
    let authEvent = 0;
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      const event = ++authEvent;
      setPreviewOwner(null);
      setLoading(true);
      if (!currentUser) {
        setUser(null);
        setBackendSetupError(false);
        setLoading(false);
        return;
      }

      setGoogleRedirectFailed(false);
      if (process.env.NEXT_PUBLIC_DATA_BACKEND !== "supabase") {
        setUser(currentUser);
        setBackendSetupError(false);
        setLoading(false);
        return;
      }

      void (async () => {
        try {
          const token = await currentUser.getIdToken();
          const response = await fetch("/api/auth/supabase-role", {
            method: "POST",
            headers: { Authorization: `Bearer ${token}` },
            cache: "no-store",
            signal: AbortSignal.timeout(10_000),
          });
          if (!response.ok) throw new Error("Supabase authentication setup failed.");
          await currentUser.getIdToken(true);
          if (!active || event !== authEvent) return;
          if (response.headers.get("X-Investing-Preview") === "enabled" && currentUser.emailVerified) {
            setPreviewOwner(currentUser.uid);
          }
          setUser(currentUser);
          setBackendSetupError(false);
        } catch {
          if (!active || event !== authEvent) return;
          setUser(currentUser);
          setBackendSetupError(true);
        } finally {
          if (active && event === authEvent) setLoading(false);
        }
      })();
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [retryCount]);

  const loginWithGoogle = async (guestMode = false) => {
    if (auth.currentUser) return;
    setGoogleRedirectFailed(false);
    // A redirect would destroy guest trades before the import decision.
    // Never fall back to navigation if the browser blocks this popup.
    if (guestMode || readTransientGuestTrades().length > 0) {
      await signInWithPopup(auth, googleProvider);
      return;
    }
    rememberRedirect();
    await signInWithRedirect(auth, googleProvider);
  };

  const loginWithEmail = async (email: string, pass: string) => {
    await signInWithEmailAndPassword(auth, email, pass);
  };

  const signUpWithEmail = async (email: string, pass: string) => {
    const credential = await createUserWithEmailAndPassword(auth, email, pass);
    await sendEmailVerification(credential.user);
  };

  const resetPassword = async (email: string) => {
    await sendPasswordResetEmail(auth, email);
  };

  const resendVerification = async () => {
    if (!auth.currentUser) throw new Error("Sign in before requesting another verification email.");
    await sendEmailVerification(auth.currentUser);
  };

  const logout = async () => {
    try {
      await signOut(auth);
    } catch (error) {
      console.error("Error signing out:", error);
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        investingEnabled: !!user && user.uid === previewOwner && user.emailVerified,
        loading,
        backendSetupError,
        retryBackendSetup,
        googleRedirectFailed,
        loginWithGoogle,
        loginWithEmail,
        signUpWithEmail,
        resetPassword,
        resendVerification,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
