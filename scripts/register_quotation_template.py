#!/usr/bin/env python3
"""
Register or update the 'Sales: Price Change Notice' email template in Odoo.
Model: sale.order
Attached Report: PDF Quote (sale.report_saleorder, ID 313)
"""
import sys
import os
from pathlib import Path

# Add project root to sys.path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.odoo.client import odoo_client

TEMPLATE_NAME = "Sales: Price Change Notice"
MODEL_NAME = "sale.order"
REPORT_ID = 313  # PDF Quote (sale.report_saleorder)

PRICE_CHANGE_BODY_HTML = """<div style="margin: 0px; padding: 0px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #1e293b;">
    <!-- Notice Badge / Header -->
    <div style="background-color: #f0fdf4; border-left: 4px solid #008f8c; padding: 12px 16px; margin-bottom: 20px; border-radius: 4px;">
        <span style="font-size: 13px; font-weight: 700; color: #008f8c; text-transform: uppercase; letter-spacing: 0.5px;">
            Notice of Price Revision &amp; Updated Quotation
        </span>
    </div>

    <!-- Salutation -->
    <p style="margin: 0 0 16px 0; font-size: 14px; line-height: 1.6;">
        Dear <t t-out="object.partner_id.name or 'Valued Customer'"/>,
    </p>

    <!-- Opening -->
    <p style="margin: 0 0 16px 0; font-size: 14px; line-height: 1.6;">
        Greetings from <strong><t t-out="object.company_id.name or 'Obaid Gases LLC'"/></strong>.
    </p>

    <!-- Context / Price revision announcement -->
    <p style="margin: 0 0 16px 0; font-size: 14px; line-height: 1.6;">
        We sincerely appreciate your continued partnership and the trust you place in our products and services.
    </p>
    <p style="margin: 0 0 16px 0; font-size: 14px; line-height: 1.6;">
        We are writing to formally notify you of an adjustment to our product pricing schedule. In order to accommodate shifts in market dynamics, raw material costs, and production overheads while continuously upholding our stringent quality, purity, and safety benchmarks, we have revised our pricing structure.
    </p>

    <!-- Quotation Summary Card -->
    <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; padding: 16px 20px; margin: 20px 0;">
        <table style="width: 100%; border-collapse: collapse; font-size: 14px;">
            <tr>
                <td style="padding: 6px 0; color: #64748b; width: 40%;">Quotation Reference:</td>
                <td style="padding: 6px 0; font-weight: 700; color: #0f172a;"><t t-out="object.name or ''"/></td>
            </tr>
            <tr>
                <td style="padding: 6px 0; color: #64748b;">Quotation Date:</td>
                <td style="padding: 6px 0; color: #0f172a;"><t t-out="object.date_order and str(object.date_order)[:10] or ''"/></td>
            </tr>
            <t t-if="object.validity_date">
                <tr>
                    <td style="padding: 6px 0; color: #64748b;">Valid Until:</td>
                    <td style="padding: 6px 0; color: #0f172a;"><t t-out="str(object.validity_date)"/></td>
                </tr>
            </t>
            <tr>
                <td style="padding: 6px 0; color: #64748b;">Total Amount:</td>
                <td style="padding: 6px 0; font-weight: 700; font-size: 15px; color: #008f8c;">
                    <t t-out="format_amount(object.amount_total, object.currency_id) or ''"/>
                </td>
            </tr>
        </table>
    </div>

    <!-- Attached Document Highlight -->
    <div style="background-color: #f0f9ff; border-left: 4px solid #0284c7; padding: 12px 16px; margin: 20px 0; border-radius: 4px; font-size: 13px; color: #0369a1; line-height: 1.5;">
        <strong>Attached Quotation:</strong> Please refer to the attached formal quotation (<strong>PDF Quote</strong>) for the complete itemized breakdown of products, revised rates, and commercial terms.
    </div>

    <!-- Next Steps / Support -->
    <p style="margin: 0 0 16px 0; font-size: 14px; line-height: 1.6;">
        We value your collaboration and remain dedicated to supporting your operational needs. Should you have any questions regarding these updated prices, wish to discuss volume commitments, or require custom delivery schedules, please do not hesitate to contact our sales team.
    </p>

    <!-- Sign-off -->
    <t t-if="not is_html_empty(object.user_id.signature)" data-o-mail-quote-container="1">
        <br/>
        <t t-out="object.user_id.signature or ''" data-o-mail-quote="1"/>
    </t>
    <t t-else="">
        <br/>
        <p style="margin: 0; font-size: 14px; line-height: 1.6; color: #334155;">
            Best regards,<br/>
            <strong>Commercial &amp; Sales Team</strong><br/>
            <strong><t t-out="object.company_id.name or 'Obaid Gases LLC'"/></strong><br/>
            <t t-if="object.company_id.phone"><t t-out="object.company_id.phone"/><br/></t>
            <t t-if="object.company_id.email"><a t-attf-href="mailto:{{ object.company_id.email }}" style="color: #008f8c; text-decoration: none;"><t t-out="object.company_id.email"/></a><br/></t>
            <t t-if="object.company_id.website"><a t-att-href="object.company_id.website" style="color: #008f8c; text-decoration: none;"><t t-out="object.company_id.website"/></a></t>
        </p>
    </t>
</div>"""


