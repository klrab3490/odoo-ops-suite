import logging
from typing import Optional, List, Dict, Any
from fastapi import APIRouter, HTTPException, Query, Body
from app.odoo.email_tracker import email_tracker_service, REMINDER_TEMPLATES
from app.services.skip_service import skip_service
from app.schemas.tracker import SendCustomizedStatementRequest, SkipSOARequest, SkippedAccountItem

logger = logging.getLogger("api.email_tracker")
router = APIRouter(prefix="/emails", tags=["Outstanding SOA Email Delivery & Audits"])


@router.get("/audit-outstanding", summary="Audit Delivery for All Outstanding Customers")
def audit_outstanding_customers(
    min_balance: float = Query(default=0.01, description="Minimum outstanding balance filter in AED"),
    period: Optional[str] = Query(default="this_month", description="Statement audit period: 'this_month', 'today', 'all', or YYYY-MM"),
    date: Optional[str] = Query(default=None, description="Filter by date (YYYY-MM-DD). If provided, overrides period."),
    min_invoice_age_days: int = Query(default=30, description="Minimum age of oldest unpaid invoice in days to be flagged as unsent"),
):
    """
    **Primary Verification Endpoint for Obaid Gases LLC:**
    Audits customers from the 'Outstanding' screen (`partner.outstanding`).
    Defaults to the current month's statement delivery cycle.
    Flags accounts as 'unsent' only if they have invoices older than min_invoice_age_days (30 days).
    """
    target = (
        date.strip()
        if isinstance(date, str) and date.strip() and date.lower() not in ("none", "null", "undefined")
        else (period.strip() if isinstance(period, str) and period.strip() else "this_month")
    )
    try:
        balance_val = float(min_balance) if isinstance(min_balance, (int, float)) else 0.01
        return email_tracker_service.audit_partner_outstanding_emails(
            min_balance=balance_val,
            target_date=target,
            min_invoice_age_days=min_invoice_age_days,
        )
    except Exception as e:
        logger.error(f"Error auditing outstanding customers: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/outstanding-lines/{outstanding_id}", summary="Get Unpaid Invoices Breakdown for Customer")
def get_outstanding_lines(outstanding_id: int):
    """
    Returns the itemized unpaid invoices for a specific customer on credit,
    including invoice number, invoice date, due date, amount, and days overdue.
    """
    try:
        return email_tracker_service.get_customer_outstanding_lines(outstanding_id)
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except Exception as e:
        logger.error(f"Error fetching invoices for ID {outstanding_id}: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/monthly-pending/{outstanding_id}", summary="Get Monthly Pending Balance Breakdown for a Company")
def get_monthly_pending(outstanding_id: int):
    """
    Returns month-by-month aggregation of pending dues for a specific company,
    showing how much is pending under that company in each month (e.g. July 2026, August 2026).
    """
    try:
        data = email_tracker_service.get_customer_outstanding_lines(outstanding_id)
        return {
            "outstanding_id": data["outstanding_id"],
            "customer_name": data["customer_name"],
            "email": data["email"],
            "outstanding_amount": data.get("outstanding_amount", 0.0),
            "total_outstanding": data.get("outstanding_amount", 0.0),
            "overdue_amount": data.get("overdue_amount", 0.0),
            "total_overdue": data.get("overdue_amount", 0.0),
            "original_amount": data.get("original_amount", 0.0),
            "invoiced_pending": data.get("invoiced_pending", 0.0),
            "total_payments": data.get("total_payments", 0.0),
            "monthly_breakdown": data["monthly_breakdown"],
            "invoices": data["invoices"],
            "payments": data.get("payments", []),
        }
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except Exception as e:
        logger.error(f"Error fetching monthly breakdown for ID {outstanding_id}: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/check-all-sent", summary="Quick Check: Were All Emails Sent?")
