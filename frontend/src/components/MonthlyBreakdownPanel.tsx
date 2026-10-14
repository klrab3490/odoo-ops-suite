"use client";

import React, { useState, useEffect, useMemo } from "react";
import {
  CalendarRange,
  CheckSquare,
  Loader2,
  Search,
  Check,
  AlertTriangle,
  Building2,
  Calendar,
} from "lucide-react";
import { CustomerAuditItem, CustomerDetailResponse } from "@/types/odoo";
import { fetchMonthlyPending } from "@/lib/api";

interface MonthlyBreakdownPanelProps {
  customers: CustomerAuditItem[];
  selectedCustomerId: number | null;
  onSelectCustomer: (id: number | null) => void;
  onSelectForSOA: (id: number) => void;
  onError: (msg: string) => void;
}

export function MonthlyBreakdownPanel({
  customers,
  selectedCustomerId,
  onSelectCustomer,
  onSelectForSOA,
  onError,
}: MonthlyBreakdownPanelProps) {
  const [detail, setDetail] = useState<CustomerDetailResponse | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [filterMode, setFilterMode] = useState<"all" | "overdue" | "top">("all");

  // Auto-select first company with balance if none selected initially
  useEffect(() => {
    if (!selectedCustomerId && customers.length > 0) {
      onSelectCustomer(customers[0].outstanding_id);
    }
  }, [selectedCustomerId, customers, onSelectCustomer]);

  // Fetch breakdown when selectedCustomerId changes
  useEffect(() => {
    if (!selectedCustomerId) {
      setDetail(null);
      return;
    }

    let isMounted = true;
    setIsLoading(true);

    fetchMonthlyPending(selectedCustomerId)
      .then((data) => {
        if (isMounted) {
          setDetail(data);
          setIsLoading(false);
        }
      })
      .catch((err) => {
        if (isMounted) {
          onError("Failed to fetch monthly breakdown: " + err.message);
          setIsLoading(false);
        }
      });

    return () => {
      isMounted = false;
    };
  }, [selectedCustomerId, onError]);

  // Filtered customer selector list
  const filteredCompanyList = useMemo(() => {
    let list = customers.filter((c) => {
      const term = searchTerm.toLowerCase();
      return (
        c.customer_name.toLowerCase().includes(term) ||
        (c.email && c.email.toLowerCase().includes(term)) ||
        c.outstanding_id.toString().includes(term)
      );
    });

    if (filterMode === "overdue") {
      list = list.filter((c) => (c.overdue_amount || 0) > 0);
    } else if (filterMode === "top") {
      list = list.slice(0, 12);
    }

    return list;
  }, [customers, searchTerm, filterMode]);

  return (
    <div className="bg-white p-5 rounded-2xl border border-slate-200/90 shadow-xs space-y-5">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
        <div className="flex items-center space-x-2.5">
          <div className="w-8 h-8 bg-indigo-50 rounded-xl flex items-center justify-center text-indigo-600 border border-indigo-100 flex-shrink-0">
            <CalendarRange className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-slate-900 uppercase tracking-wide">
              Month-by-Month Dues Breakdown
            </h2>
            <p className="text-xs text-slate-500">
              Select any company card below to view their month-by-month debt distribution
            </p>
          </div>
        </div>

        {/* Company Quick Search & Filter Chips */}
        <div className="flex items-center flex-wrap gap-2">
          <div className="relative">
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search company..."
              className="text-xs pl-7 pr-3 py-1.5 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600 w-44 sm:w-56 transition"
            />
            <Search className="w-3.5 h-3.5 absolute left-2 top-2 text-slate-400" />
          </div>

          <div className="flex items-center space-x-1 p-0.5 bg-slate-100 rounded-xl border border-slate-200 text-xs">
            <button
              type="button"
              onClick={() => setFilterMode("all")}
              className={`px-2.5 py-1 rounded-lg transition ${
                filterMode === "all"
                  ? "bg-white text-indigo-700 font-bold shadow-2xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              All ({customers.length})
            </button>
            <button
              type="button"
              onClick={() => setFilterMode("overdue")}
              className={`px-2.5 py-1 rounded-lg transition ${
                filterMode === "overdue"
                  ? "bg-white text-rose-700 font-bold shadow-2xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Overdue
            </button>
            <button
              type="button"
              onClick={() => setFilterMode("top")}
              className={`px-2.5 py-1 rounded-lg transition ${
                filterMode === "top"
                  ? "bg-white text-indigo-700 font-bold shadow-2xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Top 12
            </button>
          </div>
        </div>
      </div>

      {/* ─── 1. INTERACTIVE COMPANY SELECTOR CARDS / BUTTONS ─── */}
      <div>
        <div className="flex items-center justify-between mb-2">
          <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider flex items-center space-x-1">
            <Building2 className="w-3.5 h-3.5 text-slate-400" />
            <span>Select a Company ({filteredCompanyList.length} available):</span>
          </span>
          <span className="text-[11px] text-slate-400">Click any card to load breakdown</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2.5 max-h-80 overflow-y-auto p-1.5 border border-slate-100 rounded-2xl bg-slate-50/50">
          {filteredCompanyList.map((c) => {
            const isSelected = selectedCustomerId === c.outstanding_id;
            const isOverdue = (c.overdue_amount || 0) > 0;

            return (
              <button
                key={c.outstanding_id}
                type="button"
                onClick={() => onSelectCustomer(c.outstanding_id)}
                className={`text-left p-3 rounded-xl border-2 transition-all duration-150 flex flex-col justify-between ${
                  isSelected
                    ? "bg-indigo-50/70 border-indigo-600 ring-2 ring-indigo-500/20 shadow-xs"
                    : "bg-white border-slate-200/90 hover:border-indigo-300 hover:bg-white/90"
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-1.5">
                    <span className="font-bold text-xs text-slate-900 truncate leading-snug">
                      {c.customer_name}
                    </span>
                    {isSelected && (
                      <span className="w-4 h-4 rounded-full bg-indigo-600 text-white flex items-center justify-center flex-shrink-0">
                        <Check className="w-2.5 h-2.5 stroke-[3]" />
                      </span>
                    )}
                  </div>
                  <span className="text-[10px] text-slate-400 font-mono">
                    Account #{c.outstanding_id}
                  </span>
                </div>

                <div className="mt-2 pt-2 border-t border-slate-100 flex items-center justify-between">
                  <span className="text-xs font-bold font-mono text-slate-900">
                    AED {c.outstanding_balance.toLocaleString("en-US", { minimumFractionDigits: 0 })}
                  </span>
                  {isOverdue ? (
                    <span className="text-[10px] font-semibold text-rose-600 bg-rose-50 px-1.5 py-0.2 rounded border border-rose-200">
                      Overdue
                    </span>
                  ) : (
                    <span className="text-[10px] font-semibold text-emerald-600 bg-emerald-50 px-1.5 py-0.2 rounded border border-emerald-200">
                      Current
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Loading Spinner */}
      {isLoading && (
        <div className="py-12 flex flex-col items-center justify-center text-slate-500 space-y-2">
          <Loader2 className="w-6 h-6 animate-spin text-indigo-600" />
          <p className="text-xs font-medium">Calculating month-by-month breakdown from Odoo...</p>
        </div>
      )}

      {/* ─── 2. ACTIVE SELECTED COMPANY'S MONTHLY BREAKDOWN ─── */}
      {!isLoading && detail && (
        <div className="space-y-4 pt-2 border-t border-slate-100 animate-in fade-in duration-150">
          {/* Summary Banner for Selected Account */}
          <div className="flex flex-wrap items-center justify-between bg-indigo-50/50 p-4 rounded-2xl border border-indigo-100 gap-3">
            <div>
              <div className="flex items-center space-x-2">
                <h3 className="text-base font-bold text-slate-900">{detail.customer_name}</h3>
                <span className="text-xs px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800 font-semibold font-mono">
                  Account #{detail.outstanding_id}
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Email: {detail.email || <span className="text-rose-500 italic">Missing in Odoo</span>}
              </p>
            </div>

            <div className="flex items-center space-x-4">
              <div className="text-right">
                <span className="text-[10px] uppercase font-bold text-slate-500 tracking-wider">
                  Total Pending
                </span>
                <div className="text-lg font-bold font-mono text-slate-900">
                  AED {(detail.outstanding_amount ?? detail.total_outstanding ?? 0).toLocaleString("en-US", { minimumFractionDigits: 2 })}
                </div>
              </div>

              <div className="text-right border-l border-indigo-200 pl-4">
                <span className="text-[10px] uppercase font-bold text-rose-600 tracking-wider">
                  Overdue Past Credit
                </span>
                <div className="text-lg font-bold font-mono text-rose-600">
                  AED {(detail.overdue_amount ?? detail.total_overdue ?? 0).toLocaleString("en-US", { minimumFractionDigits: 2 })}
                </div>
              </div>

              <button
                type="button"
                onClick={() => onSelectForSOA(detail.outstanding_id)}
                className="px-3.5 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white font-semibold text-xs shadow-xs transition flex items-center space-x-1.5"
              >
                <CheckSquare className="w-3.5 h-3.5" />
                <span>Select for Dispatch</span>
              </button>
            </div>
          </div>

          {/* Monthly Dues Overview Cards */}
          <div>
            <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider mb-2.5 flex items-center space-x-1.5">
              <Calendar className="w-3.5 h-3.5 text-indigo-600" />
              <span>Month-by-Month Dues Breakdown ({detail.monthly_breakdown.length} months with open dues)</span>
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
              {detail.monthly_breakdown.map((m) => {
                const isOverdue = m.overdue_pending > 0;
                return (
                  <div
                    key={m.month_key}
                    className={`p-4 rounded-xl border transition-all ${
                      isOverdue
                        ? "bg-rose-50/20 border-rose-200"
                        : "bg-white border-slate-200"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-900">{m.month_label}</span>
                      <span
                        className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                          isOverdue
                            ? "bg-rose-100 text-rose-800"
                            : "bg-slate-100 text-slate-700"
                        }`}
                      >
                        {m.unpaid_invoices_count} unpaid inv
                      </span>
                    </div>

                    <div className="mt-2 text-lg font-bold font-mono text-slate-900">
                      AED {(m.total_pending || 0).toLocaleString("en-US", { minimumFractionDigits: 2 })}
                    </div>

                    {/* Progress Bar of Total Debt */}
                    <div className="mt-2.5">
                      <div className="flex justify-between text-[10px] text-slate-500 mb-1">
                        <span>Share of debt</span>
                        <span className="font-semibold text-slate-700">{m.percentage_of_total}%</span>
                      </div>
                      <div className="w-full bg-slate-100 rounded-full h-1.5 overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            isOverdue ? "bg-rose-500" : "bg-indigo-600"
                          }`}
                          style={{ width: `${Math.min(m.percentage_of_total, 100)}%` }}
                        ></div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Detailed Monthly Summary Table */}
          <div className="border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
            <div className="bg-slate-50 px-4 py-2.5 border-b border-slate-200 flex items-center justify-between">
              <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                Monthly Breakdown Summary Table
              </h4>
              <span className="text-[11px] text-slate-500">Amounts pending settlement in AED</span>
            </div>
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-xs">
                <thead className="bg-slate-100/70 font-semibold text-slate-700">
                  <tr>
                    <th className="py-2.5 px-3.5 text-left">Month</th>
                    <th className="py-2.5 px-3.5 text-right">Pending Amount to Pay</th>
                    <th className="py-2.5 px-3.5 text-right">Original Invoiced</th>
                    <th className="py-2.5 px-3.5 text-center">Unpaid Invoices</th>
                    <th className="py-2.5 px-3.5 text-right">Overdue Portion</th>
                    <th className="py-2.5 px-3.5 text-center">% of Total Debt</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {detail.monthly_breakdown.map((m) => (
                    <tr key={m.month_key} className="hover:bg-slate-50/80 transition">
                      <td className="py-2.5 px-3.5 font-semibold text-slate-900">{m.month_label}</td>
                      <td className="py-2.5 px-3.5 text-right font-mono font-bold text-slate-900">
                        AED {(m.total_pending || 0).toLocaleString("en-US", { minimumFractionDigits: 2 })}
                      </td>
                      <td className="py-2.5 px-3.5 text-right font-mono text-slate-600">
                        AED {(m.original_invoiced || 0).toLocaleString("en-US", { minimumFractionDigits: 2 })}
                      </td>
                      <td className="py-2.5 px-3.5 text-center">
                        <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-medium">
                          {m.unpaid_invoices_count || 0}
                        </span>
                      </td>
                      <td className="py-2.5 px-3.5 text-right font-mono">
                        {m.overdue_pending > 0 ? (
                          <span className="text-rose-600 font-bold">
                            AED {(m.overdue_pending || 0).toLocaleString("en-US", { minimumFractionDigits: 2 })}
                          </span>
                        ) : (
                          <span className="text-emerald-600">AED 0.00</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3.5 text-center font-semibold text-indigo-700">
                        {m.percentage_of_total}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
