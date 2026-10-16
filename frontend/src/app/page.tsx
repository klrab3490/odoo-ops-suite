"use client";

import React, { useState, useEffect, useCallback, useMemo } from "react";
import { Navbar } from "@/components/Navbar";
import { StatsCards } from "@/components/StatsCards";
import { CustomerTable } from "@/components/CustomerTable";
import { MonthlyBreakdownPanel } from "@/components/MonthlyBreakdownPanel";
import { InvoicesModal } from "@/components/InvoicesModal";
import { EmailPreviewModal } from "@/components/EmailPreviewModal";
import { Toast, ToastMessage, ToastType } from "@/components/Toast";
import { AuditResponse, CustomerAuditItem, ReminderLevel } from "@/types/odoo";
import { REMINDER_TEMPLATES } from "@/lib/templates";
import {
  fetchAuditData,
  flushOutgoingMailQueue,
  retryFailedEmails,
  sendCustomizedStatement,
} from "@/lib/api";
import {
  Send,
  CalendarRange,
  MailCheck,
  ShieldCheck,
  MessageSquareQuote,
  Sparkles,
  Mail,
  CheckCircle2,
  AlertCircle,
} from "lucide-react";
import { parseEmailList } from "@/lib/email-utils";

export default function DashboardPage() {
  // Main Data States
  const [auditData, setAuditData] = useState<AuditResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  // Active Main Tab
  const [activeTab, setActiveTab] = useState<"dispatcher" | "monthly" | "audit">("dispatcher");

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

  // Toast Notifications
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const addToast = useCallback((message: string, type: ToastType = "info") => {
    const id = Math.random().toString(36).substring(2, 9);
    setToasts((prev) => [...prev, { id, type, message }]);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // Statement Cycle / Audit Period ('this_month' | 'today' | 'all')
  const [period, setPeriod] = useState<string>("this_month");

  // Load Audit Data
  const loadData = useCallback(async () => {
    setIsLoading(true);
    try {
      const data = await fetchAuditData(0.01, undefined, period);
      setAuditData(data);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      addToast(`Error loading Odoo balances: ${msg}`, "error");
    } finally {
      setIsLoading(false);
    }
  }, [period, addToast]);

  useEffect(() => {
    let ignore = false;
    async function syncData() {
      try {
        const data = await fetchAuditData(0.01, undefined, period);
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
  }, [period, addToast]);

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

    return list.sort((a, b) => {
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
  const handleSendSelected = async () => {
    const count = selectedIds.size;
    if (count === 0) return;

    const templateNames: Record<ReminderLevel, string> = {
      standard: "Standard Statement (Template 25)",
      pending_payment: "Pending Payment Reminder (Template 31)",
      credit_exceeded: "Credit Period Exceeded (Template 28)",
      urgent_payment: "Urgent Payment Reminder (Template 30)",
      urgent_supply_hold: "Urgent Supply Hold Warning (Template 29)",
    };

    const confirmMsg = `Are you sure you want to send "${templateNames[selectedTemplate]}" to ${count} selected account(s)?\n\nEmails will be dispatched with the official Statement PDF and logged in Odoo.`;
    if (!window.confirm(confirmMsg)) return;

    setIsSending(true);
    setSendingProgress({ current: 0, total: count });

    let successCount = 0;
    let failCount = 0;
    const ids = Array.from(selectedIds);

    for (let i = 0; i < ids.length; i++) {
      const id = ids[i];
      setSendingProgress({ current: i + 1, total: count });
      try {
        await sendCustomizedStatement({
          outstanding_id: id,
          reminder_level: selectedTemplate,
          custom_note: customNote.trim() || null,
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
      addToast(`Successfully dispatched ${successCount} Statements!`, "success");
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

  const previewCustomer = useMemo(() => {
    if (!previewCustomerId) return null;
    return allCustomers.find((c) => c.outstanding_id === previewCustomerId) || null;
  }, [previewCustomerId, allCustomers]);

  return (
    <div className="bg-slate-50 text-slate-800 min-h-screen">
      {/* Top Navbar */}
      <Navbar
        onRefresh={loadData}
        onFlushQueue={handleFlushQueue}
        onRetryFailed={handleRetryFailed}
        isLoading={isLoading}
        isFlushing={isFlushing}
        isRetrying={isRetrying}
        failedCount={auditData?.summary.failed_bounced_count || auditData?.summary.failed_count || 0}
      />

      {/* Main Workspace (Full Width) */}
      <main className="w-full px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        {/* KPI Summary Cards */}
        <StatsCards
          summary={auditData?.summary || null}
          customers={allCustomers}
          isLoading={isLoading}
        />

        {/* Tab Navigation & Mode Switcher */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-slate-200 pb-2">
          <div className="flex items-center space-x-1 p-1 bg-slate-200/70 rounded-xl overflow-x-auto">
            <button
              onClick={() => setActiveTab("dispatcher")}
              className={`flex items-center space-x-2 px-4 py-2 rounded-lg text-xs font-bold transition whitespace-nowrap ${
                activeTab === "dispatcher"
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Send className="w-3.5 h-3.5 text-teal-600" />
              <span>SOA Dispatch Studio</span>
              <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-slate-100 text-slate-700 font-mono">
                {allCustomers.length}
              </span>
            </button>

            <button
              onClick={() => setActiveTab("monthly")}
              className={`flex items-center space-x-2 px-4 py-2 rounded-lg text-xs font-bold transition whitespace-nowrap ${
                activeTab === "monthly"
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <CalendarRange className="w-3.5 h-3.5 text-indigo-600" />
              <span>Monthly Dues Breakdown</span>
            </button>

            <button
              onClick={() => setActiveTab("audit")}
              className={`flex items-center space-x-2 px-4 py-2 rounded-lg text-xs font-bold transition whitespace-nowrap ${
                activeTab === "audit"
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
              <span>Delivery Audit &amp; Queue</span>
              {auditData?.all_emails_sent ? (
                <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
              ) : (
                <span className="w-2 h-2 rounded-full bg-amber-500"></span>
              )}
            </button>
          </div>

          {/* Statement Cycle Selector & Live Indicator */}
          <div className="flex items-center flex-wrap gap-3">
            <div className="flex items-center space-x-2">
              <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                Statement Cycle:
              </span>
              <div className="flex items-center bg-slate-200/80 p-0.5 rounded-xl border border-slate-300/80 text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => setPeriod("this_month")}
                  className={`px-3 py-1.5 rounded-lg transition ${
                    period === "this_month"
                      ? "bg-white text-teal-800 shadow-2xs font-bold"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  This Month
                </button>
                <button
                  type="button"
                  onClick={() => setPeriod("today")}
                  className={`px-2.5 py-1.5 rounded-lg transition ${
                    period === "today"
                      ? "bg-white text-teal-800 shadow-2xs font-bold"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  Today
                </button>
                <button
                  type="button"
                  onClick={() => setPeriod("all")}
                  className={`px-2.5 py-1.5 rounded-lg transition ${
                    period === "all"
                      ? "bg-white text-teal-800 shadow-2xs font-bold"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  All-Time History
                </button>
              </div>
            </div>

            <div className="text-xs text-slate-500 font-medium hidden sm:flex items-center space-x-1.5 pl-2 border-l border-slate-200">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
              <span>Live Odoo 18.0</span>
            </div>
          </div>
        </div>

        {/* TAB 1: SOA DISPATCH STUDIO */}
        {activeTab === "dispatcher" && (
          <div className="space-y-4">
            {/* Escalation Strategy Bar (Integrated into Dispatch Studio) */}
            <div className="bg-white p-4 rounded-2xl border border-slate-200/90 shadow-xs space-y-3">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div className="flex items-center space-x-2">
                  <div className="w-7 h-7 bg-teal-50 rounded-lg flex items-center justify-center text-teal-600 border border-teal-100">
                    <MailCheck className="w-4 h-4" />
                  </div>
                  <div>
                    <span className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                      Statement Template Strategy
                    </span>
                    <span className="text-xs text-slate-500 ml-2">
                      Tone applied to selected customer emails
                    </span>
                  </div>
                </div>

                {/* Template Chips */}
                <div className="flex items-center flex-wrap gap-2 text-xs">
                  {Object.values(REMINDER_TEMPLATES).map((tmpl) => {
                    const isSelected = selectedTemplate === tmpl.id;
                    let style = "bg-slate-100 text-slate-700 hover:bg-slate-200 border-slate-200";
                    if (isSelected) {
                      if (tmpl.id === "urgent_supply_hold") {
                        style = "bg-rose-600 text-white border-rose-600 shadow-xs font-bold";
                      } else if (tmpl.id === "urgent_payment") {
                        style = "bg-orange-600 text-white border-orange-600 shadow-xs font-bold";
                      } else if (tmpl.id === "credit_exceeded") {
                        style = "bg-amber-600 text-white border-amber-600 shadow-xs font-bold";
                      } else if (tmpl.id === "pending_payment") {
                        style = "bg-sky-600 text-white border-sky-600 shadow-xs font-bold";
                      } else {
                        style = "bg-teal-600 text-white border-teal-600 shadow-xs font-bold";
                      }
                    }

                    return (
                      <button
                        key={tmpl.id}
                        onClick={() => setSelectedTemplate(tmpl.id)}
                        className={`px-3 py-1.5 rounded-xl border transition flex items-center space-x-1.5 ${style}`}
                      >
                        <span>{tmpl.name}</span>
                        <span
                          className={`text-[10px] px-1.5 py-0.2 rounded-md ${
                            isSelected ? "bg-white/20 text-white" : "bg-white text-slate-600"
                          }`}
                        >
                          ID {tmpl.template_id}
                        </span>
                      </button>
                    );
                  })}

                  <button
                    onClick={() => setShowNoteInput((prev) => !prev)}
                    className={`px-3 py-1.5 rounded-xl border transition flex items-center space-x-1.5 text-xs font-semibold ${
                      customNote.trim()
                        ? "bg-sky-50 text-sky-700 border-sky-300"
                        : "bg-slate-50 text-slate-600 hover:bg-slate-100 border-slate-200"
                    }`}
                  >
                    <MessageSquareQuote className="w-3.5 h-3.5" />
                    <span>{customNote.trim() ? "Edit Custom Note" : "+ Add Special Note"}</span>
                  </button>
                </div>
              </div>

              {/* Collapsible Custom Note Input */}
              {showNoteInput && (
                <div className="pt-2 border-t border-slate-100 animate-in fade-in duration-150">
                  <div className="flex items-center space-x-2">
                    <input
                      type="text"
                      value={customNote}
                      onChange={(e) => setCustomNote(e.target.value)}
                      placeholder="e.g. Please arrange payment before Thursday to avoid holds on upcoming gas deliveries."
                      className="flex-1 text-xs px-3.5 py-2 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-600 bg-slate-50 transition"
                    />
                    {customNote.trim() && (
                      <button
                        onClick={() => setCustomNote("")}
                        className="text-xs text-slate-400 hover:text-slate-600 px-2 py-1"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Customer Table */}
            <CustomerTable
              customers={allCustomers}
              isLoading={isLoading}
              selectedIds={selectedIds}
              periodLabel={auditData?.period_label}
              onToggleCustomer={handleToggleCustomer}
              onSetSelection={handleSetSelection}
              onSelectAllFiltered={handleSelectAllFiltered}
              onClearSelection={handleClearSelection}
              onSendSelected={handleSendSelected}
              isSending={isSending}
              sendingProgress={sendingProgress}
              onViewInvoices={(id) => setInvoicesCustomerId(id)}
              onViewMonthly={(id) => {
                setMonthlyCustomerId(id);
                setActiveTab("monthly");
              }}
              onPreviewEmail={(id) => setPreviewCustomerId(id)}
            />
          </div>
        )}

        {/* TAB 2: MONTH-BY-MONTH BREAKDOWN */}
        {activeTab === "monthly" && (
          <MonthlyBreakdownPanel
            customers={allCustomers}
            selectedCustomerId={monthlyCustomerId}
            onSelectCustomer={setMonthlyCustomerId}
            onSelectForSOA={handleSelectForSOA}
            onError={(msg) => addToast(msg, "error")}
          />
        )}

        {/* TAB 3: DELIVERY AUDIT & OUTGOING QUEUE */}
        {activeTab === "audit" && (
          <div className="bg-white p-6 rounded-2xl border border-slate-200/90 shadow-xs space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
              <div className="flex items-center space-x-2">
                <div className="w-8 h-8 bg-emerald-50 rounded-lg flex items-center justify-center text-emerald-600 border border-emerald-100">
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wide">
                    Odoo Statement Delivery Audit Report
                  </h3>
                  <p className="text-xs text-slate-500">
                    Verification of chatter messages and mail queue for Obaid Gases statements
                  </p>
                </div>
              </div>

              <div className="flex items-center space-x-2">
                <button
                  onClick={handleFlushQueue}
                  disabled={isFlushing}
                  className="px-3.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-medium text-xs transition"
                >
                  Flush Outgoing Queue
                </button>
                <button
                  onClick={handleRetryFailed}
                  disabled={isRetrying}
                  className="px-3.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-medium text-xs transition"
                >
                  Retry Failed
                </button>
              </div>
            </div>

            {/* Verdict Box */}
            <div
              className={`p-4 rounded-xl border flex items-center justify-between ${
                auditData?.all_emails_sent
                  ? "bg-emerald-50/50 border-emerald-200 text-emerald-900"
                  : "bg-amber-50/50 border-amber-200 text-amber-900"
              }`}
            >
              <div className="flex items-center space-x-3">
                <div
                  className={`w-9 h-9 rounded-full flex items-center justify-center ${
                    auditData?.all_emails_sent ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700"
                  }`}
                >
                  <Sparkles className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wider">
                    {auditData?.all_emails_sent ? "100% Statements Sent" : "Pending Actions Required"}
                  </h4>
                  <p className="text-xs mt-0.5">{auditData?.status_verdict || "Auditing records..."}</p>
                </div>
              </div>
            </div>

            {/* Delivered Cards Grid */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                  Delivered Customers ({auditData?.delivered_customers.length || 0})
                </h4>
                <span className="text-[11px] text-emerald-700 font-semibold bg-emerald-50 px-2.5 py-0.5 rounded-full border border-emerald-200">
                  Verified in Odoo chatter
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                {(auditData?.delivered_customers || []).map((c) => {
                  const emails = parseEmailList(c.email);
                  return (
                    <div
                      key={c.outstanding_id}
                      className="bg-white rounded-2xl border border-slate-200 p-4.5 shadow-2xs hover:shadow-md transition flex flex-col justify-between"
                    >
                      <div>
                        {/* Card Header */}
                        <div className="flex items-start justify-between gap-2 mb-2.5">
                          <div>
                            <h5 className="font-bold text-slate-900 text-sm leading-snug">
                              {c.customer_name}
                            </h5>
                            <span className="text-[10px] text-slate-400 font-mono">
                              Account #{c.outstanding_id} &bull; Partner #{c.partner_id}
                            </span>
                          </div>
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 flex-shrink-0 flex items-center space-x-1">
                            <CheckCircle2 className="w-3 h-3" />
                            <span>Delivered</span>
                          </span>
                        </div>

                        {/* Balance & Last Message */}
                        <div className="flex items-center justify-between p-2.5 bg-slate-50 rounded-xl border border-slate-100 text-xs mb-3">
                          <div>
                            <span className="text-[10px] font-semibold text-slate-500 uppercase">
                              Balance
                            </span>
                            <div className="font-bold font-mono text-slate-900">
                              AED {c.outstanding_balance.toLocaleString("en-US", { minimumFractionDigits: 2 })}
                            </div>
                          </div>
                          <div className="text-right">
                            <span className="text-[10px] font-semibold text-slate-500 uppercase">
                              Last Sent
                            </span>
                            <div className="font-mono text-slate-600 text-[11px]">
                              {c.last_message_date ? c.last_message_date.split(" ")[0] : "Verified"}
                            </div>
                          </div>
                        </div>

                        {/* Emails Listed 1 After the Other with ; */}
                        <div className="space-y-1">
                          <span className="text-[11px] font-semibold text-slate-600 flex items-center space-x-1">
                            <Mail className="w-3 h-3 text-slate-400" />
                            <span>Recipients ({emails.length}):</span>
                          </span>
                          <div className="p-2.5 bg-slate-50/80 rounded-xl border border-slate-200/80 font-mono text-xs text-slate-800 space-y-1 max-h-32 overflow-y-auto">
                            {emails.map((em, idx) => (
                              <div key={idx} className="break-all font-medium text-slate-800">
                                {em}<span className="text-teal-600 font-bold ml-0.5">;</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>

                      {/* Card Actions */}
                      <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
                        <button
                          onClick={() => setInvoicesCustomerId(c.outstanding_id)}
                          className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium text-[11px] transition"
                        >
                          Invoices
                        </button>
                        <button
                          onClick={() => setPreviewCustomerId(c.outstanding_id)}
                          className="px-3 py-1 rounded-lg bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 font-semibold text-[11px] transition"
                        >
                          Preview SOA
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Unsent Cards Grid */}
            {(auditData?.not_sent_customers || []).length > 0 && (
              <div className="space-y-3 pt-4 border-t border-slate-200">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold text-amber-800 uppercase tracking-wider">
                    Unsent Customers ({auditData?.not_sent_customers.length || 0})
                  </h4>
                  <span className="text-[11px] text-amber-800 font-semibold bg-amber-50 px-2.5 py-0.5 rounded-full border border-amber-200">
                    Action Required
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                  {(auditData?.not_sent_customers || []).map((c) => {
                    const emails = parseEmailList(c.email);
                    return (
                      <div
                        key={c.outstanding_id}
                        className="bg-amber-50/20 rounded-2xl border border-amber-200 p-4.5 shadow-2xs flex flex-col justify-between"
                      >
                        <div>
                          <div className="flex items-start justify-between gap-2 mb-2">
                            <div>
                              <h5 className="font-bold text-slate-900 text-sm">{c.customer_name}</h5>
                              <span className="text-[10px] text-slate-400 font-mono">
                                Account #{c.outstanding_id}
                              </span>
                            </div>
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-100 text-amber-800 border border-amber-300">
                              Unsent
                            </span>
                          </div>

                          <div className="p-2.5 bg-white rounded-xl border border-amber-100 text-xs mb-3">
                            <span className="text-[10px] font-semibold text-slate-500 uppercase">
                              Balance Due
                            </span>
                            <div className="font-bold font-mono text-slate-900">
                              AED {c.outstanding_balance.toLocaleString("en-US", { minimumFractionDigits: 2 })}
                            </div>
                          </div>

                          <div className="space-y-1">
                            <span className="text-[11px] font-semibold text-slate-600">
                              Email Recipients:
                            </span>
                            {emails.length === 0 ? (
                              <div className="p-2 rounded-xl bg-rose-50 text-rose-700 text-xs flex items-center space-x-1.5 border border-rose-200">
                                <AlertCircle className="w-3.5 h-3.5 flex-shrink-0" />
                                <span>Missing in Odoo</span>
                              </div>
                            ) : (
                              <div className="p-2.5 bg-white rounded-xl border border-amber-200 font-mono text-xs space-y-1 max-h-32 overflow-y-auto">
                                {emails.map((em, idx) => (
                                  <div key={idx} className="break-all font-medium text-slate-800">
                                    {em}<span className="text-teal-600 font-bold ml-0.5">;</span>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="mt-4 pt-3 border-t border-amber-100 flex items-center justify-between">
                          <button
                            onClick={() => handleSelectForSOA(c.outstanding_id)}
                            className="w-full py-1.5 rounded-xl bg-teal-600 hover:bg-teal-500 text-white font-semibold text-xs shadow-2xs transition flex items-center justify-center space-x-1.5"
                          >
                            <Send className="w-3.5 h-3.5" />
                            <span>Select &amp; Dispatch Now</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}
      </main>

      {/* Invoices Breakdown Modal */}
      <InvoicesModal
        outstandingId={invoicesCustomerId}
        onClose={() => setInvoicesCustomerId(null)}
        onError={(msg) => addToast(msg, "error")}
      />

      {/* Email Preview Modal */}
      <EmailPreviewModal
        customer={previewCustomer}
        template={selectedTemplate}
        customNote={customNote}
        onClose={() => setPreviewCustomerId(null)}
      />

      {/* Toast Notification Container */}
      <Toast toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
