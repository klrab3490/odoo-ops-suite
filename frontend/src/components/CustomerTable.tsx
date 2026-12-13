"use client";

import React, { useState, useMemo } from "react";
import { Search, AlertCircle, LayoutGrid, Rows3, X, SearchX } from "lucide-react";
import { CustomerAuditItem } from "@/types/odoo";
import { CustomerCard } from "./CustomerCard";
import { StatusBadge, getDeliveryState } from "./StatusBadge";
import { parseEmailList } from "@/lib/email-utils";
import { formatAmount } from "@/lib/format";

interface CustomerTableProps {
  customers: CustomerAuditItem[];
  isLoading: boolean;
  selectedIds: Set<number>;
  periodLabel?: string;
  onToggleCustomer: (id: number) => void;
  onSetSelection?: (ids: number[]) => void;
  onSelectAllFiltered: (filteredIds: number[]) => void;
  onClearSelection: () => void;
  onViewInvoices: (id: number) => void;
  onViewMonthly: (id: number) => void;
  onPreviewEmail: (id: number) => void;
}

type StatusFilter = "all" | "unsent" | "current" | "overdue" | "delivered" | "no-email" | "failed" | "skipped";

const isSkipped = (c: CustomerAuditItem) => c.status === "skipped" || Boolean(c.is_skipped);
const isUnsent = (c: CustomerAuditItem) => c.status === "unsent" && Boolean(c.email) && !isSkipped(c);

