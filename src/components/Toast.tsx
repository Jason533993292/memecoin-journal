"use client";

import React, { createContext, useContext, useState, useCallback, useEffect } from "react";
import { CheckCircle2, AlertCircle, Info, X } from "lucide-react";
import { errorFeedback } from "../lib/errorFeedback";
import type { ToastMessage } from "../lib/types";

interface ToastContextType {
  toasts: ToastMessage[];
  showToast: (
    message: string,
    type?: "success" | "error" | "info",
    description?: string,
    action?: { label: string; onClick: () => void },
  ) => void;
  removeToast: (id: string) => void;
}

const ToastContext = createContext<ToastContextType | undefined>(undefined);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const removeToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback(
    (
      message: string,
      type: "success" | "error" | "info" = "success",
      description?: string,
      action?: { label: string; onClick: () => void },
    ) => {
      const id = `${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
      const copy = type === "error" ? errorFeedback(message, description) : { message, description };
      const next: ToastMessage = { id, type, ...copy, actionLabel: action?.label, onAction: action?.onClick };
      setToasts((prev) =>
        [
          ...prev.filter((t) => action || t.message !== next.message || t.description !== next.description),
          next,
        ].slice(-3),
      );
    },
    [],
  );
  return (
    <ToastContext.Provider value={{ toasts, showToast, removeToast }}>
      {children}
      <div className="journal-notifications pointer-events-none">
        {toasts.map((toast) => (
          <Toast key={toast.id} toast={toast} removeToast={removeToast} />
        ))}
      </div>
    </ToastContext.Provider>
  );
}

function Toast({ toast, removeToast }: { toast: ToastMessage; removeToast: (id: string) => void }) {
  const [hover, setHover] = useState(false);
  const [focus, setFocus] = useState(false);
  useEffect(() => {
    if (hover || focus) return;
    const timeout = window.setTimeout(
      () => removeToast(toast.id),
      toast.onAction || toast.type === "error"
        ? 10000
        : toast.description && toast.description.length > 100
          ? 8000
          : 4000,
    );
    return () => window.clearTimeout(timeout);
  }, [toast, removeToast, hover, focus]);
  return (
    <div
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      onFocus={() => setFocus(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setFocus(false);
      }}
      role={toast.type === "error" ? "alert" : "status"}
      aria-live={toast.type === "error" ? "assertive" : "polite"}
      className={`app-toast app-toast-${toast.type} pointer-events-auto flex items-start gap-3 p-3.5 rounded-xl border shadow-lg backdrop-blur-md transition-all animate-in fade-in slide-in-from-bottom-2 duration-200 ${
        toast.type === "success"
          ? "bg-white/95 border-emerald-200 text-[#37352f]"
          : toast.type === "error"
            ? "bg-white/95 border-rose-200 text-[#37352f]"
            : "bg-white/95 border-blue-200 text-[#37352f]"
      }`}
    >
      <div className="shrink-0 mt-0.5">
        {toast.type === "success" && <CheckCircle2 size={16} className="text-emerald-600" />}
        {toast.type === "error" && <AlertCircle size={16} className="text-rose-600" />}
        {toast.type === "info" && <Info size={16} className="text-[#2383e2]" />}
      </div>
      <div className="min-w-0 flex-1 text-[13px] [overflow-wrap:anywhere]">
        <div className="font-semibold text-[#37352f]">{toast.message}</div>
        {toast.description && (
          <div className="text-xs text-[#787774] mt-0.5 leading-normal">{toast.description}</div>
        )}
        {toast.actionLabel && toast.onAction && (
          <button
            type="button"
            onClick={() => {
              toast.onAction?.();
              removeToast(toast.id);
            }}
            className="mt-2 text-[11px] font-semibold text-[#176bbd] hover:underline"
          >
            {toast.actionLabel}
          </button>
        )}
      </div>
      <button
        type="button"
        onClick={() => removeToast(toast.id)}
        aria-label="Dismiss notification"
        className="shrink-0 text-[#787774] hover:text-[#37352f] p-1 rounded transition-colors"
      >
        <X size={13} />
      </button>
    </div>
  );
}

export function useToast() {
  const context = useContext(ToastContext);
  if (!context) {
    throw new Error("useToast must be used within a ToastProvider");
  }
  return context;
}
