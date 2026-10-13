import unittest
from unittest.mock import MagicMock, patch
from app.schemas.odoo import StatementData, AgingSummary, InvoiceItem
from app.services.pdf_generator import generate_soa_pdf
from app.services.email_service import email_service
from app.main import app
from fastapi.testclient import TestClient


class TestOdooAPI(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)

    def test_root_endpoint(self):
        response = self.client.get("/")
        self.assertEqual(response.status_code, 200)
        self.assertIn("text/html", response.headers["content-type"])
        self.assertIn("Obaid Gases LLC", response.text)

    def test_api_root_endpoint(self):
        response = self.client.get("/api")
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertIn("message", data)
        self.assertIn("dashboard", data)

    def test_pdf_generation(self):
        sample_data = StatementData(
            partner_id=101,
            partner_name="Ajman Hotel Group F.Z.E",
            partner_email="ap@hotelajman.com",
            partner_street="Sheikh Humaid Bin Rashid Al Nuaimi Street",
            partner_city="Ajman",
            partner_country="United Arab Emirates",
            partner_vat="100451028300003",
            currency_symbol="AED ",
            currency_code="AED",
            statement_date="2026-10-13",
            invoices=[
                InvoiceItem(
                    id=1,
                    name="15996",
                    invoice_date="2026-07-07",
                    invoice_date_due="2026-07-31",
                    amount_total=315.00,
                    amount_residual=315.00,
                    amount_paid=0.00,
                    currency="AED",
                    days_overdue=74,
                    is_overdue=True,
                ),
                InvoiceItem(
                    id=2,
                    name="16084",
                    invoice_date="2026-07-21",
                    invoice_date_due="2026-07-31",
                    amount_total=315.00,
                    amount_residual=315.00,
                    amount_paid=0.00,
                    currency="AED",
                    days_overdue=74,
                    is_overdue=True,
                ),
            ],
            aging=AgingSummary(
                current=0.0,
                days_1_30=0.0,
                days_31_60=0.0,
                days_61_90=630.00,
                days_90_plus=0.0,
                total_due=630.00,
            ),
            total_invoiced=630.00,
            total_paid=0.00,
            total_residual=630.00,
        )

        pdf_bytes = generate_soa_pdf(sample_data)
        self.assertTrue(len(pdf_bytes) > 1000)
        self.assertTrue(pdf_bytes.startswith(b"%PDF"))

    def test_html_email_render(self):
        sample_data = StatementData(
            partner_id=101,
            partner_name="Ajman Hotel Group F.Z.E",
            partner_email="ap@hotelajman.com",
            statement_date="2026-10-13",
            invoices=[],
            aging=AgingSummary(),
            total_invoiced=100.0,
            total_paid=0.0,
            total_residual=100.0,
        )
        html = email_service.render_email_html(sample_data, attach_pdf=True)
        self.assertIn("Ajman Hotel Group F.Z.E", html)
        self.assertIn("Statement of Account", html)

    @patch("app.routers.email_tracker.email_tracker_service.audit_partner_outstanding_emails")
    def test_check_all_emails_sent(self, mock_audit):
        mock_audit.return_value = {
            "all_emails_sent": True,
            "status_verdict": "ALL SENT: Every outstanding customer was successfully emailed.",
            "summary": {
                "total_outstanding_customers": 58,
                "successfully_delivered_count": 58,
                "failed_bounced_count": 0,
                "not_sent_count": 0,
                "delivery_rate_percentage": 100.0,
            },
            "delivered_customers": [],
            "failed_customers": [],
            "not_sent_customers": [],
        }

        response = self.client.get("/api/v1/emails/check-all-sent")
        self.assertEqual(response.status_code, 200)
        res_data = response.json()
        self.assertTrue(res_data["all_emails_sent"])
        self.assertEqual(res_data["summary"]["total_outstanding_customers"], 58)

    @patch("app.routers.email_tracker.email_tracker_service.send_customized_statement_email")
    def test_send_customized_statement_endpoint(self, mock_send):
        mock_send.return_value = {
            "status": "sent",
            "outstanding_id": 5,
            "customer_name": "Ajman Hotel Group F.Z.E",
            "recipient_email": "ap@hotelajman.com",
            "mail_id": 4210,
            "subject": "Payment Reminder – Invoices Exceeding Credit Period – Obaid Gases LLC",
            "reminder_level": "credit_exceeded",
            "outstanding_balance": 2493.75,
            "message": "Successfully sent customized credit_exceeded statement to Ajman Hotel Group F.Z.E (ap@hotelajman.com).",
        }

        payload = {
            "outstanding_id": 5,
            "reminder_level": "credit_exceeded",
            "custom_note": "Please clear this week.",
            "recipient_email_override": "ap@hotelajman.com",
            "force_send": True,
        }
        response = self.client.post("/api/v1/emails/send-customized-statement", json=payload)
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data["status"], "sent")
        self.assertEqual(data["mail_id"], 4210)
        mock_send.assert_called_once_with(
            outstanding_id=5,
            reminder_level="credit_exceeded",
            custom_subject=None,
            custom_note="Please clear this week.",
            recipient_email_override="ap@hotelajman.com",
            force_send=True,
        )

    def test_email_tracker_service_send_customized_statement(self):
        from app.odoo.email_tracker import EmailTrackerService
        mock_odoo = MagicMock()
        mock_odoo.search_read.side_effect = [
            # 1. partner.outstanding record
            [{
                "id": 5,
                "name": "Ajman Hotel Group F.Z.E",
                "partner_id": [101, "Ajman Hotel Group"],
                "email": "ap@hotelajman.com",
                "outstanding_amount": 2493.75,
                "overdue_amount": 2493.75,
            }],
            # 2. template check
            [{"id": 28}],
        ]
        mock_odoo.execute_kw.return_value = 54321

        service = EmailTrackerService(client=mock_odoo)
        result = service.send_customized_statement_email(
            outstanding_id=5,
            reminder_level="credit_exceeded",
            custom_note="Please arrange settlement immediately.",
        )

        self.assertEqual(result["status"], "sent")
        self.assertEqual(result["mail_id"], 54321)
        self.assertEqual(result["customer_name"], "Ajman Hotel Group F.Z.E")
        self.assertEqual(result["recipient_email"], "ap@hotelajman.com")

        # Verify it called mail.template.send_mail with template 28
        mock_odoo.execute_kw.assert_called_once()
        args, kwargs = mock_odoo.execute_kw.call_args
        self.assertEqual(args[0], "mail.template")
        self.assertEqual(args[1], "send_mail")
        self.assertEqual(args[2], [28, 5])
        self.assertTrue(args[3]["force_send"])
        self.assertIn("Please arrange settlement immediately.", args[3]["email_values"]["body_html"])
        self.assertIn("Rahul A B", args[3]["email_values"]["body_html"])
        self.assertIn("https://www.obaidgases.com", args[3]["email_values"]["body_html"])


if __name__ == "__main__":
    unittest.main()
