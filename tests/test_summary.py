import unittest
from unittest.mock import patch
from fastapi.testclient import TestClient

from app.main import app


class TestSummaryAPI(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)

    @patch("app.routers.summary.odoo_client.search_read")
    def test_search_summary_products(self, mock_search_read):
        mock_search_read.return_value = [
            {
                "id": 42,
                "name": "Carbon Dioxide Refilling 0.5 kg",
                "default_code": "CGR05",
                "uom_id": [1, "Units"],
                "list_price": 45.0,
                "standard_price": 20.0,
                "categ_id": [5, "Gas Refilling"],
                "sale_ok": True,
                "purchase_ok": True,
                "active": True,
            }
        ]

        res = self.client.get("/api/v1/summary/products?search=CGR05")
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertEqual(len(data), 1)
        self.assertEqual(data[0]["default_code"], "CGR05")
        self.assertEqual(data[0]["name"], "Carbon Dioxide Refilling 0.5 kg")
        self.assertEqual(data[0]["uom_name"], "Units")

    @patch("app.routers.summary.odoo_client.search_read")
    def test_product_summary_report_invoices_month(self, mock_search_read):
        def side_effect(model, domain=None, fields=None, order=None, limit=None):
            if model == "product.product":
                return [
                    {
                        "id": 42,
                        "name": "Carbon Dioxide Refilling 0.5 kg",
                        "default_code": "CGR05",
                        "uom_id": [1, "Units"],
                        "list_price": 45.0,
                        "standard_price": 20.0,
                        "categ_id": [5, "Gas Refilling"],
                        "sale_ok": True,
                        "purchase_ok": True,
                        "active": True,
                    }
                ]
            if model == "account.move.line":
                return [
                    {
                        "id": 101,
                        "move_id": [1001, "BILL/2026/0010"],
                        "move_type": "in_invoice",
                        "partner_id": [201, "Gulf Gas Suppliers"],
                        "name": "[CGR05] Carbon Dioxide Refilling 0.5 kg",
                        "quantity": 10.0,
                        "price_unit": 20.0,
                        "discount": 0.0,
                        "price_subtotal": 200.0,
                        "product_uom_id": [1, "Units"],
                        "date": "2026-12-05",
                        "currency_id": [128, "AED"],
                    },
                    {
                        "id": 102,
                        "move_id": [1002, "INV/2026/0051"],
                        "move_type": "out_invoice",
                        "partner_id": [301, "Ajman Hotel Group"],
                        "name": "[CGR05] Carbon Dioxide Refilling 0.5 kg",
                        "quantity": 4.0,
                        "price_unit": 45.0,
                        "discount": 0.0,
                        "price_subtotal": 180.0,
                        "product_uom_id": [1, "Units"],
                        "date": "2026-12-10",
                        "currency_id": [128, "AED"],
                    },
                    {
                        "id": 103,
                        "move_id": [1003, "INV/2026/0052"],
                        "move_type": "out_invoice",
                        "partner_id": [302, "Marina Restaurant"],
                        "name": "[CGR05] Carbon Dioxide Refilling 0.5 kg",
                        "quantity": 3.0,
                        "price_unit": 45.0,
                        "discount": 0.0,
                        "price_subtotal": 135.0,
                        "product_uom_id": [1, "Units"],
                        "date": "2026-12-15",
                        "currency_id": [128, "AED"],
                    },
                ]
            if model == "account.move":
                return [
                    {
                        "id": 1001,
                        "name": "BILL/2026/0010",
                        "invoice_date": "2026-12-05",
                        "date": "2026-12-05",
                        "partner_id": [201, "Gulf Gas Suppliers"],
                        "move_type": "in_invoice",
                        "currency_id": [128, "AED"],
                    },
                    {
                        "id": 1002,
                        "name": "INV/2026/0051",
                        "invoice_date": "2026-12-10",
                        "date": "2026-12-10",
                        "partner_id": [301, "Ajman Hotel Group"],
                        "move_type": "out_invoice",
                        "currency_id": [128, "AED"],
                    },
                    {
                        "id": 1003,
                        "name": "INV/2026/0052",
                        "invoice_date": "2026-12-15",
                        "date": "2026-12-15",
                        "partner_id": [302, "Marina Restaurant"],
                        "move_type": "out_invoice",
                        "currency_id": [128, "AED"],
                    },
                ]
            return []

        mock_search_read.side_effect = side_effect

        res = self.client.get("/api/v1/summary/product-report?product_code=CGR05&month=2026-12&source=invoices")
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertEqual(data["period_label"], "December 2026")
        self.assertEqual(data["date_from"], "2026-12-01")
        self.assertEqual(data["date_to"], "2026-12-31")
        self.assertEqual(data["metrics"]["purchased_qty"], 10.0)
        self.assertEqual(data["metrics"]["purchased_lines"], 1)
        self.assertEqual(data["metrics"]["sold_qty"], 7.0)
        self.assertEqual(data["metrics"]["sold_lines"], 2)
        self.assertEqual(data["metrics"]["total_times_used"], 3)
        self.assertEqual(data["metrics"]["net_qty"], 3.0)
        self.assertEqual(len(data["monthly_breakdown"]), 1)
        self.assertEqual(len(data["lines"]), 3)

    @patch("app.routers.summary.odoo_client.search_read")
    def test_product_summary_report_orders_source(self, mock_search_read):
        def side_effect(model, domain=None, fields=None, order=None, limit=None):
            if model == "product.product":
                return [
                    {
                        "id": 42,
                        "name": "Carbon Dioxide Refilling 0.5 kg",
                        "default_code": "CGR05",
                        "uom_id": [1, "Units"],
                        "list_price": 45.0,
                        "standard_price": 20.0,
                        "categ_id": [5, "Gas Refilling"],
                        "sale_ok": True,
                        "purchase_ok": True,
                        "active": True,
                    }
                ]
            if model == "purchase.order.line":
                return [
                    {
                        "id": 501,
                        "order_id": [601, "PO0012"],
                        "partner_id": [201, "Gulf Gas Suppliers"],
                        "name": "CGR05",
                        "product_qty": 12.0,
                        "price_unit": 20.0,
                        "price_subtotal": 240.0,
                        "product_uom": [1, "Units"],
                        "currency_id": [128, "AED"],
                    }
                ]
            if model == "purchase.order":
                return [
                    {
                        "id": 601,
                        "name": "PO0012",
                        "date_order": "2026-12-03 10:00:00",
                        "partner_id": [201, "Gulf Gas Suppliers"],
                        "currency_id": [128, "AED"],
                    }
                ]
            if model == "sale.order.line":
                return []
            return []

        mock_search_read.side_effect = side_effect

        res = self.client.get("/api/v1/summary/product-report?product_id=42&month=2026-12&source=orders")
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertEqual(data["source"], "orders")
        self.assertEqual(data["metrics"]["purchased_qty"], 12.0)
        self.assertEqual(data["metrics"]["sold_qty"], 0.0)
        self.assertEqual(data["metrics"]["total_times_used"], 1)


if __name__ == "__main__":
    unittest.main()
