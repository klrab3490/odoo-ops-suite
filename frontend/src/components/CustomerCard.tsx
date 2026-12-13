"use client";

import React from "react";
import { Mail, FileText, CalendarRange, Eye, AlertCircle, Copy, Check, Clock, CheckCircle2 } from "lucide-react";
import { CustomerAuditItem } from "@/types/odoo";
import { parseEmailList } from "@/lib/email-utils";
import { formatAmount } from "@/lib/format";
import { StatusBadge, getDeliveryState } from "./StatusBadge";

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
  const hasEmail = emails.length > 0;
  const isOverdue = (customer.overdue_amount || 0) > 0;
  const state = getDeliveryState(customer, hasEmail);
  const isSkipped = state === "skipped" || customer.status === "skipped" || Boolean(customer.is_skipped);
  const canSelect = hasEmail && !isSkipped;
  const invoiceCount = customer.invoice_count ?? customer.invoices_count ?? 0;

  const routedList = React.useMemo(() => {
    if (customer.to_emails && customer.to_emails.length > 0) {
      return [
        ...customer.to_emails.map((e) => ({ email: e, role: "to" as const })),
        ...(customer.cc_emails || []).map((e) => ({ email: e, role: "cc" as const })),
      ];
    }
    return emails.map((em, idx) => ({
      email: em,
      role: idx === 0 ? ("to" as const) : ("cc" as const),
    }));
  }, [customer.to_emails, customer.cc_emails, emails]);

  const handleCopyEmails = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!hasEmail) return;
    const formatted = emails.map((em) => `${em};`).join("\n");
    navigator.clipboard.writeText(formatted);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const toggle = () => {
    if (canSelect) onToggle(customer.outstanding_id);
  };

  return (
    <article
      onClick={toggle}
      className={`group relative rounded-xl p-4 flex flex-col transition-all duration-200 ${
        canSelect ? "cursor-pointer" : "cursor-default"
      } ${
        isSelected
          ? "bg-teal-50/40 ring-2 ring-teal-600 shadow-[0_4px_16px_-6px_rgb(13_148_136/0.35)]"
          : isSkipped
          ? "bg-purple-50/20 ring-1 ring-purple-200/80 shadow-[0_1px_2px_rgb(15_23_42/0.04)]"
          : "bg-white ring-1 ring-slate-200/90 shadow-[0_1px_2px_rgb(15_23_42/0.04)] hover:ring-slate-300 hover:shadow-[0_6px_20px_-8px_rgb(15_23_42/0.18)] hover:-translate-y-px"
      }`}
    >
      {/* Header */}
      <div className="flex items-start gap-3">
        <input
          type="checkbox"
          checked={isSelected}
          disabled={!canSelect}
          title={isSkipped ? "SOA skipped for this account" : !hasEmail ? "Missing email in Odoo" : undefined}
          aria-label={`Select ${customer.customer_name}`}
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => {
            e.stopPropagation();
            toggle();
          }}
          className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-teal-700 disabled:opacity-30 flex-shrink-0 cursor-pointer"
        />
        <div className="min-w-0 flex-1">
          <h3 className="text-[14px] font-semibold leading-snug tracking-tight text-slate-900 line-clamp-2">
            {customer.customer_name}
          </h3>
          <p className="mt-0.5 text-[11.5px] text-slate-400 font-mono">
            #{customer.outstanding_id} · partner {customer.partner_id}
          </p>
        </div>
        <StatusBadge state={state} />
      </div>

      {/* Reason / last sent */}
      {isSkipped ? (
        <p className="mt-2.5 flex items-center gap-1.5 text-[12px] text-purple-700 font-medium" title={customer.reason || "SOA skipped for this account"}>
          <Clock className="w-3.5 h-3.5 flex-shrink-0 opacity-70" />
          <span className="truncate">{customer.reason || "SOA skipped for this account"}</span>
        </p>
      ) : customer.is_delivered && customer.last_email_date ? (
        <p className="mt-2.5 flex items-center gap-1.5 text-[12px] text-emerald-700">
          <CheckCircle2 className="w-3.5 h-3.5 flex-shrink-0" />
          <span className="truncate">Sent {customer.last_email_date.split(" ")[0]}</span>
        </p>
      ) : customer.reason && !customer.is_delivered ? (
        <p
          className={`mt-2.5 flex items-center gap-1.5 text-[12px] ${
            customer.status === "current" ? "text-slate-500" : "text-amber-800"
          }`}
          title={customer.reason}
        >
          <Clock className="w-3.5 h-3.5 flex-shrink-0 opacity-70" />
          <span className="truncate">{customer.reason}</span>
        </p>
      ) : null}

      {/* Money */}
      <div className="mt-3 grid grid-cols-2 gap-3 rounded-lg bg-slate-50 ring-1 ring-inset ring-slate-100 px-3 py-2.5">
        <div className="min-w-0">
          <div className="text-[11.5px] text-slate-500">Balance</div>
          <div className="mt-0.5 text-[16px] font-semibold tracking-tight text-slate-900 tabular truncate">
            <span className="text-[11px] font-medium text-slate-400 mr-1">AED</span>
            {formatAmount(customer.outstanding_balance)}
          </div>
        </div>
        <div className="min-w-0 border-l border-slate-200/80 pl-3">
          <div className="text-[11.5px] text-slate-500">Overdue</div>
          {isOverdue ? (
            <div className="mt-0.5 text-[16px] font-semibold tracking-tight text-rose-700 tabular truncate">
              <span className="text-[11px] font-medium text-rose-400 mr-1">AED</span>
              {formatAmount(customer.overdue_amount)}
            </div>
          ) : (
            <div className="mt-1 text-[13px] font-medium text-emerald-700">Within terms</div>
          )}
        </div>
      </div>

      {/* Credit limit & payment terms */}
      <div className="mt-2 grid grid-cols-2 gap-3 rounded-lg bg-slate-50/70 ring-1 ring-inset ring-slate-100 px-3 py-2">
        <div className="min-w-0">
          <div className="text-[10.5px] text-slate-500 truncate">Credit limit</div>
          {customer.credit_limit && customer.credit_limit > 0 ? (
            <div
              className={`mt-0.5 text-[12px] font-semibold tabular truncate ${
                customer.outstanding_balance > customer.credit_limit ? "text-rose-700" : "text-slate-800"
              }`}
              title={`AED ${formatAmount(customer.credit_limit)}${
                customer.outstanding_balance > customer.credit_limit ? " (Over limit)" : ""
              }`}
            >
              AED {formatAmount(customer.credit_limit)}
            </div>
          ) : (
            <div className="mt-0.5 text-[12px] text-slate-400 truncate">Not set</div>
          )}
        </div>
        <div className="min-w-0 border-l border-slate-200/70 pl-3">
          <div className="text-[10.5px] text-slate-500 truncate">Payment terms</div>
          <div
            className={`mt-0.5 text-[12px] truncate ${
              customer.payment_terms ? "font-medium text-slate-800" : "text-slate-400"
            }`}
            title={customer.payment_terms || "Not set"}
          >
            {customer.payment_terms || "Not set"}
          </div>
        </div>
      </div>

      {/* Recipients */}
      <div className="mt-3 flex-1">
        <div className="flex items-center justify-between mb-1">
          <span className="flex items-center gap-1.5 text-[12px] font-medium text-slate-600">
            <Mail className="w-3.5 h-3.5 text-slate-400" />
            Recipients
            <span className="text-slate-400 tabular">{emails.length}</span>
            {customer.has_custom_routing && (
              <span className="text-[10px] px-1 py-0.2 rounded bg-emerald-50 text-emerald-700 font-mono font-medium border border-emerald-200">
                SQL
              </span>
            )}
          </span>
          {hasEmail && (
            <button
              type="button"
              onClick={handleCopyEmails}
              className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[11.5px] text-slate-500 hover:text-teal-700 hover:bg-teal-50 transition"
              title="Copy all emails, separated by semicolons"
            >
              {copied ? (
                <>
                  <Check className="w-3 h-3 text-emerald-600" />
                  <span className="text-emerald-700">Copied</span>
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

        {!hasEmail ? (
          <div className="flex items-center gap-1.5 rounded-lg bg-rose-50/70 px-2.5 py-2 text-[12px] text-rose-700">
            <AlertCircle className="w-3.5 h-3.5 flex-shrink-0" />
            No email in Odoo · can&apos;t receive a statement
          </div>
        ) : (
          <ul
            onClick={(e) => e.stopPropagation()}
            className="scroll-quiet max-h-28 overflow-y-auto space-y-1 cursor-text font-mono text-[11.5px] text-slate-700"
          >
            {routedList.map((item, idx) => (
              <li key={idx} className="break-all leading-relaxed flex items-center gap-1.5">
                {routedList.length > 1 && (
                  <span
                    className={`inline-block px-1 py-0.2 rounded text-[9.5px] font-sans font-bold uppercase tracking-wider flex-shrink-0 ${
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
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Actions */}
      <div
        onClick={(e) => e.stopPropagation()}
        className="mt-3 -mx-1.5 -mb-1.5 pt-2 border-t border-slate-100 flex items-center gap-0.5"
      >
        <CardAction onClick={() => onViewInvoices(customer.outstanding_id)} icon={<FileText className="w-3.5 h-3.5" />}>
          {invoiceCount > 0 ? (
            <>
              <span className="tabular">{invoiceCount}</span> invoices
            </>
          ) : (
            "Invoices"
          )}
        </CardAction>
        <CardAction onClick={() => onViewMonthly(customer.outstanding_id)} icon={<CalendarRange className="w-3.5 h-3.5" />}>
          Monthly
        </CardAction>
        <span className="flex-1" />
        <CardAction onClick={() => onPreviewEmail(customer.outstanding_id)} icon={<Eye className="w-3.5 h-3.5" />}>
          Preview
        </CardAction>
      </div>
    </article>
  );
}

function CardAction({
  onClick,
  icon,
  children,
}: {
  onClick: () => void;
  icon: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className="inline-flex items-center gap-1.5 px-2 py-1.5 rounded-md text-[12px] font-medium text-slate-600 hover:text-teal-800 hover:bg-teal-50 active:translate-y-px transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40"
    >
      <span className="text-slate-400">{icon}</span>
      {children}
    </button>
  );
}