def register_price_change_template(client=None):
    client = client or odoo_client

    # 1. Resolve model ID for sale.order
    model_recs = client.search_read("ir.model", [("model", "=", MODEL_NAME)], ["id"])
    if not model_recs:
        raise ValueError(f"Model '{MODEL_NAME}' not found in Odoo.")
    model_id = model_recs[0]["id"]

    # 2. Resolve or verify report ID 313
    report_recs = client.search_read(
        "ir.actions.report",
        domain=["|", ("id", "=", REPORT_ID), ("report_name", "=", "sale.report_saleorder")],
        fields=["id", "name", "report_name"],
    )
    if not report_recs:
        raise ValueError("Quotation report 'sale.report_saleorder' not found in Odoo.")
    resolved_report_id = report_recs[0]["id"]

    vals = {
        "name": TEMPLATE_NAME,
        "model_id": model_id,
        "subject": "{{ object.company_id.name }} Notice of Price Revision - Quotation {{ object.name or 'n/a' }}",
        "body_html": PRICE_CHANGE_BODY_HTML,
        "partner_to": "{{ object.partner_id.id }}",
        "email_from": "{{ (object.user_id.email_formatted or object.company_id.email_formatted or user.email_formatted) }}",
        "lang": "{{ object.partner_id.lang }}",
        "report_template_ids": [(6, 0, [resolved_report_id])],
        "description": "Used when sending price revision / price increase notices to customers with attached quotation PDF.",
        "auto_delete": False,
    }

    # 3. Check if template already exists
    existing = client.search_read(
        "mail.template",
        domain=[("name", "=", TEMPLATE_NAME), ("model", "=", MODEL_NAME)],
        fields=["id", "name", "report_template_ids"],
        limit=1,
    )

    if existing:
        template_id = existing[0]["id"]
        client.execute_kw("mail.template", "write", [[template_id], vals])
        status = "updated"
    else:
        template_id = client.execute_kw("mail.template", "create", [vals])
        status = "created"

    return {
        "id": template_id,
        "name": TEMPLATE_NAME,
        "model": MODEL_NAME,
        "model_id": model_id,
        "report_template_ids": [resolved_report_id],
        "status": status,
    }


if __name__ == "__main__":
    print(f"Connecting to Odoo at {odoo_client.url} (DB: {odoo_client.db})...")
    result = register_price_change_template()
    print("=" * 60)
    print(f"Template '{result['name']}' successfully {result['status']} (ID: {result['id']})")
    print(f"Model: {result['model']} (ID: {result['model_id']})")
    print(f"Attached Report ID: {result['report_template_ids']}")
    print("=" * 60)
