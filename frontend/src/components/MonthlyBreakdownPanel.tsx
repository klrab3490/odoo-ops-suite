"use client";

import React, { useState, useEffect, useMemo } from "react";
import { CalendarRange, CheckSquare, Search, Building2, Calendar, Receipt, CheckCircle2 } from "lucide-react";
import { CustomerAuditItem, CustomerDetailResponse } from "@/types/odoo";
import { fetchMonthlyPending } from "@/lib/api";
import { formatAmount } from "@/lib/format";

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
  const [fetchedDetail, setFetchedDetail] = useState<CustomerDetailResponse | null>(null);
  const [searchTerm, setSearchTerm] = useState("");
  const [filterMode, setFilterMode] = useState<"all" | "overdue" | "top">("all");

  const detail = fetchedDetail?.outstanding_id === selectedCustomerId ? fetchedDetail : null;
  const isLoading = Boolean(selectedCustomerId) && !detail;

  // Auto-select first company with balance if none selected initially
  useEffect(() => {
    if (!selectedCustomerId && customers.length > 0) {
      onSelectCustomer(customers[0].outstanding_id);
    }
  }, [selectedCustomerId, customers, onSelectCustomer]);

  // Fetch breakdown when selectedCustomerId changes
  useEffect(() => {
    if (!selectedCustomerId) return;

    let isMounted = true;

    fetchMonthlyPending(selectedCustomerId)
      .then((data) => {
        if (isMounted) {
          setFetchedDetail(data);
        }
      })
      .catch((err) => {
        if (isMounted) {
          onError("Failed to fetch monthly breakdown: " + err.message);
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

  const filterOptions = [
    { id: "all" as const, label: "All", count: customers.length },
    { id: "overdue" as const, label: "Overdue", count: customers.filter((c) => (c.overdue_amount || 0) > 0).length },
    { id: "top" as const, label: "Top 12" },
  ];

  const maxMonthPending = detail
    ? Math.max(...detail.monthly_breakdown.map((m) => m.total_pending || 0), 1)
    : 1;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[320px_minmax(0,1fr)] gap-4 items-start">
      {/* ─── Company picker ─── */}
      <aside className="bg-white rounded-xl ring-1 ring-slate-200/80 shadow-[0_1px_2px_rgb(15_23_42/0.04)] lg:sticky lg:top-20 overflow-hidden">
        <div className="p-3 space-y-2 border-b border-slate-100">
          <div className="relative">
            <Search className="w-4 h-4 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
            <input
              type="search"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search company"
              aria-label="Search company"
              className="w-full text-[13px] pl-8 pr-3 py-2 rounded-lg bg-slate-50 ring-1 ring-inset ring-slate-200 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/40 transition"
            />
          </div>
          <div className="flex items-center p-0.5 rounded-lg bg-slate-100" role="group" aria-label="Filter companies">
            {filterOptions.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilterMode(f.id)}
                aria-pressed={filterMode === f.id}
                className={`flex-1 px-2 py-1 rounded-md text-[12.5px] font-medium transition ${
                  filterMode === f.id
                    ? "bg-white text-slate-900 shadow-[0_1px_2px_rgb(15_23_42/0.1)]"
                    : "text-slate-500 hover:text-slate-800"
                }`}
              >
                {f.label}
                {typeof f.count === "number" && <span className="ml-1 text-slate-400 tabular">{f.count}</span>}
              </button>
            ))}
          </div>
        </div>

        <ul className="max-h-[60dvh] lg:max-h-[calc(100dvh-14rem)] overflow-y-auto scroll-quiet p-1.5 space-y-0.5">
          {filteredCompanyList.length === 0 && (
            <li className="px-3 py-8 text-center text-[13px] text-slate-500">No companies match.</li>
          )}
          {filteredCompanyList.map((c) => {
            const isSelected = selectedCustomerId === c.outstanding_id;
            const isOverdue = (c.overdue_amount || 0) > 0;

            return (
              <li key={c.outstanding_id}>
                <button
                  type="button"
                  onClick={() => onSelectCustomer(c.outstanding_id)}
                  aria-current={isSelected ? "true" : undefined}
                  className={`w-full text-left px-3 py-2 rounded-lg flex items-center gap-3 transition ${
                    isSelected ? "bg-teal-50 ring-1 ring-inset ring-teal-600/25" : "hover:bg-slate-50"
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${isOverdue ? "bg-rose-500" : "bg-emerald-500"}`}
                    title={isOverdue ? "Overdue" : "Current"}
                  />
                  <span className="min-w-0 flex-1">
                    <span className={`block truncate text-[13px] ${isSelected ? "font-semibold text-teal-900" : "font-medium text-slate-800"}`}>
                      {c.customer_name}
                    </span>
                    <span className="block text-[11.5px] text-slate-400 font-mono">#{c.outstanding_id}</span>
                  </span>
                  <span className="text-[12.5px] font-medium text-slate-700 tabular whitespace-nowrap">
                    {formatAmount(c.outstanding_balance, 0)}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </aside>

      {/* ─── Selected company breakdown ─── */}
      <section className="space-y-4 min-w-0">
        {isLoading && (
          <div className="bg-white rounded-xl ring-1 ring-slate-200/80 p-5 space-y-4" aria-busy="true">
            <span className="block h-6 w-1/3 rounded bg-slate-200/70 animate-pulse" />
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
              {Array.from({ length: 3 }).map((_, i) => (
                <span key={i} className="block h-24 rounded-lg bg-slate-100 animate-pulse" />
              ))}
            </div>
            <span className="block h-40 rounded-lg bg-slate-100 animate-pulse" />
          </div>
        )}

        {!isLoading && !detail && (
          <div className="bg-white rounded-xl ring-1 ring-slate-200/80 py-16 flex flex-col items-center text-center">
            <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-400 flex items-center justify-center">
              <CalendarRange className="w-5 h-5" />
            </div>
            <p className="mt-3 text-[14px] font-medium text-slate-800">Pick a company</p>
            <p className="mt-1 text-[13px] text-slate-500">Its open dues will be split month by month here.</p>
          </div>
        )}

        {!isLoading && detail && (
          <div className="space-y-4 animate-fade-up">
            {/* Summary */}
            <div className="bg-white rounded-xl ring-1 ring-slate-200/80 shadow-[0_1px_2px_rgb(15_23_42/0.04)] p-5 flex flex-wrap items-start justify-between gap-4">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <Building2 className="w-4 h-4 text-slate-400" />
                  <h2 className="text-[17px] font-semibold tracking-tight text-slate-900">{detail.customer_name}</h2>
                  <span className="text-[12px] text-slate-400 font-mono">#{detail.outstanding_id}</span>
                </div>
                <p className="mt-1 text-[12.5px] text-slate-500 break-all">
                  {detail.email || <span className="text-rose-600">No email in Odoo</span>}
                </p>
                <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px]">
                  <span className="text-slate-500">
                    Credit limit:{" "}
                    <span
                      className={
                        detail.credit_limit && detail.credit_limit > 0
                          ? (detail.outstanding_amount ?? detail.total_outstanding ?? 0) > detail.credit_limit
                            ? "font-semibold text-rose-700 tabular"
                            : "font-semibold text-slate-800 tabular"
                          : "text-slate-400"
                      }
                    >
                      {detail.credit_limit && detail.credit_limit > 0
                        ? `AED ${formatAmount(detail.credit_limit)}`
                        : "Not set"}
                    </span>
                  </span>
                  <span className="text-slate-500">
                    Payment terms:{" "}
                    <span className={detail.payment_terms ? "font-medium text-slate-800" : "text-slate-400"}>
                      {detail.payment_terms || "Not set"}
                    </span>
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-6 flex-wrap">
                {detail.payments && detail.payments.length > 0 && typeof detail.total_payments === "number" && (
                  <div>
                    <div className="text-[12px] text-slate-500">Invoiced dues</div>
                    <div className="text-[20px] font-semibold tracking-tight text-slate-900 tabular">
                      <span className="text-[11px] font-medium text-slate-400 mr-1">AED</span>
                      {formatAmount(detail.invoiced_pending ?? detail.outstanding_amount ?? 0)}
                    </div>
                  </div>
                )}
                {detail.payments && detail.payments.length > 0 && typeof detail.total_payments === "number" && (
                  <div className="border-l border-slate-200 pl-6">
                    <div className="text-[12px] text-emerald-700 font-medium">Payments made</div>
                    <div className="text-[20px] font-semibold tracking-tight text-emerald-700 tabular">
                      <span className="text-[11px] font-medium text-emerald-500 mr-1">-AED</span>
                      {formatAmount(detail.total_payments)}
                    </div>
                  </div>
                )}
                <div className={detail.payments && detail.payments.length > 0 ? "border-l border-slate-200 pl-6" : ""}>
                  <div className="text-[12px] text-slate-500">
                    {detail.payments && detail.payments.length > 0 ? "Net outstanding" : "Total pending"}
                  </div>
                  <div className="text-[20px] font-semibold tracking-tight text-slate-900 tabular">
                    <span className="text-[11px] font-medium text-slate-400 mr-1">AED</span>
                    {formatAmount(detail.outstanding_amount ?? detail.total_outstanding ?? 0)}
                  </div>
                </div>
                <div className="border-l border-slate-200 pl-6">
                  <div className="text-[12px] text-slate-500">Overdue</div>
                  <div className="text-[20px] font-semibold tracking-tight text-rose-700 tabular">
                    <span className="text-[11px] font-medium text-rose-400 mr-1">AED</span>
                    {formatAmount(detail.overdue_amount ?? detail.total_overdue ?? 0)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onSelectForSOA(detail.outstanding_id)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 active:translate-y-px text-white text-[13px] font-medium shadow-[0_1px_2px_rgb(15_118_110/0.3)] transition"
                >
                  <CheckSquare className="w-3.5 h-3.5" />
                  Select for dispatch
                </button>
              </div>
            </div>

            {/* Month bars (Invoices only) */}
            <div className="bg-white rounded-xl ring-1 ring-slate-200/80 shadow-[0_1px_2px_rgb(15_23_42/0.04)] overflow-hidden">
              <div className="px-5 py-3 border-b border-slate-100 flex items-center justify-between gap-3">
                <h3 className="flex items-center gap-2 text-[14px] font-semibold tracking-tight text-slate-900">
                  <Calendar className="w-4 h-4 text-slate-400" />
                  Open dues by month
                  <span className="font-normal text-slate-400 tabular">{detail.monthly_breakdown.length}</span>
                </h3>
                <div className="flex items-center gap-3 text-[12px] text-slate-500">
                  <span className="flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-sm bg-rose-500" /> Overdue
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-sm bg-teal-600" /> Within terms
                  </span>
                </div>
              </div>

              {detail.monthly_breakdown.length === 0 ? (
                <div className="px-5 py-10 text-center text-[13px] text-slate-500">
                  No open invoiced dues across months.
                  {detail.payments && detail.payments.length > 0 && " Customer has payment credits on file shown below."}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="min-w-full text-[13px]">
                    <thead className="text-[12px] text-slate-500 border-b border-slate-100 bg-slate-50/60">
                      <tr>
                        <th className="py-2.5 pl-5 pr-3 text-left font-medium">Month</th>
                        <th className="py-2.5 px-3 text-left font-medium w-[34%]">Share of debt</th>
                        <th className="py-2.5 px-3 text-right font-medium">Pending (AED)</th>
                        <th className="py-2.5 px-3 text-right font-medium">Overdue (AED)</th>
                        <th className="py-2.5 px-3 text-right font-medium">Invoiced (AED)</th>
                        <th className="py-2.5 pl-3 pr-5 text-right font-medium">Unpaid</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {detail.monthly_breakdown.map((m) => {
                        const pending = m.total_pending || 0;
                        const overdue = m.overdue_pending || 0;
                        const width = (pending / maxMonthPending) * 100;
                        const overdueWidth = pending > 0 ? (Math.min(overdue, pending) / pending) * 100 : 0;
                        return (
                          <tr key={m.month_key} className="hover:bg-slate-50/70 transition-colors">
                            <td className="py-2.5 pl-5 pr-3 font-medium text-slate-900 whitespace-nowrap">{m.month_label}</td>
                            <td className="py-2.5 px-3">
                              <div className="flex items-center gap-2.5">
                                <div className="flex-1 h-2 rounded-full bg-slate-100 overflow-hidden">
                                  <div className="h-full flex rounded-full overflow-hidden" style={{ width: `${width}%` }}>
                                    <div className="h-full bg-rose-500" style={{ width: `${overdueWidth}%` }} />
                                    <div className="h-full bg-teal-600 flex-1" />
                                  </div>
                                </div>
                                <span className="w-10 text-right text-[12px] text-slate-500 tabular">{m.percentage_of_total}%</span>
                              </div>
                            </td>
                            <td className="py-2.5 px-3 text-right font-medium text-slate-900 tabular">{formatAmount(pending)}</td>
                            <td className="py-2.5 px-3 text-right tabular">
                              {overdue > 0 ? (
                                <span className="font-medium text-rose-700">{formatAmount(overdue)}</span>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-right text-slate-500 tabular">{formatAmount(m.original_invoiced)}</td>
                            <td className="py-2.5 pl-3 pr-5 text-right text-slate-600 tabular">{m.unpaid_invoices_count || 0}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Payments & Credits Made by User (Statement Part) */}
            {detail.payments && detail.payments.length > 0 && (
              <div className="bg-white rounded-xl ring-1 ring-slate-200/80 shadow-[0_1px_2px_rgb(15_23_42/0.04)] overflow-hidden">
                <div className="px-5 py-3 border-b border-slate-100 flex items-center justify-between gap-3 bg-emerald-50/40">
                  <div className="flex items-center gap-2">
                    <Receipt className="w-4 h-4 text-emerald-700" />
                    <h3 className="text-[14px] font-semibold tracking-tight text-slate-900">
                      Payments & Credits Received (Statement)
                    </h3>
                    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-100 text-emerald-800 tabular">
                      {detail.payments.length} {detail.payments.length === 1 ? "payment" : "payments"}
                    </span>
                  </div>
                  <span className="text-[12px] text-slate-500">
                    Tracked separately from monthly billing
                  </span>
                </div>

                <div className="overflow-x-auto">
                  <table className="min-w-full text-[13px]">
                    <thead className="text-[12px] text-slate-500 border-b border-slate-100 bg-slate-50/60">
                      <tr>
                        <th className="py-2.5 pl-5 pr-3 text-left font-medium">Payment Reference</th>
                        <th className="py-2.5 px-3 text-left font-medium">Date Recorded</th>
                        <th className="py-2.5 px-3 text-left font-medium">Payment Method</th>
                        <th className="py-2.5 px-3 text-right font-medium">Amount Paid (AED)</th>
                        <th className="py-2.5 pl-3 pr-5 text-left font-medium">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {detail.payments.map((p) => (
                        <tr key={p.id} className="hover:bg-slate-50/70 transition-colors">
                          <td className="py-2.5 pl-5 pr-3 font-mono font-medium text-slate-900 text-[12.5px]">
                            {p.payment_number}
                          </td>
                          <td className="py-2.5 px-3 text-slate-600 tabular">
                            {p.payment_date || p.date || "—"}
                          </td>
                          <td className="py-2.5 px-3 text-slate-700">
                            {p.method || "Bank Transfer"}
                          </td>
                          <td className="py-2.5 px-3 text-right font-semibold text-emerald-700 tabular">
                            -AED {formatAmount(p.amount)}
                          </td>
                          <td className="py-2.5 pl-3 pr-5">
                            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11.5px] font-medium bg-emerald-50 text-emerald-800 ring-1 ring-inset ring-emerald-600/20">
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                              Payment Applied
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot className="border-t border-slate-200 bg-slate-50/80 font-medium">
                      <tr>
                        <td colSpan={3} className="py-2.5 pl-5 pr-3 text-slate-700 font-semibold">
                          Total Payments & Credits Applied
                        </td>
                        <td className="py-2.5 px-3 text-right font-bold text-emerald-800 tabular">
                          -AED {formatAmount(detail.total_payments ?? 0)}
                        </td>
                        <td className="py-2.5 pl-3 pr-5"></td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
