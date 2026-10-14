"use client";

import React, { useState, useMemo } from "react";
import {
  ListChecks,
  Search,
  Send,
  Loader2,
  Calendar,
  Eye,
  FileText,
  AlertCircle,
} from "lucide-react";
import { CustomerAuditItem } from "@/types/odoo";

interface CustomerTableProps {
  customers: CustomerAuditItem[];
  isLoading: boolean;
  selectedIds: Set<number>;
  onToggleCustomer: (id: number) => void;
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
  onToggleCustomer,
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

  // Filtering
  const filteredCustomers = useMemo(() => {
    return customers.filter((c) => {
      const term = searchTerm.toLowerCase();
      const matchesSearch =
        c.customer_name.toLowerCase().includes(term) ||
        (c.email && c.email.toLowerCase().includes(term)) ||
        c.outstanding_id.toString().includes(term);

      let matchesStatus = true;
      if (statusFilter === "overdue") {
        matchesStatus = (c.overdue_amount || 0) > 0;
      } else if (statusFilter === "unsent") {
        matchesStatus = !c.is_delivered && Boolean(c.email);
      } else if (statusFilter === "delivered") {
        matchesStatus = c.is_delivered;
      } else if (statusFilter === "no-email") {
        matchesStatus = !c.email;
      } else if (statusFilter === "failed") {
        matchesStatus = c.status === "failed";
      }

      return matchesSearch && matchesStatus;
    });
  }, [customers, searchTerm, statusFilter]);

  const allFilteredSelected = useMemo(() => {
    const selectable = filteredCustomers.filter((c) => c.email);
    if (selectable.length === 0) return false;
    return selectable.every((c) => selectedIds.has(c.outstanding_id));
  }, [filteredCustomers, selectedIds]);

  const handleMasterCheckbox = () => {
    if (allFilteredSelected) {
      onClearSelection();
    } else {
      const ids = filteredCustomers.filter((c) => c.email).map((c) => c.outstanding_id);
      onSelectAllFiltered(ids);
    }
  };

  const handleSelectOverdueOnly = () => {
    const ids = customers.filter((c) => (c.overdue_amount || 0) > 0 && c.email).map((c) => c.outstanding_id);
    onSelectAllFiltered(ids);
  };

