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
