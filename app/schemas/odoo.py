from typing import Optional, List, Any, Dict
from pydantic import BaseModel, Field


class CustomerSummary(BaseModel):
    id: int
    name: str
    email: Optional[str] = None
    phone: Optional[str] = None
    total_due: float = Field(default=0.0, description="Total amount due/residual across open invoices")
    open_invoices_count: int = Field(default=0, description="Number of unpaid or partially paid invoices")
    country: Optional[str] = None
    vat: Optional[str] = None


class InvoiceItem(BaseModel):
    id: int
    name: str = Field(description="Invoice reference e.g., INV/2026/00012")
    invoice_date: Optional[str] = None
    invoice_date_due: Optional[str] = None
    amount_total: float = 0.0
    amount_residual: float = 0.0
    amount_paid: float = 0.0
    currency: str = "USD"
    state: str = "posted"
    payment_state: str = "not_paid"
    days_overdue: int = 0
    is_overdue: bool = False


class AgingSummary(BaseModel):
    current: float = Field(default=0.0, description="Current (not overdue yet)")
    days_1_30: float = Field(default=0.0, description="1 to 30 days overdue")
    days_31_60: float = Field(default=0.0, description="31 to 60 days overdue")
    days_61_90: float = Field(default=0.0, description="61 to 90 days overdue")
    days_90_plus: float = Field(default=0.0, description="More than 90 days overdue")
    total_due: float = Field(default=0.0, description="Total outstanding balance")


class StatementData(BaseModel):
    partner_id: int
    partner_name: str
    partner_email: Optional[str] = None
    partner_phone: Optional[str] = None
    partner_street: Optional[str] = None
    partner_city: Optional[str] = None
    partner_country: Optional[str] = None
    partner_vat: Optional[str] = None
    currency_symbol: str = "$"
    currency_code: str = "USD"
    statement_date: str
    invoices: List[InvoiceItem] = []
    aging: AgingSummary
    total_invoiced: float = 0.0
    total_paid: float = 0.0
    total_residual: float = 0.0


class OdooExecuteRequest(BaseModel):
    model: str = Field(..., description="Odoo model name, e.g. 'res.partner'")
    method: str = Field(..., description="Method name, e.g. 'search_read', 'read', 'write'")
    args: List[Any] = Field(default_factory=list, description="Positional arguments")
    kwargs: Dict[str, Any] = Field(default_factory=dict, description="Keyword arguments")
