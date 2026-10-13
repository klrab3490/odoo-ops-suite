import logging
from typing import List, Optional
from fastapi import APIRouter, HTTPException, Query, Response
from fastapi.responses import HTMLResponse
from app.odoo.statement import statement_service
from app.schemas.odoo import CustomerSummary, StatementData
from app.services.pdf_generator import generate_soa_pdf
from app.services.email_service import email_service
from app.odoo.client import odoo_client
from app.config import settings

logger = logging.getLogger("api.customers")
router = APIRouter(prefix="/customers", tags=["Customers & Statements"])


@router.get("", response_model=List[CustomerSummary], summary="List Customers with Balances")
def list_customers_with_balance(
    min_due: float = Query(0.01, description="Minimum overdue/residual amount filter"),
    only_overdue: bool = Query(False, description="Filter for customers with at least 1 invoice past due date"),
    search: Optional[str] = Query(None, description="Search term for customer name or email"),
    limit: int = Query(100, ge=1, le=1000, description="Max records to return"),
):
    """
    Search Odoo for customers with unpaid or partially paid invoices.
    """
    try:
        return statement_service.get_customers_with_balance(
            min_due=min_due,
            only_overdue=only_overdue,
            search_query=search,
            limit=limit,
        )
    except Exception as e:
        logger.error(f"Error querying customers: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/{partner_id}/statement", response_model=StatementData, summary="Get Statement Data (JSON)")
def get_customer_statement(partner_id: int):
    """
    Retrieve full Statement of Account for a specific partner, including aging buckets and open invoices.
    """
    try:
        return statement_service.get_partner_statement(partner_id)
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except Exception as e:
        logger.error(f"Error fetching statement for partner {partner_id}: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/{partner_id}/statement/pdf", summary="Download/Preview Statement PDF")
def get_customer_statement_pdf(
    partner_id: int,
    use_odoo_report: bool = Query(False, description="Force rendering from Odoo report action if available"),
):
    """
    Generate and stream the Statement of Account PDF for viewing in browser or downloading.
    """
    try:
        statement = statement_service.get_partner_statement(partner_id)
        pdf_bytes = None

        if use_odoo_report and settings.ODOO_REPORT_XML_ID:
            try:
                pdf_bytes = odoo_client.render_report(settings.ODOO_REPORT_XML_ID, [partner_id])
            except Exception as e:
                logger.warning(f"Odoo report generation failed: {e}")

        if not pdf_bytes:
            pdf_bytes = generate_soa_pdf(statement)

        filename = f"Statement_{partner_id}_{statement.statement_date}.pdf"
        return Response(
            content=pdf_bytes,
            media_type="application/pdf",
            headers={
                "Content-Disposition": f"inline; filename=\"{filename}\"",
            },
        )
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except Exception as e:
        logger.error(f"Error generating PDF for partner {partner_id}: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/{partner_id}/statement/email-preview", response_class=HTMLResponse, summary="Preview HTML Email")
def preview_customer_email(
    partner_id: int,
    custom_message: Optional[str] = Query(None, description="Optional custom message note"),
):
    """
    Render and display the exact HTML email that the customer will receive.
    """
    try:
        statement = statement_service.get_partner_statement(partner_id)
        html_content = email_service.render_email_html(
            statement=statement,
            custom_message=custom_message,
            attach_pdf=True,
        )
        return HTMLResponse(content=html_content)
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except Exception as e:
        logger.error(f"Error previewing email for partner {partner_id}: {e}")
        raise HTTPException(status_code=500, detail=str(e))
