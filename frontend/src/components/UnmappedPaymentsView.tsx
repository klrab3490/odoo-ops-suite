"use client";

import React, { useState, useEffect, useMemo, useCallback } from "react";
import {
  UnmappedPaymentsResponse,
  UnmappedPaymentItem,
  OpenInvoiceOption,
} from "@/types/payment";
import {
  fetchUnmappedPayments,
  reconcilePaymentToInvoices,
  deleteDraftEntry,
} from "@/lib/api";
import { formatAmount } from "@/lib/format";
import { buttonStyles, Dialog } from "./Dialog";
import {
  CreditCard,
  Calendar,
  Search,
  CheckCircle2,
  RefreshCw,
  FileText,
  ArrowRight,
  Loader2,
  Check,
  Sparkles,
  Trash2,
  AlertTriangle,
} from "lucide-react";

interface UnmappedPaymentsViewProps {
  onToast: (msg: string, type: "success" | "error" | "info") => void;
}

export function UnmappedPaymentsView({ onToast }: UnmappedPaymentsViewProps) {
  const [data, setData] = useState<UnmappedPaymentsResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [filterMode, setFilterMode] = useState<"all" | "has_invoices" | "no_invoices">("all");

  // Reconcile Modal State
  const [reconcileTarget, setReconcileTarget] = useState<UnmappedPaymentItem | null>(null);
  const [selectedInvoiceLines, setSelectedInvoiceLines] = useState<Set<number>>(new Set());
  const [isReconciling, setIsReconciling] = useState(false);

  // Delete Draft Entry State
  const [deleteTarget, setDeleteTarget] = useState<UnmappedPaymentItem | null>(null);
  const [isDeletingDraft, setIsDeletingDraft] = useState(false);

  // Initial load (isLoading starts true, so no synchronous setState here)
  useEffect(() => {
    let ignore = false;
    async function load() {
      try {
        const res = await fetchUnmappedPayments(false);
        if (!ignore) setData(res);
      } catch (err: unknown) {
        if (ignore) return;
        const msg = err instanceof Error ? err.message : String(err);
        onToast(`Failed to load unmapped payments: ${msg}`, "error");
      } finally {
        if (!ignore) setIsLoading(false);
      }
    }
    load();
    return () => {
      ignore = true;
    };
  }, [onToast]);

  // Refresh (bypasses the server-side cache)
  const loadData = useCallback(
    async (refresh: boolean = true) => {
      setIsRefreshing(true);
      try {
        const res = await fetchUnmappedPayments(refresh);
        setData(res);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        onToast(`Failed to load unmapped payments: ${msg}`, "error");
      } finally {
        setIsRefreshing(false);
      }
    },
    [onToast]
  );

  // Filtered payments
  const filteredPayments = useMemo(() => {
    if (!data?.payments) return [];
    return data.payments.filter((p) => {
      if (filterMode === "has_invoices" && !p.has_candidate_invoices) return false;
      if (filterMode === "no_invoices" && p.has_candidate_invoices) return false;

      if (searchTerm.trim()) {
        const term = searchTerm.toLowerCase().trim();
        const matchesPartner = p.partner_name.toLowerCase().includes(term);
        const matchesMove = p.move_name.toLowerCase().includes(term);
        const matchesRef = p.reference && p.reference.toLowerCase().includes(term);
        const matchesJournal = p.journal_name && p.journal_name.toLowerCase().includes(term);
        const matchesInvoices = p.candidate_invoices.some((inv) =>
          inv.name.toLowerCase().includes(term)
        );
        return matchesPartner || matchesMove || matchesRef || matchesJournal || matchesInvoices;
      }
      return true;
    });
  }, [data, filterMode, searchTerm]);

  // Open Reconcile Dialog
  const handleOpenReconcile = (payment: UnmappedPaymentItem) => {
    setReconcileTarget(payment);
    // Pre-select all matching candidate invoices or exact amount matches
    const exactMatch = payment.candidate_invoices.find(
      (inv) => Math.abs(inv.amount_residual - payment.unmapped_amount) < 0.01 && inv.debit_line_id
    );
    if (exactMatch && exactMatch.debit_line_id) {
      setSelectedInvoiceLines(new Set([exactMatch.debit_line_id]));
    } else if (payment.candidate_invoices.length === 1 && payment.candidate_invoices[0].debit_line_id) {
      setSelectedInvoiceLines(new Set([payment.candidate_invoices[0].debit_line_id]));
    } else {
      setSelectedInvoiceLines(
        new Set(payment.candidate_invoices.map((inv) => inv.debit_line_id).filter(Boolean) as number[])
      );
    }
  };

  // Toggle invoice selection in modal
  const handleToggleInvoice = (debitLineId: number) => {
    setSelectedInvoiceLines((prev) => {
      const next = new Set(prev);
      if (next.has(debitLineId)) next.delete(debitLineId);
      else next.add(debitLineId);
      return next;
    });
  };

  // Submit Reconciliation
  const handleConfirmReconcile = async () => {
    if (!reconcileTarget || selectedInvoiceLines.size === 0) return;
    setIsReconciling(true);
    try {
      const lineIds = Array.from(selectedInvoiceLines);
      const res = await reconcilePaymentToInvoices({
        payment_move_line_id: reconcileTarget.id,
        invoice_move_line_ids: lineIds,
      });

      onToast(res.message || "Payment mapped to invoices successfully!", "success");
      setReconcileTarget(null);
      setSelectedInvoiceLines(new Set());
      await loadData(true);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      onToast(`Failed to reconcile payment: ${msg}`, "error");
    } finally {
      setIsReconciling(false);
    }
  };

  // 1-Click Quick Reconcile when single candidate exists
  const handleQuickReconcile = async (payment: UnmappedPaymentItem, inv: OpenInvoiceOption) => {
    if (!inv.debit_line_id) return;
    setIsReconciling(true);
    try {
      await reconcilePaymentToInvoices({
        payment_move_line_id: payment.id,
        invoice_move_line_ids: [inv.debit_line_id],
      });
      onToast(
        `Successfully mapped payment ${payment.move_name} to invoice ${inv.name}!`,
        "success"
      );
      await loadData(true);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      onToast(`Failed to map payment: ${msg}`, "error");
    } finally {
      setIsReconciling(false);
    }
  };

  // Delete / Cancel Draft Entry Handler
  const handleDeleteDraftEntry = async () => {
    if (!deleteTarget) return;
    setIsDeletingDraft(true);
    try {
      const res = await deleteDraftEntry(deleteTarget.move_id);
      onToast(res.message || `Draft entry #${deleteTarget.move_id} removed successfully.`, "success");
      setDeleteTarget(null);
      await loadData(true);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      onToast(`Failed to remove draft entry: ${msg}`, "error");
    } finally {
      setIsDeletingDraft(false);
    }
  };

  const summary = data?.summary;

  return (
    <div className="space-y-6 animate-fade-up">
      {/* ─── Top Stats Summary ─── */}
      <section aria-label="Unmapped payments overview">
        <dl className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {/* Card 1: Unmapped Amount */}
          <div className="bg-white rounded-xl ring-1 ring-slate-200/90 shadow-[0_1px_2px_rgb(15_23_42/0.04)] p-4">
            <dt className="text-[12.5px] font-medium text-slate-500 flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-amber-500" />
              Unmapped balance
            </dt>
            <dd className="mt-1.5 flex items-baseline gap-1">
              <span className="text-[11.5px] font-medium text-slate-400">AED</span>
              <span className="text-[22px] font-semibold tracking-tight text-slate-900 tabular">
                {isLoading ? "—" : formatAmount(summary?.total_unmapped_amount || 0)}
              </span>
            </dd>
            <p className="mt-1 text-[11.5px] text-slate-500">
              {summary?.total_unmapped_count || 0} received payments awaiting mapping
            </p>
          </div>

          {/* Card 2: Ready to Map */}
          <div className="bg-white rounded-xl ring-1 ring-slate-200/90 shadow-[0_1px_2px_rgb(15_23_42/0.04)] p-4">
            <dt className="text-[12.5px] font-medium text-slate-500 flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-emerald-500" />
              Ready to map
            </dt>
            <dd className="mt-1.5 flex items-baseline gap-1">
              <span className="text-[22px] font-semibold tracking-tight text-emerald-700 tabular">
                {isLoading ? "—" : summary?.payments_with_open_invoices_count || 0}
              </span>
              <span className="text-[13px] font-medium text-slate-500 ml-1">payments</span>
            </dd>
            <p className="mt-1 text-[11.5px] text-slate-500">
              Customer has open unpaid invoices matching
            </p>
          </div>

          {/* Card 3: Total Payment Received */}
          <div className="bg-white rounded-xl ring-1 ring-slate-200/90 shadow-[0_1px_2px_rgb(15_23_42/0.04)] p-4">
            <dt className="text-[12.5px] font-medium text-slate-500 flex items-center gap-1.5">
              <CreditCard className="w-3.5 h-3.5 text-teal-600" />
              Total receipts
            </dt>
            <dd className="mt-1.5 flex items-baseline gap-1">
              <span className="text-[11.5px] font-medium text-slate-400">AED</span>
              <span className="text-[22px] font-semibold tracking-tight text-slate-900 tabular">
                {isLoading ? "—" : formatAmount(summary?.total_received_amount || 0)}
              </span>
            </dd>
            <p className="mt-1 text-[11.5px] text-slate-500">
              Across {summary?.customers_with_unmapped || 0} customer accounts
            </p>
          </div>

          {/* Card 4: Action Status */}
          <div className="bg-white rounded-xl ring-1 ring-slate-200/90 shadow-[0_1px_2px_rgb(15_23_42/0.04)] p-4">
            <dt className="text-[12.5px] font-medium text-slate-500 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-indigo-600" />
              1-Click settlement
            </dt>
            <dd className="mt-1.5 flex items-baseline gap-1">
              <span className="text-[22px] font-semibold tracking-tight text-indigo-700">
                Live Odoo Sync
              </span>
            </dd>
            <p className="mt-1 text-[11.5px] text-slate-500">
              Instantly matches payment move lines to invoice debts
            </p>
          </div>
        </dl>
      </section>

      {/* ─── Toolbar: Search & Filters ─── */}
      <section
        aria-label="Filter unmapped payments"
        className="bg-white rounded-xl ring-1 ring-slate-200/80 shadow-[0_1px_2px_rgb(15_23_42/0.04)] p-4"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          {/* Search */}
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search by customer, entry number, bank ref, or invoice…"
              className="w-full text-[13px] pl-9 pr-3 py-2 rounded-lg bg-slate-50 ring-1 ring-inset ring-slate-200 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/40 transition"
            />
          </div>

          {/* Filter Pills & Refresh */}
          <div className="flex items-center gap-2 flex-wrap">
            <div className="flex items-center p-0.5 rounded-lg bg-slate-100 border border-slate-200/80 text-[12px] font-medium">
              <button
                type="button"
                onClick={() => setFilterMode("all")}
                className={`px-2.5 py-1 rounded-md transition ${
                  filterMode === "all"
                    ? "bg-white text-slate-900 shadow-xs font-semibold"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                All ({data?.payments.length || 0})
              </button>
              <button
                type="button"
                onClick={() => setFilterMode("has_invoices")}
                className={`px-2.5 py-1 rounded-md transition ${
                  filterMode === "has_invoices"
                    ? "bg-white text-emerald-800 shadow-xs font-semibold"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Ready to map ({summary?.payments_with_open_invoices_count || 0})
              </button>
              <button
                type="button"
                onClick={() => setFilterMode("no_invoices")}
                className={`px-2.5 py-1 rounded-md transition ${
                  filterMode === "no_invoices"
                    ? "bg-white text-slate-800 shadow-xs font-semibold"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Advance credit (
                {(data?.payments.length || 0) - (summary?.payments_with_open_invoices_count || 0)})
              </button>
            </div>

            <button
              type="button"
              onClick={() => loadData(true)}
              disabled={isRefreshing || isLoading}
              className={buttonStyles.secondary}
              title="Refresh payments from Odoo"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? "animate-spin text-teal-600" : ""}`} />
              Refresh
            </button>
          </div>
        </div>
      </section>

      {/* ─── Payments Table / List ─── */}
      <section
        aria-label="Unmapped payments list"
        className="bg-white rounded-xl ring-1 ring-slate-200/80 shadow-[0_1px_2px_rgb(15_23_42/0.04)] overflow-hidden"
      >
        <div className="p-4 border-b border-slate-100 flex items-center justify-between">
          <div>
            <h2 className="text-[15px] font-semibold tracking-tight text-slate-900">
              Customer receipts pending invoice allocation
            </h2>
            <p className="text-[12.5px] text-slate-500">
              Payments recorded in bank journals where credit has not yet been reconciled to customer invoices.
            </p>
          </div>
          <span className="text-[12px] text-slate-500 font-medium">
            Showing {filteredPayments.length} of {data?.payments.length || 0}
          </span>
        </div>

        {isLoading ? (
          <div className="p-8 space-y-3" aria-busy="true">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="h-16 rounded-lg bg-slate-100 animate-pulse" />
            ))}
          </div>
        ) : filteredPayments.length === 0 ? (
          <div className="py-16 flex flex-col items-center justify-center text-center px-6">
            <div className="w-12 h-12 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <CheckCircle2 className="w-6 h-6" />
            </div>
            <p className="mt-3 text-[14px] font-semibold text-slate-800">
              {searchTerm ? "No payments match your filter" : "All customer payments are mapped!"}
            </p>
            <p className="mt-1 text-[13px] text-slate-500 max-w-md">
              {searchTerm
                ? "Try searching for a different company name, payment reference, or invoice number."
                : "There are currently no unallocated receipts in the system. All received payments are reconciled to customer invoices."}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[13px]">
              <thead className="bg-slate-50/80 border-b border-slate-200 text-[12px] font-semibold text-slate-600">
                <tr>
                  <th className="py-3 pl-5 pr-3">Payment details</th>
                  <th className="py-3 px-3">Customer</th>
                  <th className="py-3 px-3">Date</th>
                  <th className="py-3 px-3 text-right">Total received</th>
                  <th className="py-3 px-3 text-right">Unmapped amount</th>
                  <th className="py-3 px-3">Candidate open invoices</th>
                  <th className="py-3 pl-3 pr-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredPayments.map((payment) => {
                  const hasCandidates = payment.has_candidate_invoices;
                  const exactInvMatch = payment.candidate_invoices.find(
                    (inv) => Math.abs(inv.amount_residual - payment.unmapped_amount) < 0.01
                  );

                  return (
                    <tr
                      key={payment.id}
                      className={`hover:bg-slate-50/80 transition-colors ${
                        hasCandidates ? "bg-emerald-50/20" : ""
                      }`}
                    >
                      {/* Payment Details */}
                      <td className="py-3.5 pl-5 pr-3 min-w-[200px]">
                        <div className="flex items-start gap-2.5">
                          <div className="w-8 h-8 rounded-lg bg-teal-50 text-teal-700 flex items-center justify-center shrink-0 mt-0.5 border border-teal-200/50">
                            <CreditCard className="w-4 h-4" />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 font-medium text-slate-900 truncate">
                              <span className="truncate">{payment.move_name}</span>
                              {payment.state === "draft" && (
                                <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-100 text-amber-900 border border-amber-300 shrink-0">
                                  Draft Entry
                                </span>
                              )}
                            </div>
                            <div className="text-[11.5px] text-slate-500 flex items-center gap-1.5 mt-0.5">
                              {payment.journal_name && <span>{payment.journal_name}</span>}
                              {payment.reference && (
                                <>
                                  <span>·</span>
                                  <span className="font-mono text-slate-600">Ref: {payment.reference}</span>
                                </>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* Customer */}
                      <td className="py-3.5 px-3 min-w-[180px]">
                        <div className="font-medium text-slate-900 truncate">
                          {payment.partner_name}
                        </div>
                        <div className="text-[11.5px] text-slate-500 truncate flex items-center gap-1 mt-0.5">
                          {payment.partner_city ? (
                            <span>{payment.partner_city}</span>
                          ) : payment.partner_email ? (
                            <span>{payment.partner_email}</span>
                          ) : (
                            <span className="text-slate-400">Partner #{payment.partner_id || "—"}</span>
                          )}
                        </div>
                      </td>

                      {/* Date */}
                      <td className="py-3.5 px-3 text-slate-600 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <Calendar className="w-3.5 h-3.5 text-slate-400" />
                          <span>{payment.date || "—"}</span>
                        </div>
                      </td>

                      {/* Total Received */}
                      <td className="py-3.5 px-3 text-right tabular text-slate-700 whitespace-nowrap">
                        <span className="text-[11px] text-slate-400 mr-1">AED</span>
                        {formatAmount(payment.total_amount)}
                        {payment.allocated_amount > 0 && (
                          <div className="text-[10.5px] text-slate-400 mt-0.5">
                            ({formatAmount(payment.allocated_amount)} mapped)
                          </div>
                        )}
                      </td>

                      {/* Unmapped Amount */}
                      <td className="py-3.5 px-3 text-right tabular whitespace-nowrap">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[12px] font-semibold bg-amber-100 text-amber-900 border border-amber-300">
                          <span className="text-[10px] text-amber-700">AED</span>
                          {formatAmount(payment.unmapped_amount)}
                        </span>
                      </td>

                      {/* Candidate Invoices */}
                      <td className="py-3.5 px-3 min-w-[240px]">
                        {hasCandidates ? (
                          <div className="space-y-1">
                            {payment.candidate_invoices.slice(0, 2).map((inv) => {
                              const isExact =
                                Math.abs(inv.amount_residual - payment.unmapped_amount) < 0.01;
                              return (
                                <div
                                  key={inv.id}
                                  className="flex items-center justify-between gap-2 p-1.5 rounded-md bg-white border border-slate-200/90 text-[11.5px]"
                                >
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <FileText className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                    <span className="font-medium text-slate-800 truncate">
                                      Inv {inv.name}
                                    </span>
                                    {isExact && (
                                      <span className="px-1 py-px rounded text-[10px] font-semibold bg-emerald-100 text-emerald-800 border border-emerald-300">
                                        Exact match
                                      </span>
                                    )}
                                  </div>
                                  <span className="tabular text-slate-600 shrink-0">
                                    AED {formatAmount(inv.amount_residual)}
                                  </span>
                                </div>
                              );
                            })}
                            {payment.candidate_invoices.length > 2 && (
                              <div className="text-[11px] text-slate-500 pl-1">
                                + {payment.candidate_invoices.length - 2} more open invoice(s)
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[11.5px] text-slate-500 italic bg-slate-100 px-2 py-0.5 rounded">
                            No open invoices (Advance credit)
                          </span>
                        )}
                      </td>

                      {/* Action buttons */}
                      <td className="py-3.5 pl-3 pr-5 text-right whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1.5">
                          {hasCandidates && (
                            <>
                              {exactInvMatch ? (
                                <button
                                  type="button"
                                  disabled={isReconciling}
                                  onClick={() => handleQuickReconcile(payment, exactInvMatch)}
                                  className={buttonStyles.primary + " text-[12px] py-1 px-2.5"}
                                  title={`Instantly map to exact invoice ${exactInvMatch.name}`}
                                >
                                  {isReconciling ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  ) : (
                                    <Check className="w-3.5 h-3.5" />
                                  )}
                                  Map to {exactInvMatch.name}
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => handleOpenReconcile(payment)}
                                  className={buttonStyles.primary + " text-[12px] py-1 px-2.5"}
                                >
                                  Map to invoice
                                  <ArrowRight className="w-3.5 h-3.5" />
                                </button>
                              )}

                              {payment.candidate_invoices.length > 1 && !exactInvMatch && (
                                <button
                                  type="button"
                                  onClick={() => handleOpenReconcile(payment)}
                                  className={buttonStyles.secondary + " text-[12px] py-1 px-2"}
                                  title="View all candidate invoices"
                                >
                                  Options
                                </button>
                              )}
                            </>
                          )}

                          {payment.state === "draft" && (
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(payment)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[12px] font-medium text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 transition"
                              title="Delete or cancel this unposted draft entry"
                            >
                              <Trash2 className="w-3 h-3 text-rose-600" />
                              Delete Draft
                            </button>
                          )}

                          {!hasCandidates && payment.state !== "draft" && (
                            <span className="text-[11.5px] text-slate-400">On account</span>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* ─── MODAL: Map Payment to Invoices ─── */}
      <Dialog
        open={Boolean(reconcileTarget)}
        onClose={() => !isReconciling && setReconcileTarget(null)}
        icon={<CheckCircle2 className="w-[18px] h-[18px] text-teal-700" />}
        title={`Map payment to invoice for ${reconcileTarget?.partner_name}`}
        description="Select the open customer invoices to allocate this received payment against in Odoo."
        size="max-w-xl"
        footer={
          <>
            <button
              type="button"
              disabled={isReconciling}
              onClick={() => setReconcileTarget(null)}
              className={buttonStyles.secondary}
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={isReconciling || selectedInvoiceLines.size === 0}
              onClick={handleConfirmReconcile}
              className={buttonStyles.primary}
            >
              {isReconciling ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Check className="w-4 h-4" />
              )}
              {isReconciling ? "Mapping in Odoo…" : `Confirm allocation (${selectedInvoiceLines.size})`}
            </button>
          </>
        }
      >
        {reconcileTarget && (
          <div className="px-6 py-5 space-y-4 min-h-0 overflow-y-auto scroll-quiet">
            {/* Payment Summary Box */}
            <div className="p-3.5 rounded-lg bg-teal-50/70 border border-teal-200/60 flex items-start justify-between gap-3">
              <div>
                <div className="text-[11.5px] text-teal-800 font-medium">Payment Received</div>
                <div className="font-semibold text-slate-900 text-[14.5px] mt-0.5">
                  {reconcileTarget.move_name}
                </div>
                <div className="text-[12px] text-slate-600 mt-0.5">
                  {reconcileTarget.journal_name} · {reconcileTarget.date}
                </div>
              </div>
              <div className="text-right">
                <div className="text-[11.5px] text-teal-800 font-medium">Unmapped Amount</div>
                <div className="text-[17px] font-bold text-teal-900 tabular mt-0.5">
                  AED {formatAmount(reconcileTarget.unmapped_amount)}
                </div>
              </div>
            </div>

            {/* Invoices Selection List */}
            <div className="space-y-2">
              <div className="text-[12.5px] font-medium text-slate-700 flex items-center justify-between">
                <span>Select invoice(s) to pay:</span>
                <span className="text-[11.5px] text-slate-500">
                  {selectedInvoiceLines.size} selected
                </span>
              </div>

              <div className="max-h-72 overflow-y-auto border border-slate-200 rounded-lg divide-y divide-slate-100">
                {reconcileTarget.candidate_invoices.map((inv) => {
                  const lineId = inv.debit_line_id;
                  if (!lineId) return null;
                  const isChecked = selectedInvoiceLines.has(lineId);
                  const isExact =
                    Math.abs(inv.amount_residual - reconcileTarget.unmapped_amount) < 0.01;

                  return (
                    <button
                      key={inv.id}
                      type="button"
                      onClick={() => handleToggleInvoice(lineId)}
                      className={`w-full text-left p-3 flex items-start justify-between gap-3 transition ${
                        isChecked ? "bg-teal-50/60 border-l-4 border-l-teal-600" : "hover:bg-slate-50"
                      }`}
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => {}}
                          aria-label={`Select invoice ${inv.name}`}
                          className="mt-1 h-4 w-4 rounded border-slate-300 text-teal-600 focus:ring-teal-600/30"
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-[13.5px] font-medium text-slate-900">
                              Invoice {inv.name}
                            </span>
                            {isExact && (
                              <span className="px-1.5 py-px rounded text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-300">
                                Exact Match
                              </span>
                            )}
                          </div>
                          <div className="text-[11.5px] text-slate-500 flex items-center gap-2 mt-0.5">
                            <span>Date: {inv.invoice_date || "—"}</span>
                            <span>·</span>
                            <span>Total: AED {formatAmount(inv.amount_total)}</span>
                          </div>
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <div className="text-[13.5px] font-semibold text-slate-900 tabular">
                          AED {formatAmount(inv.amount_residual)}
                        </div>
                        <div className="text-[10.5px] text-slate-400">Due residual</div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </Dialog>

      {/* ─── MODAL: Delete / Cancel Draft Entry Confirmation ─── */}
      <Dialog
        open={Boolean(deleteTarget)}
        onClose={() => !isDeletingDraft && setDeleteTarget(null)}
        icon={<AlertTriangle className="w-[18px] h-[18px] text-rose-600" />}
        title="Delete this unmapped draft entry?"
        description="This action will remove or cancel the draft journal entry in Odoo."
        size="max-w-md"
        footer={
          <>
            <button
              type="button"
              disabled={isDeletingDraft}
              onClick={() => setDeleteTarget(null)}
              className={buttonStyles.secondary}
            >
              Keep entry
            </button>
            <button
              type="button"
              disabled={isDeletingDraft}
              onClick={handleDeleteDraftEntry}
              className={buttonStyles.danger}
            >
              {isDeletingDraft ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Trash2 className="w-4 h-4" />
              )}
              {isDeletingDraft ? "Removing…" : "Delete draft entry"}
            </button>
          </>
        }
      >
        {deleteTarget && (
          <div className="px-6 py-5 space-y-3 text-[13.5px] leading-relaxed text-slate-600">
            <p>
              Are you sure you want to remove the unmapped draft entry{" "}
              <strong className="font-semibold text-slate-900">{deleteTarget.move_name}</strong>{" "}
              <span className="font-mono text-[12px] text-slate-400">#{deleteTarget.move_id}</span>?
            </p>
            <div className="rounded-lg bg-rose-50/70 ring-1 ring-inset ring-rose-600/10 px-3.5 py-3 text-rose-900 space-y-1 text-[12.5px]">
              <div>
                <strong>Customer:</strong> {deleteTarget.partner_name}
              </div>
              <div>
                <strong>Unmapped Amount:</strong> AED {formatAmount(deleteTarget.unmapped_amount)}
              </div>
              {deleteTarget.reference && (
                <div>
                  <strong>Reference:</strong> {deleteTarget.reference}
                </div>
              )}
            </div>
            <p className="text-[12px] text-slate-500">
              The entry will be permanently deleted from Odoo, or cancelled if required by audit trail rules. It will no longer appear in unmapped payments.
            </p>
          </div>
        )}
      </Dialog>
    </div>
  );
}
