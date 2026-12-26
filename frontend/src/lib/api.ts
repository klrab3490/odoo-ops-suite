import { AuditResponse, CustomerDetailResponse } from "@/types/odoo";
import { ProductSearchItem, ProductSummaryResponse, SummaryDataSource } from "@/types/summary";
import {
  OdooInstanceUpsertPayload,
  OdooTestResponse,
  SetupConfigResponse,
  SetupConfigUpdatePayload,
  SetupUserPublic,
  VersionCheckResponse,
  WindowsUpdateInstallResponse,
} from "@/types/setup";

const API_BASE = "";

async function handleResponse<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let errorDetail = `HTTP ${res.status}: ${res.statusText}`;
    try {
      const data = await res.json();
      if (data.detail) {
        errorDetail = typeof data.detail === "string" ? data.detail : JSON.stringify(data.detail);
      }
    } catch {
      // ignore json parse error
    }
    throw new Error(errorDetail);
  }
  return res.json() as Promise<T>;
}

export async function fetchAuditData(
  minBalance: number = 0.01,
  date?: string,
  period: string = "this_month",
  minInvoiceAgeDays: number = 30,
  partnerType: "debtor" | "creditor" | "all" = "debtor",
  refresh: boolean = false
): Promise<AuditResponse> {
  const params = new URLSearchParams();
  if (minBalance) params.append("min_balance", minBalance.toString());
  if (date) {
    params.append("date", date);
  } else if (period) {
    params.append("period", period);
  }
  if (minInvoiceAgeDays) {
    params.append("min_invoice_age_days", minInvoiceAgeDays.toString());
  }
  params.append("partner_type", partnerType);
  if (refresh) {
    params.append("refresh", "true");
  }

  const url = `${API_BASE}/api/v1/emails/audit-outstanding${params.toString() ? `?${params.toString()}` : ""}`;
  const res = await fetch(url, { cache: "no-store" });
  return handleResponse<AuditResponse>(res);
}

export async function fetchCustomerOutstandingLines(outstandingId: number): Promise<CustomerDetailResponse> {
  const url = `${API_BASE}/api/v1/emails/outstanding-lines/${outstandingId}`;
  const res = await fetch(url, { cache: "no-store" });
  return handleResponse<CustomerDetailResponse>(res);
}

export async function fetchMonthlyPending(outstandingId: number): Promise<CustomerDetailResponse> {
  const url = `${API_BASE}/api/v1/emails/monthly-pending/${outstandingId}`;
  const res = await fetch(url, { cache: "no-store" });
  return handleResponse<CustomerDetailResponse>(res);
}

export interface SendCustomizedStatementPayload {
  outstanding_id: number;
  reminder_level: string;
  custom_subject?: string | null;
  custom_note?: string | null;
  recipient_email_override?: string | null;
  to_emails?: string[] | null;
  cc_emails?: string[] | null;
  force_send?: boolean;
  bypass_skip?: boolean;
}

export async function sendCustomizedStatement(payload: SendCustomizedStatementPayload) {
  const url = `${API_BASE}/api/v1/emails/send-customized-statement`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return handleResponse<{ status: string; message: string; mail_id?: number }>(res);
}

export async function updateCustomerEmails(
  outstandingId: number,
  toEmails: string[],
  ccEmails: string[] = []
) {
  const url = `${API_BASE}/api/v1/emails/${outstandingId}/emails`;
  const res = await fetch(url, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ to_emails: toEmails, cc_emails: ccEmails }),
  });
  return handleResponse<{
    success: boolean;
    email: string;
    to_emails: string[];
    cc_emails: string[];
    message: string;
  }>(res);
}

export async function fetchSkippedAccounts() {
  const url = `${API_BASE}/api/v1/emails/skipped-accounts`;
  const res = await fetch(url, { cache: "no-store" });
  return handleResponse<Array<{ outstanding_id: number; partner_id?: number; name: string; email?: string; reason?: string }>>(res);
}

export async function toggleSkipSOA(outstandingId: number, skip: boolean = true, reason?: string) {
  const url = `${API_BASE}/api/v1/emails/skip-soa`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ outstanding_id: outstandingId, skip, reason }),
  });
  return handleResponse<{ outstanding_id: number; skip: boolean; status: string; message: string }>(res);
}

