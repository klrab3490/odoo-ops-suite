import asyncio
import logging
from datetime import datetime
from typing import Optional, List
from app.config import settings
from app.odoo.client import odoo_client
from app.odoo.statement import statement_service
from app.services.pdf_generator import generate_soa_pdf
from app.services.email_service import email_service
from app.schemas.email import (
    SendSOARequest,
    BatchSOARequest,
    SOASendResult,
    BatchSOAResponse,
)
from app.services.skip_service import skip_service


logger = logging.getLogger("soa.workflow")


class SOAWorkflow:
    """Orchestrates statement data extraction, PDF generation, and email dispatch."""

    def __init__(self):
        self.statement_srv = statement_service
        self.email_srv = email_service
        self.odoo = odoo_client

    async def process_single_customer_soa(
        self,
        partner_id: int,
        request: SendSOARequest,
    ) -> SOASendResult:
        """Process SOA for a single customer."""
        now_iso = datetime.now().isoformat()

        try:
            # 1. Fetch statement data
            # Blocking XML-RPC / file / PDF work runs in a worker thread so a send or a
            # batch does not freeze the event loop (and every other request) meanwhile.
            statement = await asyncio.to_thread(self.statement_srv.get_partner_statement, partner_id)

            # 2. Determine recipient email
            recipient = request.recipient_email or statement.partner_email
            if not recipient:
                return SOASendResult(
                    partner_id=partner_id,
                    partner_name=statement.partner_name,
                    recipient_email=None,
                    status="skipped",
                    total_due=statement.total_residual,
                    invoices_count=len(statement.invoices),
                    message="Partner does not have an email address configured in Odoo and no override provided.",
                    timestamp=now_iso,
                )

            # 3. Check if partner is configured to skip SOA
            if await asyncio.to_thread(
                skip_service.is_account_skipped, partner_id=partner_id, name=statement.partner_name
            ):
                return SOASendResult(
                    partner_id=partner_id,
                    partner_name=statement.partner_name,
                    recipient_email=str(recipient),
                    status="skipped",
                    total_due=statement.total_residual,
                    invoices_count=len(statement.invoices),
                    message=f"SOA skipped: Account '{statement.partner_name}' is configured to skip SOA.",
                    timestamp=now_iso,
                )

            # 4. Check outstanding balance
            if statement.total_residual <= 0 and not request.dry_run:
                logger.info(f"Partner {partner_id} has zero or credit balance ({statement.total_residual}).")

            # 4. Generate or fetch PDF attachment
            pdf_bytes: Optional[bytes] = None
            pdf_filename: Optional[str] = None
            if request.attach_pdf:
                pdf_filename = f"Statement_{partner_id}_{statement.statement_date}.pdf"
                # If custom report configured in Odoo, try Odoo report engine first
                if settings.ODOO_REPORT_XML_ID:
                    try:
                        pdf_bytes = await asyncio.to_thread(
                            self.odoo.render_report,
                            settings.ODOO_REPORT_XML_ID,
                            [partner_id],
                        )
                    except Exception as e:
                        logger.warning(f"Could not render Odoo report {settings.ODOO_REPORT_XML_ID}: {e}. Falling back to built-in generator.")

                # Fallback to high-quality built-in ReportLab generator
                if not pdf_bytes:
                    pdf_bytes = await asyncio.to_thread(generate_soa_pdf, statement)

            # 5. Handle Dry Run
            if request.dry_run:
                return SOASendResult(
                    partner_id=partner_id,
                    partner_name=statement.partner_name,
                    recipient_email=str(recipient),
                    status="simulated",
                    total_due=statement.total_residual,
                    invoices_count=len(statement.invoices),
                    message=f"[DRY-RUN] SOA prepared successfully. Email would be dispatched to {recipient}.",
                    timestamp=now_iso,
                )

            # 6. Dispatch Email
            dispatch_id = await self.email_srv.send_soa_email(
                statement=statement,
                recipient_email=str(recipient),
                cc_emails=[str(e) for e in request.cc_emails] if request.cc_emails else None,
                custom_message=request.custom_message,
                pdf_bytes=pdf_bytes,
                pdf_filename=pdf_filename,
            )

            return SOASendResult(
                partner_id=partner_id,
                partner_name=statement.partner_name,
                recipient_email=str(recipient),
                status="sent",
                total_due=statement.total_residual,
                invoices_count=len(statement.invoices),
                message=f"SOA email successfully dispatched (ref: {dispatch_id}).",
                timestamp=now_iso,
            )

        except Exception as e:
            logger.error(f"Failed to process SOA for partner {partner_id}: {e}", exc_info=True)
            return SOASendResult(
                partner_id=partner_id,
                partner_name=f"Partner #{partner_id}",
                recipient_email=str(request.recipient_email) if request.recipient_email else None,
                status="failed",
                total_due=0.0,
                invoices_count=0,
                message=f"Error: {str(e)}",
                timestamp=now_iso,
            )

    async def process_batch_soa(
        self,
        request: BatchSOARequest,
    ) -> BatchSOAResponse:
        """Process batch Statement of Account emails for multiple customers."""
        # 1. Determine list of partner IDs
        target_partner_ids: List[int] = []

        if request.partner_ids:
            target_partner_ids = request.partner_ids
        else:
            # Search open balance customers
            candidates = await asyncio.to_thread(
                self.statement_srv.get_customers_with_balance,
                min_due=request.min_due_amount,
                only_overdue=request.only_overdue,
                limit=request.limit,
            )
            target_partner_ids = [c.id for c in candidates]

        total_requested = len(target_partner_ids)
        results: List[SOASendResult] = []
        successful_count = 0
        failed_count = 0
        skipped_count = 0

        # 2. Process each customer
        single_req = SendSOARequest(
            attach_pdf=request.attach_pdf,
            dry_run=request.dry_run,
        )

        for pid in target_partner_ids:
            res = await self.process_single_customer_soa(pid, single_req)
            results.append(res)
            if res.status in ("sent", "simulated"):
                successful_count += 1
            elif res.status == "skipped":
                skipped_count += 1
            else:
                failed_count += 1

        return BatchSOAResponse(
            total_requested=total_requested,
            total_processed=len(results),
            successful_count=successful_count,
            failed_count=failed_count,
            skipped_count=skipped_count,
            dry_run=request.dry_run,
            results=results,
        )


soa_workflow = SOAWorkflow()
