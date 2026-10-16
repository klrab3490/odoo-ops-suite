"use client";

import React, { useState, useMemo } from "react";
import {
  ListChecks,
  Search,
  Send,
  Loader2,
  AlertCircle,
  LayoutGrid,
  Table as TableIcon,
  Check,
  CheckCircle2,
} from "lucide-react";
import { CustomerAuditItem } from "@/types/odoo";
import { CustomerCard } from "./CustomerCard";
import { parseEmailList } from "@/lib/email-utils";

interface CustomerTableProps {
  customers: CustomerAuditItem[];
  isLoading: boolean;
  selectedIds: Set<number>;
  periodLabel?: string;
  onToggleCustomer: (id: number) => void;
  onSetSelection?: (ids: number[]) => void;
  onSelectAllFiltered: (filteredIds: number[]) => void;
  onClearSelection: () => void;
  onSendSelected: () => void;
  isSending: boolean;
  sendingProgress: { current: number; total: number } | null;
  onViewInvoices: (id: number) => void;
  onViewMonthly: (id: number) => void;
  onPreviewEmail: (id: number) => void;
}

export function CustomerTable({
  customers,
  isLoading,
  selectedIds,
  periodLabel,
  onToggleCustomer,
  onSetSelection,
  onSelectAllFiltered,
  onClearSelection,
  onSendSelected,
  isSending,
  sendingProgress,
  onViewInvoices,
  onViewMonthly,
  onPreviewEmail,
}: CustomerTableProps) {
  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [viewMode, setViewMode] = useState<"cards" | "table">("cards");

  // Dynamic status counts
  const unsentCount = useMemo(
    () => customers.filter((c) => c.status === "unsent" && Boolean(c.email)).length,
    [customers]
  );
  const currentCount = useMemo(
    () => customers.filter((c) => c.status === "current").length,
    [customers]
  );
  const overdueCount = useMemo(
    () => customers.filter((c) => (c.overdue_amount || 0) > 0).length,
    [customers]
  );
  const deliveredCount = useMemo(
    () => customers.filter((c) => c.is_delivered).length,
    [customers]
  );

  // Filtering & Sorting (Unsent customers prioritized at the very top)
  const filteredCustomers = useMemo(() => {
    return customers
      .filter((c) => {
        const term = searchTerm.toLowerCase();
        const matchesSearch =
          c.customer_name.toLowerCase().includes(term) ||
          (c.email && c.email.toLowerCase().includes(term)) ||
          c.outstanding_id.toString().includes(term);

        let matchesStatus = true;
        if (statusFilter === "overdue") {
          matchesStatus = (c.overdue_amount || 0) > 0;
        } else if (statusFilter === "unsent") {
          matchesStatus = c.status === "unsent" && Boolean(c.email);
        } else if (statusFilter === "current") {
          matchesStatus = c.status === "current";
        } else if (statusFilter === "delivered") {
          matchesStatus = c.is_delivered;
        } else if (statusFilter === "no-email") {
          matchesStatus = !c.email;
        } else if (statusFilter === "failed") {
          matchesStatus = c.status === "failed";
        }

        return matchesSearch && matchesStatus;
      })
      .sort((a, b) => {
        // Always place unsent (> 30 days) customers at the top
        const aUnsent = a.status === "unsent" && Boolean(a.email) ? 1 : 0;
        const bUnsent = b.status === "unsent" && Boolean(b.email) ? 1 : 0;
        if (aUnsent !== bUnsent) return bUnsent - aUnsent;
        return (b.outstanding_balance || 0) - (a.outstanding_balance || 0);
      });
  }, [customers, searchTerm, statusFilter]);

  // Separate unsent vs remaining for dedicated pinned display
  const { unsentCustomers, otherCustomers } = useMemo(() => {
    const unsent: CustomerAuditItem[] = [];
    const others: CustomerAuditItem[] = [];

    filteredCustomers.forEach((c) => {
      if (c.status === "unsent" && Boolean(c.email)) {
        unsent.push(c);
      } else {
        others.push(c);
      }
    });

    return { unsentCustomers: unsent, otherCustomers: others };
  }, [filteredCustomers]);

  const allFilteredSelected = useMemo(() => {
    const selectable = filteredCustomers.filter((c) => c.email);
    if (selectable.length === 0) return false;
    return selectable.every((c) => selectedIds.has(c.outstanding_id));
  }, [filteredCustomers, selectedIds]);

  const handleMasterCheckbox = () => {
    if (allFilteredSelected) {
      onClearSelection();
    } else {
      const ids = filteredCustomers.filter((c) => Boolean(c.email)).map((c) => c.outstanding_id);
      if (onSetSelection) {
        onSetSelection(ids);
      } else {
        onSelectAllFiltered(ids);
      }
    }
  };

  const handleSelectOverdueOnly = () => {
    const ids = customers
      .filter((c) => (c.overdue_amount || 0) > 0 && Boolean(c.email))
      .map((c) => c.outstanding_id);
    if (onSetSelection) {
      onSetSelection(ids);
    } else {
      onSelectAllFiltered(ids);
    }
  };

  const handleSelectUnsentOnly = () => {
    const ids = customers
      .filter((c) => c.status === "unsent" && Boolean(c.email))
      .map((c) => c.outstanding_id);
    if (onSetSelection) {
      onSetSelection(ids);
    } else {
      onSelectAllFiltered(ids);
    }
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden space-y-4 p-5">
      {/* Top Filter & View Controls */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center space-x-2">
          <ListChecks className="w-5 h-5 text-teal-600" />
          <h2 className="text-sm font-bold text-slate-900 uppercase tracking-wide">
            Companies on Credit ({filteredCustomers.length})
          </h2>
          <span className="ml-1 text-xs text-slate-500 font-medium">
            &bull; {selectedIds.size} selected
          </span>
        </div>

        <div className="flex items-center flex-wrap gap-2">
          {/* Search box */}
          <div className="relative">
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search company, email, ID..."
              className="text-xs pl-8 pr-3 py-1.5 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-600 w-48 sm:w-60 transition"
            />
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-slate-400" />
          </div>

          {/* Quick Filter Pills */}
          <div className="flex items-center flex-wrap gap-1 bg-slate-100 p-0.5 rounded-xl border border-slate-200 text-xs">
            <button
              type="button"
              onClick={() => setStatusFilter("all")}
              className={`px-2.5 py-1 rounded-lg font-medium transition ${
                statusFilter === "all"
                  ? "bg-white text-slate-900 shadow-2xs font-bold"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              All ({customers.length})
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter("unsent")}
              className={`px-2.5 py-1 rounded-lg font-medium transition flex items-center space-x-1.5 ${
                statusFilter === "unsent"
                  ? "bg-amber-600 text-white font-bold shadow-2xs"
                  : unsentCount > 0
                  ? "bg-amber-100 text-amber-900 hover:bg-amber-200 font-bold"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              {unsentCount > 0 && <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" />}
              <span>Unsent &gt; 30d ({unsentCount})</span>
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter("current")}
              className={`px-2.5 py-1 rounded-lg font-medium transition ${
                statusFilter === "current"
                  ? "bg-blue-600 text-white font-bold shadow-2xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Within 30d ({currentCount})
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter("overdue")}
              className={`px-2.5 py-1 rounded-lg font-medium transition ${
                statusFilter === "overdue"
                  ? "bg-rose-600 text-white font-bold shadow-2xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Overdue ({overdueCount})
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter("delivered")}
              className={`px-2.5 py-1 rounded-lg font-medium transition ${
                statusFilter === "delivered"
                  ? "bg-emerald-600 text-white font-bold shadow-2xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Delivered ({deliveredCount})
            </button>
          </div>

          {/* More Status Filter Options */}
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="text-xs px-2.5 py-1.5 rounded-xl border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-600 font-medium transition shadow-2xs"
          >
            <option value="all">More Filters...</option>
            <option value="all">Show All Accounts</option>
            <option value="unsent">Unsent &gt; 30 Days Only ({unsentCount})</option>
            <option value="current">Within 30-Day Terms ({currentCount})</option>
            <option value="overdue">Overdue Only ({overdueCount})</option>
            <option value="delivered">Delivered Only ({deliveredCount})</option>
            <option value="no-email">Missing Email Only</option>
            <option value="failed">Failed / Exception</option>
          </select>

          {/* View Mode Toggle (Cards vs Table) */}
          <div className="flex items-center space-x-1 p-0.5 bg-slate-100 rounded-xl border border-slate-200 text-xs">
            <button
              type="button"
              onClick={() => setViewMode("cards")}
              className={`p-1.5 rounded-lg flex items-center space-x-1 transition ${
                viewMode === "cards"
                  ? "bg-white text-teal-700 shadow-2xs font-semibold"
                  : "text-slate-600 hover:text-slate-900"
              }`}
              title="Cards View (Emails listed 1 after the other)"
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span className="text-[11px]">Cards</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode("table")}
              className={`p-1.5 rounded-lg flex items-center space-x-1 transition ${
                viewMode === "table"
                  ? "bg-white text-teal-700 shadow-2xs font-semibold"
                  : "text-slate-600 hover:text-slate-900"
              }`}
              title="Table View"
            >
              <TableIcon className="w-3.5 h-3.5" />
              <span className="text-[11px]">Table</span>
            </button>
          </div>
        </div>
      </div>

      {/* Quick Selection & Big Dispatch Button */}
      <div className="flex flex-wrap items-center justify-between bg-slate-50 p-3 rounded-xl border border-slate-200 gap-2">
        <div className="flex items-center flex-wrap gap-1.5 text-xs">
          <button
            type="button"
            onClick={() => {
              const ids = filteredCustomers.filter((c) => Boolean(c.email)).map((c) => c.outstanding_id);
              if (onSetSelection) {
                onSetSelection(ids);
              } else {
                onSelectAllFiltered(ids);
              }
            }}
            className="px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 font-medium text-slate-700 transition"
          >
            Select All Filtered
          </button>
          <button
            type="button"
            onClick={handleSelectOverdueOnly}
            className="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-300 font-medium text-rose-800 transition"
          >
            Select Overdue Only
          </button>
          <button
            type="button"
            onClick={handleSelectUnsentOnly}
            className="px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-300 font-medium text-amber-800 transition"
          >
            Select Unsent Only
          </button>
          <button
            type="button"
            onClick={onClearSelection}
            className="px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 font-medium text-slate-600 transition"
          >
            Clear Selection
          </button>
        </div>

        {/* Dispatch Action Button */}
        <button
          type="button"
          onClick={onSendSelected}
          disabled={selectedIds.size === 0 || isSending}
          className="px-5 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-500 disabled:opacity-40 disabled:cursor-not-allowed text-white font-bold text-xs uppercase tracking-wider shadow-sm transition flex items-center space-x-2"
        >
          {isSending ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>
                Sending {sendingProgress ? `${sendingProgress.current}/${sendingProgress.total}` : "Statements"}...
              </span>
            </>
          ) : (
            <>
              <Send className="w-4 h-4" />
              <span>Send SOA to Selected ({selectedIds.size})</span>
            </>
          )}
        </button>
      </div>

      {/* Loading Indicator */}
      {isLoading && (
        <div className="py-16 text-center text-slate-400">
          <div className="flex items-center justify-center space-x-2">
            <Loader2 className="w-6 h-6 animate-spin text-teal-600" />
            <span className="font-medium text-sm">Loading accounts and balances from Odoo...</span>
          </div>
        </div>
      )}

      {/* Empty State */}
      {!isLoading && filteredCustomers.length === 0 && (
        <div className="py-12 text-center text-slate-400 bg-slate-50/50 rounded-2xl border border-dashed border-slate-200">
          No companies matched your current search or filter.
        </div>
      )}

      {/* 1. CARDS VIEW (DEFAULT - Emails listed 1 after the other with ;) */}
      {!isLoading && viewMode === "cards" && filteredCustomers.length > 0 && (
        <div className="space-y-6">
          {/* ─── PINNED TOP SECTION: UNSENT CUSTOMERS ─── */}
          {statusFilter === "all" && unsentCustomers.length > 0 && (
            <div className="bg-amber-50/70 border-2 border-amber-300 rounded-2xl p-4.5 space-y-3.5 shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center space-x-2.5">
                  <span className="relative flex h-3 w-3">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75"></span>
                    <span className="relative inline-flex rounded-full h-3 w-3 bg-amber-500"></span>
                  </span>
                  <div>
                    <h3 className="text-sm font-bold text-amber-950 uppercase tracking-wide flex items-center space-x-2">
                      <span>Unsent (&gt; 30 Days Old) ({unsentCustomers.length})</span>
                      <span className="text-[10px] font-bold uppercase tracking-wider text-amber-800 bg-amber-200/90 px-2 py-0.5 rounded-full border border-amber-300">
                        Needs Dispatch
                      </span>
                    </h3>
                    <p className="text-[11px] text-amber-700 mt-0.5">
                      Accounts with invoices older than 30 days that have not received an SOA for {periodLabel || "this month"}.
                    </p>
                  </div>
                </div>

                <div className="flex items-center space-x-2">
                  <button
                    type="button"
                    onClick={handleSelectUnsentOnly}
                    className="px-3.5 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-bold text-xs shadow-xs transition flex items-center space-x-1.5"
                  >
                    <Check className="w-3.5 h-3.5 stroke-[3]" />
                    <span>Select All Unsent ({unsentCustomers.length})</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                {unsentCustomers.map((c) => (
                  <CustomerCard
                    key={c.outstanding_id}
                    customer={c}
                    isSelected={selectedIds.has(c.outstanding_id)}
                    onToggle={onToggleCustomer}
                    onViewInvoices={onViewInvoices}
                    onViewMonthly={onViewMonthly}
                    onPreviewEmail={onPreviewEmail}
                  />
                ))}
              </div>
            </div>
          )}

          {/* ─── REMAINING / ALL CARDS ─── */}
          {statusFilter === "all" && unsentCustomers.length > 0 && otherCustomers.length > 0 ? (
            <div className="space-y-3 pt-1">
              <div className="flex items-center space-x-2 text-slate-700">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                <h3 className="text-xs font-bold uppercase tracking-wider">
                  Delivered &amp; Other Accounts ({otherCustomers.length})
                </h3>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                {otherCustomers.map((c) => (
                  <CustomerCard
                    key={c.outstanding_id}
                    customer={c}
                    isSelected={selectedIds.has(c.outstanding_id)}
                    onToggle={onToggleCustomer}
                    onViewInvoices={onViewInvoices}
                    onViewMonthly={onViewMonthly}
                    onPreviewEmail={onPreviewEmail}
                  />
                ))}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
              {filteredCustomers.map((c) => (
                <CustomerCard
                  key={c.outstanding_id}
                  customer={c}
                  isSelected={selectedIds.has(c.outstanding_id)}
                  onToggle={onToggleCustomer}
                  onViewInvoices={onViewInvoices}
                  onViewMonthly={onViewMonthly}
                  onPreviewEmail={onPreviewEmail}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {/* 2. TABLE VIEW (Alternate View) */}
      {!isLoading && viewMode === "table" && filteredCustomers.length > 0 && (
        <div className="space-y-3">
          {statusFilter === "all" && unsentCustomers.length > 0 && (
            <div className="bg-amber-50 border border-amber-200 px-4 py-2.5 rounded-xl flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900">
              <div className="flex items-center space-x-2">
                <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
                <span className="font-bold">Unsent (&gt; 30 Days Old) ({unsentCustomers.length}) at top:</span>
                <span className="text-amber-700">Accounts with open invoices &gt; 30 days old awaiting statement dispatch.</span>
              </div>
              <button
                type="button"
                onClick={handleSelectUnsentOnly}
                className="font-bold text-amber-800 hover:text-amber-950 underline transition"
              >
                Select All Unsent ({unsentCustomers.length})
              </button>
            </div>
          )}

          <div className="overflow-x-auto border border-slate-200 rounded-xl shadow-2xs">
            <table className="min-w-full divide-y divide-slate-200 text-xs">
            <thead className="bg-slate-100 font-semibold text-slate-700">
              <tr>
                <th scope="col" className="py-3 px-3 text-center w-10">
                  <input
                    type="checkbox"
                    checked={allFilteredSelected}
                    onChange={handleMasterCheckbox}
                    className="rounded border-slate-300 text-teal-600 focus:ring-teal-500 h-4 w-4"
                  />
                </th>
                <th scope="col" className="py-3 px-3 text-left">Company on Credit</th>
                <th scope="col" className="py-3 px-3 text-right">To Pay Us (Total)</th>
                <th scope="col" className="py-3 px-3 text-right">Overdue Past Credit</th>
                <th scope="col" className="py-3 px-3 text-left">Email Recipients (1 after the other)</th>
                <th scope="col" className="py-3 px-3 text-center">Status</th>
                <th scope="col" className="py-3 px-3 text-center">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {filteredCustomers.map((c) => {
                const isSelected = selectedIds.has(c.outstanding_id);
                const isOverdue = (c.overdue_amount || 0) > 0;
                const emails = parseEmailList(c.email);

                return (
                  <tr
                    key={c.outstanding_id}
                    className={`hover:bg-slate-50/80 transition ${
                      isSelected ? "bg-teal-50/20" : ""
                    }`}
                  >
                    <td className="py-3 px-3 text-center">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        disabled={emails.length === 0}
                        onChange={() => onToggleCustomer(c.outstanding_id)}
                        className="rounded border-slate-300 text-teal-600 focus:ring-teal-500 h-4 w-4 disabled:opacity-40"
                      />
                    </td>
                    <td className="py-3 px-3">
                      <div className="font-bold text-slate-900">{c.customer_name}</div>
                      <div className="text-[10px] text-slate-400 font-mono">
                        Account #{c.outstanding_id} &bull; Partner #{c.partner_id}
                      </div>
                    </td>
                    <td className="py-3 px-3 text-right font-mono font-bold text-slate-900">
                      AED {c.outstanding_balance.toLocaleString("en-US", { minimumFractionDigits: 2 })}
                    </td>
                    <td className="py-3 px-3 text-right font-mono">
                      {isOverdue ? (
                        <span className="font-bold text-rose-600">
                          AED {c.overdue_amount.toLocaleString("en-US", { minimumFractionDigits: 2 })}
                        </span>
                      ) : (
                        <span className="text-emerald-600 font-medium">Within terms</span>
                      )}
                    </td>
                    <td className="py-3 px-3 font-mono text-slate-700">
                      {emails.length === 0 ? (
                        <span className="text-rose-500 italic text-[11px] flex items-center space-x-1">
                          <AlertCircle className="w-3 h-3 flex-shrink-0" />
                          <span>Missing in Odoo</span>
                        </span>
                      ) : (
                        <div className="space-y-0.5 max-w-sm">
                          {emails.map((em, idx) => (
                            <div key={idx} className="text-[11px] truncate">
                              {em}<span className="text-teal-600 font-bold">;</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3 text-center">
                      {c.is_delivered ? (
                        <div className="flex flex-col items-center">
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-100 text-emerald-800 border border-emerald-300">
                            Delivered
                          </span>
                          {c.last_email_date && (
                            <span className="text-[10px] text-emerald-700 font-mono mt-0.5">
                              {c.last_email_date.split(" ")[0]}
                            </span>
                          )}
                        </div>
                      ) : emails.length === 0 ? (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-100 text-rose-800 border border-rose-300">
                          No Email
                        </span>
                      ) : c.status === "current" ? (
                        <div className="flex flex-col items-center">
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-blue-100 text-blue-800 border border-blue-300">
                            Within 30d
                          </span>
                          {typeof c.oldest_invoice_age_days === "number" && c.oldest_invoice_age_days > 0 ? (
                            <span className="text-[9px] text-blue-700 font-mono mt-0.5">
                              Age: {c.oldest_invoice_age_days}d
                            </span>
                          ) : null}
                        </div>
                      ) : (
                        <div className="flex flex-col items-center">
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-100 text-amber-800 border border-amber-300">
                            Unsent (&gt;30d)
                          </span>
                          {typeof c.oldest_invoice_age_days === "number" && c.oldest_invoice_age_days > 0 && (
                            <span className="text-[9px] text-amber-800 font-mono font-bold mt-0.5">
                              Age: {c.oldest_invoice_age_days}d
                            </span>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3 text-center">
                      <div className="flex items-center justify-center space-x-1">
                        <button
                          type="button"
                          onClick={() => onViewInvoices(c.outstanding_id)}
                          className="px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-medium"
                        >
                          Invoices
                        </button>
                        <button
                          type="button"
                          onClick={() => onPreviewEmail(c.outstanding_id)}
                          className="px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-medium"
                        >
                          Preview
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    )}
  </div>
  );
}
