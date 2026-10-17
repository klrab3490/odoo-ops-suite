export interface OpenInvoiceOption {
  id: number;
  name: string;
  invoice_date?: string | null;
  amount_total: number;
  amount_residual: number;
  payment_state: string;
  currency_id: number;
  currency_name: string;
  debit_line_id?: number | null;
}

export interface UnmappedPaymentItem {
  id: number;
  payment_id?: number | null;
  payment_name?: string | null;
  move_id: number;
  move_name: string;
  date: string;
  partner_id?: number | null;
  partner_name: string;
  partner_email?: string | null;
  partner_city?: string | null;
  total_amount: number;
  unmapped_amount: number;
  allocated_amount: number;
  journal_id?: number | null;
  journal_name?: string | null;
  currency_id: number;
  currency_name: string;
  reference?: string | null;
  state: string;
  has_candidate_invoices: boolean;
  candidate_invoices: OpenInvoiceOption[];
}

export interface UnmappedPaymentsSummary {
  total_unmapped_count: number;
  total_unmapped_amount: number;
  total_received_amount: number;
  customers_with_unmapped: number;
  payments_with_open_invoices_count: number;
}

export interface UnmappedPaymentsResponse {
  summary: UnmappedPaymentsSummary;
  payments: UnmappedPaymentItem[];
}

export interface ReconcilePaymentPayload {
  payment_move_line_id: number;
  invoice_move_line_ids: number[];
}

export interface ReconcilePaymentResponse {
  success: boolean;
  message: string;
  reconciled_pairs_count: number;
  remaining_unmapped_amount: number;
}
