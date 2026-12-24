export interface ProductSearchItem {
  id: number;
  name: string;
  default_code: string | null;
  uom_name: string | null;
  list_price: number;
  standard_price: number;
  categ_name: string | null;
  sale_ok: boolean;
  purchase_ok: boolean;
  active: boolean;
}

export interface ProductTransactionLine {
  line_id: number;
  move_id: number;
  document_number: string;
  date: string;
  direction: "purchased" | "sold";
  move_type: string;
  is_refund: boolean;
  partner_id: number | null;
  partner_name: string;
  description: string;
  quantity: number;
  uom_name: string | null;
  price_unit: number;
  discount: number;
  subtotal: number;
  currency: string;
}

export interface ProductMonthlyBucket {
  month: string;
  month_label: string;
  purchased_qty: number;
  purchased_lines: number;
  purchased_amount: number;
  sold_qty: number;
  sold_lines: number;
  sold_amount: number;
  total_lines: number;
}

export interface ProductSummaryMetrics {
  purchased_qty: number;
  purchased_lines: number;
  purchased_documents: number;
  purchased_amount: number;
  avg_purchase_price: number;
  sold_qty: number;
  sold_lines: number;
  sold_documents: number;
  sold_amount: number;
  avg_sale_price: number;
  total_times_used: number;
  total_documents: number;
  net_qty: number;
}

export type SummaryDataSource = "invoices" | "orders";

export interface ProductSummaryResponse {
  product: ProductSearchItem;
  source: SummaryDataSource;
  period_label: string;
  date_from: string | null;
  date_to: string | null;
  currency: string;
  metrics: ProductSummaryMetrics;
  monthly_breakdown: ProductMonthlyBucket[];
  lines: ProductTransactionLine[];
  warning?: string | null;
}
