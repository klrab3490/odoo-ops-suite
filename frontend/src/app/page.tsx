"use client";

import React, { useState, useEffect, useCallback, useMemo } from "react";
import { Navbar } from "@/components/Navbar";
import { StatsCards } from "@/components/StatsCards";
import { CustomerTable } from "@/components/CustomerTable";
import { MonthlyBreakdownPanel } from "@/components/MonthlyBreakdownPanel";
import { InvoicesModal } from "@/components/InvoicesModal";
import { EmailPreviewModal } from "@/components/EmailPreviewModal";
import { CompanyView } from "@/components/CompanyView";
import { PriceListsView } from "@/components/PriceListsView";
import { UnmappedPaymentsView } from "@/components/UnmappedPaymentsView";
import { SummaryView } from "@/components/SummaryView";
import { SetupModal } from "@/components/SetupModal";
import { Toast, ToastMessage, ToastType } from "@/components/Toast";
import { AuditResponse, CustomerAuditItem, ReminderLevel } from "@/types/odoo";
import { VersionCheckResponse, SetupUserPublic, OdooInstanceProfile } from "@/types/setup";
import { REMINDER_TEMPLATES } from "@/lib/templates";
import {
  activateOdooInstance,
  fetchAuditData,
  fetchSetupConfig,
  fetchVersionCheck,
  flushOutgoingMailQueue,
  installWindowsUpdate,
  retryFailedEmails,
  sendCustomizedStatement,
  updateCustomerEmails,
  verifySetupLogin,
} from "@/lib/api";
import {
  Send,
  CalendarRange,
  ShieldCheck,
  Building2,
  Tag,
  CreditCard,
  MessageSquareQuote,
  Mail,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Loader2,
  X,
  LayoutGrid,
  RotateCcw,
  BarChart3,
  Download,
  Settings,
  Lock,
} from "lucide-react";
import { parseEmailList, splitToAndCc } from "@/lib/email-utils";
import { formatAmount } from "@/lib/format";
import { Dialog, buttonStyles } from "@/components/Dialog";

const TEMPLATE_SEVERITY: Record<ReminderLevel, string> = {
  standard: "bg-teal-500",
  pending_payment: "bg-sky-500",
  credit_exceeded: "bg-amber-500",
  urgent_payment: "bg-orange-500",
  urgent_supply_hold: "bg-rose-600",
};

const PERIODS = [
  { id: "this_month", label: "This month" },
  { id: "today", label: "Today" },
  { id: "all", label: "All time" },
];

