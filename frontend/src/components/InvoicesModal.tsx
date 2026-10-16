"use client";

import React, { useEffect, useState } from "react";
import { FileText } from "lucide-react";
import { CustomerDetailResponse } from "@/types/odoo";
import { fetchCustomerOutstandingLines } from "@/lib/api";
import { formatAmount } from "@/lib/format";
import { Dialog, buttonStyles } from "./Dialog";

interface InvoicesModalProps {
  outstandingId: number | null;
  onClose: () => void;
  onError: (msg: string) => void;
}

export function InvoicesModal({ outstandingId, onClose, onError }: InvoicesModalProps) {
  const [fetchedData, setFetchedData] = useState<CustomerDetailResponse | null>(null);

  useEffect(() => {
    if (!outstandingId) return;

    let isMounted = true;

    fetchCustomerOutstandingLines(outstandingId)
      .then((res) => {
        if (isMounted) {
          setFetchedData(res);
        }
      })
      .catch((err) => {
        if (isMounted) {
          onError("Failed to fetch customer invoices: " + err.message);
        }
      });

    return () => {
      isMounted = false;
    };
  }, [outstandingId, onError]);

  const data = fetchedData?.outstanding_id === outstandingId ? fetchedData : null;
  const isLoading = !data;

  const summary = [
    { label: "Balance", value: data?.outstanding_amount, tone: "text-slate-900" },
    { label: "Overdue", value: data?.overdue_amount, tone: (data?.overdue_amount || 0) > 0 ? "text-rose-700" : "text-slate-900" },
    { label: "Originally invoiced", value: data?.original_amount, tone: "text-slate-500" },
  ];

  return (
    <Dialog
      open={Boolean(outstandingId)}
      onClose={onClose}
      size="max-w-5xl"
      icon={<FileText className="w-[18px] h-[18px]" />}
      title={data ? data.customer_name : `Account #${outstandingId}`}
      description="Open invoices and how long each is past its credit terms"
      footer={
        <button type="button" onClick={onClose} className={buttonStyles.secondary}>
          Close
        </button>
      }
    >
      {/* Summary */}
      <div className="grid grid-cols-3 divide-x divide-slate-100 border-b border-slate-100">
        {summary.map((s) => (
          <div key={s.label} className="px-6 py-3.5">
            <div className="text-[12px] text-slate-500">{s.label}</div>
            {isLoading ? (
              <span className="mt-1.5 block h-5 w-28 rounded bg-slate-100 animate-pulse" />
            ) : (
              <div className={`mt-0.5 text-[18px] font-semibold tracking-tight tabular ${s.tone}`}>
                <span className="text-[11px] font-medium text-slate-400 mr-1">AED</span>
                {formatAmount(s.value)}
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Monthly chips */}
      {data && data.monthly_breakdown && data.monthly_breakdown.length > 0 && (
        <div className="px-6 py-2.5 border-b border-slate-100 flex flex-wrap items-center gap-1.5">
          <span className="text-[12px] text-slate-500 mr-1">By month</span>
          {data.monthly_breakdown.map((m) => (
            <span
              key={m.month_key}
              className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-slate-50 ring-1 ring-inset ring-slate-200/80 text-[12px] text-slate-700"
            >
              {m.month_label}
              <span className="font-medium text-slate-900 tabular">{formatAmount(m.total_pending)}</span>
              <span className="text-slate-400 tabular">{m.percentage_of_total}%</span>
            </span>
          ))}
        </div>
      )}

      {/* Invoices table */}
      <div className="overflow-y-auto flex-1 scroll-quiet">
        {isLoading ? (
          <div className="p-6 space-y-2.5" aria-busy="true">
            {Array.from({ length: 6 }).map((_, i) => (
              <span key={i} className="block h-9 rounded-lg bg-slate-100/80 animate-pulse" />
            ))}
          </div>
        ) : (
          <table className="min-w-full text-[13px]">
            <thead className="sticky top-0 bg-white/95 backdrop-blur text-[12px] text-slate-500 border-b border-slate-200">
              <tr>
                <th className="py-2.5 pl-6 pr-3 text-left font-medium">Invoice</th>
                <th className="py-2.5 px-3 text-left font-medium">Invoice date</th>
                <th className="py-2.5 px-3 text-left font-medium">Due date</th>
                <th className="py-2.5 px-3 text-right font-medium">Invoiced (AED)</th>
                <th className="py-2.5 px-3 text-right font-medium">Balance due (AED)</th>
                <th className="py-2.5 pl-3 pr-6 text-left font-medium">Credit status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.invoices.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-500">
                    No open invoices for this account.
                  </td>
                </tr>
              ) : (
                data.invoices.map((inv) => (
                  <tr key={inv.invoice_id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-2.5 pl-6 pr-3 font-medium text-slate-900 font-mono text-[12.5px]">{inv.invoice_number}</td>
                    <td className="py-2.5 px-3 text-slate-600 tabular">{inv.invoice_date || "—"}</td>
                    <td className="py-2.5 px-3 text-slate-600 tabular">{inv.due_date || "—"}</td>
                    <td className="py-2.5 px-3 text-right text-slate-500 tabular">{formatAmount(inv.invoice_amount)}</td>
                    <td className="py-2.5 px-3 text-right font-medium text-slate-900 tabular">
                      {formatAmount(inv.outstanding_amount)}
                    </td>
                    <td className="py-2.5 pl-3 pr-6">
                      {inv.is_overdue ? (
                        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11.5px] font-medium bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-600/15 tabular">
                          <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />
                          {inv.days_overdue} days overdue
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11.5px] font-medium bg-slate-100 text-slate-600 ring-1 ring-inset ring-slate-500/15">
                          <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
                          Current
                        </span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        )}
      </div>
    </Dialog>
  );
}