  const handleSelectUnsentOnly = () => {
    const ids = customers.filter((c) => !c.is_delivered && c.email).map((c) => c.outstanding_id);
    onSelectAllFiltered(ids);
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden space-y-4 p-5">
      {/* Table Top Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center space-x-2">
          <ListChecks className="w-5 h-5 text-teal-600" />
          <h2 className="text-sm font-bold text-slate-900 uppercase tracking-wide">
            3. Companies on Credit &amp; Statement Dispatcher
          </h2>
          <span className="ml-1 text-xs text-slate-500 font-medium">
            ({selectedIds.size} selected)
          </span>
        </div>

        <div className="flex items-center space-x-2">
          {/* Search box */}
          <div className="relative">
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search company, email, ID..."
              className="text-xs pl-8 pr-3 py-1.5 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-600 w-48 sm:w-64 transition"
            />
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-slate-400" />
          </div>

          {/* Status Filter */}
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="text-xs px-3 py-1.5 rounded-xl border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-600 font-medium transition shadow-xs"
          >
            <option value="all">All Accounts ({customers.length})</option>
            <option value="overdue">Overdue Only</option>
            <option value="unsent">Unsent Only</option>
            <option value="delivered">Delivered Only</option>
            <option value="no-email">Missing Email Only</option>
            <option value="failed">Failed / Exception</option>
          </select>
        </div>
      </div>

      {/* Quick Selection & Big Dispatch Button */}
      <div className="flex flex-wrap items-center justify-between bg-slate-50 p-3 rounded-xl border border-slate-200 gap-2">
        <div className="flex items-center flex-wrap gap-1.5 text-xs">
          <button
            onClick={() =>
              onSelectAllFiltered(filteredCustomers.filter((c) => c.email).map((c) => c.outstanding_id))
            }
            className="px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 font-medium text-slate-700 transition"
          >
            Select All Filtered
          </button>
          <button
            onClick={handleSelectOverdueOnly}
            className="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-300 font-medium text-rose-800 transition"
          >
            Select Overdue Only
          </button>
          <button
            onClick={handleSelectUnsentOnly}
            className="px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-300 font-medium text-amber-800 transition"
          >
            Select Unsent Only
          </button>
          <button
            onClick={onClearSelection}
            className="px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 font-medium text-slate-600 transition"
          >
            Clear Selection
          </button>
        </div>

        {/* Dispatch Button */}
        <button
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

      {/* Table Container */}
      <div className="overflow-x-auto border border-slate-200 rounded-xl shadow-xs">
        <table className="min-w-full divide-y divide-slate-200 text-xs">
          <thead className="bg-slate-100/80 font-semibold text-slate-700">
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
              <th scope="col" className="py-3 px-3 text-center">Unpaid Invoices</th>
              <th scope="col" className="py-3 px-3 text-left">Email Address</th>
              <th scope="col" className="py-3 px-3 text-center">Delivery Status</th>
              <th scope="col" className="py-3 px-3 text-center">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 bg-white">
            {isLoading && (
              <tr>
                <td colSpan={8} className="py-12 text-center text-slate-400">
                  <div className="flex items-center justify-center space-x-2">
                    <Loader2 className="w-5 h-5 animate-spin text-teal-600" />
                    <span className="font-medium">Loading live accounts &amp; balances from Odoo...</span>
                  </div>
                </td>
              </tr>
            )}

            {!isLoading && filteredCustomers.length === 0 && (
              <tr>
                <td colSpan={8} className="py-10 text-center text-slate-400">
                  No companies matched your current search or filter.
                </td>
              </tr>
            )}

            {!isLoading &&
              filteredCustomers.map((c) => {
                const isSelected = selectedIds.has(c.outstanding_id);
                const isOverdue = (c.overdue_amount || 0) > 0;

                // Delivery Status Pill
                let statusBadge = (
                  <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-100 text-amber-800 border border-amber-300">
                    Unsent
                  </span>
                );

                if (c.is_delivered) {
                  statusBadge = (
                    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-100 text-emerald-800 border border-emerald-300">
                      Delivered
                    </span>
                  );
                } else if (!c.email) {
                  statusBadge = (
                    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-100 text-rose-800 border border-rose-300">
                      No Email
                    </span>
                  );
                } else if (c.status === "failed") {
                  statusBadge = (
                    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-200 text-rose-900 border border-rose-400">
                      Failed
                    </span>
                  );
                }

                return (
                  <tr
                    key={c.outstanding_id}
                    className={`hover:bg-slate-50/80 transition ${
                      isSelected ? "bg-teal-50/20" : ""
                    }`}
                  >
                    {/* Checkbox */}
                    <td className="py-3 px-3 text-center">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        disabled={!c.email}
                        onChange={() => onToggleCustomer(c.outstanding_id)}
                        className="rounded border-slate-300 text-teal-600 focus:ring-teal-500 h-4 w-4 disabled:opacity-40"
                      />
                    </td>

                    {/* Company Name */}
                    <td className="py-3 px-3">
                      <div className="font-bold text-slate-900">{c.customer_name}</div>
                      <div className="text-[10px] text-slate-400 font-mono">
                        Account ID: #{c.outstanding_id} &bull; Partner #{c.partner_id}
                      </div>
                    </td>

                    {/* Total Outstanding */}
                    <td className="py-3 px-3 text-right font-mono font-bold text-slate-900 text-sm">
                      AED{" "}
                      {c.outstanding_balance.toLocaleString("en-US", {
                        minimumFractionDigits: 2,
                      })}
                    </td>

                    {/* Overdue Past Credit */}
                    <td className="py-3 px-3 text-right font-mono text-sm">
                      {isOverdue ? (
                        <div className="inline-flex flex-col items-end">
                          <span className="font-bold text-rose-600">
                            AED{" "}
                            {c.overdue_amount.toLocaleString("en-US", {
                              minimumFractionDigits: 2,
                            })}
                          </span>
                          <span className="text-[10px] font-sans font-semibold text-rose-500 uppercase tracking-tight">
                            Past Terms
                          </span>
                        </div>
                      ) : (
                        <span className="text-emerald-600 font-medium">Within terms</span>
                      )}
                    </td>

                    {/* Invoices Action Pills */}
                    <td className="py-3 px-3 text-center">
                      <div className="flex items-center justify-center space-x-1.5">
                        <button
                          onClick={() => onViewInvoices(c.outstanding_id)}
                          className="px-2 py-1 rounded-md bg-slate-100 hover:bg-teal-50 hover:text-teal-700 hover:border-teal-300 border border-slate-200 font-medium text-[11px] transition flex items-center space-x-1"
                        >
                          <FileText className="w-3 h-3 text-slate-500" />
                          <span>{c.invoice_count > 0 ? `${c.invoice_count} Inv` : "View"}</span>
                        </button>
                        <button
                          onClick={() => onViewMonthly(c.outstanding_id)}
                          className="px-2 py-1 rounded-md bg-indigo-50 hover:bg-indigo-100 text-indigo-700 hover:border-indigo-300 border border-indigo-200 font-semibold text-[11px] transition flex items-center space-x-1"
                          title="View month-by-month pending breakdown"
                        >
                          <Calendar className="w-3 h-3" />
                          <span>Monthly</span>
                        </button>
                      </div>
                    </td>

                    {/* Email */}
                    <td className="py-3 px-3 font-mono text-slate-600 truncate max-w-xs" title={c.email || "None"}>
                      {c.email || (
                        <span className="text-rose-500 italic flex items-center space-x-1">
                          <AlertCircle className="w-3 h-3 flex-shrink-0" />
                          <span>Missing in Odoo</span>
                        </span>
                      )}
                    </td>

                    {/* Delivery Status */}
                    <td className="py-3 px-3 text-center">{statusBadge}</td>

                    {/* Actions */}
                    <td className="py-3 px-3 text-center">
                      <button
                        onClick={() => onPreviewEmail(c.outstanding_id)}
                        className="px-2.5 py-1 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium text-[11px] transition flex items-center space-x-1 mx-auto"
                      >
                        <Eye className="w-3 h-3 text-slate-500" />
                        <span>Preview</span>
                      </button>
                    </td>
                  </tr>
                );
              })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