export default function DashboardPage() {
  // Main Data States
  const [auditData, setAuditData] = useState<AuditResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  // Active Main Tab
  const [activeTab, setActiveTab] = useState<
    "dispatcher" | "monthly" | "audit" | "company" | "pricelists" | "unmapped_payments" | "summary"
  >("dispatcher");

  // Template and Customization
  const [selectedTemplate, setSelectedTemplate] = useState<ReminderLevel>("standard");
  const [customNote, setCustomNote] = useState("");
  const [showNoteInput, setShowNoteInput] = useState(false);

  // Customer Selection
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());

  // Modals & Panels
  const [monthlyCustomerId, setMonthlyCustomerId] = useState<number | null>(null);
  const [invoicesCustomerId, setInvoicesCustomerId] = useState<number | null>(null);
  const [previewCustomerId, setPreviewCustomerId] = useState<number | null>(null);

  // Action Status
  const [isSending, setIsSending] = useState(false);
  const [sendingProgress, setSendingProgress] = useState<{ current: number; total: number } | null>(null);
  const [isFlushing, setIsFlushing] = useState(false);
  const [isRetrying, setIsRetrying] = useState(false);
  const [retryingId, setRetryingId] = useState<number | null>(null);
  const [auditFilter, setAuditFilter] = useState<"all" | "failed" | "unsent" | "delivered" | "current">("all");
  const [confirmOpen, setConfirmOpen] = useState(false);

  // Setup, Login & Version Update States
  const [setupOpen, setSetupOpen] = useState(false);
  const [setupInitialTab, setSetupInitialTab] = useState<"odoo" | "users" | "email" | "updates">("odoo");
  const [versionInfo, setVersionInfo] = useState<VersionCheckResponse | null>(null);
  const [updateBannerDismissed, setUpdateBannerDismissed] = useState(false);
  const [isOdooConfigured, setIsOdooConfigured] = useState<boolean>(true);
  const [instances, setInstances] = useState<OdooInstanceProfile[]>([]);
  const [activeInstanceId, setActiveInstanceId] = useState<string | null>(null);
  const [loginRequired, setLoginRequired] = useState<boolean>(false);
  const [signedInUser, setSignedInUser] = useState<SetupUserPublic | null>(null);
  const [loginUsername, setLoginUsername] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [isInstallingUpdate, setIsInstallingUpdate] = useState(false);

  // Toast Notifications
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const addToast = useCallback((message: string, type: ToastType = "info") => {
    const id = Math.random().toString(36).substring(2, 9);
    setToasts((prev) => [...prev, { id, type, message }]);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // Statement Cycle / Audit Period ('this_month' | 'today' | 'all') & Partner Type
  const [period, setPeriod] = useState<string>("this_month");
  const [partnerType, setPartnerType] = useState<"debtor" | "creditor" | "all">("debtor");

  // Load Audit Data (reads from temporary storage by default; pass forceRefresh=true on explicit Refresh)
  const loadData = useCallback(
    async (forceRefresh: boolean = false) => {
      setIsLoading(true);
      try {
        const data = await fetchAuditData(0.01, undefined, period, 30, partnerType, forceRefresh);
        setAuditData(data);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        addToast(`Error loading Odoo balances: ${msg}`, "error");
      } finally {
        setIsLoading(false);
      }
    },
    [period, partnerType, addToast]
  );

  useEffect(() => {
    let ignore = false;
    async function syncData() {
      try {
        const data = await fetchAuditData(0.01, undefined, period, 30, partnerType, false);
        if (!ignore) {
          setAuditData(data);
        }
      } catch (err: unknown) {
        if (!ignore) {
          const msg = err instanceof Error ? err.message : String(err);
          addToast(`Error loading Odoo balances: ${msg}`, "error");
        }
      } finally {
        if (!ignore) {
          setIsLoading(false);
        }
      }
    }
    syncData();
    return () => {
      ignore = true;
    };
  }, [period, partnerType, addToast]);

  // Load Setup & Check for Updates
  useEffect(() => {
    let ignore = false;
    async function checkSetupAndVersion() {
      try {
        const [cfg, ver] = await Promise.all([
          fetchSetupConfig().catch(() => null),
          fetchVersionCheck().catch(() => null),
        ]);
        if (ignore) return;
        if (cfg) {
          setIsOdooConfigured(cfg.is_configured);
          setInstances(cfg.instances || []);
          setActiveInstanceId(cfg.active_instance_id || null);
          setLoginRequired(cfg.require_login && cfg.users.length > 0);
        }
        if (ver) {
          setVersionInfo(ver);
        }
      } catch {
        // ignore startup check errors
      }
    }
    checkSetupAndVersion();
    return () => {
      ignore = true;
    };
  }, []);

  const handleInstallWindowsUpdate = useCallback(async () => {
    setIsInstallingUpdate(true);
    try {
      const res = await installWindowsUpdate();
      addToast(res.message, res.started ? "success" : "info");
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      addToast(`Auto-update failed: ${msg}`, "error");
      setIsInstallingUpdate(false);
    }
  }, [addToast]);

  const handleOpenSetup = useCallback((tab: "odoo" | "users" | "email" | "updates" = "odoo") => {
    setSetupInitialTab(tab);
    setSetupOpen(true);
  }, []);

  const handleSwitchInstance = useCallback(
    async (instanceId: string) => {
      try {
        const updated = await activateOdooInstance(instanceId);
        setInstances(updated.instances || []);
        setActiveInstanceId(updated.active_instance_id || null);
        setIsOdooConfigured(updated.is_configured);
        addToast(`Switched to ${updated.instances.find((i) => i.is_active)?.name || instanceId}`, "success");
        await loadData();
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        addToast(`Failed to switch instance: ${msg}`, "error");
      }
    },
    [addToast, loadData]
  );

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoggingIn(true);
    try {
      const res = await verifySetupLogin(loginUsername, loginPassword);
      setSignedInUser(res.user);
      setLoginPassword("");
      addToast(res.message, "success");
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      addToast(msg, "error");
    } finally {
      setIsLoggingIn(false);
    }
  };

  // Combined List of Customers
  const allCustomers = useMemo(() => {
    if (!auditData) return [];
    const list: CustomerAuditItem[] = [];
    const seen = new Set<number>();

    const addUnique = (items: CustomerAuditItem[]) => {
      items.forEach((item) => {
        if (!seen.has(item.outstanding_id)) {
          seen.add(item.outstanding_id);
          list.push(item);
        }
      });
    };

    addUnique(auditData.delivered_customers || []);
    addUnique(auditData.failed_customers || []);
    addUnique(auditData.not_sent_customers || []);
    addUnique(auditData.current_customers || []);
    addUnique(auditData.skipped_customers || []);

    return list
      .filter((customer) => (customer.outstanding_balance || 0) > 0)
      .sort((a, b) => {
      // Prioritize unsent customers (> 30 days) with email to top
      const aUnsent = a.status === "unsent" && Boolean(a.email) ? 1 : 0;
      const bUnsent = b.status === "unsent" && Boolean(b.email) ? 1 : 0;
      if (aUnsent !== bUnsent) return bUnsent - aUnsent;
      return (b.outstanding_balance || 0) - (a.outstanding_balance || 0);
      });
  }, [auditData]);

  // Selection Handlers
  const handleToggleCustomer = useCallback((id: number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const handleSetSelection = useCallback((ids: number[]) => {
    setSelectedIds(new Set(ids));
  }, []);

  const handleSelectAllFiltered = useCallback((filteredIds: number[]) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      filteredIds.forEach((id) => next.add(id));
      return next;
    });
  }, []);

  const handleClearSelection = useCallback(() => {
    setSelectedIds(new Set());
  }, []);

  // Quick Select from Monthly panel into SOA Dispatcher
  const handleSelectForSOA = useCallback((id: number) => {
    setSelectedIds((prev) => new Set(prev).add(id));
    setActiveTab("dispatcher");
    addToast(`Account #${id} selected in dispatch table`, "info");
  }, [addToast]);

  // Dispatch SOA Statements
  const handleSendSelected = () => {
    if (selectedIds.size === 0) return;
    setConfirmOpen(true);
  };

  const confirmAndSend = async () => {
    const count = selectedIds.size;
    if (count === 0) return;
    setConfirmOpen(false);

    setIsSending(true);
    setSendingProgress({ current: 0, total: count });

    let successCount = 0;
    let failCount = 0;
    const ids = Array.from(selectedIds);

    for (let i = 0; i < ids.length; i++) {
      const id = ids[i];
      setSendingProgress({ current: i + 1, total: count });
      try {
        const cust = allCustomers.find((c) => c.outstanding_id === id);
        const to = cust?.to_emails && cust.to_emails.length > 0 ? cust.to_emails : splitToAndCc(cust?.email).to;
        const cc = cust?.to_emails && cust.to_emails.length > 0 ? (cust.cc_emails || []) : splitToAndCc(cust?.email).cc;
        await sendCustomizedStatement({
          outstanding_id: id,
          reminder_level: selectedTemplate,
          custom_note: customNote.trim() || null,
          to_emails: to.length > 0 ? to : null,
          cc_emails: cc.length > 0 ? cc : null,
          force_send: true,
        });
        successCount++;
      } catch (e) {
        console.error(`Failed to send SOA for account #${id}`, e);
        failCount++;
      }
    }

    setIsSending(false);
    setSendingProgress(null);
    handleClearSelection();

    if (failCount === 0) {
      addToast(`Sent ${successCount} statement${successCount === 1 ? "" : "s"}.`, "success");
    } else {
      addToast(
        `Dispatched: ${successCount} succeeded, ${failCount} failed.`,
        successCount > 0 ? "info" : "error"
      );
    }

    await loadData();
  };

  // Flush Mail Queue
  const handleFlushQueue = async () => {
    setIsFlushing(true);
    try {
      const res = await flushOutgoingMailQueue();
      addToast(res.message || "Outgoing mail queue flushed successfully", "success");
      await loadData();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      addToast(`Failed to flush mail queue: ${msg}`, "error");
    } finally {
      setIsFlushing(false);
    }
  };

  // Retry Failed
  const handleRetryFailed = async () => {
    setIsRetrying(true);
    try {
      const res = await retryFailedEmails();
      addToast(res.message || "Failed emails reset to outgoing", "success");
      await loadData();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      addToast(`Failed to retry emails: ${msg}`, "error");
    } finally {
      setIsRetrying(false);
    }
  };

  // Retry or Dispatch Single Customer
  const handleRetrySingle = async (outstandingId: number) => {
    setRetryingId(outstandingId);
    try {
      const cust = allCustomers.find((c) => c.outstanding_id === outstandingId);
      const to = cust?.to_emails && cust.to_emails.length > 0 ? cust.to_emails : splitToAndCc(cust?.email).to;
      const cc = cust?.to_emails && cust.to_emails.length > 0 ? (cust.cc_emails || []) : splitToAndCc(cust?.email).cc;
      await sendCustomizedStatement({
        outstanding_id: outstandingId,
        reminder_level: selectedTemplate,
        custom_note: customNote.trim() || null,
        to_emails: to.length > 0 ? to : null,
        cc_emails: cc.length > 0 ? cc : null,
        force_send: true,
      });
      addToast("Statement dispatched successfully to customer!", "success");
      await loadData();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      addToast(`Failed to dispatch statement: ${msg}`, "error");
    } finally {
      setRetryingId(null);
    }
  };

  const previewCustomer = useMemo(() => {
    if (!previewCustomerId) return null;
    return allCustomers.find((c) => c.outstanding_id === previewCustomerId) || null;
  }, [previewCustomerId, allCustomers]);

  const selectedTemplateInfo = REMINDER_TEMPLATES[selectedTemplate];

  const selectedTotal = useMemo(
    () =>
      allCustomers
        .filter((c) => selectedIds.has(c.outstanding_id))
        .reduce((sum, c) => sum + (c.outstanding_balance || 0), 0),
    [allCustomers, selectedIds]
  );

  const tabs = [
    { id: "dispatcher" as const, label: "Dispatch", Icon: Send, badge: allCustomers.length },
    { id: "monthly" as const, label: "Monthly breakdown", Icon: CalendarRange },
    { id: "audit" as const, label: "Delivery audit", Icon: ShieldCheck, dot: auditData?.all_emails_sent ? "bg-emerald-500" : "bg-amber-500" },
    { id: "unmapped_payments" as const, label: "Unmapped payments", Icon: CreditCard },
    { id: "summary" as const, label: "Summary", Icon: BarChart3 },
    { id: "pricelists" as const, label: "Price lists", Icon: Tag },
    { id: "company" as const, label: "Company data", Icon: Building2 },
  ];

  const showDispatchBar = activeTab === "dispatcher" && (selectedIds.size > 0 || isSending);

  if (loginRequired && !signedInUser) {
    return (
      <div className="min-h-dvh bg-slate-50 flex items-center justify-center p-4">
        <div className="w-full max-w-sm bg-white rounded-2xl ring-1 ring-slate-200 shadow-sm p-6 space-y-5">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center">
              <Lock className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-[16px] font-semibold text-slate-900">Sign in required</h1>
              <p className="text-[12.5px] text-slate-500">Enter your configured user login</p>
            </div>
          </div>
          <form onSubmit={handleLoginSubmit} className="space-y-3">
            <div>
              <label className="block text-[12.5px] font-medium text-slate-700 mb-1">Username</label>
              <input
                type="text"
                value={loginUsername}
                onChange={(e) => setLoginUsername(e.target.value)}
                required
                className="w-full px-3 py-2 text-[13px] rounded-lg bg-slate-50 ring-1 ring-inset ring-slate-200 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/40"
              />
            </div>
            <div>
              <label className="block text-[12.5px] font-medium text-slate-700 mb-1">Password</label>
              <input
                type="password"
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
                required
                className="w-full px-3 py-2 text-[13px] rounded-lg bg-slate-50 ring-1 ring-inset ring-slate-200 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/40"
              />
            </div>
            <button type="submit" disabled={isLoggingIn} className={buttonStyles.primary + " w-full justify-center"}>
              {isLoggingIn ? <Loader2 className="w-4 h-4 animate-spin" /> : "Sign in"}
            </button>
          </form>
        </div>
        <Toast toasts={toasts} onDismiss={dismissToast} />
      </div>
    );
  }

  return (
    <div className="min-h-dvh">
      <Navbar
        onRefresh={() => loadData(true)}
        onFlushQueue={handleFlushQueue}
        onRetryFailed={handleRetryFailed}
        onOpenSetup={handleOpenSetup}
        versionInfo={versionInfo}
        instances={instances}
        activeInstanceId={activeInstanceId}
        onSwitchInstance={handleSwitchInstance}
        isLoading={isLoading}
        isFlushing={isFlushing}
        isRetrying={isRetrying}
        failedCount={auditData?.summary.failed_bounced_count || auditData?.summary.failed_count || 0}
      />

      <main className="mx-auto max-w-[1600px] px-4 sm:px-6 lg:px-8 pt-7 pb-32 space-y-6">
        {versionInfo?.update_check_enabled !== false && versionInfo?.update_available && !updateBannerDismissed && (
          <div className="rounded-xl bg-teal-50/90 ring-1 ring-inset ring-teal-600/20 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-[13px] text-teal-950">
              <Download className="w-4 h-4 text-teal-700 flex-shrink-0" />
              <span>
                <strong>New version v{versionInfo.latest_version} is available!</strong> You are currently running v
                {versionInfo.current_version}.
              </span>
            </div>
            <div className="flex items-center gap-2 flex-shrink-0">
              {versionInfo.is_windows_app && versionInfo.windows_installer_url ? (
                <button
                  type="button"
                  onClick={handleInstallWindowsUpdate}
                  disabled={isInstallingUpdate}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-[12.5px] font-semibold transition"
                >
                  {isInstallingUpdate ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Download className="w-3.5 h-3.5" />
                  )}
                  {isInstallingUpdate ? "Updating…" : "Update & Restart"}
                </button>
              ) : (
                <a
                  href={versionInfo.download_url || versionInfo.release_url || "#"}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-[12.5px] font-semibold transition"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download new version
                </a>
              )}
              <button
                type="button"
                onClick={() => handleOpenSetup("updates")}
                className={buttonStyles.secondary + " !py-1.5 !text-[12.5px]"}
              >
                Details
              </button>
              <button
                type="button"
                onClick={() => setUpdateBannerDismissed(true)}
                className="p-1 rounded text-teal-700 hover:bg-teal-100"
                aria-label="Dismiss update notification"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {!isOdooConfigured && (
          <div className="rounded-xl bg-amber-50 ring-1 ring-inset ring-amber-600/20 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-[13px] text-amber-900">
              <Settings className="w-4 h-4 text-amber-700 flex-shrink-0" />
              <span>Odoo login details are not configured yet. Open Setup to enter your Odoo URL, database, username, and token.</span>
            </div>
            <button
              type="button"
              onClick={() => handleOpenSetup("odoo")}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-700 hover:bg-amber-800 text-white text-[12.5px] font-semibold transition self-start sm:self-auto"
            >
              <Settings className="w-3.5 h-3.5" />
              Open Setup
            </button>
          </div>
        )}
        {/* Page header */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h1 className="text-[24px] font-semibold tracking-tight text-slate-900 leading-tight">
              {activeTab === "company"
                ? "Company profile & details"
                : activeTab === "pricelists"
                ? "Price lists & product rates"
                : activeTab === "unmapped_payments"
                ? "Unmapped customer receipts"
                : activeTab === "summary"
                ? "Product purchase & sales summary"
                : "Statements of account"}
            </h1>
            <p className="mt-1 text-[13.5px] text-slate-500">
              {activeTab === "company"
                ? "View and edit your company information, TRN, contact, and legal address directly in Odoo"
                : activeTab === "pricelists"
                ? "View, edit, and add custom customer price lists and product rates directly in Odoo"
                : activeTab === "unmapped_payments"
                ? "Payments received from customers that haven't been allocated to open invoices yet"
                : activeTab === "summary"
                ? "Track how many units of a product were purchased, sold, and how many times the product line was used"
                : auditData?.period_label ? (
                <>
                  Statement cycle: <span className="text-slate-700 font-medium">{auditData.period_label}</span>
                  {auditData.cache_meta?.updated_at && (
                    <span className="ml-2 text-slate-400">
                      · {auditData.cache_meta.cached ? "Stored" : "Live"} (
                      {auditData.cache_meta.source === "scheduled"
                        ? "8:00 AM sync"
                        : auditData.cache_meta.source === "startup_catchup"
                        ? "Startup sync"
                        : "Manual refresh"}
                      {" · "}
                      {new Date(auditData.cache_meta.updated_at).toLocaleString([], {
                        month: "short",
                        day: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                      )
                    </span>
                  )}
                </>
              ) : (
                "Customer balances and statement delivery, live from Odoo"
              )}
            </p>
          </div>

          {(activeTab === "dispatcher" || activeTab === "monthly" || activeTab === "audit") && (
            <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
              <div className="flex items-center p-0.5 rounded-lg bg-slate-200/60" role="group" aria-label="Partner type">
                {(
                  [
                    { id: "debtor", label: "Debtors" },
                    { id: "creditor", label: "Creditors" },
                    { id: "all", label: "All" },
                  ] as const
                ).map((pt) => (
                  <button
                    key={pt.id}
                    type="button"
                    onClick={() => setPartnerType(pt.id)}
                    aria-pressed={partnerType === pt.id}
                    className={`px-3 py-1.5 rounded-md text-[13px] font-medium transition ${
                      partnerType === pt.id
                        ? "bg-white text-slate-900 shadow-[0_1px_2px_rgb(15_23_42/0.12)]"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    {pt.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center p-0.5 rounded-lg bg-slate-200/60" role="group" aria-label="Statement cycle">
                {PERIODS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setPeriod(p.id)}
                    aria-pressed={period === p.id}
                    className={`px-3 py-1.5 rounded-md text-[13px] font-medium transition ${
                      period === p.id
                        ? "bg-white text-slate-900 shadow-[0_1px_2px_rgb(15_23_42/0.12)]"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {(activeTab === "dispatcher" || activeTab === "monthly" || activeTab === "audit") && (
          <StatsCards summary={auditData?.summary || null} customers={allCustomers} isLoading={isLoading} />
        )}

        {/* Tabs */}
        <div className="border-b border-slate-200" role="tablist" aria-label="Workspace">
          <div className="flex items-center gap-6 overflow-x-auto scroll-quiet -mb-px">
            {tabs.map(({ id, label, Icon, badge, dot }) => {
              const active = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveTab(id)}
                  className={`flex items-center gap-2 py-3 border-b-2 text-[13.5px] font-medium whitespace-nowrap transition ${
                    active
                      ? "border-teal-700 text-slate-900"
                      : "border-transparent text-slate-500 hover:text-slate-800 hover:border-slate-300"
                  }`}
                >
                  <Icon className={`w-4 h-4 ${active ? "text-teal-700" : "text-slate-400"}`} />
                  {label}
                  {typeof badge === "number" && (
                    <span
                      className={`px-1.5 py-px rounded text-[11.5px] tabular ${
                        active ? "bg-teal-50 text-teal-800" : "bg-slate-100 text-slate-500"
                      }`}
                    >
                      {badge}
                    </span>
                  )}
                  {dot && <span className={`w-1.5 h-1.5 rounded-full ${dot}`} />}
                </button>
              );
            })}
          </div>
        </div>

        {/* TAB 1: DISPATCH */}
        {activeTab === "dispatcher" && (
          <div className="space-y-4 animate-fade-up">
            {/* Template picker */}
            <section
              aria-labelledby="template-heading"
              className="bg-white rounded-xl ring-1 ring-slate-200/80 shadow-[0_1px_2px_rgb(15_23_42/0.04)] px-4 py-3.5"
            >
              <div className="flex flex-col xl:flex-row xl:items-center gap-3">
                <div className="xl:w-56 flex-shrink-0">
                  <h2 id="template-heading" className="text-[14px] font-semibold tracking-tight text-slate-900">
                    Email template
                  </h2>
                  <p className="text-[12.5px] text-slate-500">Tone used for the selected companies</p>
                </div>

                <div className="flex items-center flex-wrap gap-1.5" role="radiogroup" aria-label="Email template">
                  {Object.values(REMINDER_TEMPLATES).map((tmpl) => {
                    const isSelected = selectedTemplate === tmpl.id;
                    return (
                      <button
                        key={tmpl.id}
                        type="button"
                        role="radio"
                        aria-checked={isSelected}
                        onClick={() => setSelectedTemplate(tmpl.id)}
                        title={tmpl.description}
                        className={`flex items-center gap-2 pl-2.5 pr-2 py-1.5 rounded-lg text-[13px] font-medium transition active:translate-y-px ${
                          isSelected
                            ? "bg-slate-900 text-white shadow-[0_2px_6px_-1px_rgb(15_23_42/0.3)]"
                            : "bg-white text-slate-700 ring-1 ring-inset ring-slate-200 hover:ring-slate-300 hover:bg-slate-50"
                        }`}
                      >
                        <span className={`w-2 h-2 rounded-full ${TEMPLATE_SEVERITY[tmpl.id]}`} />
                        {tmpl.name}
                        <span className={`text-[11px] font-mono ${isSelected ? "text-white/50" : "text-slate-400"}`}>
                          {tmpl.template_id}
                        </span>
                      </button>
                    );
                  })}

                  <span className="mx-1 h-5 w-px bg-slate-200 hidden sm:block" />

                  <button
                    type="button"
                    onClick={() => setShowNoteInput((prev) => !prev)}
                    aria-expanded={showNoteInput}
                    className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[13px] font-medium transition ${
                      customNote.trim()
                        ? "text-teal-800 bg-teal-50 ring-1 ring-inset ring-teal-600/20"
                        : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
                    }`}
                  >
                    <MessageSquareQuote className="w-4 h-4" />
                    {customNote.trim() ? "Edit note" : "Add a note"}
                  </button>
                </div>
              </div>

              <p className="mt-2.5 xl:ml-59 text-[12.5px] text-slate-500">
                <span className="text-slate-700">{selectedTemplateInfo.subject}</span>
                <span className="text-slate-400"> — {selectedTemplateInfo.description}</span>
              </p>

              {showNoteInput && (
                <div className="mt-3 pt-3 border-t border-slate-100 animate-fade-up">
                  <label htmlFor="custom-note" className="block text-[12.5px] font-medium text-slate-700 mb-1.5">
                    Note from accounts <span className="font-normal text-slate-400">· added to the email body</span>
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      id="custom-note"
                      type="text"
                      value={customNote}
                      onChange={(e) => setCustomNote(e.target.value)}
                      placeholder="e.g. Please arrange payment before Thursday to avoid holds on upcoming gas deliveries."
                      className="flex-1 text-[13px] px-3 py-2 rounded-lg bg-slate-50 ring-1 ring-inset ring-slate-200 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/40 transition"
                    />
                    {customNote.trim() && (
                      <button type="button" onClick={() => setCustomNote("")} className={buttonStyles.ghost}>
                        Clear
                      </button>
                    )}
                  </div>
                </div>
              )}
            </section>

            <CustomerTable
              customers={allCustomers}
              isLoading={isLoading}
              selectedIds={selectedIds}
              periodLabel={auditData?.period_label}
              onToggleCustomer={handleToggleCustomer}
              onSetSelection={handleSetSelection}
              onSelectAllFiltered={handleSelectAllFiltered}
              onClearSelection={handleClearSelection}
              onViewInvoices={(id) => setInvoicesCustomerId(id)}
              onViewMonthly={(id) => {
                setMonthlyCustomerId(id);
                setActiveTab("monthly");
              }}
              onPreviewEmail={(id) => setPreviewCustomerId(id)}
            />
          </div>
        )}

        {/* TAB 2: MONTHLY BREAKDOWN */}
        {activeTab === "monthly" && (
          <div className="animate-fade-up">
            <MonthlyBreakdownPanel
              customers={allCustomers}
              selectedCustomerId={monthlyCustomerId}
              onSelectCustomer={setMonthlyCustomerId}
              onSelectForSOA={handleSelectForSOA}
              onError={(msg) => addToast(msg, "error")}
            />
          </div>
        )}

        {/* TAB 3: DELIVERY AUDIT */}
        {activeTab === "audit" && (
          <div className="space-y-6 animate-fade-up">
            {/* Verdict */}
            <div
              className={`rounded-xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-4 ring-1 ring-inset ${
                auditData?.all_emails_sent ? "bg-emerald-50/70 ring-emerald-600/15" : "bg-amber-50/70 ring-amber-600/20"
              }`}
            >
              <div className="flex items-start gap-3">
                <div
                  className={`w-9 h-9 rounded-lg flex items-center justify-center flex-shrink-0 ${
                    auditData?.all_emails_sent ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700"
                  }`}
                >
                  {auditData?.all_emails_sent ? <CheckCircle2 className="w-5 h-5" /> : <AlertTriangle className="w-5 h-5" />}
                </div>
                <div>
                  <h2
                    className={`text-[14px] font-semibold tracking-tight ${
                      auditData?.all_emails_sent ? "text-emerald-900" : "text-amber-900"
                    }`}
                  >
                    {auditData?.all_emails_sent ? "Every statement has been sent" : "Some statements still need to go out"}
                  </h2>
                  <p className={`mt-0.5 text-[13px] ${auditData?.all_emails_sent ? "text-emerald-800/80" : "text-amber-800/80"}`}>
                    {auditData?.status_verdict || "Checking Odoo chatter and the mail queue…"}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 flex-shrink-0">
                <button type="button" onClick={handleFlushQueue} disabled={isFlushing} className={buttonStyles.secondary}>
                  {isFlushing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                  Flush outgoing queue
                </button>
                <button type="button" onClick={handleRetryFailed} disabled={isRetrying} className={buttonStyles.secondary}>
                  {isRetrying ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RotateCcw className="w-3.5 h-3.5" />}
                  Retry failed
                </button>
              </div>
            </div>

            {/* Cycle Status Filter Chips */}
            <div className="flex flex-wrap items-center gap-2 pt-1 pb-1">
              <button
                type="button"
                onClick={() => setAuditFilter("all")}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                  auditFilter === "all"
                    ? "bg-slate-900 text-white shadow-xs"
                    : "bg-white text-slate-600 hover:bg-slate-100 ring-1 ring-slate-200"
                }`}
              >
                All Companies
                <span className={`px-1.5 py-0.2 rounded-full text-[11px] font-mono ${auditFilter === "all" ? "bg-slate-800 text-slate-200" : "bg-slate-100 text-slate-600"}`}>
                  {(auditData?.delivered_customers?.length || 0) + (auditData?.not_sent_customers?.length || 0) + (auditData?.failed_customers?.length || 0) + (auditData?.current_customers?.length || 0)}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setAuditFilter("failed")}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                  auditFilter === "failed"
                    ? "bg-rose-700 text-white shadow-xs"
                    : "bg-white text-slate-700 hover:bg-rose-50/60 ring-1 ring-slate-200"
                }`}
              >
                <span className="w-2 h-2 rounded-full bg-rose-500 shrink-0" />
                Email failed
                <span className={`px-1.5 py-0.2 rounded-full text-[11px] font-mono ${
                  auditFilter === "failed"
                    ? "bg-rose-800 text-white"
                    : (auditData?.failed_customers?.length || 0) > 0
                    ? "bg-rose-100 text-rose-800 font-bold"
                    : "bg-slate-100 text-slate-500"
                }`}>
                  {auditData?.failed_customers?.length || 0}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setAuditFilter("unsent")}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                  auditFilter === "unsent"
                    ? "bg-amber-600 text-white shadow-xs"
                    : "bg-white text-slate-700 hover:bg-amber-50/60 ring-1 ring-slate-200"
                }`}
              >
                <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" />
                Unsent (&gt;30d)
                <span className={`px-1.5 py-0.2 rounded-full text-[11px] font-mono ${auditFilter === "unsent" ? "bg-amber-700 text-white" : "bg-amber-100 text-amber-800"}`}>
                  {auditData?.not_sent_customers?.length || 0}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setAuditFilter("delivered")}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                  auditFilter === "delivered"
                    ? "bg-emerald-700 text-white shadow-xs"
                    : "bg-white text-slate-700 hover:bg-emerald-50/60 ring-1 ring-slate-200"
                }`}
              >
                <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                Delivered
                <span className={`px-1.5 py-0.2 rounded-full text-[11px] font-mono ${auditFilter === "delivered" ? "bg-emerald-800 text-white" : "bg-emerald-100 text-emerald-800"}`}>
                  {auditData?.delivered_customers?.length || 0}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setAuditFilter("current")}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                  auditFilter === "current"
                    ? "bg-slate-700 text-white shadow-xs"
                    : "bg-white text-slate-700 hover:bg-slate-100 ring-1 ring-slate-200"
                }`}
              >
                <span className="w-2 h-2 rounded-full bg-slate-400 shrink-0" />
                Within terms (&lt;30d)
                <span className={`px-1.5 py-0.2 rounded-full text-[11px] font-mono ${auditFilter === "current" ? "bg-slate-800 text-white" : "bg-slate-100 text-slate-600"}`}>
                  {auditData?.current_customers?.length || 0}
                </span>
              </button>
            </div>

            {/* SECTION 1: FAILED EMAILS LIST */}
            {(auditFilter === "all" || auditFilter === "failed") && (
              <section className="space-y-3">
                <AuditHeading
                  dot="bg-rose-500"
                  title="Email delivery failed"
                  count={auditData?.failed_customers?.length || 0}
                  note="Bounced, SMTP exceptions, or rejected recipients"
                />

                {(auditData?.failed_customers || []).length === 0 ? (
                  <div className="p-4 rounded-xl bg-white border border-slate-200/90 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="flex items-start sm:items-center gap-3">
                      <div className="w-8 h-8 rounded-lg bg-emerald-50 border border-emerald-200/60 text-emerald-600 flex items-center justify-center shrink-0">
                        <CheckCircle2 className="w-4 h-4" />
                      </div>
                      <div>
                        <p className="text-xs font-semibold text-slate-900">0 Email Delivery Failures</p>
                        <p className="text-[12px] text-slate-500">
                          All statements dispatched in this billing cycle reached customer mailboxes without bounces or SMTP errors.
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={handleRetryFailed}
                      disabled={isRetrying}
                      className={`${buttonStyles.secondary} text-xs py-1.5 shrink-0 self-start sm:self-center`}
                    >
                      {isRetrying ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RotateCcw className="w-3.5 h-3.5" />}
                      Check & retry failed in queue
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-3">
                    {(auditData?.failed_customers || []).map((c) => {
                      const emails = parseEmailList(c.email);
                      const isRetryingThis = retryingId === c.outstanding_id;
                      return (
                        <article
                          key={c.outstanding_id}
                          className="bg-white rounded-xl border border-rose-300 shadow-sm p-4 flex flex-col ring-1 ring-rose-500/10"
                        >
                          <AuditCardHeader
                            name={c.customer_name}
                            meta={`#${c.outstanding_id} · partner ${c.partner_id}`}
                          />
                          <div className="mt-3 text-[16px] font-semibold tracking-tight text-slate-900 tabular">
                            <span className="text-[11px] font-medium text-slate-400 mr-1">AED</span>
                            {formatAmount(c.outstanding_balance)}
                            <span className="ml-1.5 text-[12px] font-normal text-rose-600 font-medium">delivery failed</span>
                          </div>

                          <div className="mt-3 flex-1 space-y-2.5">
                            {emails.length === 0 ? (
                              <p className="flex items-center gap-1.5 rounded-lg bg-rose-50/70 px-2.5 py-2 text-[12px] text-rose-700">
                                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                                No email address in Odoo
                              </p>
                            ) : (
                              <EmailList emails={emails} />
                            )}

                            {/* Failure reason card */}
                            <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200/80 text-[11.5px] text-rose-800 space-y-1">
                              <div className="flex items-center gap-1.5 font-semibold text-rose-900">
                                <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                                Failure Reason
                              </div>
                              <p className="text-[11px] leading-relaxed break-words font-mono text-rose-700">
                                {c.failure_reason || c.error_reason || c.reason || "SMTP transmission error or rejected by server"}
                              </p>
                            </div>
                          </div>

                          <div className="mt-4 pt-3 border-t border-slate-100 flex flex-col gap-2">
                            <button
                              type="button"
                              onClick={() => handleRetrySingle(c.outstanding_id)}
                              disabled={isRetryingThis || emails.length === 0}
                              className={`${buttonStyles.primary} w-full text-xs py-1.5 justify-center`}
                            >
                              {isRetryingThis ? (
                                <>
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" /> Retrying…
                                </>
                              ) : (
                                <>
                                  <RotateCcw className="w-3.5 h-3.5" /> Retry sending now
                                </>
                              )}
                            </button>
                            <div className="flex items-center justify-between">
                              <button
                                type="button"
                                onClick={() => setInvoicesCustomerId(c.outstanding_id)}
                                className={buttonStyles.ghost}
                              >
                                Invoices
                              </button>
                              <button
                                type="button"
                                onClick={() => handleSelectForSOA(c.outstanding_id)}
                                className={buttonStyles.ghost}
                              >
                                Select for dispatch
                              </button>
                            </div>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </section>
            )}

            {/* SECTION 2: UNSENT (>30d overdue) */}
            {(auditFilter === "all" || auditFilter === "unsent") && (auditData?.not_sent_customers || []).length > 0 && (
              <section className="space-y-3">
                <AuditHeading
                  dot="bg-amber-500"
                  title="Not sent yet (>30d overdue)"
                  count={auditData?.not_sent_customers?.length || 0}
                  note="Overdue invoices requiring statement dispatch"
                />
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-3">
                  {(auditData?.not_sent_customers || []).map((c) => {
                    const emails = parseEmailList(c.email);
                    const isRetryingThis = retryingId === c.outstanding_id;
                    return (
                      <article
                        key={c.outstanding_id}
                        className="bg-white rounded-xl ring-1 ring-slate-200/90 shadow-[0_1px_2px_rgb(15_23_42/0.04)] p-4 flex flex-col"
                      >
                        <AuditCardHeader name={c.customer_name} meta={`#${c.outstanding_id}`} />
                        <div className="mt-3 text-[16px] font-semibold tracking-tight text-slate-900 tabular">
                          <span className="text-[11px] font-medium text-slate-400 mr-1">AED</span>
                          {formatAmount(c.outstanding_balance)}
                          <span className="ml-1.5 text-[12px] font-normal text-slate-500">balance due</span>
                        </div>
                        <div className="mt-3 flex-1">
                          {emails.length === 0 ? (
                            <p className="flex items-center gap-1.5 rounded-lg bg-rose-50/70 px-2.5 py-2 text-[12px] text-rose-700">
                              <AlertCircle className="w-3.5 h-3.5 flex-shrink-0" />
                              No email in Odoo
                            </p>
                          ) : (
                            <EmailList emails={emails} />
                          )}
                        </div>
                        <div className="mt-4 pt-3 border-t border-slate-100 flex flex-col gap-2">
                          <button
                            type="button"
                            onClick={() => handleRetrySingle(c.outstanding_id)}
                            disabled={isRetryingThis || emails.length === 0}
                            className={buttonStyles.secondary + " w-full text-xs justify-center"}
                          >
                            {isRetryingThis ? (
                              <>
                                <Loader2 className="w-3.5 h-3.5 animate-spin" /> Dispatching…
                              </>
                            ) : (
                              <>
                                <Send className="w-3.5 h-3.5" /> Send statement now
                              </>
                            )}
                          </button>
                          <div className="flex items-center justify-between">
                            <button
                              type="button"
                              onClick={() => setInvoicesCustomerId(c.outstanding_id)}
                              className={buttonStyles.ghost}
                            >
                              Invoices
                            </button>
                            <button
                              type="button"
                              onClick={() => handleSelectForSOA(c.outstanding_id)}
                              className={buttonStyles.ghost}
                            >
                              Select for dispatch
                            </button>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
            )}

            {/* SECTION 3: WITHIN TERMS (<30d) */}
            {(auditFilter === "all" || auditFilter === "current") && (auditData?.current_customers || []).length > 0 && (
              <section className="space-y-3">
                <AuditHeading
                  dot="bg-slate-400"
                  title="Within credit terms (<30d)"
                  count={auditData?.current_customers?.length || 0}
                  note="Recent invoices within standard payment terms"
                />
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-3">
                  {(auditData?.current_customers || []).map((c) => {
                    const emails = parseEmailList(c.email);
                    return (
                      <article
                        key={c.outstanding_id}
                        className="bg-white rounded-xl ring-1 ring-slate-200/90 shadow-[0_1px_2px_rgb(15_23_42/0.04)] p-4 flex flex-col"
                      >
                        <AuditCardHeader
                          name={c.customer_name}
                          meta={`#${c.outstanding_id} · partner ${c.partner_id}`}
                        />
                        <div className="mt-3 text-[16px] font-semibold tracking-tight text-slate-900 tabular">
                          <span className="text-[11px] font-medium text-slate-400 mr-1">AED</span>
                          {formatAmount(c.outstanding_balance)}
                          <span className="ml-1.5 text-[12px] font-normal text-slate-500">within terms</span>
                        </div>
                        <div className="mt-3 flex-1">
                          <EmailList emails={emails} />
                        </div>
                        <div className="mt-3 -mx-1.5 -mb-1.5 pt-2 border-t border-slate-100 flex items-center justify-between">
                          <button type="button" onClick={() => setInvoicesCustomerId(c.outstanding_id)} className={buttonStyles.ghost}>
                            Invoices
                          </button>
                          <button type="button" onClick={() => handleSelectForSOA(c.outstanding_id)} className={buttonStyles.ghost}>
                            Select for dispatch
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
            )}

            {/* SECTION 4: DELIVERED */}
            {(auditFilter === "all" || auditFilter === "delivered") && (
              <section className="space-y-3">
                <AuditHeading
                  dot="bg-emerald-500"
                  title="Delivered"
                  count={auditData?.delivered_customers?.length || 0}
                  note="Verified in Odoo chatter"
                />
                {(auditData?.delivered_customers || []).length === 0 ? (
                  <div className="py-12 flex flex-col items-center text-center bg-white rounded-xl ring-1 ring-slate-200/80">
                    <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-400 flex items-center justify-center">
                      <LayoutGrid className="w-5 h-5" />
                    </div>
                    <p className="mt-3 text-[14px] font-medium text-slate-800">
                      {isLoading ? "Loading delivery records…" : "Nothing delivered in this cycle yet"}
                    </p>
                    {!isLoading && (
                      <p className="mt-1 text-[13px] text-slate-500">
                        Statements show up here once Odoo logs them in the customer&apos;s chatter.
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-3">
                    {(auditData?.delivered_customers || []).map((c) => {
                      const emails = parseEmailList(c.email);
                      return (
                        <article
                          key={c.outstanding_id}
                          className="bg-white rounded-xl ring-1 ring-slate-200/90 shadow-[0_1px_2px_rgb(15_23_42/0.04)] p-4 flex flex-col"
                        >
                          <AuditCardHeader
                            name={c.customer_name}
                            meta={`#${c.outstanding_id} · partner ${c.partner_id}`}
                            sent={c.last_message_date ? c.last_message_date.split(" ")[0] : "Verified"}
                          />
                          <div className="mt-3 text-[16px] font-semibold tracking-tight text-slate-900 tabular">
                            <span className="text-[11px] font-medium text-slate-400 mr-1">AED</span>
                            {formatAmount(c.outstanding_balance)}
                          </div>
                          <div className="mt-3 flex-1">
                            <EmailList emails={emails} />
                          </div>
                          <div className="mt-3 -mx-1.5 -mb-1.5 pt-2 border-t border-slate-100 flex items-center justify-between">
                            <button type="button" onClick={() => setInvoicesCustomerId(c.outstanding_id)} className={buttonStyles.ghost}>
                              Invoices
                            </button>
                            <button type="button" onClick={() => setPreviewCustomerId(c.outstanding_id)} className={buttonStyles.ghost}>
                              Preview email
                            </button>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </section>
            )}
          </div>
        )}

        {/* TAB 4: UNMAPPED PAYMENTS */}
        {activeTab === "unmapped_payments" && (
          <div className="animate-fade-up">
            <UnmappedPaymentsView onToast={addToast} />
          </div>
        )}

        {/* TAB 5: PRICE LISTS */}
        {activeTab === "pricelists" && (
          <div className="animate-fade-up">
            <PriceListsView onToast={addToast} />
          </div>
        )}

        {/* TAB 6: COMPANY PROFILE */}
        {activeTab === "company" && (
          <div className="animate-fade-up">
            <CompanyView onToast={addToast} />
          </div>
        )}

        {/* TAB 7: PRODUCT SUMMARY */}
        {activeTab === "summary" && (
          <div className="animate-fade-up">
            <SummaryView onToast={addToast} />
          </div>
        )}
      </main>

      {/* Floating dispatch bar */}
      {showDispatchBar && (
        <div className="fixed inset-x-0 bottom-4 z-40 px-4 pointer-events-none">
          <div
            role="region"
            aria-label="Dispatch selected statements"
            className="pointer-events-auto mx-auto max-w-3xl flex flex-col sm:flex-row sm:items-center gap-3 rounded-2xl bg-slate-900 text-white pl-5 pr-2.5 py-2.5 shadow-[0_20px_48px_-12px_rgb(15_23_42/0.55)] ring-1 ring-white/10 animate-pop-in"
          >
            <div className="flex-1 min-w-0">
              <div className="text-[14px] font-medium">
                {isSending && sendingProgress ? (
                  <>
                    Sending <span className="tabular">{sendingProgress.current}</span> of{" "}
                    <span className="tabular">{sendingProgress.total}</span>…
                  </>
                ) : (
                  <>
                    <span className="tabular">{selectedIds.size}</span> selected
                    <span className="text-white/50"> · </span>
                    <span className="tabular text-white/80">AED {formatAmount(selectedTotal)}</span>
                  </>
                )}
              </div>
              {isSending && sendingProgress ? (
                <div className="mt-1.5 h-1 rounded-full bg-white/10 overflow-hidden">
                  <div
                    className="h-full bg-teal-400 transition-[width] duration-300"
                    style={{ width: `${(sendingProgress.current / sendingProgress.total) * 100}%` }}
                  />
                </div>
              ) : (
                <div className="mt-0.5 flex items-center gap-1.5 text-[12.5px] text-white/60 truncate">
                  <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${TEMPLATE_SEVERITY[selectedTemplate]}`} />
                  <span className="truncate">
                    {selectedTemplateInfo.name}
                    {customNote.trim() ? " · with note" : ""}
                  </span>
                </div>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              {!isSending && (
                <button
                  type="button"
                  onClick={handleClearSelection}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-[13px] font-medium text-white/70 hover:text-white hover:bg-white/10 transition"
                >
                  <X className="w-3.5 h-3.5" />
                  Clear
                </button>
              )}
              <button
                type="button"
                onClick={handleSendSelected}
                disabled={selectedIds.size === 0 || isSending}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-teal-500 hover:bg-teal-400 active:translate-y-px disabled:opacity-60 disabled:cursor-not-allowed text-slate-950 text-[13px] font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-300"
              >
                {isSending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                {isSending ? "Sending" : "Send statements"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Send confirmation */}
      <Dialog
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        size="max-w-md"
        icon={<Mail className="w-[18px] h-[18px]" />}
        title={`Send ${selectedIds.size} statement${selectedIds.size === 1 ? "" : "s"}?`}
        description="Each company gets the email with the official statement PDF attached, and it is logged in Odoo."
        footer={
          <>
            <button type="button" onClick={() => setConfirmOpen(false)} className={buttonStyles.secondary}>
              Cancel
            </button>
            <button type="button" onClick={confirmAndSend} className={buttonStyles.primary} autoFocus>
              <Send className="w-3.5 h-3.5" />
              Send now
            </button>
          </>
        }
      >
        <dl className="px-6 py-4 text-[13px] space-y-2">
          <div className="flex justify-between gap-4">
            <dt className="text-slate-500">Template</dt>
            <dd className="flex items-center gap-1.5 font-medium text-slate-900 text-right">
              <span className={`w-2 h-2 rounded-full ${TEMPLATE_SEVERITY[selectedTemplate]}`} />
              {selectedTemplateInfo.name}
              <span className="font-mono text-[11.5px] text-slate-400">#{selectedTemplateInfo.template_id}</span>
            </dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-slate-500">Companies</dt>
            <dd className="font-medium text-slate-900 tabular">{selectedIds.size}</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-slate-500">Combined balance</dt>
            <dd className="font-medium text-slate-900 tabular">AED {formatAmount(selectedTotal)}</dd>
          </div>
          {customNote.trim() && (
            <div className="pt-2 border-t border-slate-100">
              <dt className="text-slate-500">Note</dt>
              <dd className="mt-0.5 text-slate-700">{customNote.trim()}</dd>
            </div>
          )}
        </dl>
      </Dialog>

      <InvoicesModal
        outstandingId={invoicesCustomerId}
        partnerId={allCustomers.find((c) => c.outstanding_id === invoicesCustomerId)?.partner_id}
        onClose={() => setInvoicesCustomerId(null)}
        onError={(msg) => addToast(msg, "error")}
        onOpenPricelist={() => {
          setInvoicesCustomerId(null);
          setActiveTab("pricelists");
        }}
      />

      <EmailPreviewModal
        customer={previewCustomer}
        template={selectedTemplate}
        customNote={customNote}
        onClose={() => setPreviewCustomerId(null)}
        onSend={async (outstandingId, toEmails, ccEmails) => {
          await sendCustomizedStatement({
            outstanding_id: outstandingId,
            reminder_level: selectedTemplate,
            custom_note: customNote.trim() || null,
            to_emails: toEmails,
            cc_emails: ccEmails,
            force_send: true,
          });
          addToast("Statement dispatched successfully to customer!", "success");
          setPreviewCustomerId(null);
          await loadData();
        }}
        onSaveToOdoo={async (outstandingId, toEmails, ccEmails) => {
          await updateCustomerEmails(outstandingId, toEmails, ccEmails);
          addToast("Recipient order and roles saved to Odoo!", "success");
          await loadData();
        }}
      />

      <SetupModal
        open={setupOpen}
        onClose={() => setSetupOpen(false)}
        initialTab={setupInitialTab}
        versionInfo={versionInfo}
        onVersionUpdated={(v) => setVersionInfo(v)}
        onSaved={async () => {
          setIsOdooConfigured(true);
          const cfg = await fetchSetupConfig().catch(() => null);
          if (cfg) {
            setInstances(cfg.instances || []);
            setActiveInstanceId(cfg.active_instance_id || null);
            setIsOdooConfigured(cfg.is_configured);
          }
          loadData();
        }}
        onToast={addToast}
      />

      <Toast toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}

function AuditHeading({ dot, title, count, note }: { dot: string; title: string; count: number; note?: string }) {
  return (
    <div className="flex items-center justify-between gap-3 px-1">
      <h3 className="flex items-center gap-2 text-[14px] font-semibold tracking-tight text-slate-900">
        <span className={`w-2 h-2 rounded-full ${dot}`} />
        {title}
        <span className="font-normal text-slate-400 tabular">{count}</span>
      </h3>
      {note && <span className="text-[12.5px] text-slate-500">{note}</span>}
    </div>
  );
}

function AuditCardHeader({ name, meta, sent }: { name: string; meta: string; sent?: string }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <h4 className="text-[14px] font-semibold leading-snug tracking-tight text-slate-900 line-clamp-2">{name}</h4>
        <p className="mt-0.5 text-[11.5px] text-slate-400 font-mono">{meta}</p>
      </div>
      {sent && (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-600/15 whitespace-nowrap tabular">
          <CheckCircle2 className="w-3 h-3" />
          {sent}
        </span>
      )}
    </div>
  );
}

function EmailList({ emails }: { emails: string[] }) {
  return (
    <div>
      <div className="flex items-center gap-1.5 mb-1 text-[12px] font-medium text-slate-600">
        <Mail className="w-3.5 h-3.5 text-slate-400" />
        Recipients <span className="text-slate-400 tabular">{emails.length}</span>
      </div>
      <ul className="scroll-quiet max-h-28 overflow-y-auto space-y-0.5 font-mono text-[11.5px] text-slate-700">
        {emails.map((em, idx) => (
          <li key={idx} className="break-all leading-relaxed">
            {em}
            <span className="text-teal-600">;</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
