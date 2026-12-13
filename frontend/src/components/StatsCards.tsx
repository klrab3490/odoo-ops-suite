"use client";

import React from "react";
import { AuditSummary, CustomerAuditItem } from "@/types/odoo";
import { formatAmount } from "@/lib/format";

interface StatsCardsProps {
  summary: AuditSummary | null;
  customers: CustomerAuditItem[];
  isLoading: boolean;
}

function Skeleton({ className = "" }: { className?: string }) {
  return <span className={`block rounded-md bg-slate-200/70 animate-pulse ${className}`} />;
}

function Tile({
  label,
  accent,
  children,
  footer,
}: {
  label: string;
  accent?: string;
  children: React.ReactNode;
  footer: React.ReactNode;
}) {
  return (
    <div className="relative bg-white rounded-xl ring-1 ring-slate-200/80 shadow-[0_1px_2px_rgb(15_23_42/0.04)] px-5 pt-4 pb-4 overflow-hidden">
      {accent && <span className={`absolute left-0 top-4 bottom-4 w-[3px] rounded-r-full ${accent}`} />}
      <p className="text-[12.5px] font-medium text-slate-500">{label}</p>
      <div className="mt-1.5 min-h-[34px] flex items-baseline gap-2">{children}</div>
      <div className="mt-2 text-[12.5px] text-slate-500">{footer}</div>
    </div>
  );
}

export function StatsCards({ summary, customers, isLoading }: StatsCardsProps) {
  const totalCustomers =
    summary?.total_outstanding_customers ??
    summary?.total_customers ??
    customers.length;

  const deliveredCount =
    summary?.successfully_delivered_count ??
    summary?.delivered_count ??
    customers.filter((c) => c.is_delivered).length;

  const unsentCount =
    summary?.not_sent_count ??
    summary?.unsent_count ??
    customers.filter((c) => c.status === "unsent" && c.email).length;

  const missingEmailCount =
    summary?.missing_email_count ??
    customers.filter((c) => !c.email).length;

  const skippedCount =
    summary?.skipped_count ??
    customers.filter((c) => c.status === "skipped" || c.is_skipped).length;

  const totalOutstanding =
    summary?.total_outstanding_amount ??
    customers.reduce((sum, c) => sum + (c.outstanding_balance || 0), 0);

  const totalOverdue =
    summary?.total_overdue_amount ??
    customers.reduce((sum, c) => sum + (c.overdue_amount || 0), 0);

  const overdueCount = customers.filter((c) => (c.overdue_amount || 0) > 0).length;

  const deliveryRate =
    summary?.delivery_rate_percentage ??
    (totalCustomers > 0 ? Math.round((deliveredCount / totalCustomers) * 100) : 0);

  const overdueShare = totalOutstanding > 0 ? (totalOverdue / totalOutstanding) * 100 : 0;

  return (
    <section aria-label="Summary" className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
      <Tile
        label="Total to collect"
        footer={
          isLoading ? (
            <Skeleton className="h-3.5 w-32" />
          ) : (
            <>
              <span className="font-medium text-slate-800 tabular">{totalCustomers}</span> companies on credit
            </>
          )
        }
      >
        {isLoading ? (
          <Skeleton className="h-7 w-44" />
        ) : (
          <>
            <span className="text-[13px] font-medium text-slate-400">AED</span>
            <span className="text-[26px] leading-none font-semibold tracking-tight text-slate-900 tabular">
              {formatAmount(totalOutstanding)}
            </span>
          </>
        )}
      </Tile>

      <Tile
        label="Overdue past terms"
        accent="bg-rose-500"
        footer={
          isLoading ? (
            <Skeleton className="h-3.5 w-40" />
          ) : (
            <div className="flex items-center gap-2.5">
              <div className="h-1 flex-1 rounded-full bg-slate-100 overflow-hidden">
                <div className="h-full rounded-full bg-rose-500" style={{ width: `${Math.min(overdueShare, 100)}%` }} />
              </div>
              <span className="whitespace-nowrap">
                <span className="font-medium text-rose-700 tabular">{overdueCount}</span> accounts ·{" "}
                <span className="tabular">{Math.round(overdueShare)}%</span>
              </span>
            </div>
          )
        }
      >
        {isLoading ? (
          <Skeleton className="h-7 w-40" />
        ) : (
          <>
            <span className="text-[13px] font-medium text-rose-400">AED</span>
            <span className="text-[26px] leading-none font-semibold tracking-tight text-rose-700 tabular">
              {formatAmount(totalOverdue)}
            </span>
          </>
        )}
      </Tile>

      <Tile
        label="Statements delivered"
        accent="bg-emerald-500"
        footer={
          isLoading ? (
            <Skeleton className="h-3.5 w-36" />
          ) : (
            <div className="flex items-center gap-2.5">
              <div className="h-1 flex-1 rounded-full bg-slate-100 overflow-hidden">
                <div className="h-full rounded-full bg-emerald-500" style={{ width: `${Math.min(deliveryRate, 100)}%` }} />
              </div>
              <span className="whitespace-nowrap">
                <span className="font-medium text-emerald-700 tabular">{deliveryRate}%</span> delivery rate
              </span>
            </div>
          )
        }
      >
        {isLoading ? (
          <Skeleton className="h-7 w-16" />
        ) : (
          <>
            <span className="text-[26px] leading-none font-semibold tracking-tight text-slate-900 tabular">
              {deliveredCount}
            </span>
            <span className="text-[13px] text-slate-400 tabular">of {totalCustomers}</span>
          </>
        )}
      </Tile>

      <Tile
        label="Unsent statements, over 30 days"
        accent={unsentCount > 0 ? "bg-amber-500" : undefined}
        footer={
          isLoading ? (
            <Skeleton className="h-3.5 w-36" />
          ) : missingEmailCount > 0 ? (
            <>
              <span className="font-medium text-slate-800 tabular">{missingEmailCount}</span> more have no email
              {skippedCount > 0 && (
                <> · <span className="font-medium text-purple-700 tabular">{skippedCount}</span> skipped</>
              )}
            </>
          ) : skippedCount > 0 ? (
            <>
              <span className="font-medium text-purple-700 tabular">{skippedCount}</span> account{skippedCount === 1 ? "" : "s"} skipped SOA
            </>
          ) : (
            "Every account has an email on file"
          )
        }
      >
        {isLoading ? (
          <Skeleton className="h-7 w-16" />
        ) : (
          <>
            <span
              className={`text-[26px] leading-none font-semibold tracking-tight tabular ${
                unsentCount > 0 ? "text-amber-700" : "text-slate-900"
              }`}
            >
              {unsentCount}
            </span>
            {unsentCount > 0 && (
              <span className="text-[11px] font-medium px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-600/20">
                Needs dispatch
              </span>
            )}
          </>
        )}
      </Tile>
    </section>
  );
}
