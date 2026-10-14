"use client";

import React, { useState, useEffect, useCallback } from "react";
import { RefreshCw, BookOpen, Send, AlertTriangle } from "lucide-react";
import { checkBackendHealth, BackendHealthResponse } from "@/lib/api";

interface NavbarProps {
  onRefresh: () => void;
  onFlushQueue: () => void;
  onRetryFailed: () => void;
  isLoading: boolean;
  isFlushing: boolean;
  isRetrying: boolean;
  failedCount?: number;
}

export function Navbar({
  onRefresh,
  onFlushQueue,
  onRetryFailed,
  isLoading,
  isFlushing,
  isRetrying,
  failedCount = 0,
}: NavbarProps) {
  const [health, setHealth] = useState<BackendHealthResponse | null>(null);
  const [isCheckingHealth, setIsCheckingHealth] = useState(true);

  const loadHealth = useCallback(async () => {
    try {
      const data = await checkBackendHealth();
      setHealth(data);
    } catch (err: unknown) {
      setHealth({
        status: "offline",
        odoo: {
          status: "disconnected",
          error: err instanceof Error ? err.message : String(err),
        },
      });
    } finally {
      setIsCheckingHealth(false);
    }
  }, []);

  useEffect(() => {
    loadHealth();
    const interval = setInterval(loadHealth, 60000);
    return () => clearInterval(interval);
  }, [loadHealth]);

  const handleRefreshClick = () => {
    loadHealth();
    onRefresh();
  };

  return (
    <header className="bg-slate-900 text-white shadow-md border-b border-slate-800 sticky top-0 z-30">
      <div className="w-full px-4 sm:px-6 lg:px-8 py-3.5 flex flex-wrap items-center justify-between gap-3">
        {/* Brand */}
        <div className="flex items-center space-x-3">
          <div className="w-10 h-10 rounded-xl bg-teal-600 flex items-center justify-center font-bold text-white text-lg shadow-sm tracking-tight border border-teal-500/30">
            OG
          </div>
          <div>
            <div className="flex items-center space-x-2">
              <h1 className="text-base font-bold leading-tight tracking-tight">Obaid Gases LLC</h1>
              
              {/* Dynamic Live Health Badge */}
              {isCheckingHealth && !health ? (
                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-500/10 text-amber-400 border border-amber-500/20">
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-400 mr-1.5 animate-pulse"></span>
                  Checking Odoo...
                </span>
              ) : health?.odoo?.status === "connected" ? (
                <span
                  className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 cursor-help"
                  title={`Odoo ${health.odoo.server_version || "18.0"} connected to database "${health.odoo.database}" as user "${health.odoo.username}" (UID: ${health.odoo.authenticated_uid})`}
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 mr-1.5 animate-pulse"></span>
                  Odoo {health.odoo.server_version?.split("-")[0] || "18.0"} Connected
                </span>
              ) : (
                <span
                  className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-500/10 text-rose-400 border border-rose-500/20 cursor-help"
                  title={health?.odoo?.error ? `Connection Error: ${health.odoo.error}` : "Odoo XML-RPC unreachable"}
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-rose-400 mr-1.5"></span>
                  Odoo Disconnected
                </span>
              )}
            </div>
            <p className="text-xs text-slate-400">Customer Credit &amp; SOA Dispatcher</p>
          </div>
        </div>

        {/* Action Controls */}
        <div className="flex items-center flex-wrap gap-2 text-xs">
          {failedCount > 0 && (
            <button
              onClick={onRetryFailed}
              disabled={isRetrying}
              className="px-3 py-1.5 rounded-lg bg-rose-950/80 hover:bg-rose-900 text-rose-200 border border-rose-800 font-medium transition flex items-center space-x-1.5"
              title="Re-queue failed emails in Odoo"
            >
              <AlertTriangle className={`w-3.5 h-3.5 ${isRetrying ? "animate-spin" : ""}`} />
              <span>Retry {failedCount} Failed</span>
            </button>
          )}

          <button
            onClick={onFlushQueue}
            disabled={isFlushing}
            className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 font-medium transition flex items-center space-x-1.5"
            title="Force Odoo to flush all outgoing queued emails"
          >
            <Send className={`w-3.5 h-3.5 ${isFlushing ? "animate-spin" : ""}`} />
            <span>Flush Queue</span>
          </button>

          <a
            href="/docs"
            target="_blank"
            rel="noopener noreferrer"
            className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 font-medium transition flex items-center space-x-1.5 border border-slate-700"
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>API Docs</span>
          </a>

          <button
            onClick={handleRefreshClick}
            disabled={isLoading}
            className="px-3.5 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white font-medium transition flex items-center space-x-1.5 shadow-sm"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? "animate-spin" : ""}`} />
            <span>Refresh Balances</span>
          </button>
        </div>
      </div>
    </header>
  );
}
