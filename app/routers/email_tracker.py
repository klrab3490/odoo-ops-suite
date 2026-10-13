import logging
from typing import Optional, List, Dict, Any
from fastapi import APIRouter, HTTPException, Query, Body
from app.odoo.email_tracker import email_tracker_service, REMINDER_TEMPLATES
from app.schemas.tracker import SendCustomizedStatementRequest

logger = logging.getLogger("api.email_tracker")
router = APIRouter(prefix="/emails", tags=["Outstanding SOA Email Delivery & Audits"])


@router.get("/audit-outstanding", summary="Audit Delivery for All 58 Outstanding Customers")
def audit_outstanding_customers(
    min_balance: float = Query(0.01, description="Minimum outstanding balance filter in AED"),
    date: Optional[str] = Query(None, description="Filter by date (YYYY-MM-DD). Default is all dates."),
):
    """
    **Primary Verification Endpoint for Obaid Gases LLC:**
    Audits all 58 customers from the 'Outstanding' screen (`partner.outstanding`).
    
    Returns:
    - `all_emails_sent`: True if 100% of outstanding customers received their statement email.
    - `summary`: Total customers (58), delivered count, failed count, and unsent count.
    - `delivered_customers`: List of customers who successfully received their statement.
    - `failed_customers`: Any emails that bounced or encountered an exception.
    - `not_sent_customers`: Customers who have not been sent an email yet or are missing an email address.
    """
    try:
        return email_tracker_service.audit_partner_outstanding_emails(
            min_balance=min_balance,
            target_date=date,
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
            "total_outstanding": data["outstanding_amount"],
            "total_overdue": data["overdue_amount"],
            "monthly_breakdown": data["monthly_breakdown"],
            "invoices": data["invoices"],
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
    - `standard`: Normal statement reminder
    - `credit_exceeded`: Firm notice for invoices exceeding agreed credit terms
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
    - `reminder_level`: 'credit_exceeded', 'urgent_supply_hold', or 'standard'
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
