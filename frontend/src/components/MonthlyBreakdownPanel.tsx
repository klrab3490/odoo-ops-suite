"use client";

import React, { useState, useEffect } from "react";
import { CalendarRange, CalendarSearch, CheckSquare, Loader2 } from "lucide-react";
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

  return (
    <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs space-y-4">
      {/* Top Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
        <div className="flex items-center space-x-2">
          <div className="w-8 h-8 bg-indigo-50 rounded-lg flex items-center justify-center text-indigo-600 border border-indigo-100">
            <CalendarRange className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-slate-900 uppercase tracking-wide">
              2. Month-by-Month Dues Breakdown
            </h2>
            <p className="text-xs text-slate-500">
              Select any company to see itemized pending dues categorized by month
            </p>
          </div>
        </div>

        {/* Company Dropdown */}
        <div className="flex items-center space-x-2">
          <label
            htmlFor="monthly-company-select"
            className="text-xs font-semibold text-slate-700 whitespace-nowrap"
          >
            Company:
          </label>
          <select
            id="monthly-company-select"
            value={selectedCustomerId || ""}
            onChange={(e) => onSelectCustomer(e.target.value ? Number(e.target.value) : null)}
            className="text-xs px-3 py-2 rounded-xl border border-slate-300 bg-white font-medium focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600 max-w-xs sm:w-80 truncate shadow-xs transition"
          >
            <option value="">-- Choose a Company on Credit --</option>
            {customers.map((c) => (
              <option key={c.outstanding_id} value={c.outstanding_id}>
                {c.customer_name} (AED {c.outstanding_balance.toLocaleString("en-US", { minimumFractionDigits: 0 })})
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Empty State */}
      {!selectedCustomerId && (
        <div className="py-10 text-center text-slate-400 bg-slate-50/60 rounded-xl border border-dashed border-slate-200">
          <CalendarSearch className="w-9 h-9 mx-auto text-slate-300 mb-2" />
          <p className="text-xs font-semibold text-slate-600">No company selected yet</p>
          <p className="text-[11px] text-slate-400 mt-0.5">
            Choose a company from the dropdown above, or click the &quot;Monthly&quot; button in the table below.
          </p>
        </div>
      )}

      {/* Loading State */}
      {selectedCustomerId && isLoading && (
        <div className="py-10 flex flex-col items-center justify-center text-slate-500 space-y-2">
          <Loader2 className="w-6 h-6 animate-spin text-indigo-600" />
          <p className="text-xs font-medium">Calculating monthly breakdown from Odoo...</p>
        </div>
      )}

      {/* Populated Content */}
      {selectedCustomerId && !isLoading && detail && (
        <div className="space-y-4">
          {/* Summary Banner */}
          <div className="flex flex-wrap items-center justify-between bg-indigo-50/50 p-4 rounded-xl border border-indigo-100 gap-3">
            <div>
              <div className="flex items-center space-x-2">
                <h3 className="text-base font-bold text-slate-900">{detail.customer_name}</h3>
                <span className="text-xs px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800 font-medium">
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
                  AED {detail.outstanding_amount.toLocaleString("en-US", { minimumFractionDigits: 2 })}
                </div>
              </div>

              <div className="text-right border-l border-indigo-200 pl-4">
                <span className="text-[10px] uppercase font-bold text-rose-600 tracking-wider">
                  Overdue Past Credit
                </span>
                <div className="text-lg font-bold font-mono text-rose-600">
                  AED {detail.overdue_amount.toLocaleString("en-US", { minimumFractionDigits: 2 })}
                </div>
              </div>

              <button
                onClick={() => onSelectForSOA(detail.outstanding_id)}
                className="px-3.5 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white font-semibold text-xs shadow-xs transition flex items-center space-x-1.5"
              >
                <CheckSquare className="w-3.5 h-3.5" />
                <span>Select for Dispatch</span>
              </button>
            </div>
          </div>

          {/* Cards Grid */}
          <div>
            <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">
              Month-by-Month Dues Overview
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {detail.monthly_breakdown.map((m) => {
                const isOverdue = m.overdue_pending > 0;
                return (
                  <div
                    key={m.month_key}
                    className={`p-3.5 rounded-xl border transition ${
                      isOverdue
                        ? "bg-rose-50/20 border-rose-200/80"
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
                        {m.unpaid_invoices_count} unpaid
                      </span>
                    </div>

                    <div className="mt-2 text-lg font-bold font-mono text-slate-900">
                      AED {m.total_pending.toLocaleString("en-US", { minimumFractionDigits: 2 })}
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

          {/* Detailed Monthly Table */}
          <div className="border border-slate-200 rounded-xl overflow-hidden shadow-xs">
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
                        AED {m.total_pending.toLocaleString("en-US", { minimumFractionDigits: 2 })}
                      </td>
                      <td className="py-2.5 px-3.5 text-right font-mono text-slate-600">
                        AED {m.original_invoiced.toLocaleString("en-US", { minimumFractionDigits: 2 })}
                      </td>
                      <td className="py-2.5 px-3.5 text-center">
                        <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-medium">
                          {m.unpaid_invoices_count}
                        </span>
                      </td>
                      <td className="py-2.5 px-3.5 text-right font-mono">
                        {m.overdue_pending > 0 ? (
                          <span className="text-rose-600 font-bold">
                            AED {m.overdue_pending.toLocaleString("en-US", { minimumFractionDigits: 2 })}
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
