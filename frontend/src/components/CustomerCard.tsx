"use client";

import React from "react";
import {
  Mail,
  FileText,
  Calendar,
  Eye,
  AlertCircle,
  CheckCircle2,
  Clock,
  ShieldCheck,
  Copy,
  Check,
} from "lucide-react";
import { CustomerAuditItem } from "@/types/odoo";
import { parseEmailList } from "@/lib/email-utils";

interface CustomerCardProps {
  customer: CustomerAuditItem;
  isSelected: boolean;
  onToggle: (id: number) => void;
  onViewInvoices: (id: number) => void;
  onViewMonthly: (id: number) => void;
  onPreviewEmail: (id: number) => void;
}

export function CustomerCard({
  customer,
  isSelected,
  onToggle,
  onViewInvoices,
  onViewMonthly,
  onPreviewEmail,
}: CustomerCardProps) {
  const [copied, setCopied] = React.useState(false);
  const emails = parseEmailList(customer.email);
  const isOverdue = (customer.overdue_amount || 0) > 0;

  const handleCopyEmails = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (emails.length === 0) return;
    const formatted = emails.map((em) => `${em};`).join("\n");
    navigator.clipboard.writeText(formatted);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div
      onClick={() => {
        if (emails.length > 0) onToggle(customer.outstanding_id);
      }}
      className={`bg-white rounded-2xl border-2 transition-all duration-150 p-5 flex flex-col justify-between shadow-xs hover:shadow-md ${
        emails.length === 0 ? "cursor-not-allowed opacity-85" : "cursor-pointer"
      } ${
        isSelected
          ? "border-teal-600 ring-2 ring-teal-600/20 bg-teal-50/10"
          : "border-slate-200/90 hover:border-slate-300"
      }`}
    >
      <div>
        {/* Top Header: Checkbox, Name, Status Badge */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start space-x-3">
            <input
              type="checkbox"
              checked={isSelected}
              disabled={emails.length === 0}
              onClick={(e) => {
                e.stopPropagation();
              }}
              onChange={(e) => {
                e.stopPropagation();
                if (emails.length > 0) {
                  onToggle(customer.outstanding_id);
                }
              }}
              className="mt-1 rounded border-slate-300 text-teal-600 focus:ring-teal-500 h-4 w-4 disabled:opacity-40 flex-shrink-0 cursor-pointer"
            />
            <div>
              <h3 className="font-bold text-slate-900 text-sm leading-snug">
                {customer.customer_name}
              </h3>
              <div className="flex items-center space-x-2 text-[10px] text-slate-400 font-mono mt-0.5">
                <span>Account #{customer.outstanding_id}</span>
                <span>&bull;</span>
                <span>Partner #{customer.partner_id}</span>
              </div>
            </div>
          </div>

          {/* Delivery Status Badge */}
          <div className="flex-shrink-0">
            {customer.is_delivered ? (
              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                <CheckCircle2 className="w-3 h-3 mr-1" />
                Delivered
              </span>
            ) : emails.length === 0 ? (
              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-50 text-rose-700 border border-rose-200">
                <AlertCircle className="w-3 h-3 mr-1" />
                No Email
              </span>
            ) : customer.status === "failed" ? (
              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-100 text-rose-800 border border-rose-300">
                <AlertCircle className="w-3 h-3 mr-1" />
                Failed
              </span>
            ) : customer.status === "current" ? (
              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-blue-50 text-blue-700 border border-blue-200">
                <ShieldCheck className="w-3 h-3 mr-1" />
                Within 30d
              </span>
            ) : (
              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                <Clock className="w-3 h-3 mr-1" />
                Unsent (&gt;30d)
              </span>
            )}
          </div>
        </div>

        {/* Audit Cycle Reason / Last Sent Indicator */}
        {customer.reason && !customer.is_delivered && (
          <div
            className={`mt-2.5 px-2.5 py-1 rounded-lg border text-[11px] flex items-center space-x-1.5 ${
              customer.status === "current"
                ? "bg-blue-50/90 border-blue-200 text-blue-900"
                : "bg-amber-50/90 border-amber-200 text-amber-900"
            }`}
          >
            {customer.status === "current" ? (
              <ShieldCheck className="w-3 h-3 text-blue-600 flex-shrink-0" />
            ) : (
              <Clock className="w-3 h-3 text-amber-600 flex-shrink-0" />
            )}
            <span className="font-medium truncate">{customer.reason}</span>
          </div>
        )}
        {customer.is_delivered && customer.last_email_date && (
          <div className="mt-2.5 px-2.5 py-1 rounded-lg bg-emerald-50/90 border border-emerald-200 text-[11px] text-emerald-800 flex items-center space-x-1.5">
            <CheckCircle2 className="w-3 h-3 text-emerald-600 flex-shrink-0" />
            <span className="font-medium truncate">Sent: {customer.last_email_date.split(" ")[0]}</span>
          </div>
        )}

        {/* Financial Metrics Strip */}
        <div className="grid grid-cols-2 gap-2 mt-3 p-3 bg-slate-50/80 rounded-xl border border-slate-100">
          <div>
            <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              Total to Pay Us
            </span>
            <div className="text-base font-bold font-mono text-slate-900 mt-0.5">
              AED{" "}
              {customer.outstanding_balance.toLocaleString("en-US", {
                minimumFractionDigits: 2,
              })}
            </div>
          </div>

          <div className="border-l border-slate-200 pl-3">
            <span
              className={`text-[10px] font-semibold uppercase tracking-wider ${
                isOverdue ? "text-rose-600" : "text-emerald-700"
              }`}
            >
              Overdue Past Credit
            </span>
            <div
              className={`text-base font-bold font-mono mt-0.5 ${
                isOverdue ? "text-rose-600" : "text-emerald-700"
              }`}
            >
              {isOverdue ? (
                `AED ${customer.overdue_amount.toLocaleString("en-US", {
                  minimumFractionDigits: 2,
                })}`
              ) : (
                <span className="text-xs font-sans font-medium text-emerald-600">Within terms</span>
              )}
            </div>
          </div>
        </div>

        {/* Emails Listed 1 after the other separated by ; */}
        <div className="mt-4">
          <div className="flex items-center justify-between mb-1.5">
            <div className="flex items-center space-x-1.5 text-xs font-semibold text-slate-700">
              <Mail className="w-3.5 h-3.5 text-slate-500" />
              <span>Email Recipients ({emails.length})</span>
            </div>
            {emails.length > 0 && (
              <button
                type="button"
                onClick={handleCopyEmails}
                className="text-[11px] text-slate-500 hover:text-teal-700 flex items-center space-x-1 transition"
                title="Copy all emails formatted with semicolon"
              >
                {copied ? (
                  <>
                    <Check className="w-3 h-3 text-emerald-600" />
                    <span className="text-emerald-600 font-medium">Copied!</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3" />
                    <span>Copy</span>
                  </>
                )}
              </button>
            )}
          </div>

          {emails.length === 0 ? (
            <div className="p-2.5 rounded-xl bg-rose-50/60 border border-rose-200/80 text-rose-700 text-xs flex items-center space-x-1.5">
              <AlertCircle className="w-4 h-4 flex-shrink-0" />
              <span>Missing in Odoo &bull; cannot receive statement</span>
            </div>
          ) : (
            <div
              onClick={(e) => e.stopPropagation()}
              className="p-3 bg-slate-50 rounded-xl border border-slate-200/90 font-mono text-xs text-slate-700 space-y-1 max-h-36 overflow-y-auto cursor-text"
            >
              {emails.map((em, idx) => (
                <div key={idx} className="flex items-center justify-between group">
                  <span className="break-all font-medium text-slate-800">
                    {em}<span className="text-teal-600 font-bold ml-0.5">;</span>
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Card Action Footer */}
      <div
        onClick={(e) => e.stopPropagation()}
        className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between gap-1.5"
      >
        <div className="flex items-center space-x-1.5">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onViewInvoices(customer.outstanding_id);
            }}
            className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-teal-50 hover:text-teal-700 hover:border-teal-300 border border-slate-200 font-medium text-[11px] transition flex items-center space-x-1"
          >
            <FileText className="w-3 h-3 text-slate-500" />
            <span>
              {(customer.invoice_count ?? customer.invoices_count ?? 0) > 0
                ? `${customer.invoice_count ?? customer.invoices_count} Invoices`
                : "Invoices"}
            </span>
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onViewMonthly(customer.outstanding_id);
            }}
            className="px-2.5 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 hover:border-indigo-300 border border-indigo-200 font-semibold text-[11px] transition flex items-center space-x-1"
          >
            <Calendar className="w-3 h-3" />
            <span>Monthly</span>
          </button>
        </div>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onPreviewEmail(customer.outstanding_id);
          }}
          className="px-3 py-1.5 rounded-lg bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 font-semibold text-[11px] transition flex items-center space-x-1 shadow-2xs"
        >
          <Eye className="w-3 h-3 text-slate-500" />
          <span>Preview</span>
        </button>
      </div>
    </div>
  );
}