export async function flushOutgoingMailQueue() {
  const url = `${API_BASE}/api/v1/emails/flush-queue`;
  const res = await fetch(url, { method: "POST" });
  return handleResponse<{ status: string; message: string }>(res);
}

export async function retryFailedEmails() {
  const url = `${API_BASE}/api/v1/emails/retry-failed`;
  const res = await fetch(url, { method: "POST" });
  return handleResponse<{ status: string; message: string }>(res);
}

export async function registerOdooTemplates() {
  const url = `${API_BASE}/api/v1/emails/register-odoo-templates`;
  const res = await fetch(url, { method: "POST" });
  return handleResponse<{ status: string; message: string }>(res);
}


export interface OdooHealthDetail {
  status: "connected" | "disconnected";
  url?: string;
  database?: string;
  username?: string;
  server_version?: string | null;
  authenticated_uid?: number | null;
  error?: string | null;
}

export interface BackendHealthResponse {
  status: "online" | "offline";
  app_name?: string;
  environment?: string;
  email_mode?: string;
  odoo: OdooHealthDetail;
}

export async function checkBackendHealth(): Promise<BackendHealthResponse> {
  const url = `${API_BASE}/api/v1/health`;
  const res = await fetch(url, { cache: "no-store" });
  return handleResponse<BackendHealthResponse>(res);
}

// ─── Company API ─────────────────────────────────────────────────────────────

import { Company, CompanyUpdatePayload, LocationMetadata } from "@/types/company";
import {
  PricelistSummary,
  PricelistDetail,
  ProductOption,
  PricelistCreatePayload,
  PricelistUpdatePayload,
  PricelistItem,
  PricelistItemCreatePayload,
  PricelistItemUpdatePayload,
  PricelistPartnerInfo,
  PricelistPartnerUpdatePayload,
  CustomerOption,
  CurrencyOption,
  PriceComparisonResponse,
  CompanyPricingListResponse,
  ApplyInvoicePricePayload,
  BatchApplyInvoicePricePayload,
} from "@/types/pricelist";
import {
  UnmappedPaymentsResponse,
  ReconcilePaymentPayload,
  ReconcilePaymentResponse,
} from "@/types/payment";

export async function fetchCompanies(): Promise<Company[]> {
  const url = `${API_BASE}/api/v1/companies`;
  const res = await fetch(url, { cache: "no-store" });
  return handleResponse<Company[]>(res);
}

export async function fetchCompany(id: number): Promise<Company> {
  const url = `${API_BASE}/api/v1/companies/${id}`;
  const res = await fetch(url, { cache: "no-store" });
  return handleResponse<Company>(res);
}

