"use client";

import React, { useState, useEffect, useCallback } from "react";
import { RefreshCw, Send, RotateCcw, Settings, Download, Server } from "lucide-react";
import { checkBackendHealth, fetchCompanyLogo, BackendHealthResponse } from "@/lib/api";
import { OdooInstanceProfile, VersionCheckResponse } from "@/types/setup";
import { buttonStyles } from "./Dialog";

interface NavbarProps {
  onRefresh: () => void;
  onFlushQueue: () => void;
  onRetryFailed: () => void;
  onOpenSetup: (tab?: "odoo" | "users" | "email" | "updates") => void;
  versionInfo?: VersionCheckResponse | null;
  instances?: OdooInstanceProfile[];
  activeInstanceId?: string | null;
  onSwitchInstance?: (instanceId: string) => void;
  isLoading: boolean;
  isFlushing: boolean;
  isRetrying: boolean;
  failedCount?: number;
}

export function Navbar({
  onRefresh,
  onFlushQueue,
  onRetryFailed,
  onOpenSetup,
  versionInfo,
  instances = [],
  activeInstanceId,
  onSwitchInstance,
  isLoading,
  isFlushing,
  isRetrying,
  failedCount = 0,
}: NavbarProps) {
  const [health, setHealth] = useState<BackendHealthResponse | null>(null);
  const [isCheckingHealth, setIsCheckingHealth] = useState(true);
  const [companyLogo, setCompanyLogo] = useState<{
    company_name: string | null;
    logo_data_url: string | null;
  } | null>(null);

  const loadHealth = useCallback(async () => {
    try {
      const [data, logo] = await Promise.all([
        checkBackendHealth(),
        fetchCompanyLogo().catch(() => null),
      ]);
      setHealth(data);
      if (logo) setCompanyLogo(logo);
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
    let isMounted = true;

    async function syncHealth() {
      try {
        const [data, logo] = await Promise.all([
          checkBackendHealth(),
          fetchCompanyLogo().catch(() => null),
        ]);
        if (isMounted) {
          setHealth(data);
          if (logo) setCompanyLogo(logo);
        }
      } catch (err: unknown) {
        if (isMounted) {
          setHealth({
            status: "offline",
            odoo: {
              status: "disconnected",
              error: err instanceof Error ? err.message : String(err),
            },
          });
        }
      } finally {
        if (isMounted) setIsCheckingHealth(false);
      }
    }

    syncHealth();
    const interval = setInterval(syncHealth, 60000);
    return () => {
      isMounted = false;
      clearInterval(interval);
    };
  }, []);

  const handleRefreshClick = () => {
    loadHealth();
    onRefresh();
  };

  const isConnected = health?.odoo?.status === "connected";

  return (
    <header className="sticky top-0 z-30 bg-white/85 backdrop-blur-md border-b border-slate-200/80">
      <div className="mx-auto max-w-[1600px] px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
        {/* Brand: Platform Logo + Live Odoo Company Logo */}
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="flex items-center gap-2.5 flex-shrink-0">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/platform-logo.png"
              alt="Odoo Ops Suite"
              className="h-8 w-8 object-contain rounded-lg flex-shrink-0"
            />
            <div className="min-w-0">
              <div className="text-[14px] font-semibold tracking-tight text-slate-900 leading-tight">
                Odoo Ops Suite
              </div>
              <div className="flex items-center gap-1.5 text-[11.5px] text-slate-500 leading-tight mt-0.5">
                {isCheckingHealth && !health ? (
                  <>
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse" />
                    <span>Checking Odoo…</span>
                  </>
                ) : isConnected ? (
                  <span
                    className="flex items-center gap-1.5 cursor-help"
                    title={`Odoo ${health?.odoo?.server_version || "18.0"} connected to database "${health?.odoo?.database}" as user "${health?.odoo?.username}" (UID: ${health?.odoo?.authenticated_uid})`}
                  >
                    <span className="relative flex w-1.5 h-1.5">
                      <span className="absolute inset-0 rounded-full bg-emerald-400 animate-ping opacity-60" />
                      <span className="relative w-1.5 h-1.5 rounded-full bg-emerald-500" />
                    </span>
                    <span>
                      Odoo {health?.odoo?.server_version?.split("-")[0] || "18.0"} connected
                      {health?.odoo?.database ? (
                        <span className="text-slate-400"> · {health.odoo.database}</span>
                      ) : null}
                    </span>
                  </span>
                ) : (
                  <span
                    className="flex items-center gap-1.5 text-rose-600 cursor-help"
                    title={health?.odoo?.error ? `Connection error: ${health.odoo.error}` : "Odoo XML-RPC unreachable"}
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />
                    <span>Odoo disconnected</span>
                  </span>
                )}
              </div>
            </div>
          </div>

          {companyLogo?.logo_data_url && (
            <>
              <div className="hidden sm:block h-6 w-px bg-slate-200" />
              <div className="hidden sm:flex items-center gap-2 min-w-0">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={companyLogo.logo_data_url}
                  alt={companyLogo.company_name || "Odoo Company"}
                  title={companyLogo.company_name || "Connected Odoo Company"}
                  className="h-8 max-w-[140px] w-auto object-contain flex-shrink-0"
                />
              </div>
            </>
          )}
        </div>

        {/* Actions */}
        <nav className="flex items-center gap-1.5" aria-label="Global actions">
          {instances.length > 1 && onSwitchInstance && (
            <div className="hidden lg:flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 ring-1 ring-inset ring-slate-200/80">
              <Server className="w-3.5 h-3.5 text-teal-700 flex-shrink-0" />
              <select
                aria-label="Switch Odoo instance"
                value={activeInstanceId || ""}
                onChange={(e) => onSwitchInstance(e.target.value)}
                className="bg-transparent text-[12.5px] font-medium text-slate-800 focus:outline-none cursor-pointer max-w-[160px]"
              >
                {instances.map((inst) => (
                  <option key={inst.id} value={inst.id}>
                    {inst.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {failedCount > 0 && (
            <button
              type="button"
              onClick={onRetryFailed}
              disabled={isRetrying}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-[13px] font-medium text-rose-700 bg-rose-50 hover:bg-rose-100 ring-1 ring-inset ring-rose-600/15 transition active:translate-y-px disabled:opacity-50"
              title="Re-queue failed emails in Odoo"
            >
              <RotateCcw className={`w-3.5 h-3.5 ${isRetrying ? "animate-spin" : ""}`} />
              <span>
                Retry <span className="tabular">{failedCount}</span> failed
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={onFlushQueue}
            disabled={isFlushing}
            className={buttonStyles.ghost + " !text-[13px] !py-2"}
            title="Force Odoo to send all queued outgoing emails now"
          >
            <Send className={`w-3.5 h-3.5 ${isFlushing ? "animate-pulse" : ""}`} />
            <span className="hidden md:inline">{isFlushing ? "Flushing…" : "Flush queue"}</span>
          </button>

          {versionInfo?.update_check_enabled !== false && versionInfo?.update_available && (
            <button
              type="button"
              onClick={() => onOpenSetup("updates")}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[12.5px] font-semibold text-teal-800 bg-teal-50 hover:bg-teal-100 ring-1 ring-inset ring-teal-600/20 transition"
              title={`New version v${versionInfo.latest_version} available`}
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Update v{versionInfo.latest_version}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => onOpenSetup("odoo")}
            className={buttonStyles.ghost + " !text-[13px] !py-2"}
            title="Configure Odoo login, token, user logins & updates"
          >
            <Settings className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Setup</span>
          </button>

          <button
            type="button"
            onClick={handleRefreshClick}
            disabled={isLoading}
            className={buttonStyles.primary + " ml-1"}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? "animate-spin" : ""}`} />
            <span className="hidden sm:inline">{isLoading ? "Refreshing…" : "Refresh balances"}</span>
          </button>
        </nav>
      </div>
    </header>
  );
}
