#!/usr/bin/env python3
"""
Register or update the 'Sales: Quote Request' email template in Odoo,
and set the quotation signature for Akshay Kumar / Sales Department across all quotations.

Model: sale.order
Attached Report: PDF Quote (sale.report_saleorder, ID 313)
"""
import sys
import os
from pathlib import Path

# Add project root to sys.path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.odoo.client import odoo_client

TEMPLATE_NAME = "Sales: Quote Request"
MODEL_NAME = "sale.order"
REPORT_ID = 313  # PDF Quote (sale.report_saleorder)

AKSHAY_SIGNATURE_HTML = """<div data-o-mail-quote-container="1" style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; font-size: 14px; line-height: 1.6; color: #334155;">
    Best Regards,<br/>
    <strong style="color: #0f172a;">Akshay Kumar</strong><br/>
    <span>Sales Department</span><br/>
    <strong style="color: #008f8c;">Obaid Gases LLC</strong><br/>
    <span>Mobile: <a href="tel:+971506388772" style="color: #008f8c; text-decoration: none;">+971 50 638 8772</a></span><br/>
    <span>Website: <a href="https://obaidgases.com/" target="_blank" style="color: #008f8c; text-decoration: none;">https://obaidgases.com/</a></span>
</div>"""

QUOTE_REQUEST_BODY_HTML = """<div style="margin: 0px; padding: 0px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #1e293b;">
    <!-- Salutation -->
    <p style="margin: 0 0 16px 0; font-size: 14px; line-height: 1.6;">
        Dear <t t-out="object.partner_id.name or 'Sir/Madam'"/>,
    </p>

    <!-- Opening -->
    <p style="margin: 0 0 16px 0; font-size: 14px; line-height: 1.6;">
        Please find attached our quotation for your review.
    </p>

    <!-- Quotation Summary Card -->
    <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; padding: 14px 18px; margin: 18px 0; max-width: 500px;">
        <table style="width: 100%; border-collapse: collapse; font-size: 13px;">
            <tr>
                <td style="padding: 4px 0; color: #64748b; width: 45%;">Quotation Reference:</td>
                <td style="padding: 4px 0; font-weight: 700; color: #0f172a;"><t t-out="object.name or ''"/></td>
            </tr>
            <tr>
                <td style="padding: 4px 0; color: #64748b;">Quotation Date:</td>
                <td style="padding: 4px 0; color: #0f172a;"><t t-out="object.date_order and str(object.date_order)[:10] or ''"/></td>
            </tr>
            <t t-if="object.validity_date">
                <tr>
                    <td style="padding: 4px 0; color: #64748b;">Valid Until:</td>
                    <td style="padding: 4px 0; color: #0f172a;"><t t-out="str(object.validity_date)"/></td>
                </tr>
            </t>
            <tr>
                <td style="padding: 4px 0; color: #64748b;">Total Amount:</td>
                <td style="padding: 4px 0; font-weight: 700; font-size: 14px; color: #008f8c;">
                    <t t-out="format_amount(object.amount_total, object.currency_id) or ''"/>
                </td>
            </tr>
        </table>
    </div>

    <!-- Review prompt -->
    <p style="margin: 0 0 16px 0; font-size: 14px; line-height: 1.6;">
        Kindly review the quotation and let us know if you require any further information or clarification.
    </p>

    <!-- Closing -->
    <p style="margin: 0 0 20px 0; font-size: 14px; line-height: 1.6;">
        We look forward to your confirmation.
    </p>

    <!-- Signature / Sign-off -->
    <div style="margin-top: 24px; padding-top: 16px; border-top: 1px solid #e2e8f0; font-size: 14px; line-height: 1.6; color: #334155;" data-o-mail-quote-container="1">
        Best Regards,<br/>
        <strong style="color: #0f172a;">Akshay Kumar</strong><br/>
        <span>Sales Department</span><br/>
        <strong style="color: #008f8c;">Obaid Gases LLC</strong><br/>
        <span>Mobile: <a href="tel:+971506388772" style="color: #008f8c; text-decoration: none;">+971 50 638 8772</a></span><br/>
        <span>Website: <a href="https://obaidgases.com/" target="_blank" style="color: #008f8c; text-decoration: none;">https://obaidgases.com/</a></span>
    </div>
</div>"""