export async function updateCompany(id: number, payload: CompanyUpdatePayload): Promise<Company> {
  const url = `${API_BASE}/api/v1/companies/${id}`;
  const res = await fetch(url, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return handleResponse<Company>(res);
}

export async function fetchLocationsMetadata(countryId?: number): Promise<LocationMetadata> {
  const params = countryId ? `?country_id=${countryId}` : "";
  const url = `${API_BASE}/api/v1/companies/metadata/locations${params}`;
  const res = await fetch(url, { cache: "no-store" });
  return handleResponse<LocationMetadata>(res);
}

// ─── Price Lists API ─────────────────────────────────────────────────────────

export async function fetchPricelists(search?: string, activeOnly: boolean = false): Promise<PricelistSummary[]> {
  const params = new URLSearchParams();
  if (search) params.append("search", search);
  if (activeOnly) params.append("active_only", "true");
  const url = `${API_BASE}/api/v1/pricelists${params.toString() ? `?${params.toString()}` : ""}`;
  const res = await fetch(url, { cache: "no-store" });
  return handleResponse<PricelistSummary[]>(res);
}

export async function fetchPricelist(id: number): Promise<PricelistDetail> {
  const url = `${API_BASE}/api/v1/pricelists/${id}`;
  const res = await fetch(url, { cache: "no-store" });
  return handleResponse<PricelistDetail>(res);
}

export async function createPricelist(payload: PricelistCreatePayload): Promise<PricelistSummary> {
  const url = `${API_BASE}/api/v1/pricelists`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return handleResponse<PricelistSummary>(res);
}

export async function updatePricelist(id: number, payload: PricelistUpdatePayload): Promise<PricelistSummary> {
  const url = `${API_BASE}/api/v1/pricelists/${id}`;
  const res = await fetch(url, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return handleResponse<PricelistSummary>(res);
}

export async function deletePricelist(id: number): Promise<{ success: boolean; message: string; deleted_id: number }> {
  const url = `${API_BASE}/api/v1/pricelists/${id}`;
  const res = await fetch(url, { method: "DELETE" });
  return handleResponse<{ success: boolean; message: string; deleted_id: number }>(res);
}

export async function fetchCurrencyOptions(): Promise<CurrencyOption[]> {
  const url = `${API_BASE}/api/v1/pricelists/currencies/options`;
  const res = await fetch(url, { cache: "no-store" });
  return handleResponse<CurrencyOption[]>(res);
}

export async function fetchProductOptions(search?: string): Promise<ProductOption[]> {
  const params = new URLSearchParams();
  if (search) params.append("search", search);
  const url = `${API_BASE}/api/v1/pricelists/products/options${params.toString() ? `?${params.toString()}` : ""}`;
  const res = await fetch(url, { cache: "no-store" });
  return handleResponse<ProductOption[]>(res);
}

export async function createPricelistItem(payload: PricelistItemCreatePayload): Promise<PricelistItem> {
  const url = `${API_BASE}/api/v1/pricelists/items`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return handleResponse<PricelistItem>(res);
}

export async function updatePricelistItem(id: number, payload: PricelistItemUpdatePayload): Promise<PricelistItem> {
  const url = `${API_BASE}/api/v1/pricelists/items/${id}`;
  const res = await fetch(url, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return handleResponse<PricelistItem>(res);
}

export async function deletePricelistItem(id: number): Promise<{ success: boolean; message: string }> {
  const url = `${API_BASE}/api/v1/pricelists/items/${id}`;
  const res = await fetch(url, { method: "DELETE" });
  return handleResponse<{ success: boolean; message: string }>(res);
}

export async function updatePricelistPartner(
  pricelistId: number,
  payload: PricelistPartnerUpdatePayload
): Promise<PricelistPartnerInfo> {
  const url = `${API_BASE}/api/v1/pricelists/${pricelistId}/partner`;
  const res = await fetch(url, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return handleResponse<PricelistPartnerInfo>(res);
}

export async function fetchCustomerOptions(search?: string): Promise<CustomerOption[]> {
  const params = new URLSearchParams();
  if (search) params.append("search", search);
  const url = `${API_BASE}/api/v1/pricelists/customers/options${params.toString() ? `?${params.toString()}` : ""}`;
  const res = await fetch(url, { cache: "no-store" });
  return handleResponse<CustomerOption[]>(res);
}

export async function linkCustomerToPricelist(
  pricelistId: number,
  partnerId: number
): Promise<PricelistPartnerInfo> {
  const url = `${API_BASE}/api/v1/pricelists/${pricelistId}/link-partner`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ partner_id: partnerId }),
  });
  return handleResponse<PricelistPartnerInfo>(res);
}

export async function fetchPricelistInvoiceComparison(
  pricelistId: number,
  partnerId?: number,
  limit: number = 50,
  discrepancyOnly: boolean = false,
  dateFilter: string = "this_or_last_month"
): Promise<PriceComparisonResponse> {
  const params = new URLSearchParams();
  if (partnerId) params.append("partner_id", partnerId.toString());
  if (limit) params.append("limit", limit.toString());
  if (discrepancyOnly) params.append("discrepancy_only", "true");
  if (dateFilter) params.append("date_filter", dateFilter);
  const url = `${API_BASE}/api/v1/pricelists/${pricelistId}/compare-invoices${params.toString() ? `?${params.toString()}` : ""}`;
  const res = await fetch(url, { cache: "no-store" });
  return handleResponse<PriceComparisonResponse>(res);
}

export async function fetchInvoicePriceComparison(
  invoiceId: number,
  pricelistId?: number
): Promise<PriceComparisonResponse> {
  const params = new URLSearchParams();
  if (pricelistId) params.append("pricelist_id", pricelistId.toString());
  const url = `${API_BASE}/api/v1/pricelists/compare/invoice/${invoiceId}${params.toString() ? `?${params.toString()}` : ""}`;
  const res = await fetch(url, { cache: "no-store" });
  return handleResponse<PriceComparisonResponse>(res);
}

