"use client";

import React, { useEffect, useState } from "react";
import { X, Loader2, Calendar } from "lucide-react";
import { CustomerDetailResponse } from "@/types/odoo";
import { fetchCustomerOutstandingLines } from "@/lib/api";

interface InvoicesModalProps {
  outstandingId: number | null;
  onClose: () => void;
  onError: (msg: string) => void;
}

export function InvoicesModal({ outstandingId, onClose, onError }: InvoicesModalProps) {
  const [data, setData] = useState<CustomerDetailResponse | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    if (!outstandingId) {
      setData(null);
      return;
    }

    let isMounted = true;
    setIsLoading(true);

    fetchCustomerOutstandingLines(outstandingId)
      .then((res) => {
        if (isMounted) {
          setData(res);
          setIsLoading(false);
        }
      })
      .catch((err) => {
        if (isMounted) {
          onError("Failed to fetch customer invoices: " + err.message);
          setIsLoading(false);
        }
      });

    return () => {
      isMounted = false;
    };
  }, [outstandingId, onError]);

  if (!outstandingId) return null;

  return (
    <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-2xl max-w-5xl w-full max-h-[90vh] flex flex-col overflow-hidden border border-slate-200 animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between">
          <div>
            <h3 className="font-bold text-sm">
              {data ? `${data.customer_name} (Invoices Breakdown)` : `Loading Account #${outstandingId}...`}
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Itemized open invoices and credit delay details
            </p>
          </div>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Financial Summary Cards */}
        <div className="px-6 py-3.5 bg-slate-50 border-b border-slate-200 grid grid-cols-3 gap-3 text-xs">
          <div className="bg-white p-3 rounded-xl border border-slate-200">
            <div className="text-[10px] text-slate-500 uppercase font-semibold">Total to Pay Us</div>
            <div className="text-base font-bold font-mono text-slate-900 mt-0.5">
              {isLoading
                ? "AED ..."
                : `AED ${(data?.outstanding_amount || 0).toLocaleString("en-US", {
                    minimumFractionDigits: 2,
                  })}`}
            </div>
          </div>
          <div className="bg-white p-3 rounded-xl border border-rose-200 bg-rose-50/30">
            <div className="text-[10px] text-rose-600 uppercase font-semibold">Overdue Past Credit</div>
            <div className="text-base font-bold font-mono text-rose-700 mt-0.5">
              {isLoading
                ? "AED ..."
                : `AED ${(data?.overdue_amount || 0).toLocaleString("en-US", {
                    minimumFractionDigits: 2,
                  })}`}
            </div>
          </div>
          <div className="bg-white p-3 rounded-xl border border-slate-200">
            <div className="text-[10px] text-slate-500 uppercase font-semibold">Original Invoiced Total</div>
            <div className="text-base font-bold font-mono text-slate-700 mt-0.5">
              {isLoading
                ? "AED ..."
                : `AED ${(data?.original_amount || 0).toLocaleString("en-US", {
                    minimumFractionDigits: 2,
                  })}`}
            </div>
          </div>
        </div>

        {/* Monthly Summary Badges */}
        {data && data.monthly_breakdown && data.monthly_breakdown.length > 0 && (
          <div className="px-6 py-2.5 bg-indigo-50/40 border-b border-slate-200 flex flex-wrap items-center gap-2 text-xs">
            <span className="text-[11px] font-bold text-indigo-900 uppercase tracking-wider mr-1 flex items-center space-x-1">
              <Calendar className="w-3.5 h-3.5 text-indigo-600" />
              <span>Monthly Pending:</span>
            </span>
            {data.monthly_breakdown.map((m) => (
              <span
                key={m.month_key}
                className="inline-flex items-center px-2.5 py-1 rounded-lg text-xs font-semibold bg-white border border-indigo-200 text-slate-800 shadow-2xs"
              >
                {m.month_label}:
                <strong className="ml-1 text-indigo-700 font-mono">
                  AED {m.total_pending.toLocaleString("en-US", { minimumFractionDigits: 2 })}
                </strong>
                <span className="ml-1.5 text-[10px] text-slate-500">({m.percentage_of_total}%)</span>
              </span>
            ))}
          </div>
        )}

        {/* Invoices Table Body */}
        <div className="p-6 overflow-y-auto space-y-4 text-xs flex-1">
          {isLoading && (
            <div className="py-12 flex flex-col items-center justify-center space-y-2 text-slate-500">
              <Loader2 className="w-6 h-6 animate-spin text-teal-600" />
              <p className="font-medium">Fetching invoice line items from Odoo...</p>
            </div>
          )}

          {!isLoading && data && (
            <div className="overflow-x-auto border border-slate-200 rounded-xl shadow-2xs">
              <table className="min-w-full divide-y divide-slate-200 text-xs">
                <thead className="bg-slate-100 font-semibold text-slate-700">
                  <tr>
                    <th className="py-2.5 px-3 text-left">Invoice #</th>
                    <th className="py-2.5 px-3 text-left">Invoice Date</th>
                    <th className="py-2.5 px-3 text-left">Due Date</th>
                    <th className="py-2.5 px-3 text-right">Invoiced Amount</th>
                    <th className="py-2.5 px-3 text-right">Balance Due</th>
                    <th className="py-2.5 px-3 text-center">Credit Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {data.invoices.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-6 text-center text-slate-400">
                        No open invoice line items found.
                      </td>
                    </tr>
                  ) : (
                    data.invoices.map((inv) => (
                      <tr key={inv.invoice_id} className="hover:bg-slate-50/80 transition">
                        <td className="py-2.5 px-3 font-semibold text-slate-900">{inv.invoice_number}</td>
                        <td className="py-2.5 px-3 text-slate-600">{inv.invoice_date || "-"}</td>
                        <td className="py-2.5 px-3 text-slate-600">{inv.due_date || "-"}</td>
                        <td className="py-2.5 px-3 text-right font-mono text-slate-600">
                          AED {(inv.invoice_amount || 0).toLocaleString("en-US", { minimumFractionDigits: 2 })}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold text-slate-900">
                          AED {(inv.outstanding_amount || 0).toLocaleString("en-US", { minimumFractionDigits: 2 })}
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          {inv.is_overdue ? (
                            <span className="bg-rose-50 text-rose-700 px-2 py-0.5 rounded text-[10px] font-bold border border-rose-200">
                              {inv.days_overdue} Days Overdue
                            </span>
                          ) : (
                            <span className="bg-blue-50 text-blue-700 px-2 py-0.5 rounded text-[10px] font-medium border border-blue-200">
                              Current
                            </span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3 bg-slate-50 border-t border-slate-200 flex justify-end text-xs">
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-white border border-slate-300 text-slate-700 font-semibold hover:bg-slate-100 transition shadow-2xs"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
