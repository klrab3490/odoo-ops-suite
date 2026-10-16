"use client";

import React from "react";
import { Wallet, AlertOctagon, CheckCircle2, Clock } from "lucide-react";
import { AuditSummary, CustomerAuditItem } from "@/types/odoo";

interface StatsCardsProps {
  summary: AuditSummary | null;
  customers: CustomerAuditItem[];
  isLoading: boolean;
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

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
      {/* 1. Total to Collect */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200/90 shadow-xs flex items-center justify-between hover:shadow-md transition">
        <div>
          <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
            Total to Collect
          </p>
          <p className="text-2xl font-bold font-mono text-slate-900 mt-1">
            {isLoading
              ? "AED ..."
              : `AED ${totalOutstanding.toLocaleString("en-US", {
                  minimumFractionDigits: 2,
                })}`}
          </p>
          <div className="flex items-center space-x-1.5 text-xs text-slate-500 mt-1">
            <span className="font-bold text-slate-800">{isLoading ? "--" : totalCustomers}</span>
            <span>companies on credit</span>
          </div>
        </div>
        <div className="w-12 h-12 bg-teal-50 rounded-2xl flex items-center justify-center text-teal-600 border border-teal-100 flex-shrink-0">
          <Wallet className="w-6 h-6" />
        </div>
      </div>

      {/* 2. Overdue Past Credit */}
      <div className="bg-white p-5 rounded-2xl border border-rose-200 bg-rose-50/25 shadow-xs flex items-center justify-between hover:shadow-md transition">
        <div>
          <p className="text-[11px] font-bold text-rose-700 uppercase tracking-wider">
            Overdue Past Terms
          </p>
          <p className="text-2xl font-bold font-mono text-rose-700 mt-1">
            {isLoading
              ? "AED ..."
              : `AED ${totalOverdue.toLocaleString("en-US", {
                  minimumFractionDigits: 2,
                })}`}
          </p>
          <p className="text-xs text-rose-600 font-medium mt-1">
            <span className="font-bold">{isLoading ? "--" : overdueCount}</span> accounts past agreed terms
          </p>
        </div>
        <div className="w-12 h-12 bg-rose-100/80 rounded-2xl flex items-center justify-center text-rose-600 border border-rose-200 flex-shrink-0">
          <AlertOctagon className="w-6 h-6" />
        </div>
      </div>

      {/* 3. Delivery Rate */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200/90 shadow-xs flex items-center justify-between hover:shadow-md transition">
        <div>
          <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
            Statements Delivered
          </p>
          <div className="flex items-baseline space-x-2 mt-1">
            <span className="text-2xl font-bold font-mono text-emerald-700">
              {isLoading ? "--" : deliveredCount}
            </span>
            <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200">
              {isLoading ? "--%" : `${deliveryRate}%`} rate
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Verified in Odoo chatter &amp; queue
          </p>
        </div>
        <div className="w-12 h-12 bg-emerald-50 rounded-2xl flex items-center justify-center text-emerald-600 border border-emerald-100 flex-shrink-0">
          <CheckCircle2 className="w-6 h-6" />
        </div>
      </div>

      {/* 4. Action Required (Unsent Customers) */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200/90 shadow-xs flex items-center justify-between hover:shadow-md transition">
        <div>
          <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
            Unsent Statements (&gt; 30d)
          </p>
          <div className="flex items-baseline space-x-2 mt-1">
            <span className="text-2xl font-bold font-mono text-amber-700">
              {isLoading ? "--" : unsentCount}
            </span>
            {unsentCount > 0 && (
              <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-300">
                Action Needed
              </span>
            )}
          </div>
          <p className="text-xs text-amber-800/80 font-medium mt-1">
            {isLoading ? "--" : `${unsentCount} pending (>30d)`} &bull; {isLoading ? "--" : `${missingEmailCount} missing email`}
          </p>
        </div>
        <div className="w-12 h-12 bg-amber-50 rounded-2xl flex items-center justify-center text-amber-600 border border-amber-200 flex-shrink-0">
          <Clock className="w-6 h-6" />
        </div>
      </div>
    </div>
  );
}
