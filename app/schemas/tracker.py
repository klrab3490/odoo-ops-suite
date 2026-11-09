from datetime import date, datetime
from typing import Optional, List, Dict, Any, Literal
from pydantic import BaseModel, Field


class EmailLogItem(BaseModel):
    id: int
    subject: Optional[str] = None
    email_to: Optional[str] = None
    recipient_partner_id: Optional[int] = None
    recipient_partner_name: Optional[str] = None
    state: str = Field(description="'sent', 'outgoing', 'exception', 'cancel', etc.")
    date: Optional[str] = None
    failure_reason: Optional[str] = None
    model: Optional[str] = None
    res_id: Optional[int] = None


class EmailDeliverySummary(BaseModel):
    check_timestamp: str
    date_filter: Optional[str] = None
    all_emails_sent: bool = Field(
        description="True if ALL emails in the scope are 'sent' (no pending or failed)"
    )
    total_emails: int
    sent_count: int
    pending_outgoing_count: int
    failed_exception_count: int
    cancelled_count: int
    failed_emails: List[EmailLogItem] = []
    pending_emails: List[EmailLogItem] = []


class PartnerDeliveryStatus(BaseModel):
    partner_id: int
    partner_name: str
    partner_email: Optional[str] = None
    has_sent_email: bool
    last_email_date: Optional[str] = None
    last_email_subject: Optional[str] = None
    last_email_state: Optional[str] = None
    failure_reason: Optional[str] = None
    all_emails: List[EmailLogItem] = []


class SOADeliveryAuditReport(BaseModel):
    audit_date: str
    total_customers_with_balance: int
    customers_delivered: int
    customers_failed: int
    customers_pending: int
    customers_not_contacted: int
    all_clear: bool = Field(description="True if every customer with a balance has a successfully sent email")
    delivered_list: List[PartnerDeliveryStatus] = []
    failed_list: List[PartnerDeliveryStatus] = []
    pending_list: List[PartnerDeliveryStatus] = []
    not_contacted_list: List[PartnerDeliveryStatus] = []


class SendCustomizedStatementRequest(BaseModel):
    outstanding_id: int = Field(..., description="ID in partner.outstanding model (e.g. 5 for Ajman Hotel)")
    reminder_level: Literal[
        "standard",
        "pending_payment",
        "pending_payment_reminder",
        "credit_exceeded",
        "urgent_payment",
        "urgent_payment_reminder",
        "urgent_supply_hold",
        "custom",
    ] = Field(
        default="credit_exceeded",
        description="Template level to use based on credit delay"
    )
    custom_subject: Optional[str] = Field(
        default=None,
        description="Optional custom email subject override"
    )
    custom_note: Optional[str] = Field(
        default=None,
        description="Optional custom text note to insert into the email body"
    )
    recipient_email_override: Optional[str] = Field(
        default=None,
        description="Legacy override for recipient email"
    )
    to_emails: Optional[List[str]] = Field(
        default=None,
        description="Explicit list of recipient email addresses for 'To'"
    )
    cc_emails: Optional[List[str]] = Field(
        default=None,
        description="Explicit list of CC email addresses"
    )
    force_send: bool = Field(
        default=True,
        description="Immediately dispatch via SMTP without waiting for cron"
    )
    bypass_skip: bool = Field(
        default=False,
        description="Override skip protection to allow sending to an account flagged to skip SOA"
    )


class SkipSOARequest(BaseModel):
    outstanding_id: int = Field(..., description="ID in partner.outstanding model to skip/unskip")
    skip: bool = Field(default=True, description="True to skip SOA for this account, False to enable")
    reason: Optional[str] = Field(default=None, description="Optional explanation for why SOA is skipped")


class SkippedAccountItem(BaseModel):
    outstanding_id: int
    partner_id: Optional[int] = None
    name: str
    email: Optional[str] = None
    reason: Optional[str] = None
    skipped_at: Optional[str] = None


class RetryEmailsRequest(BaseModel):
    mail_ids: Optional[List[int]] = Field(
        default=None,
        description="Specific mail.mail IDs to retry. If omitted, retries all failed emails from today/specified date."
    )
    target_date: Optional[str] = Field(
        default=None,
        description="Date (YYYY-MM-DD) of failed emails to retry. Defaults to today."
    )


class UpdateCustomerEmailsRequest(BaseModel):
    to_emails: List[str] = Field(..., description="List of emails designated for 'To'")
    cc_emails: Optional[List[str]] = Field(default=[], description="List of emails designated for 'CC'")

