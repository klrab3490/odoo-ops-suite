"use client";

import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import {
  Search,
  Package,
  ShoppingCart,
  TrendingUp,
  Layers,
  Scale,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Download,
  RefreshCw,
  Loader2,
  X,
  AlertTriangle,
  FileText,
  ArrowDownLeft,
  ArrowUpRight,
} from "lucide-react";
import {
  ProductSearchItem,
  ProductSummaryResponse,
  SummaryDataSource,
} from "@/types/summary";
import { fetchSummaryProducts, fetchProductSummaryReport } from "@/lib/api";
import { formatAmount } from "@/lib/format";
import { buttonStyles } from "./Dialog";

interface SummaryViewProps {
  onToast: (msg: string, type: "success" | "error" | "info") => void;
}

type FilterMode = "month" | "year" | "range" | "all";

const MONTHS = [
  { value: 1, label: "January" },
  { value: 2, label: "February" },
  { value: 3, label: "March" },
  { value: 4, label: "April" },
  { value: 5, label: "May" },
  { value: 6, label: "June" },
  { value: 7, label: "July" },
  { value: 8, label: "August" },
  { value: 9, label: "September" },
  { value: 10, label: "October" },
  { value: 11, label: "November" },
  { value: 12, label: "December" },
];

export function SummaryView({ onToast }: SummaryViewProps) {
  const now = useMemo(() => new Date(), []);
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth() + 1;

  // Product Search & Selection
  const [productQuery, setProductQuery] = useState("");
  const [productOptions, setProductOptions] = useState<ProductSearchItem[]>([]);
  const [isSearchingProducts, setIsSearchingProducts] = useState(false);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState<ProductSearchItem | null>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Filters
  const [filterMode, setFilterMode] = useState<FilterMode>("month");
  const [selectedYear, setSelectedYear] = useState<number>(currentYear);
  const [selectedMonth, setSelectedMonth] = useState<number>(currentMonth);
  const [dateFrom, setDateFrom] = useState<string>("");
  const [dateTo, setDateTo] = useState<string>("");
  const [dataSource, setDataSource] = useState<SummaryDataSource>("invoices");

  // Report Data
  const [report, setReport] = useState<ProductSummaryResponse | null>(null);
  const [isLoadingReport, setIsLoadingReport] = useState(false);

  // Table Filters
  const [lineDirectionFilter, setLineDirectionFilter] = useState<"all" | "purchased" | "sold">("all");
  const [lineSearch, setLineSearch] = useState("");

  const yearOptions = useMemo(() => {
    const years: number[] = [];
    for (let y = currentYear + 1; y >= currentYear - 6; y--) {
      years.push(y);
    }
    return years;
  }, [currentYear]);

  // Close product dropdown on outside click
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Debounced product search
  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(async () => {
      setIsSearchingProducts(true);
      try {
        const items = await fetchSummaryProducts(productQuery, 60);
        if (!cancelled) {
          setProductOptions(items);
        }
      } catch (err: unknown) {
        if (!cancelled) {
          const msg = err instanceof Error ? err.message : String(err);
          onToast(`Failed to search products: ${msg}`, "error");
        }
      } finally {
        if (!cancelled) setIsSearchingProducts(false);
      }
    }, 220);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [productQuery, onToast]);

  const loadReport = useCallback(
    async (prod: ProductSearchItem) => {
      if (filterMode === "range" && !dateFrom && !dateTo) {
        onToast("Select at least a start or end date for custom range.", "info");
        return;
      }

      setIsLoadingReport(true);
      try {
        const monthStr =
          filterMode === "month"
            ? `${selectedYear}-${String(selectedMonth).padStart(2, "0")}`
            : undefined;

        const data = await fetchProductSummaryReport({
          productId: prod.id,
          month: monthStr,
          year: filterMode === "year" ? selectedYear : undefined,
          dateFrom: filterMode === "range" && dateFrom ? dateFrom : undefined,
          dateTo: filterMode === "range" && dateTo ? dateTo : undefined,
          source: dataSource,
        });
        setReport(data);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        onToast(`Failed to load product summary: ${msg}`, "error");
      } finally {
        setIsLoadingReport(false);
      }
    },
    [filterMode, selectedYear, selectedMonth, dateFrom, dateTo, dataSource, onToast]
  );

  // Auto-reload report when filters or selected product change
  useEffect(() => {
    if (!selectedProduct) return;
    if (filterMode === "range" && !dateFrom && !dateTo) return;

    let cancelled = false;
    async function syncReport() {
      const monthStr =
        filterMode === "month"
          ? `${selectedYear}-${String(selectedMonth).padStart(2, "0")}`
          : undefined;
      try {
        const data = await fetchProductSummaryReport({
          productId: selectedProduct!.id,
          month: monthStr,
          year: filterMode === "year" ? selectedYear : undefined,
          dateFrom: filterMode === "range" && dateFrom ? dateFrom : undefined,
          dateTo: filterMode === "range" && dateTo ? dateTo : undefined,
          source: dataSource,
        });
        if (!cancelled) {
          setReport(data);
        }
      } catch (err: unknown) {
        if (!cancelled) {
          const msg = err instanceof Error ? err.message : String(err);
          onToast(`Failed to load product summary: ${msg}`, "error");
        }
      } finally {
        if (!cancelled) {
          setIsLoadingReport(false);
        }
      }
    }

    syncReport();
    return () => {
      cancelled = true;
    };
  }, [selectedProduct, filterMode, selectedYear, selectedMonth, dateFrom, dateTo, dataSource, onToast]);

  const handleSelectProduct = (prod: ProductSearchItem) => {
    setIsLoadingReport(true);
    setSelectedProduct(prod);
    setProductQuery(prod.default_code ? `[${prod.default_code}] ${prod.name}` : prod.name);
    setDropdownOpen(false);
  };

  const stepMonth = (delta: number) => {
    let m = selectedMonth + delta;
    let y = selectedYear;
    if (m < 1) {
      m = 12;
      y -= 1;
    } else if (m > 12) {
      m = 1;
      y += 1;
    }
    setSelectedYear(y);
    setSelectedMonth(m);
  };

  const filteredLines = useMemo(() => {
    if (!report) return [];
    const q = lineSearch.trim().toLowerCase();
    return report.lines.filter((line) => {
      if (lineDirectionFilter !== "all" && line.direction !== lineDirectionFilter) {
        return false;
      }
      if (!q) return true;
      return (
        line.document_number.toLowerCase().includes(q) ||
        line.partner_name.toLowerCase().includes(q) ||
        line.description.toLowerCase().includes(q) ||
        line.date.toLowerCase().includes(q)
      );
    });
  }, [report, lineDirectionFilter, lineSearch]);

  const handleExportCsv = () => {
    if (!report) return;
    const headers = [
      "Date",
      "Direction",
      "Document Type",
      "Refund",
      "Document #",
      "Partner",
      "Description",
      "Quantity",
      "UoM",
      "Unit Price",
      "Discount %",
      "Subtotal",
      "Currency",
    ];
    const escapeCsv = (val: unknown) => {
      const s = String(val ?? "");
      if (s.includes(",") || s.includes('"') || s.includes("\n")) {
        return `"${s.replace(/"/g, '""')}"`;
      }
      return s;
    };
    const rows = filteredLines.map((l) => [
      l.date,
      l.direction,
      l.move_type,
      l.is_refund ? "Yes" : "No",
      l.document_number,
      l.partner_name,
      l.description,
      l.is_refund ? -l.quantity : l.quantity,
      l.uom_name || "",
      l.price_unit,
      l.discount,
      l.is_refund ? -l.subtotal : l.subtotal,
      l.currency,
    ]);
    const csv = [headers.join(","), ...rows.map((r) => r.map(escapeCsv).join(","))].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const codePart = report.product.default_code || `product-${report.product.id}`;
    a.href = url;
    a.download = `summary-${codePart}-${report.period_label.toLowerCase().replace(/\s+/g, "-")}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const uomLabel = report?.product.uom_name || selectedProduct?.uom_name || "Units";
  const currency = report?.currency || "AED";

  return (
    <div className="space-y-6">
      {/* Controls & Filters */}
      <section className="bg-white rounded-xl ring-1 ring-slate-200/80 shadow-[0_1px_2px_rgb(15_23_42/0.04)] p-4 sm:p-5 space-y-4">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-end">
          {/* Product Search Combobox */}
          <div className="lg:col-span-5 relative" ref={dropdownRef}>
            <label htmlFor="summary-product-search" className="block text-[12.5px] font-medium text-slate-700 mb-1.5">
              Product / item <span className="text-slate-400 font-normal">· search by name or code (e.g. CGR05)</span>
            </label>
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="summary-product-search"
                type="text"
                value={productQuery}
                onFocus={() => setDropdownOpen(true)}
                onChange={(e) => {
                  setProductQuery(e.target.value);
                  setDropdownOpen(true);
                }}
                placeholder="Type product name or code, e.g. CGR05 or Carbon Dioxide..."
                className="w-full pl-9 pr-9 py-2 text-[13.5px] rounded-lg bg-slate-50 ring-1 ring-inset ring-slate-200 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/40 transition"
              />
              {isSearchingProducts ? (
                <Loader2 className="w-4 h-4 text-slate-400 animate-spin absolute right-3 top-1/2 -translate-y-1/2" />
              ) : productQuery ? (
                <button
                  type="button"
                  onClick={() => {
                    setProductQuery("");
                    setSelectedProduct(null);
                    setReport(null);
                    setDropdownOpen(true);
                  }}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 rounded text-slate-400 hover:text-slate-700"
                  aria-label="Clear product search"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              ) : null}
            </div>

            {dropdownOpen && (
              <div className="absolute z-30 mt-1.5 w-full bg-white rounded-xl shadow-lg ring-1 ring-slate-200 max-h-72 overflow-y-auto scroll-quiet">
                {productOptions.length === 0 ? (
                  <div className="px-4 py-6 text-center text-[13px] text-slate-500">
                    {isSearchingProducts ? "Searching Odoo products…" : "No matching products found in Odoo."}
                  </div>
                ) : (
                  <ul className="py-1 divide-y divide-slate-100">
                    {productOptions.map((prod) => {
                      const isSelected = selectedProduct?.id === prod.id;
                      return (
                        <li key={prod.id}>
                          <button
                            type="button"
                            onClick={() => handleSelectProduct(prod)}
                            className={`w-full text-left px-3.5 py-2.5 flex items-center justify-between gap-3 hover:bg-teal-50/60 transition ${
                              isSelected ? "bg-teal-50/80" : ""
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                {prod.default_code && (
                                  <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[11px] font-mono font-semibold bg-slate-100 text-slate-700 ring-1 ring-inset ring-slate-200">
                                    {prod.default_code}
                                  </span>
                                )}
                                <span className="text-[13px] font-medium text-slate-900 truncate">
                                  {prod.name}
                                </span>
                              </div>
                              <div className="mt-0.5 text-[11.5px] text-slate-500 flex items-center gap-2">
                                {prod.categ_name && <span>{prod.categ_name}</span>}
                                {prod.uom_name && <span>· {prod.uom_name}</span>}
                              </div>
                            </div>
                            <div className="text-right flex-shrink-0 text-[12px] text-slate-600 tabular">
                              AED {formatAmount(prod.list_price)}
                            </div>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            )}
          </div>

          {/* Filter Mode */}
          <div className="lg:col-span-4">
            <span className="block text-[12.5px] font-medium text-slate-700 mb-1.5">Period filter</span>
            <div className="flex items-center p-0.5 rounded-lg bg-slate-100 ring-1 ring-inset ring-slate-200/80">
              {(
                [
                  { id: "month", label: "Month" },
                  { id: "year", label: "Year" },
                  { id: "range", label: "Custom" },
                  { id: "all", label: "All time" },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setFilterMode(m.id)}
                  className={`flex-1 px-2.5 py-1.5 rounded-md text-[12.5px] font-medium transition ${
                    filterMode === m.id
                      ? "bg-white text-slate-900 shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          {/* Data Source */}
          <div className="lg:col-span-3">
            <span className="block text-[12.5px] font-medium text-slate-700 mb-1.5">Odoo source</span>
            <div className="flex items-center p-0.5 rounded-lg bg-slate-100 ring-1 ring-inset ring-slate-200/80">
              <button
                type="button"
                onClick={() => setDataSource("invoices")}
                className={`flex-1 px-2.5 py-1.5 rounded-md text-[12.5px] font-medium transition ${
                  dataSource === "invoices"
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
                title="Posted Vendor Bills & Customer Invoices"
              >
                Invoices & Bills
              </button>
              <button
                type="button"
                onClick={() => setDataSource("orders")}
                className={`flex-1 px-2.5 py-1.5 rounded-md text-[12.5px] font-medium transition ${
                  dataSource === "orders"
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
                title="Confirmed Purchase Orders & Sales Orders"
              >
                PO & SO Orders
              </button>
            </div>
          </div>
        </div>

        {/* Sub-filters based on Filter Mode */}
        {filterMode !== "all" && (
          <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
            {filterMode === "month" && (
              <div className="flex flex-wrap items-center gap-2">
                <Calendar className="w-4 h-4 text-slate-400" />
                <button
                  type="button"
                  onClick={() => stepMonth(-1)}
                  className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 transition"
                  aria-label="Previous month"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <select
                  aria-label="Select month"
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(Number(e.target.value))}
                  className="px-3 py-1.5 rounded-lg bg-slate-50 ring-1 ring-inset ring-slate-200 text-[13px] font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-600/40"
                >
                  {MONTHS.map((m) => (
                    <option key={m.value} value={m.value}>
                      {m.label}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Select year"
                  value={selectedYear}
                  onChange={(e) => setSelectedYear(Number(e.target.value))}
                  className="px-3 py-1.5 rounded-lg bg-slate-50 ring-1 ring-inset ring-slate-200 text-[13px] font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-600/40"
                >
                  {yearOptions.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => stepMonth(1)}
                  className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 transition"
                  aria-label="Next month"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedYear(currentYear);
                    setSelectedMonth(currentMonth);
                  }}
                  className="ml-1 px-2.5 py-1.5 rounded-lg text-[12px] font-medium text-teal-700 hover:bg-teal-50 transition"
                >
                  This month
                </button>
              </div>
            )}

            {filterMode === "year" && (
              <div className="flex items-center gap-2">
                <Calendar className="w-4 h-4 text-slate-400" />
                <span className="text-[13px] text-slate-600">Year:</span>
                <select
                  aria-label="Select year"
                  value={selectedYear}
                  onChange={(e) => setSelectedYear(Number(e.target.value))}
                  className="px-3 py-1.5 rounded-lg bg-slate-50 ring-1 ring-inset ring-slate-200 text-[13px] font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-600/40"
                >
                  {yearOptions.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {filterMode === "range" && (
              <div className="flex flex-wrap items-center gap-2.5">
                <Calendar className="w-4 h-4 text-slate-400" />
                <label className="flex items-center gap-1.5 text-[12.5px] text-slate-600">
                  From
                  <input
                    type="date"
                    value={dateFrom}
                    onChange={(e) => setDateFrom(e.target.value)}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-50 ring-1 ring-inset ring-slate-200 text-[13px] text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-600/40"
                  />
                </label>
                <label className="flex items-center gap-1.5 text-[12.5px] text-slate-600">
                  To
                  <input
                    type="date"
                    value={dateTo}
                    onChange={(e) => setDateTo(e.target.value)}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-50 ring-1 ring-inset ring-slate-200 text-[13px] text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-600/40"
                  />
                </label>
              </div>
            )}

            {selectedProduct && (
              <button
                type="button"
                onClick={() => loadReport(selectedProduct)}
                disabled={isLoadingReport}
                className={buttonStyles.secondary}
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isLoadingReport ? "animate-spin" : ""}`} />
                Refresh report
              </button>
            )}
          </div>
        )}
      </section>

      {/* Empty state before product selected */}
      {!selectedProduct && (
        <div className="bg-white rounded-xl ring-1 ring-slate-200/80 p-12 text-center">
          <div className="w-12 h-12 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center mx-auto mb-3">
            <Package className="w-6 h-6" />
          </div>
          <h3 className="text-[15px] font-semibold text-slate-900">Select a product to view its summary</h3>
          <p className="mt-1 text-[13px] text-slate-500 max-w-md mx-auto">
            Search by product name or code above (for example <span className="font-mono font-semibold text-slate-700">CGR05</span> for Carbon Dioxide Refilling 0.5 kg) to see how many were purchased, sold, and how many times the product line was used.
          </p>
        </div>
      )}

      {/* Loading state */}
      {selectedProduct && isLoadingReport && !report && (
        <div className="bg-white rounded-xl ring-1 ring-slate-200/80 p-12 flex flex-col items-center justify-center gap-3 text-slate-500">
          <Loader2 className="w-6 h-6 animate-spin text-teal-700" />
          <span className="text-[13px]">Querying Odoo purchase & sales lines…</span>
        </div>
      )}

      {/* Report Content */}
      {report && (
        <div className="space-y-6">
          {report.warning && (
            <div className="rounded-xl p-3.5 bg-amber-50 ring-1 ring-inset ring-amber-600/20 flex items-center gap-2.5 text-[13px] text-amber-800">
              <AlertTriangle className="w-4 h-4 flex-shrink-0 text-amber-600" />
              <span>{report.warning}</span>
            </div>
          )}

          {/* Product Banner */}
          <div className="bg-white rounded-xl ring-1 ring-slate-200/80 shadow-[0_1px_2px_rgb(15_23_42/0.04)] px-5 py-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex items-start gap-3.5 min-w-0">
              <div className="w-10 h-10 rounded-lg bg-teal-50 text-teal-700 flex items-center justify-center flex-shrink-0">
                <Package className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  {report.product.default_code && (
                    <span className="px-2 py-0.5 rounded-md text-[12px] font-mono font-semibold bg-slate-900 text-white">
                      {report.product.default_code}
                    </span>
                  )}
                  <h2 className="text-[16px] font-semibold tracking-tight text-slate-900 truncate">
                    {report.product.name}
                  </h2>
                </div>
                <p className="mt-1 text-[12.5px] text-slate-500 flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span>
                    Period: <strong className="text-slate-700 font-medium">{report.period_label}</strong>
                  </span>
                  <span>
                    Source:{" "}
                    <strong className="text-slate-700 font-medium">
                      {report.source === "invoices" ? "Posted Invoices & Vendor Bills" : "Confirmed Sales & Purchase Orders"}
                    </strong>
                  </span>
                  {report.product.categ_name && <span>Category: {report.product.categ_name}</span>}
                  <span>UoM: {uomLabel}</span>
                </p>
              </div>
            </div>

            <div className="flex items-center gap-4 flex-shrink-0 text-[12.5px]">
              <div className="text-right">
                <div className="text-slate-400">List price</div>
                <div className="font-semibold text-slate-800 tabular">
                  {currency} {formatAmount(report.product.list_price)}
                </div>
              </div>
              <div className="h-7 w-px bg-slate-200" />
              <div className="text-right">
                <div className="text-slate-400">Cost price</div>
                <div className="font-semibold text-slate-800 tabular">
                  {currency} {formatAmount(report.product.standard_price)}
                </div>
              </div>
            </div>
          </div>

          {/* 4 KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            {/* Purchased */}
            <div className="bg-white rounded-xl ring-1 ring-slate-200/80 shadow-[0_1px_2px_rgb(15_23_42/0.04)] p-4">
              <div className="flex items-center justify-between">
                <span className="text-[12.5px] font-medium text-slate-500">Purchased</span>
                <span className="w-8 h-8 rounded-lg bg-sky-50 text-sky-700 flex items-center justify-center">
                  <ShoppingCart className="w-4 h-4" />
                </span>
              </div>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="text-[26px] font-semibold tracking-tight text-slate-900 tabular">
                  {report.metrics.purchased_qty.toLocaleString()}
                </span>
                <span className="text-[13px] text-slate-500">{uomLabel}</span>
              </div>
              <div className="mt-2 pt-2 border-t border-slate-100 flex items-center justify-between text-[12px] text-slate-500">
                <span>
                  <strong className="text-slate-700 tabular">{report.metrics.purchased_lines}</strong> line
                  {report.metrics.purchased_lines === 1 ? "" : "s"} ·{" "}
                  <strong className="text-slate-700 tabular">{report.metrics.purchased_documents}</strong> doc
                  {report.metrics.purchased_documents === 1 ? "" : "s"}
                </span>
                <span className="font-medium text-slate-700 tabular">
                  {currency} {formatAmount(report.metrics.purchased_amount)}
                </span>
              </div>
            </div>

            {/* Sold */}
            <div className="bg-white rounded-xl ring-1 ring-slate-200/80 shadow-[0_1px_2px_rgb(15_23_42/0.04)] p-4">
              <div className="flex items-center justify-between">
                <span className="text-[12.5px] font-medium text-slate-500">Sold</span>
                <span className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center">
                  <TrendingUp className="w-4 h-4" />
                </span>
              </div>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="text-[26px] font-semibold tracking-tight text-slate-900 tabular">
                  {report.metrics.sold_qty.toLocaleString()}
                </span>
                <span className="text-[13px] text-slate-500">{uomLabel}</span>
              </div>
              <div className="mt-2 pt-2 border-t border-slate-100 flex items-center justify-between text-[12px] text-slate-500">
                <span>
                  <strong className="text-slate-700 tabular">{report.metrics.sold_lines}</strong> line
                  {report.metrics.sold_lines === 1 ? "" : "s"} ·{" "}
                  <strong className="text-slate-700 tabular">{report.metrics.sold_documents}</strong> doc
                  {report.metrics.sold_documents === 1 ? "" : "s"}
                </span>
                <span className="font-medium text-slate-700 tabular">
                  {currency} {formatAmount(report.metrics.sold_amount)}
                </span>
              </div>
            </div>

            {/* Total Line Usage */}
            <div className="bg-white rounded-xl ring-1 ring-slate-200/80 shadow-[0_1px_2px_rgb(15_23_42/0.04)] p-4">
              <div className="flex items-center justify-between">
                <span className="text-[12.5px] font-medium text-slate-500">Product line used</span>
                <span className="w-8 h-8 rounded-lg bg-teal-50 text-teal-700 flex items-center justify-center">
                  <Layers className="w-4 h-4" />
                </span>
              </div>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="text-[26px] font-semibold tracking-tight text-slate-900 tabular">
                  {report.metrics.total_times_used.toLocaleString()}
                </span>
                <span className="text-[13px] text-slate-500">
                  time{report.metrics.total_times_used === 1 ? "" : "s"}
                </span>
              </div>
              <div className="mt-2 pt-2 border-t border-slate-100 flex items-center justify-between text-[12px] text-slate-500">
                <span>
                  Across <strong className="text-slate-700 tabular">{report.metrics.total_documents}</strong> document
                  {report.metrics.total_documents === 1 ? "" : "s"}
                </span>
                <span className="tabular">
                  {report.metrics.purchased_lines}P / {report.metrics.sold_lines}S
                </span>
              </div>
            </div>

            {/* Net Movement */}
            <div className="bg-white rounded-xl ring-1 ring-slate-200/80 shadow-[0_1px_2px_rgb(15_23_42/0.04)] p-4">
              <div className="flex items-center justify-between">
                <span className="text-[12.5px] font-medium text-slate-500">Net (Purchased − Sold)</span>
                <span className="w-8 h-8 rounded-lg bg-amber-50 text-amber-700 flex items-center justify-center">
                  <Scale className="w-4 h-4" />
                </span>
              </div>
              <div className="mt-2 flex items-baseline gap-2">
                <span
                  className={`text-[26px] font-semibold tracking-tight tabular ${
                    report.metrics.net_qty > 0
                      ? "text-sky-700"
                      : report.metrics.net_qty < 0
                      ? "text-amber-700"
                      : "text-slate-900"
                  }`}
                >
                  {report.metrics.net_qty > 0 ? `+${report.metrics.net_qty.toLocaleString()}` : report.metrics.net_qty.toLocaleString()}
                </span>
                <span className="text-[13px] text-slate-500">{uomLabel}</span>
              </div>
              <div className="mt-2 pt-2 border-t border-slate-100 flex items-center justify-between text-[12px] text-slate-500">
                <span>Avg cost: {currency} {formatAmount(report.metrics.avg_purchase_price)}</span>
                <span>Avg sale: {currency} {formatAmount(report.metrics.avg_sale_price)}</span>
              </div>
            </div>
          </div>

          {/* Monthly Breakdown Table */}
          {report.monthly_breakdown.length > 0 && (
            <section className="bg-white rounded-xl ring-1 ring-slate-200/80 shadow-[0_1px_2px_rgb(15_23_42/0.04)] overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
                <div>
                  <h3 className="text-[14px] font-semibold text-slate-900">Monthly breakdown</h3>
                  <p className="text-[12px] text-slate-500">
                    Purchased vs. sold quantities and product line counts per month
                  </p>
                </div>
                <span className="text-[12px] text-slate-400 tabular">
                  {report.monthly_breakdown.length} month{report.monthly_breakdown.length === 1 ? "" : "s"}
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-[13px]">
                  <thead>
                    <tr className="bg-slate-50/80 border-b border-slate-200/70 text-[11.5px] font-semibold text-slate-500 uppercase tracking-wider">
                      <th className="py-2.5 px-4">Month</th>
                      <th className="py-2.5 px-4 text-right">Purchased qty</th>
                      <th className="py-2.5 px-4 text-right">Purchase lines</th>
                      <th className="py-2.5 px-4 text-right">Purchased ({currency})</th>
                      <th className="py-2.5 px-4 text-right">Sold qty</th>
                      <th className="py-2.5 px-4 text-right">Sales lines</th>
                      <th className="py-2.5 px-4 text-right">Sold ({currency})</th>
                      <th className="py-2.5 px-4 text-right">Total lines used</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {report.monthly_breakdown.map((b) => (
                      <tr key={b.month} className="hover:bg-slate-50/70 transition">
                        <td className="py-2.5 px-4 font-medium text-slate-900">{b.month_label}</td>
                        <td className="py-2.5 px-4 text-right tabular font-medium text-sky-700">
                          {b.purchased_qty.toLocaleString()}
                        </td>
                        <td className="py-2.5 px-4 text-right tabular text-slate-600">{b.purchased_lines}</td>
                        <td className="py-2.5 px-4 text-right tabular text-slate-700">
                          {formatAmount(b.purchased_amount)}
                        </td>
                        <td className="py-2.5 px-4 text-right tabular font-medium text-emerald-700">
                          {b.sold_qty.toLocaleString()}
                        </td>
                        <td className="py-2.5 px-4 text-right tabular text-slate-600">{b.sold_lines}</td>
                        <td className="py-2.5 px-4 text-right tabular text-slate-700">
                          {formatAmount(b.sold_amount)}
                        </td>
                        <td className="py-2.5 px-4 text-right tabular font-semibold text-slate-900">
                          {b.total_lines}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* Detailed Transaction Lines */}
          <section className="bg-white rounded-xl ring-1 ring-slate-200/80 shadow-[0_1px_2px_rgb(15_23_42/0.04)] overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-[14px] font-semibold text-slate-900 mr-2">Product line history</h3>
                {(
                  [
                    { id: "all", label: "All", count: report.lines.length },
                    { id: "purchased", label: "Purchased", count: report.metrics.purchased_lines },
                    { id: "sold", label: "Sold", count: report.metrics.sold_lines },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setLineDirectionFilter(tab.id)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[12px] font-medium transition ${
                      lineDirectionFilter === tab.id
                        ? "bg-slate-900 text-white"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200/70"
                    }`}
                  >
                    {tab.label}
                    <span
                      className={`px-1.5 py-px rounded text-[11px] tabular ${
                        lineDirectionFilter === tab.id ? "bg-slate-700 text-slate-200" : "bg-white text-slate-600"
                      }`}
                    >
                      {tab.count}
                    </span>
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={lineSearch}
                    onChange={(e) => setLineSearch(e.target.value)}
                    placeholder="Filter doc # or partner…"
                    className="pl-8 pr-3 py-1.5 text-[12.5px] rounded-lg bg-slate-50 ring-1 ring-inset ring-slate-200 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/40"
                  />
                </div>
                {filteredLines.length > 0 && (
                  <button type="button" onClick={handleExportCsv} className={buttonStyles.secondary}>
                    <Download className="w-3.5 h-3.5" />
                    Export CSV
                  </button>
                )}
              </div>
            </div>

            {filteredLines.length === 0 ? (
              <div className="px-6 py-12 text-center text-[13px] text-slate-500">
                <FileText className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                No matching purchase or sales lines found for {report.period_label}.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-[13px]">
                  <thead>
                    <tr className="bg-slate-50/80 border-b border-slate-200/70 text-[11.5px] font-semibold text-slate-500 uppercase tracking-wider">
                      <th className="py-2.5 px-4">Date</th>
                      <th className="py-2.5 px-4">Type</th>
                      <th className="py-2.5 px-4">Document #</th>
                      <th className="py-2.5 px-4">Partner</th>
                      <th className="py-2.5 px-4">Description</th>
                      <th className="py-2.5 px-4 text-right">Qty</th>
                      <th className="py-2.5 px-4 text-right">Unit price</th>
                      <th className="py-2.5 px-4 text-right">Subtotal</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredLines.map((line) => {
                      const isPurchased = line.direction === "purchased";
                      return (
                        <tr key={`${line.move_type}-${line.line_id}`} className="hover:bg-slate-50/70 transition">
                          <td className="py-2.5 px-4 text-slate-600 whitespace-nowrap tabular">{line.date || "—"}</td>
                          <td className="py-2.5 px-4 whitespace-nowrap">
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11.5px] font-medium ring-1 ring-inset ${
                                line.is_refund
                                  ? "bg-amber-50 text-amber-800 ring-amber-600/20"
                                  : isPurchased
                                  ? "bg-sky-50 text-sky-800 ring-sky-600/20"
                                  : "bg-emerald-50 text-emerald-800 ring-emerald-600/20"
                              }`}
                            >
                              {isPurchased ? (
                                <ArrowDownLeft className="w-3 h-3" />
                              ) : (
                                <ArrowUpRight className="w-3 h-3" />
                              )}
                              {isPurchased ? "Purchased" : "Sold"}
                              {line.is_refund ? " (Refund)" : ""}
                            </span>
                          </td>
                          <td className="py-2.5 px-4 font-mono text-[12px] font-medium text-slate-800 whitespace-nowrap">
                            {line.document_number}
                          </td>
                          <td className="py-2.5 px-4 text-slate-800 max-w-[220px] truncate" title={line.partner_name}>
                            {line.partner_name}
                          </td>
                          <td className="py-2.5 px-4 text-slate-500 max-w-[280px] truncate" title={line.description}>
                            {line.description || "—"}
                          </td>
                          <td className="py-2.5 px-4 text-right tabular font-medium text-slate-900 whitespace-nowrap">
                            {line.is_refund ? `-${line.quantity}` : line.quantity}{" "}
                            <span className="text-[11.5px] font-normal text-slate-400">
                              {line.uom_name || uomLabel}
                            </span>
                          </td>
                          <td className="py-2.5 px-4 text-right tabular text-slate-600 whitespace-nowrap">
                            {formatAmount(line.price_unit)}
                          </td>
                          <td className="py-2.5 px-4 text-right tabular font-medium text-slate-900 whitespace-nowrap">
                            {line.currency} {line.is_refund ? `-${formatAmount(line.subtotal)}` : formatAmount(line.subtotal)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