def update_akshay_user_signature(client=None):
    """
    Update Akshay Kumar's user signature and mobile number in Odoo (res.users & res.partner).
    """
    client = client or odoo_client

    users = client.search_read(
        "res.users",
        domain=[("name", "ilike", "Akshay Kumar")],
        fields=["id", "name", "email", "partner_id", "mobile"],
        limit=1,
    )
    if not users:
        print("Warning: User 'Akshay Kumar' not found in res.users.")
        return None

    user = users[0]
    user_id = user["id"]
    partner_id = user["partner_id"][0] if user.get("partner_id") else None

    # Update res.users
    client.execute_kw(
        "res.users",
        "write",
        [[user_id], {
            "signature": AKSHAY_SIGNATURE_HTML,
            "mobile": "+971 50 638 8772",
        }],
    )

    # Update linked res.partner if exists
    if partner_id:
        client.execute_kw(
            "res.partner",
            "write",
            [[partner_id], {
                "mobile": "+971 50 638 8772",
                "function": "Sales Department",
            }],
        )

    return {
        "user_id": user_id,
        "name": user["name"],
        "email": user["email"],
        "partner_id": partner_id,
        "mobile": "+971 50 638 8772",
    }


def register_quote_request_template(client=None):
    """
    Register or update the 'Sales: Quote Request' email template in Odoo.
    """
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
        "subject": "{{ object.company_id.name }} Quotation (Ref {{ object.name or 'n/a' }})",
        "body_html": QUOTE_REQUEST_BODY_HTML,
        "partner_to": "{{ object.partner_id.id }}",
        "email_from": "{{ (object.user_id.email_formatted or object.company_id.email_formatted or user.email_formatted) }}",
        "lang": "{{ object.partner_id.lang }}",
        "report_template_ids": [(6, 0, [resolved_report_id])],
        "description": "Standard quotation review email sent to customers with attached quotation PDF and Sales Department signature.",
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


def update_default_quotation_template_signature(client=None):
    """
    Ensure the default 'Sales: Send Quotation' template (ID 10) also falls back to
    the Sales Department / Akshay Kumar signature if user signature is empty.
    """
    client = client or odoo_client

    t10_recs = client.search_read(
        "mail.template",
        domain=[("id", "=", 10)],
        fields=["id", "name", "body_html"],
        limit=1,
    )
    if not t10_recs:
        return None

    t10 = t10_recs[0]
    body = t10["body_html"]

    # If Mitchell Admin or empty fallback is present, upgrade it cleanly
    if "--<br data-o-mail-quote=\"1\"/>Mitchell Admin" in body or "Mitchell Admin" in body:
        new_body = body.replace(
            "--<br data-o-mail-quote=\"1\"/>Mitchell Admin",
            """Best Regards,<br/><strong>Akshay Kumar</strong><br/>Sales Department<br/><strong>Obaid Gases LLC</strong><br/>Mobile: +971 50 638 8772<br/>Website: https://obaidgases.com/"""
        )
        client.execute_kw("mail.template", "write", [[10], {"body_html": new_body}])
        return {"id": 10, "status": "signature_fallback_updated"}

    return {"id": 10, "status": "already_clean"}


if __name__ == "__main__":
    print(f"Connecting to Odoo at {odoo_client.url} (DB: {odoo_client.db})...")

    # 1. Update user profile signature
    user_res = update_akshay_user_signature()
    if user_res:
        print(f"Akshay Kumar signature updated on res.users (ID: {user_res['user_id']}) and res.partner (ID: {user_res['partner_id']})")
        print(f"Mobile set to: {user_res['mobile']}")

    # 2. Register/update new Quote Request template
    tpl_res = register_quote_request_template()
    print("=" * 60)
    print(f"Template '{tpl_res['name']}' successfully {tpl_res['status']} (ID: {tpl_res['id']})")
    print(f"Model: {tpl_res['model']} (ID: {tpl_res['model_id']})")
    print(f"Attached Report ID: {tpl_res['report_template_ids']}")
    print("=" * 60)

    # 3. Update default quotation template fallback
    def_res = update_default_quotation_template_signature()
    if def_res:
        print(f"Default Quotation template ID 10 signature status: {def_res['status']}")