export async function fetchPartnerPriceComparison(
  partnerId: number,
  limit: number = 50,
  discrepancyOnly: boolean = false,
  dateFilter: string = "this_or_last_month"
): Promise<PriceComparisonResponse> {
  const params = new URLSearchParams();
  if (limit) params.append("limit", limit.toString());
  if (discrepancyOnly) params.append("discrepancy_only", "true");
  if (dateFilter) params.append("date_filter", dateFilter);
  const url = `${API_BASE}/api/v1/pricelists/compare/partner/${partnerId}${params.toString() ? `?${params.toString()}` : ""}`;
  const res = await fetch(url, { cache: "no-store" });
  return handleResponse<PriceComparisonResponse>(res);
}

export async function fetchCompaniesPricingOverview(
  refresh: boolean = false
): Promise<CompanyPricingListResponse> {
  const params = refresh ? "?refresh=true" : "";
  const url = `${API_BASE}/api/v1/pricelists/companies-overview${params}`;
  const res = await fetch(url, { cache: "no-store" });
  return handleResponse<CompanyPricingListResponse>(res);
}

export async function applyInvoicePriceToPricelist(
  payload: ApplyInvoicePricePayload
): Promise<PricelistItem> {
  const url = `${API_BASE}/api/v1/pricelists/apply-invoice-price`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return handleResponse<PricelistItem>(res);
}

export async function batchApplyInvoicePricesToPricelist(
  payload: BatchApplyInvoicePricePayload
): Promise<{ success: boolean; applied_count: number; failed_count: number; errors: string[] }> {
  const url = `${API_BASE}/api/v1/pricelists/batch-apply-invoice-price`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return handleResponse<{ success: boolean; applied_count: number; failed_count: number; errors: string[] }>(res);
}

export async function createPricelistForPartner(
  partnerId: number,
  currencyId?: number
): Promise<PricelistDetail> {
  // Without a currency the backend uses AED as found on the active Odoo database.
  const query = currencyId ? `?currency_id=${currencyId}` : "";
  const url = `${API_BASE}/api/v1/pricelists/create-for-partner/${partnerId}${query}`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
  });
  return handleResponse<PricelistDetail>(res);
}

// ─── Unmapped Payments API ───────────────────────────────────────────────────

export async function fetchUnmappedPayments(
  refresh: boolean = false
): Promise<UnmappedPaymentsResponse> {
  const params = refresh ? "?refresh=true" : "";
  const url = `${API_BASE}/api/v1/payments/unmapped${params}`;
  const res = await fetch(url, { cache: "no-store" });
  return handleResponse<UnmappedPaymentsResponse>(res);
}

export async function reconcilePaymentToInvoices(
  payload: ReconcilePaymentPayload
): Promise<ReconcilePaymentResponse> {
  const url = `${API_BASE}/api/v1/payments/reconcile`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return handleResponse<ReconcilePaymentResponse>(res);
}

export async function deleteDraftEntry(
  moveId: number
): Promise<{ success: boolean; action: string; message: string }> {
  const url = `${API_BASE}/api/v1/payments/draft-entry/${moveId}`;
  const res = await fetch(url, {
    method: "DELETE",
  });
  return handleResponse<{ success: boolean; action: string; message: string }>(res);
}

// ─── Product Summary API ─────────────────────────────────────────────────────

export async function fetchSummaryProducts(
  search?: string,
  limit: number = 50
): Promise<ProductSearchItem[]> {
  const params = new URLSearchParams();
  if (search && search.trim()) params.append("search", search.trim());
  params.append("limit", limit.toString());
  const url = `${API_BASE}/api/v1/summary/products?${params.toString()}`;
  const res = await fetch(url, { cache: "no-store" });
  return handleResponse<ProductSearchItem[]>(res);
}

