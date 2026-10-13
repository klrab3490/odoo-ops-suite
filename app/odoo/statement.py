from datetime import date, datetime
from typing import List, Optional, Dict, Any
from app.odoo.client import OdooClient, odoo_client
from app.schemas.odoo import (
    CustomerSummary,
    InvoiceItem,
    AgingSummary,
    StatementData,
)
from app.config import settings


class StatementService:
    """Service to fetch and calculate customer statements of account (SOA) from Odoo."""

    def __init__(self, client: Optional[OdooClient] = None):
        self.client = client or odoo_client

    def get_customers_with_balance(
        self,
        min_due: float = 0.01,
        only_overdue: bool = False,
        search_query: Optional[str] = None,
        limit: int = 100,
    ) -> List[CustomerSummary]:
        """
        Search customers having outstanding / overdue invoices in Odoo.
        """
        today_str = date.today().isoformat()

        # Domain for open customer invoices & credit notes
        invoice_domain: List[Any] = [
            ("move_type", "in", ["out_invoice", "out_refund"]),
            ("state", "=", "posted"),
            ("payment_state", "in", ["not_paid", "partial"]),
        ]

        if only_overdue:
            invoice_domain.append(("invoice_date_due", "<", today_str))

        # Fetch open invoices
        fields = ["partner_id", "amount_residual", "invoice_date_due", "move_type"]
        invoices = self.client.search_read(
            "account.move",
            domain=invoice_domain,
            fields=fields,
            limit=1000,
        )

        # Aggregate by partner_id
        partner_aggregates: Dict[int, Dict[str, Any]] = {}
        for inv in invoices:
            p = inv.get("partner_id")
            if not p:
                continue
            partner_id = p[0]
            partner_name = p[1]
            residual = float(inv.get("amount_residual") or 0.0)

            # Credit notes reduce outstanding balance
            if inv.get("move_type") == "out_refund":
                residual = -abs(residual)

            if partner_id not in partner_aggregates:
                partner_aggregates[partner_id] = {
                    "id": partner_id,
                    "name": partner_name,
                    "total_due": 0.0,
                    "count": 0,
                }

            partner_aggregates[partner_id]["total_due"] += residual
            partner_aggregates[partner_id]["count"] += 1

        # Filter by min_due
        valid_partner_ids = [
            pid for pid, data in partner_aggregates.items()
            if data["total_due"] >= min_due
        ]

        if not valid_partner_ids:
            return []

        # Retrieve detailed partner records (email, phone, country)
        partner_domain: List[Any] = [("id", "in", valid_partner_ids)]
        if search_query:
            partner_domain.extend([
                "|",
                ("name", "ilike", search_query),
                ("email", "ilike", search_query)
            ])

        partner_fields = ["id", "name", "email", "phone", "country_id", "vat"]
        partner_records = self.client.search_read(
            "res.partner",
            domain=partner_domain,
            fields=partner_fields,
            limit=limit,
        )

        summaries: List[CustomerSummary] = []
        for p in partner_records:
            pid = p["id"]
            agg = partner_aggregates.get(pid, {"total_due": 0.0, "count": 0})
            country_name = p["country_id"][1] if p.get("country_id") else None

            summaries.append(
                CustomerSummary(
                    id=pid,
                    name=p["name"],
                    email=p.get("email") or None,
                    phone=p.get("phone") or None,
                    total_due=round(agg["total_due"], 2),
                    open_invoices_count=agg["count"],
                    country=country_name,
                    vat=p.get("vat") or None,
                )
            )

        summaries.sort(key=lambda x: x.total_due, reverse=True)
        return summaries

    def get_partner_statement(self, partner_id: int) -> StatementData:
        """
        Fetch full Statement of Account for a single partner, including
        aging buckets and invoice breakdown.
        """
        # Fetch partner information
        partners = self.client.search_read(
            "res.partner",
            domain=[("id", "=", partner_id)],
            fields=["id", "name", "email", "phone", "street", "city", "country_id", "vat"],
            limit=1,
        )
        if not partners:
            raise ValueError(f"Partner ID {partner_id} not found in Odoo.")

        partner = partners[0]

        # Fetch open invoices / credit notes for this partner
        invoice_fields = [
            "id", "name", "invoice_date", "invoice_date_due",
            "amount_total", "amount_residual", "currency_id",
            "state", "payment_state", "move_type"
        ]
        invoices_data = self.client.search_read(
            "account.move",
            domain=[
                ("partner_id", "=", partner_id),
                ("move_type", "in", ["out_invoice", "out_refund"]),
                ("state", "=", "posted"),
                ("payment_state", "in", ["not_paid", "partial"]),
            ],
            fields=invoice_fields,
            order="invoice_date asc, id asc",
        )

        today = date.today()
        today_str = today.isoformat()

        invoices: List[InvoiceItem] = []
        total_invoiced = 0.0
        total_residual = 0.0
        total_paid = 0.0

        aging_current = 0.0
        aging_1_30 = 0.0
        aging_31_60 = 0.0
        aging_61_90 = 0.0
        aging_90_plus = 0.0

        currency_code = "USD"
        currency_symbol = settings.COMPANY_CURRENCY_SYMBOL

        for inv in invoices_data:
            inv_name = inv.get("name") or f"INV#{inv['id']}"
            inv_date = inv.get("invoice_date") or ""
            due_date_str = inv.get("invoice_date_due") or inv_date
            amount_total = float(inv.get("amount_total") or 0.0)
            amount_residual = float(inv.get("amount_residual") or 0.0)
            move_type = inv.get("move_type")

            # Sign handling for refunds
            if move_type == "out_refund":
                amount_total = -abs(amount_total)
                amount_residual = -abs(amount_residual)

            paid_amount = amount_total - amount_residual

            # Currency
            if inv.get("currency_id"):
                currency_code = inv["currency_id"][1]

            # Calculate days overdue
            days_overdue = 0
            is_overdue = False
            if due_date_str:
                try:
                    due_date = datetime.strptime(due_date_str, "%Y-%m-%d").date()
                    diff = (today - due_date).days
                    if diff > 0:
                        days_overdue = diff
                        is_overdue = True
                except Exception:
                    pass

            # Aging allocation
            if not is_overdue:
                aging_current += amount_residual
            elif 1 <= days_overdue <= 30:
                aging_1_30 += amount_residual
            elif 31 <= days_overdue <= 60:
                aging_31_60 += amount_residual
            elif 61 <= days_overdue <= 90:
                aging_61_90 += amount_residual
            else:
                aging_90_plus += amount_residual

            total_invoiced += amount_total
            total_residual += amount_residual
            total_paid += paid_amount

            invoices.append(
                InvoiceItem(
                    id=inv["id"],
                    name=inv_name,
                    invoice_date=inv_date,
                    invoice_date_due=due_date_str,
                    amount_total=round(amount_total, 2),
                    amount_residual=round(amount_residual, 2),
                    amount_paid=round(paid_amount, 2),
                    currency=currency_code,
                    state=inv.get("state", "posted"),
                    payment_state=inv.get("payment_state", "not_paid"),
                    days_overdue=days_overdue,
                    is_overdue=is_overdue,
                )
            )

        aging = AgingSummary(
            current=round(aging_current, 2),
            days_1_30=round(aging_1_30, 2),
            days_31_60=round(aging_31_60, 2),
            days_61_90=round(aging_61_90, 2),
            days_90_plus=round(aging_90_plus, 2),
            total_due=round(total_residual, 2),
        )

        country_name = partner["country_id"][1] if partner.get("country_id") else None

        return StatementData(
            partner_id=partner_id,
            partner_name=partner["name"],
            partner_email=partner.get("email"),
            partner_phone=partner.get("phone"),
            partner_street=partner.get("street"),
            partner_city=partner.get("city"),
            partner_country=country_name,
            partner_vat=partner.get("vat"),
            currency_symbol=currency_symbol,
            currency_code=currency_code,
            statement_date=today_str,
            invoices=invoices,
            aging=aging,
            total_invoiced=round(total_invoiced, 2),
            total_paid=round(total_paid, 2),
            total_residual=round(total_residual, 2),
        )


statement_service = StatementService()
