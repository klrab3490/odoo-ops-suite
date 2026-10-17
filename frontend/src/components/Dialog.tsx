"use client";

import React, { useEffect, useId } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: React.ReactNode;
  description?: React.ReactNode;
  icon?: React.ReactNode;
  /** Tailwind max-width class for the panel */
  size?: string;
  footer?: React.ReactNode;
  children?: React.ReactNode;
}

/**
 * Shared modal shell: dimmed backdrop, Escape / backdrop-click to close,
 * body scroll lock, and consistent header + footer chrome.
 */
export function Dialog({
  open,
  onClose,
  title,
  description,
  icon,
  size = "max-w-2xl",
  footer,
  children,
}: DialogProps) {
  const titleId = useId();

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  if (!open || typeof document === "undefined") return null;

  // Portal to <body> so transformed/animated ancestors can't trap the fixed overlay.
  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/40 backdrop-blur-[2px] animate-fade-in"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={`bg-white rounded-2xl shadow-[0_24px_64px_-16px_rgb(15_23_42/0.35)] ring-1 ring-slate-900/5 ${size} w-full max-h-[90dvh] flex flex-col overflow-hidden animate-pop-in`}
      >
        <div className="px-6 pt-5 pb-4 flex items-start justify-between gap-4 border-b border-slate-100">
          <div className="flex items-start gap-3 min-w-0">
            {icon && (
              <div className="mt-0.5 w-9 h-9 rounded-xl bg-slate-100 text-slate-600 flex items-center justify-center flex-shrink-0">
                {icon}
              </div>
            )}
            <div className="min-w-0">
              <h3 id={titleId} className="text-[15px] font-semibold tracking-tight text-slate-900 truncate">
                {title}
              </h3>
              {description && <p className="text-[13px] text-slate-500 mt-0.5">{description}</p>}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="-mr-2 -mt-1 p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {children}

        {footer && (
          <div className="px-6 py-3.5 bg-slate-50/80 border-t border-slate-100 flex items-center justify-end gap-2">
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}

export const buttonStyles = {
  primary:
    "inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 active:translate-y-px disabled:opacity-40 disabled:cursor-not-allowed text-white text-[13px] font-medium shadow-[0_1px_2px_rgb(15_118_110/0.3)] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40 focus-visible:ring-offset-1",
  secondary:
    "inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-white hover:bg-slate-50 active:translate-y-px disabled:opacity-40 disabled:cursor-not-allowed text-slate-700 text-[13px] font-medium ring-1 ring-slate-200 shadow-[0_1px_2px_rgb(15_23_42/0.04)] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40",
  ghost:
    "inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-100 active:translate-y-px disabled:opacity-40 disabled:cursor-not-allowed text-[12.5px] font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40",
  danger:
    "inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 active:translate-y-px disabled:opacity-40 disabled:cursor-not-allowed text-white text-[13px] font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/40",
};
