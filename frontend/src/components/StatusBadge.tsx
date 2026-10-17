import React from "react";
import { CustomerAuditItem } from "@/types/odoo";

export type DeliveryState = "delivered" | "no-email" | "failed" | "current" | "unsent" | "skipped";

export function getDeliveryState(customer: CustomerAuditItem, hasEmail: boolean): DeliveryState {
  if (customer.status === "skipped" || customer.is_skipped) return "skipped";
  if (customer.is_delivered) return "delivered";
  if (!hasEmail) return "no-email";
  if (customer.status === "failed") return "failed";
  if (customer.status === "current") return "current";
  return "unsent";
}

const STYLES: Record<DeliveryState, { label: string; className: string; dot: string }> = {
  skipped: {
    label: "SOA Skipped",
    className: "bg-purple-50 text-purple-700 ring-purple-600/20",
    dot: "bg-purple-500",
  },
  delivered: {
    label: "Delivered",
    className: "bg-emerald-50 text-emerald-700 ring-emerald-600/15",
    dot: "bg-emerald-500",
  },
  "no-email": {
    label: "No email",
    className: "bg-rose-50 text-rose-700 ring-rose-600/15",
    dot: "bg-rose-500",
  },
  failed: {
    label: "Failed",
    className: "bg-rose-50 text-rose-700 ring-rose-600/20",
    dot: "bg-rose-500",
  },
  current: {
    label: "Within 30d",
    className: "bg-slate-100 text-slate-600 ring-slate-500/15",
    dot: "bg-slate-400",
  },
  unsent: {
    label: "Unsent > 30d",
    className: "bg-amber-50 text-amber-800 ring-amber-600/20",
    dot: "bg-amber-500",
  },
};

export function StatusBadge({ state }: { state: DeliveryState }) {
  const s = STYLES[state];
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-medium ring-1 ring-inset whitespace-nowrap ${s.className}`}
    >
      <span className={`w-1.5 h-1.5 rounded-full ${s.dot}`} />
      {s.label}
    </span>
  );
}
