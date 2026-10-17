from typing import Optional, List, Any
from pydantic import BaseModel, Field


class PricelistItemResponse(BaseModel):
    id: int
    pricelist_id: Optional[List[Any]] = None
    applied_on: str = "1_product"
    product_tmpl_id: Optional[List[Any]] = None
    product_id: Optional[List[Any]] = None
    categ_id: Optional[List[Any]] = None
    min_quantity: float = 0.0
    compute_price: str = "fixed"
    fixed_price: float = 0.0
    percent_price: float = 0.0
    price_discount: float = 0.0
    date_start: Optional[str] = None
    date_end: Optional[str] = None
    display_name: Optional[str] = None
    product_name: Optional[str] = None
    product_code: Optional[str] = None


class PricelistItemCreate(BaseModel):
    pricelist_id: int
    product_tmpl_id: Optional[int] = None
    product_id: Optional[int] = None
    applied_on: str = "1_product"
    min_quantity: float = 1.0
    compute_price: str = "fixed"
    fixed_price: float = 0.0
    percent_price: float = 0.0
    date_start: Optional[str] = None
    date_end: Optional[str] = None


class PricelistItemUpdate(BaseModel):
    fixed_price: Optional[float] = None
    min_quantity: Optional[float] = None
    compute_price: Optional[str] = None
    percent_price: Optional[float] = None
    date_start: Optional[str] = None
    date_end: Optional[str] = None


class PricelistPartnerInfo(BaseModel):
    id: int
    name: str
    is_company: Optional[bool] = False
    email: Optional[str] = None
    phone: Optional[str] = None
    mobile: Optional[str] = None
    street: Optional[str] = None
    street2: Optional[str] = None
    city: Optional[str] = None
    zip: Optional[str] = None
    state_id: Optional[List[Any]] = None
    country_id: Optional[List[Any]] = None


class PricelistPartnerUpdate(BaseModel):
    partner_id: Optional[int] = None
    name: Optional[str] = None
    email: Optional[str] = None
    phone: Optional[str] = None
    mobile: Optional[str] = None
    street: Optional[str] = None
    street2: Optional[str] = None
    city: Optional[str] = None
    zip: Optional[str] = None
    state_id: Optional[int] = None
    country_id: Optional[int] = None


class CustomerOption(BaseModel):
    id: int
    name: str
    email: Optional[str] = None
    phone: Optional[str] = None
    city: Optional[str] = None
    street: Optional[str] = None


class PricelistSummary(BaseModel):
    id: int
    name: str
    active: bool = True
    currency_id: Optional[List[Any]] = None
    company_id: Optional[List[Any]] = None
    items_count: int = 0
    partner_name: Optional[str] = None
    partner_email: Optional[str] = None
    partner_city: Optional[str] = None


class PricelistDetailResponse(BaseModel):
    id: int
    name: str
    active: bool = True
    currency_id: Optional[List[Any]] = None
    company_id: Optional[List[Any]] = None
    items: List[PricelistItemResponse] = []
    partner: Optional[PricelistPartnerInfo] = None
    partners: List[PricelistPartnerInfo] = []


class PricelistCreate(BaseModel):
    name: str
    currency_id: Optional[int] = None
    partner_id: Optional[int] = None


class PricelistUpdate(BaseModel):
    name: Optional[str] = None
    active: Optional[bool] = None
    currency_id: Optional[int] = None
    partner_id: Optional[int] = None


class ProductOption(BaseModel):
    id: int
    name: str
    default_code: Optional[str] = None
    list_price: float = 0.0
    product_tmpl_id: Optional[int] = None
    product_tmpl_name: Optional[str] = None
    uom_name: Optional[str] = None


class PriceComparisonLine(BaseModel):
    id: int
    move_id: int
    invoice_number: str
    invoice_date: Optional[str] = None
    invoice_state: str = "posted"
    partner_id: int
    partner_name: str
    product_id: int
    product_name: str
    product_code: Optional[str] = None
    product_tmpl_id: Optional[int] = None
    quantity: float
    invoiced_unit_price: float
    discount: float = 0.0
    effective_unit_price: float
    pricelist_unit_price: Optional[float] = None
    pricelist_rule_id: Optional[int] = None
    price_diff: float = 0.0
    price_diff_percent: float = 0.0
    line_subtotal: float = 0.0
    line_variance: float = 0.0
    status: str  # "match", "overcharge", "undercharge", "not_in_pricelist"
    note: Optional[str] = None


class PriceComparisonSummary(BaseModel):
    total_lines: int = 0
    matched_lines: int = 0
    discrepancy_lines: int = 0
    overcharged_lines: int = 0
    undercharged_lines: int = 0
    not_in_pricelist_lines: int = 0
    match_rate_percentage: float = 100.0
    total_invoiced_amount: float = 0.0
    net_variance_amount: float = 0.0
    invoices_audited_count: int = 0
    invoices_with_discrepancies_count: int = 0


class PriceComparisonResponse(BaseModel):
    pricelist_id: int
    pricelist_name: str
    currency_symbol: str = "AED"
    partner_id: Optional[int] = None
    partner_name: Optional[str] = None
    date_filter: Optional[str] = "this_or_last_month"
    summary: PriceComparisonSummary
    lines: List[PriceComparisonLine] = []


class CompanyPricingItem(BaseModel):
    partner_id: int
    partner_name: str = "Unnamed Company"
    email: Optional[str] = None
    phone: Optional[str] = None
    mobile: Optional[str] = None
    street: Optional[str] = None
    street2: Optional[str] = None
    city: Optional[str] = None
    zip: Optional[str] = None
    state_id: Optional[List[Any]] = None
    country_id: Optional[List[Any]] = None

    # Pricelist association
    pricelist_id: Optional[int] = None
    pricelist_name: Optional[str] = None
    currency_id: Optional[List[Any]] = None
    items_count: int = 0
    has_pricelist: bool = False
    shared_companies_count: int = 1
    shared_with_company_names: List[str] = []

    # Monthly delivery & conflict flags
    has_delivery_this_month: bool = False
    invoices_this_month_count: int = 0
    has_price_conflict_this_month: bool = False
    conflict_count: int = 0
    conflict_summary: Optional[str] = None
    total_invoiced_this_month: float = 0.0


class CompanyPricingListResponse(BaseModel):
    total_companies: int
    companies_with_pricelist: int
    companies_without_pricelist: int
    companies_with_deliveries_this_month: int
    companies_with_conflicts_this_month: int
    companies: List[CompanyPricingItem]


class ApplyInvoicePriceRequest(BaseModel):
    pricelist_id: Optional[int] = None
    partner_id: Optional[int] = None
    product_id: int
    product_tmpl_id: Optional[int] = None
    rule_id: Optional[int] = None
    new_price: float
    min_quantity: float = 1.0


class BatchApplyInvoicePriceRequest(BaseModel):
    items: List[ApplyInvoicePriceRequest]


