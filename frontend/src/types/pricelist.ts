export interface PricelistPartnerInfo {
  id: number;
  name: string;
  is_company: boolean;
  email: string | null;
  phone: string | null;
  mobile: string | null;
  street: string | null;
  street2: string | null;
  city: string | null;
  zip: string | null;
  state_id: [number, string] | null;
  country_id: [number, string] | null;
}

export interface PricelistPartnerUpdatePayload {
  partner_id?: number | null;
  name?: string;
  email?: string | null;
  phone?: string | null;
  mobile?: string | null;
  street?: string | null;
  street2?: string | null;
  city?: string | null;
  zip?: string | null;
  state_id?: number | null;
  country_id?: number | null;
}

export interface CustomerOption {
  id: number;
  name: string;
  email: string | null;
  phone: string | null;
  city: string | null;
  street: string | null;
}

export interface PricelistSummary {
  id: number;
  name: string;
  active: boolean;
  currency_id: [number, string] | null;
  company_id: [number, string] | null;
  items_count: number;
  partner_name?: string | null;
  partner_email?: string | null;
  partner_city?: string | null;
}

export interface PricelistItem {
  id: number;
  pricelist_id: [number, string] | null;
  applied_on: string;
  product_tmpl_id: [number, string] | null;
  product_id: [number, string] | null;
  categ_id: [number, string] | null;
  min_quantity: number;
  compute_price: string;
  fixed_price: number;
  percent_price: number;
  price_discount: number;
  date_start: string | null;
  date_end: string | null;
  display_name: string | null;
  product_name: string;
  product_code: string | null;
}

export interface PricelistDetail {
  id: number;
  name: string;
  active: boolean;
  currency_id: [number, string] | null;
  company_id: [number, string] | null;
  items: PricelistItem[];
  partner: PricelistPartnerInfo | null;
  partners: PricelistPartnerInfo[];
}

export interface ProductOption {
  id: number;
  name: string;
  default_code: string | null;
  list_price: number;
  product_tmpl_id: number | null;
  product_tmpl_name: string | null;
  uom_name: string | null;
}

export interface CurrencyOption {
  id: number;
  name: string;
  symbol: string;
}

export interface PricelistCreatePayload {
  name: string;
  currency_id?: number;
  partner_id?: number;
}

export interface PricelistUpdatePayload {
  name?: string;
  active?: boolean;
  currency_id?: number;
  partner_id?: number;
}

export interface PricelistItemCreatePayload {
  pricelist_id: number;
  product_tmpl_id?: number;
  product_id?: number;
  applied_on?: string;
  min_quantity?: number;
  compute_price?: string;
  fixed_price?: number;
  percent_price?: number;
  date_start?: string | null;
  date_end?: string | null;
}

export interface PricelistItemUpdatePayload {
  fixed_price?: number;
  min_quantity?: number;
  compute_price?: string;
  percent_price?: number;
  date_start?: string | null;
  date_end?: string | null;
}

export type ComparisonStatus = "match" | "overcharge" | "undercharge" | "not_in_pricelist";

export interface PriceComparisonLine {
  id: number;
  move_id: number;
  invoice_number: string;
  invoice_date: string | null;
  invoice_state: string;
  partner_id: number;
  partner_name: string;
  product_id: number;
  product_name: string;
  product_code?: string | null;
  product_tmpl_id?: number | null;
  quantity: number;
  invoiced_unit_price: number;
  discount: number;
  effective_unit_price: number;
  pricelist_unit_price: number | null;
  pricelist_rule_id?: number | null;
  price_diff: number;
  price_diff_percent: number;
  line_subtotal: number;
  line_variance: number;
  status: ComparisonStatus;
  note?: string | null;
}

export interface PriceComparisonSummary {
  total_lines: number;
  matched_lines: number;
  discrepancy_lines: number;
  overcharged_lines: number;
  undercharged_lines: number;
  not_in_pricelist_lines: number;
  match_rate_percentage: number;
  total_invoiced_amount: number;
  net_variance_amount: number;
  invoices_audited_count: number;
  invoices_with_discrepancies_count: number;
}

export interface PriceComparisonResponse {
  pricelist_id: number;
  pricelist_name: string;
  currency_symbol: string;
  partner_id?: number | null;
  partner_name?: string | null;
  date_filter?: string | null;
  summary: PriceComparisonSummary;
  lines: PriceComparisonLine[];
}

export interface CompanyPricingItem {
  partner_id: number;
  partner_name: string;
  email: string | null;
  phone: string | null;
  mobile: string | null;
  street: string | null;
  street2: string | null;
  city: string | null;
  zip: string | null;
  state_id: [number, string] | null;
  country_id: [number, string] | null;

  pricelist_id: number | null;
  pricelist_name: string | null;
  currency_id: [number, string] | null;
  items_count: number;
  has_pricelist: boolean;
  shared_companies_count: number;
  shared_with_company_names: string[];

  has_delivery_this_month: boolean;
  invoices_this_month_count: number;
  has_price_conflict_this_month: boolean;
  conflict_count: number;
  conflict_summary: string | null;
  total_invoiced_this_month: number;
}

export interface CompanyPricingListResponse {
  total_companies: number;
  companies_with_pricelist: number;
  companies_without_pricelist: number;
  companies_with_deliveries_this_month: number;
  companies_with_conflicts_this_month: number;
  companies: CompanyPricingItem[];
}

export interface ApplyInvoicePricePayload {
  pricelist_id?: number | null;
  partner_id?: number | null;
  product_id: number;
  product_tmpl_id?: number | null;
  rule_id?: number | null;
  new_price: number;
  min_quantity?: number;
}

export interface BatchApplyInvoicePricePayload {
  items: ApplyInvoicePricePayload[];
}

