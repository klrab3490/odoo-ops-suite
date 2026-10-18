"use client";

import React, { useState, useEffect, useMemo } from "react";
import {
  CheckCircle2,
  AlertTriangle,
  HelpCircle,
  RefreshCw,
  Search,
  Package,
  TrendingUp,
  TrendingDown,
  Equal,
  ShieldCheck,
  ExternalLink,
  Zap,
  Loader2,
  Check,
  Plus,
} from "lucide-react";
import { PriceComparisonResponse, PriceComparisonLine, PriceComparisonSummary } from "@/types/pricelist";
import {
  fetchPricelistInvoiceComparison,
  fetchPartnerPriceComparison,
  fetchInvoicePriceComparison,
  applyInvoicePriceToPricelist,
  batchApplyInvoicePricesToPricelist,
} from "@/lib/api";
import { formatAmount } from "@/lib/format";
import { buttonStyles } from "./Dialog";

interface PriceComparisonViewProps {
  pricelistId?: number;
  partnerId?: number;
  invoiceId?: number;
  compact?: boolean;
  onOpenPricelist?: (pricelistId: number) => void;
  onToast?: (msg: string, type: "success" | "error" | "info") => void;
  onRuleUpdated?: () => void;
  onAuditLoaded?: (summary: PriceComparisonSummary) => void;
}

