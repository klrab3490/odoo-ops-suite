from typing import List, Optional, Literal
from pydantic import BaseModel, Field


class ProductSearchItem(BaseModel):
    """Product item returned by summary product search."""
    id: int = Field(..., description="Odoo product.product ID")
    name: str = Field(..., description="Product name")
    default_code: Optional[str] = Field(None, description="Internal reference / SKU code (e.g., CGR05)")
    uom_name: Optional[str] = Field(None, description="Unit of measure")
    list_price: float = Field(0.0, description="Sales price")
    standard_price: float = Field(0.0, description="Cost price")
    categ_name: Optional[str] = Field(None, description="Product category")
    sale_ok: bool = Field(True, description="Can be sold")
    purchase_ok: bool = Field(True, description="Can be purchased")
    active: bool = Field(True, description="Active in Odoo")


class ProductTransactionLine(BaseModel):
    """Individual purchase or sales line for a product."""
    line_id: int
    move_id: int
    document_number: str
    date: str
    direction: Literal["purchased", "sold"]
    move_type: str
    is_refund: bool = False
    partner_id: Optional[int] = None
    partner_name: str = "Unknown"
    description: str = ""
    quantity: float = 0.0
    uom_name: Optional[str] = None
    price_unit: float = 0.0
    discount: float = 0.0
    subtotal: float = 0.0
    currency: str = "AED"


class ProductMonthlyBucket(BaseModel):
    """Monthly aggregation of purchases and sales for a product."""
    month: str = Field(..., description="YYYY-MM")
    month_label: str = Field(..., description="Human-readable month label (e.g., Dec 2026)")
    purchased_qty: float = 0.0
    purchased_lines: int = 0
    purchased_amount: float = 0.0
    sold_qty: float = 0.0
    sold_lines: int = 0
    sold_amount: float = 0.0
    total_lines: int = 0


class ProductSummaryMetrics(BaseModel):
    """Aggregated purchase, sales, and line-usage metrics for a product."""
    purchased_qty: float = 0.0
    purchased_lines: int = 0
    purchased_documents: int = 0
    purchased_amount: float = 0.0
    avg_purchase_price: float = 0.0
    sold_qty: float = 0.0
    sold_lines: int = 0
    sold_documents: int = 0
    sold_amount: float = 0.0
    avg_sale_price: float = 0.0
    total_times_used: int = 0
    total_documents: int = 0
    net_qty: float = 0.0


class ProductSummaryResponse(BaseModel):
    """Full product summary report response."""
    product: ProductSearchItem
    source: Literal["invoices", "orders"] = "invoices"
    period_label: str
    date_from: Optional[str] = None
    date_to: Optional[str] = None
    currency: str = "AED"
    metrics: ProductSummaryMetrics
    monthly_breakdown: List[ProductMonthlyBucket] = Field(default_factory=list)
    lines: List[ProductTransactionLine] = Field(default_factory=list)
    warning: Optional[str] = None