export function CustomerTable({
  customers,
  isLoading,
  selectedIds,
  periodLabel,
  onToggleCustomer,
  onSetSelection,
  onSelectAllFiltered,
  onClearSelection,
  onViewInvoices,
  onViewMonthly,
  onPreviewEmail,
}: CustomerTableProps) {
  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [viewMode, setViewMode] = useState<"cards" | "table">("cards");

  const counts = useMemo(
    () => ({
      all: customers.length,
      unsent: customers.filter(isUnsent).length,
      current: customers.filter((c) => c.status === "current" && !isSkipped(c)).length,
      overdue: customers.filter((c) => (c.overdue_amount || 0) > 0 && !isSkipped(c)).length,
      delivered: customers.filter((c) => c.is_delivered && !isSkipped(c)).length,
      "no-email": customers.filter((c) => !c.email && !isSkipped(c)).length,
      failed: customers.filter((c) => c.status === "failed" && !isSkipped(c)).length,
      skipped: customers.filter(isSkipped).length,
    }),
    [customers]
  );

  // Filtering & sorting (unsent customers always first, skipped customers kept neatly at end)
  const filteredCustomers = useMemo(() => {
    const term = searchTerm.toLowerCase();
    return customers
      .filter((c) => {
        const matchesSearch =
          c.customer_name.toLowerCase().includes(term) ||
          (c.email && c.email.toLowerCase().includes(term)) ||
          c.outstanding_id.toString().includes(term);

        let matchesStatus = true;
        if (statusFilter === "overdue") matchesStatus = (c.overdue_amount || 0) > 0 && !isSkipped(c);
        else if (statusFilter === "unsent") matchesStatus = isUnsent(c);
        else if (statusFilter === "current") matchesStatus = c.status === "current" && !isSkipped(c);
        else if (statusFilter === "delivered") matchesStatus = c.is_delivered && !isSkipped(c);
        else if (statusFilter === "no-email") matchesStatus = !c.email && !isSkipped(c);
        else if (statusFilter === "failed") matchesStatus = c.status === "failed" && !isSkipped(c);
        else if (statusFilter === "skipped") matchesStatus = isSkipped(c);

        return matchesSearch && matchesStatus;
      })
      .sort((a, b) => {
        const aSkipped = isSkipped(a) ? 1 : 0;
        const bSkipped = isSkipped(b) ? 1 : 0;
        if (aSkipped !== bSkipped) return aSkipped - bSkipped;
        const aUnsent = isUnsent(a) ? 1 : 0;
        const bUnsent = isUnsent(b) ? 1 : 0;
        if (aUnsent !== bUnsent) return bUnsent - aUnsent;
        return (b.outstanding_balance || 0) - (a.outstanding_balance || 0);
      });
  }, [customers, searchTerm, statusFilter]);

  const { unsentCustomers, otherCustomers } = useMemo(() => {
    const unsent: CustomerAuditItem[] = [];
    const others: CustomerAuditItem[] = [];
    filteredCustomers.forEach((c) => (isUnsent(c) ? unsent : others).push(c));
    return { unsentCustomers: unsent, otherCustomers: others };
  }, [filteredCustomers]);

  const allFilteredSelected = useMemo(() => {
    const selectable = filteredCustomers.filter((c) => c.email && !isSkipped(c));
    if (selectable.length === 0) return false;
    return selectable.every((c) => selectedIds.has(c.outstanding_id));
  }, [filteredCustomers, selectedIds]);

  const applySelection = (ids: number[]) => {
    if (onSetSelection) onSetSelection(ids);
    else onSelectAllFiltered(ids);
  };

  const selectFiltered = () =>
    applySelection(
      filteredCustomers
        .filter((c) => Boolean(c.email) && !isSkipped(c))
        .map((c) => c.outstanding_id)
    );

  const handleMasterCheckbox = () => {
    if (allFilteredSelected) onClearSelection();
    else selectFiltered();
  };

  const handleSelectOverdueOnly = () =>
    applySelection(
      customers
        .filter((c) => (c.overdue_amount || 0) > 0 && Boolean(c.email) && !isSkipped(c))
        .map((c) => c.outstanding_id)
    );

  const handleSelectUnsentOnly = () =>
    applySelection(customers.filter(isUnsent).map((c) => c.outstanding_id));

  const filters: { id: StatusFilter; label: string; dot?: string }[] = [
    { id: "all", label: "All" },
    { id: "unsent", label: "Unsent > 30d", dot: "bg-amber-500" },
    { id: "overdue", label: "Overdue", dot: "bg-rose-500" },
    { id: "current", label: "Within 30d", dot: "bg-slate-400" },
    { id: "delivered", label: "Delivered", dot: "bg-emerald-500" },
    { id: "skipped", label: "Skipped", dot: "bg-purple-500" },
    { id: "no-email", label: "No email" },
    { id: "failed", label: "Failed" },
  ];

  const renderCard = (c: CustomerAuditItem) => (
    <CustomerCard
      key={c.outstanding_id}
      customer={c}
      isSelected={selectedIds.has(c.outstanding_id)}
      onToggle={onToggleCustomer}
      onViewInvoices={onViewInvoices}
      onViewMonthly={onViewMonthly}
      onPreviewEmail={onPreviewEmail}
    />
  );

  const gridClass = "grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-3";
  const showPinnedUnsent = statusFilter === "all" && unsentCustomers.length > 0;

  return (
    <section className="space-y-4" aria-labelledby="companies-heading">
      {/* Toolbar */}
      <div className="bg-white rounded-xl ring-1 ring-slate-200/80 shadow-[0_1px_2px_rgb(15_23_42/0.04)]">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-baseline gap-2.5">
            <h2 id="companies-heading" className="text-[15px] font-semibold tracking-tight text-slate-900">
              Companies on credit
            </h2>
            <span className="text-[13px] text-slate-400 tabular">
              {filteredCustomers.length}
              {filteredCustomers.length !== customers.length && ` of ${customers.length}`}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <div className="relative flex-1 lg:flex-none">
              <Search className="w-4 h-4 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
              <input
                type="search"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search company, email or account #"
                aria-label="Search companies"
                className="w-full lg:w-72 text-[13px] pl-8 pr-3 py-2 rounded-lg bg-slate-50 ring-1 ring-inset ring-slate-200 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/40 transition"
              />
            </div>

            <div className="flex items-center p-0.5 rounded-lg bg-slate-100" role="group" aria-label="View mode">
              {(
                [
                  { id: "cards", label: "Cards", Icon: LayoutGrid },
                  { id: "table", label: "Table", Icon: Rows3 },
                ] as const
              ).map(({ id, label, Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setViewMode(id)}
                  aria-pressed={viewMode === id}
                  title={`${label} view`}
                  className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-[12.5px] font-medium transition ${
                    viewMode === id ? "bg-white text-slate-900 shadow-[0_1px_2px_rgb(15_23_42/0.1)]" : "text-slate-500 hover:text-slate-800"
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">{label}</span>
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="flex flex-col md:flex-row md:items-center justify-between gap-2 px-4 py-2.5 border-t border-slate-100">
          {/* Status filters */}
          <div className="flex items-center gap-1 overflow-x-auto scroll-quiet -mx-1 px-1" role="tablist" aria-label="Filter by status">
            {filters.map((f) => {
              const active = statusFilter === f.id;
              const count = counts[f.id];
              if (count === 0 && f.id !== "all" && !active && (f.id === "failed" || f.id === "no-email")) return null;
              return (
                <button
                  key={f.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setStatusFilter(f.id)}
                  className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[12.5px] font-medium whitespace-nowrap transition ${
                    active ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                  }`}
                >
                  {f.dot && <span className={`w-1.5 h-1.5 rounded-full ${f.dot}`} />}
                  {f.label}
                  <span className={`tabular ${active ? "text-white/60" : "text-slate-400"}`}>{count}</span>
                </button>
              );
            })}
          </div>

          {/* Quick select */}
          <div className="flex items-center gap-1 text-[12.5px] text-slate-500 whitespace-nowrap">
            <span className="mr-1">Select</span>
            <QuickSelect onClick={selectFiltered}>Filtered</QuickSelect>
            <QuickSelect onClick={handleSelectOverdueOnly}>Overdue</QuickSelect>
            <QuickSelect onClick={handleSelectUnsentOnly}>Unsent</QuickSelect>
            {selectedIds.size > 0 && (
              <>
                <span className="mx-1 h-3.5 w-px bg-slate-200" />
                <QuickSelect onClick={onClearSelection}>
                  Clear <span className="tabular">({selectedIds.size})</span>
                </QuickSelect>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Loading skeleton */}
      {isLoading && (
        <div className={gridClass} aria-busy="true" aria-label="Loading accounts from Odoo">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="bg-white rounded-xl ring-1 ring-slate-200/80 p-4 space-y-3">
              <div className="flex items-start gap-3">
                <span className="w-4 h-4 rounded bg-slate-200/70 animate-pulse" />
                <div className="flex-1 space-y-1.5">
                  <span className="block h-4 w-3/4 rounded bg-slate-200/70 animate-pulse" />
                  <span className="block h-3 w-1/3 rounded bg-slate-100 animate-pulse" />
                </div>
                <span className="h-5 w-16 rounded bg-slate-100 animate-pulse" />
              </div>
              <span className="block h-14 rounded-lg bg-slate-100 animate-pulse" />
              <span className="block h-3 w-2/3 rounded bg-slate-100 animate-pulse" />
              <span className="block h-3 w-1/2 rounded bg-slate-100 animate-pulse" />
            </div>
          ))}
        </div>
      )}

      {/* Empty state */}
      {!isLoading && filteredCustomers.length === 0 && (
        <div className="py-16 flex flex-col items-center text-center bg-white rounded-xl ring-1 ring-slate-200/80">
          <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-400 flex items-center justify-center">
            <SearchX className="w-5 h-5" />
          </div>
          <p className="mt-3 text-[14px] font-medium text-slate-800">No companies match</p>
          <p className="mt-1 text-[13px] text-slate-500 max-w-sm">
            {customers.length === 0
              ? "Odoo returned no accounts with an outstanding balance for this cycle."
              : "Try a different search term or status filter."}
          </p>
          {(searchTerm || statusFilter !== "all") && (
            <button
              type="button"
              onClick={() => {
                setSearchTerm("");
                setStatusFilter("all");
              }}
              className="mt-4 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[13px] font-medium text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50 transition"
            >
              <X className="w-3.5 h-3.5" />
              Clear filters
            </button>
          )}
        </div>
      )}

      {/* Cards view */}
      {!isLoading && viewMode === "cards" && filteredCustomers.length > 0 && (
        <div className="space-y-6">
          {showPinnedUnsent && (
            <div className="space-y-3 animate-fade-up">
              <SectionHeader
                dot="bg-amber-500"
                title="Needs dispatch"
                count={unsentCustomers.length}
                subtitle={`Invoices older than 30 days and no statement sent for ${periodLabel || "this month"}.`}
                action={
                  <button
                    type="button"
                    onClick={handleSelectUnsentOnly}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12.5px] font-medium text-amber-900 bg-amber-100/80 hover:bg-amber-100 ring-1 ring-inset ring-amber-600/20 active:translate-y-px transition"
                  >
                    Select all <span className="tabular">{unsentCustomers.length}</span>
                  </button>
                }
              />
              <div className={gridClass}>{unsentCustomers.map(renderCard)}</div>
            </div>
          )}

          {showPinnedUnsent ? (
            otherCustomers.length > 0 && (
              <div className="space-y-3">
                <SectionHeader dot="bg-slate-300" title="Delivered and other accounts" count={otherCustomers.length} />
                <div className={gridClass}>{otherCustomers.map(renderCard)}</div>
              </div>
            )
          ) : (
            <div className={gridClass}>{filteredCustomers.map(renderCard)}</div>
          )}
        </div>
      )}

      {/* Table view */}
      {!isLoading && viewMode === "table" && filteredCustomers.length > 0 && (
        <div className="bg-white rounded-xl ring-1 ring-slate-200/80 shadow-[0_1px_2px_rgb(15_23_42/0.04)] overflow-hidden">
          <div tabIndex={0} role="region" aria-label="Companies on credit" className="overflow-x-auto">
            <table className="min-w-full text-[13px]">
              <thead className="bg-slate-50/80 text-[12px] text-slate-500 border-b border-slate-200">
                <tr>
                  <th scope="col" className="py-2.5 pl-4 pr-2 w-10 text-left">
                    <input
                      type="checkbox"
                      checked={allFilteredSelected}
                      onChange={handleMasterCheckbox}
                      aria-label="Select all filtered companies"
                      className="h-4 w-4 rounded border-slate-300 accent-teal-700"
                    />
                  </th>
                  <th scope="col" className="py-2.5 px-3 text-left font-medium">Company</th>
                  <th scope="col" className="py-2.5 px-3 text-right font-medium">Balance (AED)</th>
                  <th scope="col" className="py-2.5 px-3 text-right font-medium">Overdue (AED)</th>
                  <th scope="col" className="py-2.5 px-3 text-right font-medium">Credit Limit</th>
                  <th scope="col" className="py-2.5 px-3 text-left font-medium">Payment Terms</th>
                  <th scope="col" className="py-2.5 px-3 text-left font-medium">Recipients</th>
                  <th scope="col" className="py-2.5 px-3 text-left font-medium">Status</th>
                  <th scope="col" className="py-2.5 pl-3 pr-4 text-right font-medium">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredCustomers.map((c, idx) => {
                  const isSelected = selectedIds.has(c.outstanding_id);
                  const isOverdue = (c.overdue_amount || 0) > 0;
                  const emails = parseEmailList(c.email);
                  const state = getDeliveryState(c, emails.length > 0);
                  const isSkippedCustomer = isSkipped(c);
                  const canSelectCustomer = emails.length > 0 && !isSkippedCustomer;
                  const isFirstOther =
                    showPinnedUnsent && idx === unsentCustomers.length && otherCustomers.length > 0;

                  return (
                    <React.Fragment key={c.outstanding_id}>
                      {showPinnedUnsent && idx === 0 && (
                        <GroupRow dot="bg-amber-500" label="Needs dispatch" count={unsentCustomers.length} />
                      )}
                      {isFirstOther && (
                        <GroupRow dot="bg-slate-300" label="Delivered and other accounts" count={otherCustomers.length} />
                      )}
                      <tr
                        onClick={() => canSelectCustomer && onToggleCustomer(c.outstanding_id)}
                        className={`transition-colors ${canSelectCustomer ? "cursor-pointer" : "cursor-default"} ${
                          isSelected ? "bg-teal-50/60" : isSkippedCustomer ? "bg-purple-50/20" : "hover:bg-slate-50/70"
                        }`}
                      >
                        <td className="py-3 pl-4 pr-2" onClick={(e) => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            checked={isSelected}
                            disabled={!canSelectCustomer}
                            title={isSkippedCustomer ? "SOA skipped for this account" : emails.length === 0 ? "Missing email in Odoo" : undefined}
                            onChange={() => canSelectCustomer && onToggleCustomer(c.outstanding_id)}
                            aria-label={`Select ${c.customer_name}`}
                            className="h-4 w-4 rounded border-slate-300 accent-teal-700 disabled:opacity-30 cursor-pointer"
                          />
                        </td>
                        <td className="py-3 px-3">
                          <div className="font-medium text-slate-900">{c.customer_name}</div>
                          <div className="text-[11.5px] text-slate-400 font-mono">
                            #{c.outstanding_id} · partner {c.partner_id}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-right font-medium text-slate-900 tabular whitespace-nowrap">
                          {formatAmount(c.outstanding_balance)}
                        </td>
                        <td className="py-3 px-3 text-right tabular whitespace-nowrap">
                          {isOverdue ? (
                            <span className="font-medium text-rose-700">{formatAmount(c.overdue_amount)}</span>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="py-3 px-3 text-right tabular whitespace-nowrap">
                          {c.credit_limit && c.credit_limit > 0 ? (
                            <span
                              className={`font-medium ${
                                c.outstanding_balance > c.credit_limit ? "text-rose-700" : "text-slate-800"
                              }`}
                            >
                              {formatAmount(c.credit_limit)}
                            </span>
                          ) : (
                            <span className="text-slate-400 text-[12px]">Not set</span>
                          )}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap text-[12px]">
                          <span className={c.payment_terms ? "font-medium text-slate-800" : "text-slate-400"}>
                            {c.payment_terms || "Not set"}
                          </span>
                        </td>
                        <td className="py-3 px-3 font-mono text-[11.5px] text-slate-600">
                          {emails.length === 0 ? (
                            <span className="flex items-center gap-1 font-sans text-[12px] text-rose-600">
                              <AlertCircle className="w-3.5 h-3.5 flex-shrink-0" />
                              Missing in Odoo
                            </span>
                          ) : (
                            <div className="max-w-xs space-y-0.5">
                              {(c.to_emails && c.to_emails.length > 0
                                ? [
                                    ...c.to_emails.map((e) => ({ email: e, role: "to" as const })),
                                    ...(c.cc_emails || []).map((e) => ({ email: e, role: "cc" as const })),
                                  ]
                                : emails.map((em, i) => ({ email: em, role: i === 0 ? ("to" as const) : ("cc" as const) }))
                              ).map((item, i) => (
                                <div key={i} className="truncate flex items-center gap-1.5">
                                  {emails.length > 1 && (
                                    <span
                                      className={`inline-block px-1 py-0.2 rounded text-[9px] font-sans font-bold uppercase tracking-wider flex-shrink-0 ${
                                        item.role === "to" ? "bg-sky-100 text-sky-800" : "bg-purple-100 text-purple-800"
                                      }`}
                                    >
                                      {item.role === "to" ? "To" : "Cc"}
                                    </span>
                                  )}
                                  <span className="truncate" title={item.email}>
                                    {item.email}
                                    <span className="text-teal-600">;</span>
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-3">
                          <div className="flex flex-col items-start gap-0.5">
                            <StatusBadge state={state} />
                            {state === "delivered" && c.last_email_date ? (
                              <span className="text-[11px] text-slate-400 font-mono">{c.last_email_date.split(" ")[0]}</span>
                            ) : (state === "unsent" || state === "current") &&
                              typeof c.oldest_invoice_age_days === "number" &&
                              c.oldest_invoice_age_days > 0 ? (
                              <span className="text-[11px] text-slate-400 tabular">
                                oldest {c.oldest_invoice_age_days}d
                              </span>
                            ) : null}
                          </div>
                        </td>
                        <td className="py-3 pl-3 pr-4" onClick={(e) => e.stopPropagation()}>
                          <div className="flex items-center justify-end gap-0.5">
                            <RowAction onClick={() => onViewInvoices(c.outstanding_id)}>Invoices</RowAction>
                            <RowAction onClick={() => onPreviewEmail(c.outstanding_id)}>Preview</RowAction>
                          </div>
                        </td>
                      </tr>
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}

function QuickSelect({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="px-2 py-1 rounded-md font-medium text-slate-700 hover:text-teal-800 hover:bg-teal-50 transition"
    >
      {children}
    </button>
  );
}

function RowAction({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="px-2 py-1 rounded-md text-[12px] font-medium text-slate-600 hover:text-teal-800 hover:bg-teal-50 transition"
    >
      {children}
    </button>
  );
}

function SectionHeader({
  dot,
  title,
  count,
  subtitle,
  action,
}: {
  dot: string;
  title: string;
  count: number;
  subtitle?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3 px-1">
      <div>
        <h3 className="flex items-center gap-2 text-[14px] font-semibold tracking-tight text-slate-900">
          <span className={`w-2 h-2 rounded-full ${dot}`} />
          {title}
          <span className="text-slate-400 font-normal tabular">{count}</span>
        </h3>
        {subtitle && <p className="mt-0.5 ml-4 text-[12.5px] text-slate-500">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

function GroupRow({ dot, label, count }: { dot: string; label: string; count: number }) {
  return (
    <tr className="bg-slate-50/60">
      <td colSpan={9} className="py-1.5 px-4">
        <span className="flex items-center gap-2 text-[12px] font-medium text-slate-600">
          <span className={`w-1.5 h-1.5 rounded-full ${dot}`} />
          {label}
          <span className="text-slate-400 tabular">{count}</span>
        </span>
      </td>
    </tr>
  );
}
