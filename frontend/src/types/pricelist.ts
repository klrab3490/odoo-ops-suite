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
