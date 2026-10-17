"""
Pydantic schemas for Unmapped / Unreconciled Payments & Invoice Reconciliations.
"""
from typing import List, Optional
from pydantic import BaseModel, Field


class OpenInvoiceOption(BaseModel):
    """An open posted customer invoice that can be mapped to an unallocated payment."""
    id: int
    name: str = Field(..., description="Invoice number, e.g. '16356'")
    invoice_date: Optional[str] = None
    amount_total: float = 0.0
    amount_residual: float = 0.0
    payment_state: str = "not_paid"
    currency_id: int = 128
    currency_name: str = "AED"
    debit_line_id: Optional[int] = Field(None, description="Receivable account.move.line ID")


class UnmappedPaymentItem(BaseModel):
    """A payment received that has unmapped / unreconciled credit."""
    id: int = Field(..., description="Receivable account.move.line ID")
    payment_id: Optional[int] = Field(None, description="account.payment ID if originated from payment")
    payment_name: Optional[str] = Field(None, description="Payment name / reference, e.g. 'PBNK1/2026/00465'")
    move_id: int = Field(..., description="account.move ID")
    move_name: str = Field(..., description="Journal Entry name")
    date: str = Field(..., description="Payment date (YYYY-MM-DD)")
    partner_id: Optional[int] = None
    partner_name: str = "Unassigned Customer"
    partner_email: Optional[str] = None
    partner_city: Optional[str] = None
    total_amount: float = Field(..., description="Total received payment amount (AED)")
    unmapped_amount: float = Field(..., description="Portion of payment not yet mapped to invoices (AED)")
    allocated_amount: float = Field(..., description="Portion of payment already mapped to invoices (AED)")
    journal_id: Optional[int] = None
    journal_name: Optional[str] = None
    currency_id: int = 128
    currency_name: str = "AED"
    reference: Optional[str] = None
    state: str = Field("posted", description="State of the journal entry (posted or draft)")
    has_candidate_invoices: bool = Field(False, description="True if customer has open unpaid invoices")
    candidate_invoices: List[OpenInvoiceOption] = Field(default_factory=list)


class UnmappedPaymentsSummary(BaseModel):
    total_unmapped_count: int = 0
    total_unmapped_amount: float = 0.0
    total_received_amount: float = 0.0
    customers_with_unmapped: int = 0
    payments_with_open_invoices_count: int = 0


class UnmappedPaymentsResponse(BaseModel):
    summary: UnmappedPaymentsSummary
    payments: List[UnmappedPaymentItem]


class ReconcilePaymentRequest(BaseModel):
    """Request to map an unallocated payment move line to one or more invoice receivable lines."""
    payment_move_line_id: int = Field(..., description="The receivable account.move.line ID of the payment")
    invoice_move_line_ids: List[int] = Field(..., description="The receivable account.move.line IDs of target invoices")


class ReconcilePaymentResponse(BaseModel):
    success: bool
    message: str
    reconciled_pairs_count: int = 0
    remaining_unmapped_amount: float = 0.0