def check_all_emails_sent(
    min_balance: float = Query(0.01, description="Minimum balance filter"),
):
    """
    Simple True/False check: did all active customers with outstanding balance get their email?
    """
    try:
        audit = email_tracker_service.audit_partner_outstanding_emails(min_balance=min_balance)
        return {
            "all_emails_sent": audit["all_emails_sent"],
            "status_verdict": audit["status_verdict"],
            "summary": audit["summary"],
            "not_sent_count": len(audit["not_sent_customers"]),
            "failed_count": len(audit["failed_customers"]),
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/reminder-templates", summary="List Available Reminder Templates & Levels")
def list_reminder_templates():
    """
    Returns the pre-configured reminder levels tailored for credit delay escalation:
    - `standard`: Normal statement review request
    - `pending_payment`: Friendly payment reminder for pending dues
    - `credit_exceeded`: Firm notice for invoices exceeding agreed credit terms
    - `urgent_payment`: Urgent notice requesting immediate settlement of past-due balances
    - `urgent_supply_hold`: Critical escalation notice warning of gas supply suspension
    """
    return {
        "available_levels": list(REMINDER_TEMPLATES.keys()),
        "templates": REMINDER_TEMPLATES,
    }


@router.post("/send-customized-statement", summary="Send Statement with Custom Overdue Body & Note")
def send_customized_statement(
    req: SendCustomizedStatementRequest = Body(...),
):
    """
    **Send Customized Statement Email:**
    Dispatches a Statement of Account with an updated body tailored to the customer's payment delay.
    
    Options:
    - `reminder_level`: 'standard', 'pending_payment', 'credit_exceeded', 'urgent_payment', or 'urgent_supply_hold'
    - `custom_subject`: Optional subject line override
    - `custom_note`: Special message from Accounts to inject into the email
    - `recipient_email_override`: Optional recipient override
    """
    try:
        return email_tracker_service.send_customized_statement_email(
            outstanding_id=req.outstanding_id,
            reminder_level=req.reminder_level,
            custom_subject=req.custom_subject,
            custom_note=req.custom_note,
            recipient_email_override=req.recipient_email_override,
            force_send=req.force_send,
            bypass_skip=getattr(req, "bypass_skip", False),
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        logger.error(f"Error sending customized statement: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/register-odoo-templates", summary="Register Escalation Templates in Odoo Database")
def register_odoo_templates():
    """
    Permanently creates the Overdue & Urgent reminder templates directly in Odoo's `mail.template` model.
    Once registered, they will appear in Odoo's template dropdown menu when clicking 'Send by Email'.
    """
    try:
        return email_tracker_service.register_odoo_mail_templates()
    except Exception as e:
        logger.error(f"Error registering templates in Odoo: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/retry-failed", summary="Retry Failed Emails in Odoo")
def retry_failed():
    """
    Reset any failed emails in Odoo from 'exception' to 'outgoing' and trigger immediate sending.
    """
    try:
        return email_tracker_service.retry_failed_emails()
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/flush-queue", summary="Flush Odoo Outgoing Mail Queue")
def flush_mail_queue():
    """
    Force Odoo to immediately process and dispatch all queued outgoing emails.
    """
    try:
        return email_tracker_service.flush_outgoing_queue()
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/skipped-accounts", response_model=List[SkippedAccountItem], summary="List Accounts Configured to Skip SOA")
def get_skipped_accounts():
    """
    Returns all accounts configured to skip Statement of Account (SOA) delivery.
    Accounts can be skipped either via Odoo's 'Send Email' flag (followup_email=False)
    or via the local persistent skip registry.
    """
    try:
        return skip_service.get_all_skipped_accounts()
    except Exception as e:
        logger.error(f"Error fetching skipped accounts: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/skip-soa", summary="Toggle Skip SOA for an Account")
def toggle_skip_soa(req: SkipSOARequest = Body(...)):
    """
    Enable or disable SOA delivery for a specific account.
    - If `skip=True`: Sets Odoo's `followup_email` to False and persists in skipped registry.
    - If `skip=False`: Re-enables Odoo's `followup_email` to True and removes from skipped registry.
    """
    try:
        if req.skip:
            result = skip_service.skip_account(
                outstanding_id=req.outstanding_id,
                reason=req.reason,
            )
            return {
                "outstanding_id": req.outstanding_id,
                "skip": True,
                "status": "skipped",
                "message": f"Successfully skipped SOA for account #{req.outstanding_id} ({result.get('name')}).",
            }
        else:
            result = skip_service.unskip_account(
                outstanding_id=req.outstanding_id,
            )
            return {
                "outstanding_id": req.outstanding_id,
                "skip": False,
                "status": "active",
                "message": f"Successfully re-enabled SOA for account #{req.outstanding_id}.",
            }
    except Exception as e:
        logger.error(f"Error updating skip SOA status for ID {req.outstanding_id}: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/skip-soa/{outstanding_id}", summary="Set Skip SOA for Account by Path ID")
def set_skip_soa_by_id(
    outstanding_id: int,
    skip: bool = Query(default=True, description="True to skip SOA, False to enable"),
    reason: Optional[str] = Query(default=None, description="Reason for skipping SOA"),
):
    """
    Quick endpoint to skip or enable SOA for an account by ID.
    """
    req = SkipSOARequest(outstanding_id=outstanding_id, skip=skip, reason=reason)
    return toggle_skip_soa(req)

