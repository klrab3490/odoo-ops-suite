"use client";

import React, { useEffect, useState } from "react";
import { FileText, ShieldCheck, Receipt, CheckCircle2 } from "lucide-react";
import { CustomerDetailResponse } from "@/types/odoo";
import { fetchCustomerOutstandingLines } from "@/lib/api";
import { formatAmount } from "@/lib/format";
import { Dialog, buttonStyles } from "./Dialog";
import { PriceComparisonView } from "./PriceComparisonView";

interface InvoicesModalProps {
  outstandingId: number | null;
  partnerId?: number | null;
  onClose: () => void;
  onError: (msg: string) => void;
  onOpenPricelist?: (pricelistId: number) => void;
}

export function InvoicesModal({
  outstandingId,
  partnerId,
  onClose,
  onError,
  onOpenPricelist,
}: InvoicesModalProps) {
  const [fetchedData, setFetchedData] = useState<CustomerDetailResponse | null>(null);
  const [modalTab, setModalTab] = useState<"invoices" | "pricelist_check">("invoices");
  const [prevId, setPrevId] = useState<number | null>(outstandingId);

  if (prevId !== outstandingId) {
    setPrevId(outstandingId);
    setModalTab("invoices");
  }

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

  const hasPayments = Boolean(data?.payments && data.payments.length > 0);
  const summary = [
    { label: hasPayments ? "Net balance" : "Balance", value: data?.outstanding_amount, tone: "text-slate-900", prefix: "AED" },
    {
      label: "Overdue",
      value: data?.overdue_amount,
      tone: (data?.overdue_amount || 0) > 0 ? "text-rose-700" : "text-slate-900",
      prefix: "AED",
    },
    {
      label: hasPayments ? "Payments made" : "Originally invoiced",
      value: hasPayments ? data?.total_payments : data?.original_amount,
      tone: hasPayments ? "text-emerald-700" : "text-slate-500",
      prefix: hasPayments ? "-AED" : "AED",
    },
  ];

  return (
    <Dialog
      open={Boolean(outstandingId)}
      onClose={onClose}
      size="max-w-5xl"
      icon={<FileText className="w-[18px] h-[18px]" />}
      title={data ? data.customer_name : `Account #${outstandingId}`}
      description="Open invoices and price verification against customer price list"
      footer={
        <button type="button" onClick={onClose} className={buttonStyles.secondary}>
          Close
        </button>
      }
    >
      {/* Sub-tab Navigation */}
      <div className="flex items-center gap-1 border-b border-slate-200 px-6 pt-2 bg-slate-50/50">
        <button
          type="button"
          onClick={() => setModalTab("invoices")}
          className={`flex items-center gap-2 px-3.5 py-2 text-[13px] font-medium border-b-2 transition -mb-px ${
            modalTab === "invoices"
              ? "border-teal-600 text-teal-700 bg-white rounded-t"
              : "border-transparent text-slate-500 hover:text-slate-800"
          }`}
        >
          <FileText className="w-3.5 h-3.5" />
          Open invoices
          {data && (
            <span className="px-1.5 py-0.5 rounded-full text-[11px] bg-slate-100 text-slate-600 font-mono">
              {data.invoices.length}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => setModalTab("pricelist_check")}
          className={`flex items-center gap-2 px-3.5 py-2 text-[13px] font-medium border-b-2 transition -mb-px ${
            modalTab === "pricelist_check"
              ? "border-teal-600 text-teal-700 bg-white rounded-t"
              : "border-transparent text-slate-500 hover:text-slate-800"
          }`}
        >
          <ShieldCheck className="w-3.5 h-3.5 text-teal-600" />
          Price list verification
          <span className="px-1.5 py-0.5 rounded-full text-[10.5px] font-medium bg-teal-100 text-teal-800">
            Compare prices
          </span>
        </button>
      </div>

      {modalTab === "pricelist_check" ? (
        <div className="overflow-y-auto flex-1 scroll-quiet">
          <PriceComparisonView
            partnerId={partnerId || undefined}
            compact={true}
            onOpenPricelist={onOpenPricelist}
            onToast={(msg, type) => (type === "error" ? onError(msg) : undefined)}
          />
        </div>
      ) : (
        <>
          {/* Summary */}
          <div className="grid grid-cols-3 divide-x divide-slate-100 border-b border-slate-100">
            {summary.map((s) => (
              <div key={s.label} className="px-6 py-3.5">
                <div className="text-[12px] text-slate-500">{s.label}</div>
                {isLoading ? (
                  <span className="mt-1.5 block h-5 w-28 rounded bg-slate-100 animate-pulse" />
                ) : (
                  <div className={`mt-0.5 text-[18px] font-semibold tracking-tight tabular ${s.tone}`}>
                    <span className="text-[11px] font-medium text-slate-400 mr-1">{s.prefix || "AED"}</span>
                    {formatAmount(s.value)}
                  </div>
                )}
              </div>
            ))}
          </div>

          {/* Credit limit & payment terms */}
          {!isLoading && data && (
            <div className="grid grid-cols-2 divide-x divide-slate-100 border-b border-slate-100 bg-slate-50/60">
              <div className="px-6 py-2.5">
                <div className="text-[11px] text-slate-500">Credit limit</div>
                <div
                  className={`mt-0.5 text-[13px] font-semibold tabular ${
                    data.credit_limit &&
                    data.credit_limit > 0 &&
                    (data.outstanding_amount ?? 0) > data.credit_limit
                      ? "text-rose-700"
                      : data.credit_limit && data.credit_limit > 0
                      ? "text-slate-800"
                      : "text-slate-400 font-normal"
                  }`}
                >
                  {data.credit_limit && data.credit_limit > 0 ? `AED ${formatAmount(data.credit_limit)}` : "Not set"}
                </div>
              </div>
              <div className="px-6 py-2.5">
                <div className="text-[11px] text-slate-500">Payment terms</div>
                <div className={`mt-0.5 text-[13px] ${data.payment_terms ? "font-medium text-slate-800" : "text-slate-400"}`}>
                  {data.payment_terms || "Not set"}
                </div>
              </div>
            </div>
          )}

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
              <>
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
                          <td className="py-2.5 pl-6 pr-3 font-medium text-slate-900 font-mono text-[12.5px]">
                            {inv.invoice_number}
                          </td>
                          <td className="py-2.5 px-3 text-slate-600 tabular">{inv.invoice_date || "—"}</td>
                          <td className="py-2.5 px-3 text-slate-600 tabular">{inv.due_date || "—"}</td>
                          <td className="py-2.5 px-3 text-right text-slate-500 tabular">
                            {formatAmount(inv.invoice_amount)}
                          </td>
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

                {/* Separate Payments Section in Statement Part */}
                {data.payments && data.payments.length > 0 && (
                  <div className="border-t border-slate-200 mt-2 bg-slate-50/30">
                    <div className="px-6 py-2.5 bg-emerald-50/60 border-b border-emerald-100 flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Receipt className="w-3.5 h-3.5 text-emerald-700" />
                        <span className="text-[12.5px] font-semibold text-slate-800">
                          Payments & Credits Received (Statement)
                        </span>
                        <span className="px-1.5 py-0.5 rounded-full text-[10.5px] font-medium bg-emerald-100 text-emerald-800">
                          {data.payments.length} {data.payments.length === 1 ? "payment" : "payments"}
                        </span>
                      </div>
                      <span className="text-[12px] font-semibold text-emerald-700 tabular">
                        Total: -AED {formatAmount(data.total_payments ?? 0)}
                      </span>
                    </div>
                    <table className="min-w-full text-[12.5px]">
                      <thead className="bg-slate-50/80 text-[11.5px] text-slate-500 border-b border-slate-100">
                        <tr>
                          <th className="py-2 pl-6 pr-3 text-left font-medium">Payment Reference</th>
                          <th className="py-2 px-3 text-left font-medium">Date Recorded</th>
                          <th className="py-2 px-3 text-left font-medium">Method</th>
                          <th className="py-2 px-3 text-right font-medium">Amount Paid (AED)</th>
                          <th className="py-2 pl-3 pr-6 text-left font-medium">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {data.payments.map((p) => (
                          <tr key={p.id} className="hover:bg-slate-50/70">
                            <td className="py-2 pl-6 pr-3 font-mono font-medium text-slate-900">{p.payment_number}</td>
                            <td className="py-2 px-3 text-slate-600 tabular">{p.payment_date || p.date || "—"}</td>
                            <td className="py-2 px-3 text-slate-700">{p.method || "Bank Transfer"}</td>
                            <td className="py-2 px-3 text-right font-semibold text-emerald-700 tabular">
                              -AED {formatAmount(p.amount)}
                            </td>
                            <td className="py-2 pl-3 pr-6">
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-medium bg-emerald-50 text-emerald-800 ring-1 ring-inset ring-emerald-600/20">
                                <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                                Payment Applied
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            )}
          </div>
        </>
      )}
    </Dialog>
  );
}