export function PriceComparisonView({
  pricelistId,
  partnerId,
  invoiceId,
  compact = false,
  onOpenPricelist,
  onToast,
  onRuleUpdated,
  onAuditLoaded,
}: PriceComparisonViewProps) {
  const [data, setData] = useState<PriceComparisonResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  // Direct Update State
  const [updatingLineId, setUpdatingLineId] = useState<number | null>(null);
  const [isSyncingAll, setIsSyncingAll] = useState(false);

  // Filters
  const [dateFilter, setDateFilter] = useState<"this_or_last_month" | "this_month" | "last_month" | "all">("this_or_last_month");
  const [statusFilter, setStatusFilter] = useState<"all" | "discrepancies" | "match" | "not_in_pricelist">("all");
  const [searchQuery, setSearchQuery] = useState("");

  const handleRefresh = () => {
    setIsLoading(true);
    setError(null);
    setReloadKey((k) => k + 1);
  };

  useEffect(() => {
    let isMounted = true;

    const fetchPromise = invoiceId
      ? fetchInvoicePriceComparison(invoiceId, pricelistId)
      : pricelistId
      ? fetchPricelistInvoiceComparison(pricelistId, partnerId, 50, false, dateFilter)
      : partnerId
      ? fetchPartnerPriceComparison(partnerId, 50, false, dateFilter)
      : Promise.reject(new Error("No price list, partner, or invoice specified for comparison."));

    fetchPromise
      .then((res) => {
        if (isMounted) {
          setData(res);
          setError(null);
          setIsLoading(false);
          onAuditLoaded?.(res.summary);
        }
      })
      .catch((err: unknown) => {
        if (isMounted) {
          const msg = err instanceof Error ? err.message : String(err);
          setError(msg);
          setIsLoading(false);
          if (onToast) onToast(`Price comparison failed: ${msg}`, "error");
        }
      });

    return () => {
      isMounted = false;
    };
  }, [pricelistId, partnerId, invoiceId, dateFilter, onToast, reloadKey]);

  // Filtered Lines
  const filteredLines = useMemo(() => {
    if (!data) return [];
    return data.lines.filter((line) => {
      // Status filter
      if (statusFilter === "discrepancies") {
        if (line.status !== "overcharge" && line.status !== "undercharge") return false;
      } else if (statusFilter === "match") {
        if (line.status !== "match") return false;
      } else if (statusFilter === "not_in_pricelist") {
        if (line.status !== "not_in_pricelist") return false;
      }

      // Search query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const numMatch = line.invoice_number.toLowerCase().includes(q);
        const nameMatch = line.product_name.toLowerCase().includes(q);
        const codeMatch = line.product_code?.toLowerCase().includes(q);
        if (!numMatch && !nameMatch && !codeMatch) return false;
      }

      return true;
    });
  }, [data, statusFilter, searchQuery]);

  // Direct Update Handler for Individual Line
  const handleApplyLinePrice = async (line: PriceComparisonLine) => {
    if (!data) return;
    setUpdatingLineId(line.id);
    try {
      await applyInvoicePriceToPricelist({
        pricelist_id: data.pricelist_id,
        partner_id: line.partner_id || partnerId,
        product_id: line.product_id,
        product_tmpl_id: line.product_tmpl_id,
        rule_id: line.pricelist_rule_id,
        new_price: line.effective_unit_price,
      });

      setData((prev) => {
        if (!prev) return prev;
        const updatedLines = prev.lines.map((l) =>
          l.id === line.id
            ? {
                ...l,
                status: "match" as const,
                pricelist_unit_price: line.effective_unit_price,
                price_diff: 0,
                price_diff_percent: 0,
                line_variance: 0,
                note: "Template price rule synced with invoice price",
              }
            : l
        );

        const matched = updatedLines.filter((l) => l.status === "match").length;
        const overcharged = updatedLines.filter((l) => l.status === "overcharge").length;
        const undercharged = updatedLines.filter((l) => l.status === "undercharge").length;
        const notInList = updatedLines.filter((l) => l.status === "not_in_pricelist").length;

        return {
          ...prev,
          lines: updatedLines,
          summary: {
            ...prev.summary,
            matched_lines: matched,
            overcharged_lines: overcharged,
            undercharged_lines: undercharged,
            discrepancy_lines: overcharged + undercharged,
            not_in_pricelist_lines: notInList,
            match_rate_percentage:
              updatedLines.length > 0 ? Math.round((matched / updatedLines.length) * 1000) / 10 : 100.0,
            net_variance_amount: Math.round(updatedLines.reduce((acc, curr) => acc + curr.line_variance, 0) * 100) / 100,
          },
        };
      });

      if (onToast) {
        onToast(
          `Pricelist updated: "${line.product_name}" set to ${formatAmount(line.effective_unit_price)} ${data.currency_symbol}`,
          "success"
        );
      }
      onRuleUpdated?.();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      if (onToast) onToast(`Failed to update pricelist: ${msg}`, "error");
    } finally {
      setUpdatingLineId(null);
    }
  };

  // Batch Sync Handler for All Discrepancies
  const handleSyncAllDiscrepancies = async () => {
    if (!data) return;
    const itemsToSync = data.lines.filter((l) => l.status !== "match");
    if (itemsToSync.length === 0) return;

    setIsSyncingAll(true);
    try {
      const res = await batchApplyInvoicePricesToPricelist({
        items: itemsToSync.map((l) => ({
          pricelist_id: data.pricelist_id,
          partner_id: l.partner_id || partnerId,
          product_id: l.product_id,
          product_tmpl_id: l.product_tmpl_id,
          rule_id: l.pricelist_rule_id,
          new_price: l.effective_unit_price,
        })),
      });

      setData((prev) => {
        if (!prev) return prev;
        const updatedLines = prev.lines.map((l) => ({
          ...l,
          status: "match" as const,
          pricelist_unit_price: l.effective_unit_price,
          price_diff: 0,
          price_diff_percent: 0,
          line_variance: 0,
          note: "Template price rule synced with invoice price",
        }));

        return {
          ...prev,
          lines: updatedLines,
          summary: {
            ...prev.summary,
            matched_lines: updatedLines.length,
            overcharged_lines: 0,
            undercharged_lines: 0,
            discrepancy_lines: 0,
            not_in_pricelist_lines: 0,
            match_rate_percentage: 100.0,
            net_variance_amount: 0.0,
          },
        };
      });

      if (onToast) {
        onToast(`Successfully synced ${res.applied_count} price rules to template!`, "success");
      }
      onRuleUpdated?.();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      if (onToast) onToast(`Failed to batch sync price rules: ${msg}`, "error");
    } finally {
      setIsSyncingAll(false);
    }
  };

  if (isLoading) {
    return (
      <div className={`space-y-4 ${compact ? "p-4" : "p-6"}`} aria-busy="true">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-20 rounded-lg bg-slate-100 animate-pulse" />
          ))}
        </div>
        <div className="h-10 rounded-lg bg-slate-100 animate-pulse" />
        <div className="space-y-2">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="h-12 rounded-lg bg-slate-100/70 animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className={`text-center ${compact ? "py-8 px-4" : "py-14 px-6"}`}>
        <div className="w-10 h-10 rounded-xl bg-rose-50 text-rose-600 mx-auto flex items-center justify-center">
          <AlertTriangle className="w-5 h-5" />
        </div>
        <p className="mt-3 text-[14px] font-medium text-slate-800">Could not audit invoice prices</p>
        <p className="mt-1 text-[12.5px] text-slate-500 max-w-md mx-auto">{error}</p>
        <button
          type="button"
          onClick={handleRefresh}
          className={`${buttonStyles.secondary} mt-4`}
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Retry audit
        </button>
      </div>
    );
  }

  if (!data) return null;

  const { summary } = data;
  const matchRate = summary.match_rate_percentage;
  const isPerfectMatch = matchRate === 100 && summary.discrepancy_lines === 0;

  return (
    <div className={`space-y-4 ${compact ? "p-4" : "p-6"}`}>
      {/* Header bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="text-[15px] font-semibold tracking-tight text-slate-900">
              Invoice Price Verification
            </h3>
            {isPerfectMatch ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11.5px] font-medium bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-600/20">
                <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                100% Price Match
              </span>
            ) : summary.discrepancy_lines > 0 ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11.5px] font-medium bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-600/20">
                <AlertTriangle className="w-3 h-3 text-amber-600" />
                {summary.discrepancy_lines} Discrepanc{summary.discrepancy_lines === 1 ? "y" : "ies"}
              </span>
            ) : null}
          </div>
          <p className="mt-0.5 text-[12.5px] text-slate-500">
            Comparing prices billed on invoices (
            <span className="font-medium text-slate-600">
              {dateFilter === "this_or_last_month"
                ? "this & last month"
                : dateFilter === "this_month"
                ? "this month"
                : dateFilter === "last_month"
                ? "last month"
                : "all invoices"}
            </span>
            ) against{" "}
            <span className="font-medium text-slate-700">{data.pricelist_name}</span>
            {data.partner_name && (
              <>
                {" "}for <span className="font-medium text-slate-700">{data.partner_name}</span>
              </>
            )}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {onOpenPricelist && data.pricelist_id && (
            <button
              type="button"
              onClick={() => onOpenPricelist(data.pricelist_id)}
              className={buttonStyles.secondary}
              title="Open Price List template"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Template
            </button>
          )}
          <button
            type="button"
            onClick={handleRefresh}
            disabled={isLoading}
            className={buttonStyles.secondary}
            title="Refresh prices from Odoo"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {/* Match Rate Card */}
        <div className="rounded-lg bg-slate-50/80 p-3.5 ring-1 ring-inset ring-slate-200/70">
          <div className="flex items-center justify-between text-[12px] text-slate-500">
            <span>Price match rate</span>
            {isPerfectMatch ? (
              <ShieldCheck className="w-4 h-4 text-emerald-600" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-amber-600" />
            )}
          </div>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span
              className={`text-[20px] font-semibold tracking-tight tabular ${
                isPerfectMatch
                  ? "text-emerald-700"
                  : matchRate >= 80
                  ? "text-amber-700"
                  : "text-rose-700"
              }`}
            >
              {matchRate}%
            </span>
          </div>
          <p className="mt-0.5 text-[11.5px] text-slate-500 truncate">
            {summary.matched_lines} of {summary.total_lines} lines verified
          </p>
        </div>

        {/* Discrepancies Card */}
        <div className="rounded-lg bg-slate-50/80 p-3.5 ring-1 ring-inset ring-slate-200/70">
          <div className="text-[12px] text-slate-500">Price discrepancies</div>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span
              className={`text-[20px] font-semibold tracking-tight tabular ${
                summary.discrepancy_lines > 0 ? "text-amber-700" : "text-slate-900"
              }`}
            >
              {summary.discrepancy_lines}
            </span>
            <span className="text-[12px] text-slate-500">
              ({summary.overcharged_lines} over / {summary.undercharged_lines} under)
            </span>
          </div>
          <p className="mt-0.5 text-[11.5px] text-slate-500 truncate">
            Across {summary.invoices_with_discrepancies_count} invoice{summary.invoices_with_discrepancies_count === 1 ? "" : "s"}
          </p>
        </div>

        {/* Net Financial Variance */}
        <div className="rounded-lg bg-slate-50/80 p-3.5 ring-1 ring-inset ring-slate-200/70">
          <div className="text-[12px] text-slate-500">Net variance</div>
          <div className="mt-1 flex items-baseline gap-1">
            <span className="text-[11px] font-medium text-slate-400 mr-0.5">{data.currency_symbol}</span>
            <span
              className={`text-[20px] font-semibold tracking-tight tabular ${
                Math.abs(summary.net_variance_amount) < 0.01
                  ? "text-slate-900"
                  : summary.net_variance_amount > 0
                  ? "text-emerald-700"
                  : "text-rose-700"
              }`}
            >
              {summary.net_variance_amount > 0 ? "+" : ""}
              {formatAmount(summary.net_variance_amount)}
            </span>
          </div>
          <p className="mt-0.5 text-[11.5px] text-slate-500 truncate">
            Total billed: {data.currency_symbol} {formatAmount(summary.total_invoiced_amount)}
          </p>
        </div>

        {/* Not in template / Invoices */}
        <div className="rounded-lg bg-slate-50/80 p-3.5 ring-1 ring-inset ring-slate-200/70">
          <div className="text-[12px] text-slate-500">Unmatched / Invoices</div>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span className="text-[20px] font-semibold tracking-tight tabular text-slate-900">
              {summary.not_in_pricelist_lines}
            </span>
            <span className="text-[12px] text-slate-500">
              in {summary.invoices_audited_count} invoices
            </span>
          </div>
          <p className="mt-0.5 text-[11.5px] text-slate-500 truncate">
            Products without custom template rule
          </p>
        </div>
      </div>

      {/* Filter and search bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
        <div className="flex flex-wrap items-center gap-2">
          {/* Period selector */}
          {!invoiceId && (
            <div className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-slate-100 ring-1 ring-inset ring-slate-200/60 text-[12px]">
              <button
                type="button"
                onClick={() => setDateFilter("this_or_last_month")}
                className={`px-2.5 py-1 rounded-md font-medium transition ${
                  dateFilter === "this_or_last_month"
                    ? "bg-white text-teal-800 shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                This & last month
              </button>
              <button
                type="button"
                onClick={() => setDateFilter("this_month")}
                className={`px-2.5 py-1 rounded-md font-medium transition ${
                  dateFilter === "this_month"
                    ? "bg-white text-teal-800 shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                This month
              </button>
              <button
                type="button"
                onClick={() => setDateFilter("last_month")}
                className={`px-2.5 py-1 rounded-md font-medium transition ${
                  dateFilter === "last_month"
                    ? "bg-white text-teal-800 shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Last month
              </button>
              <button
                type="button"
                onClick={() => setDateFilter("all")}
                className={`px-2.5 py-1 rounded-md font-medium transition ${
                  dateFilter === "all"
                    ? "bg-white text-teal-800 shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                All invoices
              </button>
            </div>
          )}

          {/* Status filter pills */}
          <div className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-slate-100 ring-1 ring-inset ring-slate-200/60 text-[12px]">
            <button
              type="button"
              onClick={() => setStatusFilter("all")}
              className={`px-2.5 py-1 rounded-md font-medium transition ${
                statusFilter === "all"
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              All lines ({summary.total_lines})
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter("discrepancies")}
              className={`px-2.5 py-1 rounded-md font-medium transition ${
                statusFilter === "discrepancies"
                  ? "bg-white text-amber-700 shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Discrepancies ({summary.discrepancy_lines})
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter("match")}
              className={`px-2.5 py-1 rounded-md font-medium transition ${
                statusFilter === "match"
                  ? "bg-white text-emerald-700 shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Matches ({summary.matched_lines})
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter("not_in_pricelist")}
              className={`px-2.5 py-1 rounded-md font-medium transition ${
                statusFilter === "not_in_pricelist"
                  ? "bg-white text-slate-700 shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Not in template ({summary.not_in_pricelist_lines})
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {/* Sync All Discrepancies Button */}
          {summary.discrepancy_lines + summary.not_in_pricelist_lines > 0 && (
            <button
              type="button"
              onClick={handleSyncAllDiscrepancies}
              disabled={isSyncingAll}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-medium bg-teal-700 text-white hover:bg-teal-800 transition-colors shadow-xs"
              title="Batch update or add all invoice prices into price list template"
            >
              {isSyncingAll ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Zap className="w-3.5 h-3.5 text-amber-300" />
              )}
              Sync all ({summary.discrepancy_lines + summary.not_in_pricelist_lines}) to template
            </button>
          )}

          {/* Search input */}
          <div className="relative min-w-[200px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search invoice # or product..."
              className="w-full pl-8 pr-3 py-1.5 text-[12.5px] rounded-lg bg-white border border-slate-200 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-600"
            />
          </div>
        </div>
      </div>

      {/* Comparison Lines Table */}
      <div className="overflow-x-auto rounded-lg border border-slate-200/80 bg-white">
        <table className="min-w-full text-[13px] divide-y divide-slate-100">
          <thead className="bg-slate-50/75 text-[12px] text-slate-500">
            <tr>
              <th className="py-2.5 pl-4 pr-3 text-left font-medium">Invoice #</th>
              <th className="py-2.5 px-3 text-left font-medium">Product item</th>
              <th className="py-2.5 px-3 text-right font-medium">Qty</th>
              <th className="py-2.5 px-3 text-right font-medium">Invoiced price</th>
              <th className="py-2.5 px-3 text-right font-medium">Template price</th>
              <th className="py-2.5 px-3 text-right font-medium">Variance</th>
              <th className="py-2.5 px-3 text-left font-medium">Audit status</th>
              <th className="py-2.5 pl-3 pr-4 text-right font-medium">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filteredLines.length === 0 ? (
              <tr>
                <td colSpan={8} className="py-12 text-center text-slate-500">
                  <div className="w-9 h-9 rounded-xl bg-slate-100 text-slate-400 mx-auto flex items-center justify-center mb-2">
                    <Package className="w-4 h-4" />
                  </div>
                  <p className="text-[13.5px] font-medium text-slate-800">
                    {searchQuery || statusFilter !== "all"
                      ? "No invoice lines match your filter"
                      : dateFilter !== "all"
                      ? `No invoices found for ${dateFilter === "this_or_last_month" ? "this or last month" : dateFilter === "this_month" ? "this month" : "last month"}`
                      : "No invoice lines found for this customer"}
                  </p>
                  <div className="text-[12px] text-slate-400 mt-0.5">
                    {summary.total_lines > 0 ? (
                      "Try clearing filters to see all audited lines."
                    ) : dateFilter !== "all" ? (
                      <button
                        type="button"
                        onClick={() => setDateFilter("all")}
                        className="text-teal-700 font-medium hover:underline inline-block mt-1 cursor-pointer"
                      >
                        Switch to all invoices to view older history
                      </button>
                    ) : (
                      "Create an invoice in Odoo or check that posted invoices exist for this customer."
                    )}
                  </div>
                </td>
              </tr>
            ) : (
              filteredLines.map((line) => {
                const isMatch = line.status === "match";
                const isOvercharge = line.status === "overcharge";
                const isUndercharge = line.status === "undercharge";
                const isNotInList = line.status === "not_in_pricelist";
                const isUpdating = updatingLineId === line.id;

                return (
                  <tr key={line.id} className="hover:bg-slate-50/70 transition-colors">
                    {/* Invoice */}
                    <td className="py-2.5 pl-4 pr-3 whitespace-nowrap">
                      <div className="font-mono text-[12.5px] font-medium text-slate-900">
                        {line.invoice_number}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {line.invoice_date || "—"} ·{" "}
                        <span className="capitalize">{line.invoice_state}</span>
                      </div>
                    </td>

                    {/* Product */}
                    <td className="py-2.5 px-3 min-w-[200px]">
                      <div className="font-medium text-slate-900 line-clamp-1">
                        {line.product_name}
                      </div>
                      {line.product_code && (
                        <div className="text-[11px] font-mono text-slate-400">
                          [{line.product_code}]
                        </div>
                      )}
                    </td>

                    {/* Quantity */}
                    <td className="py-2.5 px-3 text-right tabular font-medium text-slate-700">
                      {line.quantity}
                    </td>

                    {/* Invoiced price */}
                    <td className="py-2.5 px-3 text-right tabular whitespace-nowrap">
                      <span className="font-semibold text-slate-900">
                        {formatAmount(line.effective_unit_price)}
                      </span>
                      {line.discount > 0 && (
                        <span className="ml-1 text-[10.5px] text-amber-600 font-normal">
                          (-{line.discount}%)
                        </span>
                      )}
                      <span className="ml-1 text-[11px] text-slate-400">{data.currency_symbol}</span>
                    </td>

                    {/* Template price */}
                    <td className="py-2.5 px-3 text-right tabular whitespace-nowrap">
                      {line.pricelist_unit_price !== null ? (
                        <>
                          <span className="font-medium text-slate-700">
                            {formatAmount(line.pricelist_unit_price)}
                          </span>
                          <span className="ml-1 text-[11px] text-slate-400">{data.currency_symbol}</span>
                        </>
                      ) : (
                        <span className="text-slate-400 italic text-[12px]">Not set</span>
                      )}
                    </td>

                    {/* Variance */}
                    <td className="py-2.5 px-3 text-right tabular whitespace-nowrap">
                      {isMatch ? (
                        <span className="inline-flex items-center gap-1 text-[12px] text-emerald-600 font-medium">
                          <Equal className="w-3 h-3" />
                          0.00
                        </span>
                      ) : isNotInList ? (
                        <span className="text-slate-400 text-[12px]">—</span>
                      ) : (
                        <div>
                          <span
                            className={`font-semibold text-[12.5px] ${
                              isOvercharge ? "text-rose-700" : "text-amber-700"
                            }`}
                          >
                            {line.price_diff > 0 ? "+" : ""}
                            {formatAmount(line.price_diff)}
                          </span>
                          <div className="text-[10.5px] text-slate-400">
                            {line.price_diff_percent > 0 ? "+" : ""}
                            {line.price_diff_percent}%
                          </div>
                        </div>
                      )}
                    </td>

                    {/* Status Badge */}
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      {isMatch && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11.5px] font-medium bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-600/20">
                          <CheckCircle2 className="w-3 h-3" />
                          Exact match
                        </span>
                      )}
                      {isOvercharge && (
                        <span
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11.5px] font-medium bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-600/20"
                          title={line.note || "Billed higher than template"}
                        >
                          <TrendingUp className="w-3 h-3" />
                          Overcharge (+{data.currency_symbol} {formatAmount(line.price_diff)})
                        </span>
                      )}
                      {isUndercharge && (
                        <span
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11.5px] font-medium bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-600/20"
                          title={line.note || "Billed lower than template"}
                        >
                          <TrendingDown className="w-3 h-3" />
                          Undercharge (-{data.currency_symbol} {formatAmount(Math.abs(line.price_diff))})
                        </span>
                      )}
                      {isNotInList && (
                        <span
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11.5px] font-medium bg-slate-100 text-slate-600 ring-1 ring-inset ring-slate-500/15"
                          title={line.note || "Product has no custom price rule in template"}
                        >
                          <HelpCircle className="w-3 h-3 text-slate-400" />
                          No template rule
                        </span>
                      )}
                    </td>

                    {/* Action: Direct Update */}
                    <td className="py-2.5 pl-3 pr-4 text-right whitespace-nowrap">
                      {isMatch ? (
                        <span className="inline-flex items-center gap-1 text-[11.5px] text-emerald-600 font-medium">
                          <Check className="w-3.5 h-3.5" />
                          Synced
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleApplyLinePrice(line)}
                          disabled={isUpdating || isSyncingAll}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11.5px] font-medium transition-colors shadow-xs ${
                            isNotInList
                              ? "bg-indigo-50 text-indigo-700 hover:bg-indigo-100 border border-indigo-200"
                              : "bg-teal-50 text-teal-700 hover:bg-teal-100 border border-teal-200"
                          }`}
                          title={
                            isNotInList
                              ? `Add ${line.product_name} to template at ${formatAmount(line.effective_unit_price)} ${data.currency_symbol}`
                              : `Update template price to ${formatAmount(line.effective_unit_price)} ${data.currency_symbol}`
                          }
                        >
                          {isUpdating ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : isNotInList ? (
                            <Plus className="w-3 h-3" />
                          ) : (
                            <Zap className="w-3 h-3" />
                          )}
                          {isNotInList
                            ? "Add to template"
                            : `Update to ${formatAmount(line.effective_unit_price)}`}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
