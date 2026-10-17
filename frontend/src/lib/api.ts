import { AuditResponse, CustomerDetailResponse } from "@/types/odoo";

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
  minInvoiceAgeDays: number = 30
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
  force_send?: boolean;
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
} from "@/types/pricelist";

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