export async function fetchProductSummaryReport(options: {
  productId?: number;
  productCode?: string;
  month?: string;
  year?: number;
  dateFrom?: string;
  dateTo?: string;
  source?: SummaryDataSource;
}): Promise<ProductSummaryResponse> {
  const params = new URLSearchParams();
  if (options.productId !== undefined) params.append("product_id", options.productId.toString());
  if (options.productCode) params.append("product_code", options.productCode);
  if (options.month) params.append("month", options.month);
  if (options.year !== undefined) params.append("year", options.year.toString());
  if (options.dateFrom) params.append("date_from", options.dateFrom);
  if (options.dateTo) params.append("date_to", options.dateTo);
  if (options.source) params.append("source", options.source);

  const url = `${API_BASE}/api/v1/summary/product-report?${params.toString()}`;
  const res = await fetch(url, { cache: "no-store" });
  return handleResponse<ProductSummaryResponse>(res);
}

// ─── Setup & Version API ─────────────────────────────────────────────────────

export async function fetchSetupConfig(): Promise<SetupConfigResponse> {
  const res = await fetch(`${API_BASE}/api/v1/setup`, { cache: "no-store" });
  return handleResponse<SetupConfigResponse>(res);
}

export async function updateSetupConfig(
  payload: SetupConfigUpdatePayload
): Promise<SetupConfigResponse> {
  const res = await fetch(`${API_BASE}/api/v1/setup`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return handleResponse<SetupConfigResponse>(res);
}

export async function upsertOdooInstance(
  payload: OdooInstanceUpsertPayload
): Promise<SetupConfigResponse> {
  const res = await fetch(`${API_BASE}/api/v1/setup/instances`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return handleResponse<SetupConfigResponse>(res);
}

export async function activateOdooInstance(instanceId: string): Promise<SetupConfigResponse> {
  const res = await fetch(`${API_BASE}/api/v1/setup/instances/${encodeURIComponent(instanceId)}/activate`, {
    method: "POST",
  });
  return handleResponse<SetupConfigResponse>(res);
}

export async function deleteOdooInstance(instanceId: string): Promise<SetupConfigResponse> {
  const res = await fetch(`${API_BASE}/api/v1/setup/instances/${encodeURIComponent(instanceId)}`, {
    method: "DELETE",
  });
  return handleResponse<SetupConfigResponse>(res);
}

export async function testOdooSetupConnection(payload: {
  odoo_url: string;
  odoo_db: string;
  odoo_username: string;
  odoo_api_key?: string;
  odoo_ssl_verify: boolean;
}): Promise<OdooTestResponse> {
  const res = await fetch(`${API_BASE}/api/v1/setup/test-odoo`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return handleResponse<OdooTestResponse>(res);
}

export async function upsertSetupUser(payload: {
  username: string;
  display_name?: string;
  password: string;
  role: "admin" | "user";
}): Promise<SetupUserPublic> {
  const res = await fetch(`${API_BASE}/api/v1/setup/users`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return handleResponse<SetupUserPublic>(res);
}

export async function deleteSetupUser(username: string): Promise<{ success: boolean }> {
  const res = await fetch(`${API_BASE}/api/v1/setup/users/${encodeURIComponent(username)}`, {
    method: "DELETE",
  });
  return handleResponse<{ success: boolean }>(res);
}

export async function verifySetupLogin(
  username: string,
  password: string
): Promise<{ authenticated: boolean; user: SetupUserPublic; message: string }> {
  const res = await fetch(`${API_BASE}/api/v1/setup/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password }),
  });
  return handleResponse<{ authenticated: boolean; user: SetupUserPublic; message: string }>(res);
}

export async function fetchVersionCheck(refresh: boolean = false): Promise<VersionCheckResponse> {
  const url = `${API_BASE}/api/v1/setup/version${refresh ? "?refresh=true" : ""}`;
  const res = await fetch(url, { cache: "no-store" });
  return handleResponse<VersionCheckResponse>(res);
}

export async function installWindowsUpdate(): Promise<WindowsUpdateInstallResponse> {
  const res = await fetch(`${API_BASE}/api/v1/setup/install-update`, {
    method: "POST",
  });
  return handleResponse<WindowsUpdateInstallResponse>(res);
}

export async function fetchCompanyLogo(): Promise<{
  company_name: string | null;
  logo_data_url: string | null;
}> {
  const res = await fetch(`${API_BASE}/api/v1/companies/logo`, { cache: "no-store" });
  return handleResponse<{ company_name: string | null; logo_data_url: string | null }>(res);
}




