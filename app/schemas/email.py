from typing import Optional, List
from pydantic import BaseModel, Field


class SendSOARequest(BaseModel):
    recipient_email: Optional[str] = Field(
        default=None,
        description="Override recipient email. If omitted, uses partner's email from Odoo."
    )
    cc_emails: Optional[List[str]] = Field(
        default=None,
        description="Optional CC email addresses"
    )
    custom_message: Optional[str] = Field(
        default=None,
        description="Optional custom text message to include in the email body"
    )
    attach_pdf: bool = Field(
        default=True,
        description="Whether to generate and attach the Statement of Account PDF"
    )
    dry_run: bool = Field(
        default=False,
        description="If True, performs all queries and PDF generation without actually sending the email."
    )


class BatchSOARequest(BaseModel):
    partner_ids: Optional[List[int]] = Field(
        default=None,
        description="List of specific partner IDs. If omitted, searches all partners with open balances."
    )
    min_due_amount: float = Field(
        default=1.0,
        description="Only send to customers with total overdue/residual greater than or equal to this amount"
    )
    only_overdue: bool = Field(
        default=False,
        description="If True, only send to customers who have at least one invoice past its due date"
    )
    limit: int = Field(
        default=50,
        description="Maximum number of customers to process in this batch"
    )
    attach_pdf: bool = Field(
        default=True,
        description="Attach SOA PDF to each email"
    )
    dry_run: bool = Field(
        default=False,
        description="Simulate the batch send without dispatching emails"
    )


class SOASendResult(BaseModel):
    partner_id: int
    partner_name: str
    recipient_email: Optional[str] = None
    status: str = Field(description="'sent', 'skipped', 'failed', or 'simulated'")
    total_due: float = 0.0
    invoices_count: int = 0
    message: str
    timestamp: str


class BatchSOAResponse(BaseModel):
    total_requested: int
    total_processed: int
    successful_count: int
    failed_count: int
    skipped_count: int
    dry_run: bool
    results: List[SOASendResult]
