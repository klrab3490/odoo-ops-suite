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
