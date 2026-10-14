"use client";

import React, { useEffect } from "react";
import { CheckCircle2, AlertCircle, Info, X } from "lucide-react";

export type ToastType = "success" | "error" | "info";

export interface ToastMessage {
  id: string;
  type: ToastType;
  message: string;
}

interface ToastProps {
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}

export function Toast({ toasts, onDismiss }: ToastProps) {
  useEffect(() => {
    if (toasts.length === 0) return;
    const timer = setTimeout(() => {
      onDismiss(toasts[0].id);
    }, 4500);
    return () => clearTimeout(timer);
  }, [toasts, onDismiss]);

  if (toasts.length === 0) return null;

  return (
    <div className="fixed bottom-5 right-5 z-50 flex flex-col space-y-2 max-w-md w-full pointer-events-none">
      {toasts.map((t) => {
        const bg =
          t.type === "success"
            ? "bg-emerald-900 border-emerald-700 text-emerald-100"
            : t.type === "error"
            ? "bg-rose-900 border-rose-700 text-rose-100"
            : "bg-slate-900 border-slate-700 text-slate-100";

        const Icon =
          t.type === "success" ? CheckCircle2 : t.type === "error" ? AlertCircle : Info;

        return (
          <div
            key={t.id}
            className={`pointer-events-auto flex items-center justify-between p-3.5 rounded-xl border shadow-xl backdrop-blur-md transition-all duration-300 ${bg}`}
          >
            <div className="flex items-center space-x-2.5">
              <Icon className="w-5 h-5 flex-shrink-0" />
              <p className="text-xs font-medium leading-relaxed">{t.message}</p>
            </div>
            <button
              onClick={() => onDismiss(t.id)}
              className="ml-3 text-slate-400 hover:text-white transition flex-shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
