export interface CustomerAuditItem {
  outstanding_id: number;
  partner_id: number;
  customer_name: string;
  email: string | null;
  to_emails?: string[];
  cc_emails?: string[];
  has_custom_routing?: boolean;
  outstanding_balance: number;
  overdue_amount: number;
  due_amount?: number;
  original_amount?: number;
  invoice_count?: number;
  invoices_count?: number;
  is_delivered: boolean;
  status: "delivered" | "unsent" | "failed" | "current" | "skipped";
  is_skipped?: boolean;
  error_reason?: string | null;
  reason?: string | null;
  failure_reason?: string | null;
  last_email_date?: string | null;
  last_message_date?: string | null;
  last_message_subject?: string | null;
  oldest_invoice_date?: string | null;
  oldest_invoice_age_days?: number | null;
  has_invoice_over_30_days?: boolean;
  credit_limit?: number | null;
  credit_terms?: string | null;
  payment_terms?: string | null;
}

export interface AuditSummary {
  total_outstanding_customers?: number;
  successfully_delivered_count?: number;
  failed_bounced_count?: number;
  not_sent_count?: number;
  current_within_terms_count?: number;
  skipped_count?: number;
  delivery_rate_percentage?: number;
  total_customers?: number;
  delivered_count?: number;
  unsent_count?: number;
  failed_count?: number;
  missing_email_count?: number;
  total_outstanding_amount?: number;
  total_overdue_amount?: number;
}

export interface AuditCacheMeta {
  cached: boolean;
  updated_at: string;
  source: "scheduled" | "manual" | "startup_catchup" | string;
}

export interface AuditResponse {
  check_timestamp?: string;
  target_date?: string;
  period?: string;
  period_label?: string;
  min_invoice_age_days?: number;
  all_emails_sent: boolean;
  status_verdict: string;
  summary: AuditSummary;
  delivered_customers: CustomerAuditItem[];
  failed_customers: CustomerAuditItem[];
  not_sent_customers: CustomerAuditItem[];
  current_customers?: CustomerAuditItem[];
  skipped_customers?: CustomerAuditItem[];
  cache_meta?: AuditCacheMeta;
}

export interface InvoiceItem {
  invoice_id: number;
  invoice_number: string;
  invoice_date: string | null;
  due_date: string | null;
  invoice_amount: number;
  outstanding_amount: number;
  is_overdue: boolean;
  days_overdue: number;
}

export interface MonthlyBreakdownItem {
  month_key: string;
  month_label: string;
  total_pending: number;
  original_invoiced: number;
  unpaid_invoices_count: number;
  overdue_pending: number;
  percentage_of_total: number;
}

export interface PaymentItem {
  id: number;
  payment_number: string;
  payment_date: string;
  date?: string;
  amount: number;
  outstanding_amount?: number;
  days?: number;
  method?: string;
}

export interface CustomerDetailResponse {
  outstanding_id: number;
  customer_name: string;
  email: string | null;
  outstanding_amount?: number;
  total_outstanding?: number;
  overdue_amount?: number;
  total_overdue?: number;
  original_amount?: number;
  invoiced_pending?: number;
  total_payments?: number;
  invoices: InvoiceItem[];
  payments?: PaymentItem[];
  monthly_breakdown: MonthlyBreakdownItem[];
  credit_limit?: number | null;
  credit_terms?: string | null;
  payment_terms?: string | null;
}

export type ReminderLevel =
  | "standard"
  | "pending_payment"
  | "credit_exceeded"
  | "urgent_payment"
  | "urgent_supply_hold";

export interface ReminderTemplateInfo {
  id: ReminderLevel;
  template_id: number;
  name: string;
  subject: string;
  description: string;
  badgeLabel: string;
  badgeColor: string;
  intro: string;
  urgentNotice?: string;
}
