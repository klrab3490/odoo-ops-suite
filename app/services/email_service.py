import asyncio
import os
import logging
from typing import List, Optional
from email.message import EmailMessage
import aiosmtplib
from jinja2 import Environment, FileSystemLoader, select_autoescape

from app.config import settings
from app.schemas.odoo import StatementData
from app.odoo.client import OdooClient, odoo_client

logger = logging.getLogger("soa.email")

# Initialize Jinja2 environment
template_dir = os.path.join(os.path.dirname(os.path.dirname(__file__)), "templates")
jinja_env = Environment(
    loader=FileSystemLoader(template_dir),
    autoescape=select_autoescape(["html", "xml"]),
)


class EmailService:
    """Handles rendering and dispatching Statement of Account emails."""

    def __init__(self, client: Optional[OdooClient] = None):
        self.odoo = client or odoo_client

    def render_email_html(
        self,
        statement: StatementData,
        custom_message: Optional[str] = None,
        attach_pdf: bool = True,
    ) -> str:
        """Render the responsive HTML email body."""
        template = jinja_env.get_template("soa_email.html")
        company_info = {
            "name": settings.COMPANY_NAME,
            "email": settings.COMPANY_EMAIL,
            "phone": settings.COMPANY_PHONE,
            "address": settings.COMPANY_ADDRESS,
            "payment_terms": settings.COMPANY_PAYMENT_TERMS,
            "bank_details": settings.COMPANY_BANK_DETAILS,
        }
        return template.render(
            statement=statement,
            company=company_info,
            custom_message=custom_message,
            attach_pdf=attach_pdf,
        )

    async def send_via_smtp(
        self,
        to_email: str,
        subject: str,
        html_content: str,
        cc_emails: Optional[List[str]] = None,
        pdf_bytes: Optional[bytes] = None,
        pdf_filename: Optional[str] = None,
    ) -> str:
        """Send email directly through SMTP server using aiosmtplib."""
        msg = EmailMessage()
        msg["Subject"] = subject
        from_display = f"{settings.SMTP_FROM_NAME} <{settings.SMTP_FROM_EMAIL or settings.COMPANY_EMAIL}>"
        msg["From"] = from_display
        msg["To"] = to_email

        all_recipients = [to_email]
        if cc_emails:
            msg["Cc"] = ", ".join(cc_emails)
            all_recipients.extend(cc_emails)

        msg.set_content(
            "Please find your Statement of Account attached. If you cannot view this message, please open it in an HTML-compatible email client."
        )
        msg.add_alternative(html_content, subtype="html")

        if pdf_bytes and pdf_filename:
            msg.add_attachment(
                pdf_bytes,
                maintype="application",
                subtype="pdf",
                filename=pdf_filename,
            )

        # Dispatch via SMTP
        await aiosmtplib.send(
            msg,
            hostname=settings.SMTP_HOST,
            port=settings.SMTP_PORT,
            username=settings.SMTP_USER or None,
            password=settings.SMTP_PASSWORD or None,
            start_tls=settings.SMTP_USE_TLS,
            use_tls=settings.SMTP_USE_SSL,
            recipients=all_recipients,
        )
        logger.info(f"Successfully sent SOA email via SMTP to {to_email}")
        return f"smtp_sent_to_{to_email}"

    def send_via_odoo(
        self,
        to_email: str,
        partner_id: int,
        subject: str,
        html_content: str,
        cc_emails: Optional[List[str]] = None,
        pdf_bytes: Optional[bytes] = None,
        pdf_filename: Optional[str] = None,
    ) -> str:
        """Send email through Odoo's internal mail engine (mail.mail)."""
        attachment_ids = []
        if pdf_bytes and pdf_filename:
            att_id = self.odoo.create_attachment(
                name=pdf_filename,
                file_bytes=pdf_bytes,
                res_model="res.partner",
                res_id=partner_id,
            )
            attachment_ids.append(att_id)

        cc_str = ", ".join(cc_emails) if cc_emails else None
        mail_id = self.odoo.send_odoo_email(
            subject=subject,
            body_html=html_content,
            email_to=to_email,
            email_cc=cc_str,
            attachment_ids=attachment_ids,
            partner_id=partner_id,
        )
        logger.info(f"Successfully queued SOA email in Odoo mail.mail (ID: {mail_id}) for partner {partner_id}")
        return f"odoo_mail_{mail_id}"

    async def send_soa_email(
        self,
        statement: StatementData,
        recipient_email: str,
        cc_emails: Optional[List[str]] = None,
        custom_message: Optional[str] = None,
        pdf_bytes: Optional[bytes] = None,
        pdf_filename: Optional[str] = None,
    ) -> str:
        """
        Unified dispatcher: sends via SMTP or Odoo depending on settings.EMAIL_MODE.
        """
        subject = f"Statement of Account - {statement.partner_name} - {statement.statement_date}"
        html_body = self.render_email_html(
            statement=statement,
            custom_message=custom_message,
            attach_pdf=bool(pdf_bytes),
        )

        if settings.EMAIL_MODE == "odoo":
            # Blocking XML-RPC: run it off the event loop.
            return await asyncio.to_thread(
                self.send_via_odoo,
                to_email=recipient_email,
                partner_id=statement.partner_id,
                subject=subject,
                html_content=html_body,
                cc_emails=cc_emails,
                pdf_bytes=pdf_bytes,
                pdf_filename=pdf_filename,
            )
        else:
            return await self.send_via_smtp(
                to_email=recipient_email,
                subject=subject,
                html_content=html_body,
                cc_emails=cc_emails,
                pdf_bytes=pdf_bytes,
                pdf_filename=pdf_filename,
            )


email_service = EmailService()
