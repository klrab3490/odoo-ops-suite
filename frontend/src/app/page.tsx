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
  FileText,
  AlertTriangle,
  MessageSquareQuote,
  Sparkles,
} from "lucide-react";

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

  // Load Audit Data
  const loadData = useCallback(async () => {
    setIsLoading(true);
    try {
      const data = await fetchAuditData();
      setAuditData(data);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      addToast(`Error loading Odoo balances: ${msg}`, "error");
    } finally {
      setIsLoading(false);
    }
  }, [addToast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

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

    return list.sort((a, b) => b.outstanding_balance - a.outstanding_balance);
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
      credit_exceeded: "Credit Period Exceeded (Template 28)",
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

      {/* Main Workspace */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        {/* KPI Summary Cards */}
        <StatsCards
          summary={auditData?.summary || null}
          customers={allCustomers}
          isLoading={isLoading}
        />

        {/* Tab Navigation & Mode Switcher */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 pb-2">
          <div className="flex items-center space-x-1 p-1 bg-slate-200/70 rounded-xl">
            <button
              onClick={() => setActiveTab("dispatcher")}
              className={`flex items-center space-x-2 px-4 py-2 rounded-lg text-xs font-bold transition ${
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
              className={`flex items-center space-x-2 px-4 py-2 rounded-lg text-xs font-bold transition ${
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
              className={`flex items-center space-x-2 px-4 py-2 rounded-lg text-xs font-bold transition ${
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

          <div className="text-xs text-slate-500 font-medium flex items-center space-x-2">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
            <span>Live XML-RPC Sync with Odoo 18.0</span>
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
                      } else if (tmpl.id === "credit_exceeded") {
                        style = "bg-amber-600 text-white border-amber-600 shadow-xs font-bold";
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
              onToggleCustomer={handleToggleCustomer}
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

            {/* Delivered List */}
            <div className="space-y-3">
              <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                Delivered Customers ({auditData?.delivered_customers.length || 0})
              </h4>
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="min-w-full divide-y divide-slate-200 text-xs">
                  <thead className="bg-slate-50 font-semibold text-slate-700">
                    <tr>
                      <th className="py-2.5 px-3 text-left">Company Name</th>
                      <th className="py-2.5 px-3 text-left">Email Address</th>
                      <th className="py-2.5 px-3 text-right">Balance Due</th>
                      <th className="py-2.5 px-3 text-center">Last Message</th>
                      <th className="py-2.5 px-3 text-center">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {(auditData?.delivered_customers || []).map((c) => (
                      <tr key={c.outstanding_id} className="hover:bg-slate-50/80 transition">
                        <td className="py-2 px-3 font-semibold text-slate-900">{c.customer_name}</td>
                        <td className="py-2 px-3 font-mono text-slate-600">{c.email}</td>
                        <td className="py-2 px-3 text-right font-mono font-bold text-slate-900">
                          AED {c.outstanding_balance.toLocaleString("en-US", { minimumFractionDigits: 2 })}
                        </td>
                        <td className="py-2 px-3 text-center text-slate-500 font-mono text-[11px]">
                          {c.last_message_date || "Logged"}
                        </td>
                        <td className="py-2 px-3 text-center">
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-100 text-emerald-800 border border-emerald-300">
                            Sent
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Unsent or Failed List */}
            {(auditData?.not_sent_customers || []).length > 0 && (
              <div className="space-y-3 pt-4">
                <h4 className="text-xs font-bold text-amber-800 uppercase tracking-wider">
                  Unsent Customers ({auditData?.not_sent_customers.length || 0})
                </h4>
                <div className="overflow-x-auto border border-amber-200 rounded-xl">
                  <table className="min-w-full divide-y divide-amber-200 text-xs">
                    <thead className="bg-amber-50 font-semibold text-amber-900">
                      <tr>
                        <th className="py-2.5 px-3 text-left">Company Name</th>
                        <th className="py-2.5 px-3 text-left">Email Address</th>
                        <th className="py-2.5 px-3 text-right">Balance Due</th>
                        <th className="py-2.5 px-3 text-center">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-amber-100 bg-white">
                      {(auditData?.not_sent_customers || []).map((c) => (
                        <tr key={c.outstanding_id} className="hover:bg-amber-50/40 transition">
                          <td className="py-2 px-3 font-semibold text-slate-900">{c.customer_name}</td>
                          <td className="py-2 px-3 font-mono text-slate-600">
                            {c.email || <span className="text-rose-600 italic">Missing in Odoo</span>}
                          </td>
                          <td className="py-2 px-3 text-right font-mono font-bold text-slate-900">
                            AED {c.outstanding_balance.toLocaleString("en-US", { minimumFractionDigits: 2 })}
                          </td>
                          <td className="py-2 px-3 text-center">
                            <button
                              onClick={() => handleSelectForSOA(c.outstanding_id)}
                              className="px-2.5 py-1 rounded-lg bg-teal-600 text-white font-medium text-[11px] hover:bg-teal-500 transition"
                            >
                              Dispatch Now
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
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
