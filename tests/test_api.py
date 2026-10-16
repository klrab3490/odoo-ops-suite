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

    def test_reminder_templates_endpoint(self):
        response = self.client.get("/api/v1/emails/reminder-templates")
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertIn("available_levels", data)
        levels = data["available_levels"]
        self.assertIn("standard", levels)
        self.assertIn("pending_payment", levels)
        self.assertIn("credit_exceeded", levels)
        self.assertIn("urgent_payment", levels)
        self.assertIn("urgent_supply_hold", levels)

        templates = data["templates"]
        self.assertEqual(templates["pending_payment"]["template_id"], 31)
        self.assertEqual(templates["urgent_payment"]["template_id"], 30)
        self.assertIn("Urgent Payment Reminder", templates["urgent_payment"]["name"])
        self.assertIn("Pending Payment Reminder", templates["pending_payment"]["name"])

    def test_email_tracker_service_send_urgent_payment_statement(self):
        from app.odoo.email_tracker import EmailTrackerService
        mock_odoo = MagicMock()
        mock_odoo.search_read.side_effect = [
            # 1. partner.outstanding record
            [{
                "id": 5,
                "name": "Ajman Hotel Group F.Z.E",
                "partner_id": [101, "Ajman Hotel Group"],
                "email": "ap@hotelajman.com",
                "outstanding_amount": 3500.0,
                "overdue_amount": 3500.0,
            }],
            # 2. template check for template_id 30
            [{"id": 30}],
        ]
        mock_odoo.execute_kw.return_value = 65432

        service = EmailTrackerService(client=mock_odoo)
        result = service.send_customized_statement_email(
            outstanding_id=5,
            reminder_level="urgent_payment",
            custom_note="Urgent clearance required.",
        )

        self.assertEqual(result["status"], "sent")
        self.assertEqual(result["mail_id"], 65432)
        mock_odoo.execute_kw.assert_called_once()
        args, kwargs = mock_odoo.execute_kw.call_args
        self.assertEqual(args[0], "mail.template")
        self.assertEqual(args[1], "send_mail")
        self.assertEqual(args[2], [30, 5])
        self.assertIn("URGENT REMINDER: Immediate Payment Required for Overdue Invoices", args[3]["email_values"]["body_html"])
        self.assertIn("Urgent Payment Reminder", args[3]["email_values"]["subject"])

    def test_email_tracker_service_send_pending_payment_statement(self):
        from app.odoo.email_tracker import EmailTrackerService
        mock_odoo = MagicMock()
        mock_odoo.search_read.side_effect = [
            # 1. partner.outstanding record
            [{
                "id": 5,
                "name": "Ajman Hotel Group F.Z.E",
                "partner_id": [101, "Ajman Hotel Group"],
                "email": "ap@hotelajman.com",
                "outstanding_amount": 1200.0,
                "overdue_amount": 0.0,
            }],
            # 2. template check for template_id 31
            [{"id": 31}],
        ]
        mock_odoo.execute_kw.return_value = 76543

        service = EmailTrackerService(client=mock_odoo)
        result = service.send_customized_statement_email(
            outstanding_id=5,
            reminder_level="pending_payment",
            custom_note="Kindly process payment.",
        )

        self.assertEqual(result["status"], "sent")
        self.assertEqual(result["mail_id"], 76543)
        mock_odoo.execute_kw.assert_called_once()
        args, kwargs = mock_odoo.execute_kw.call_args
        self.assertEqual(args[0], "mail.template")
        self.assertEqual(args[1], "send_mail")
        self.assertEqual(args[2], [31, 5])
        self.assertIn("REMINDER: Pending Invoices Due for Settlement", args[3]["email_values"]["body_html"])
        self.assertIn("Payment Reminder – Pending Invoices", args[3]["email_values"]["subject"])

    def test_customer_outstanding_lines_monthly_breakdown(self):
        from app.odoo.email_tracker import EmailTrackerService
        mock_odoo = MagicMock()
        mock_odoo.search_read.side_effect = [
            # partner.outstanding record
            [{
                "id": 5,
                "name": "Ajman Hotel Group F.Z.E",
                "original_amount": 5000.0,
                "outstanding_amount": 3500.0,
                "due_amount": 3500.0,
                "overdue_amount": 2000.0,
                "email": "ap@hotelajman.com",
                "outstanding_lines": [10, 11, 12],
            }],
            # partner.outstanding.line records across two different months
            [
                {
                    "id": 10,
                    "name": "INV/2026/001",
                    "date": "2026-07-15",
                    "due_date": "2026-07-31",
                    "invoice_amount": 2000.0,
                    "outstanding_amount": 2000.0,
                    "days": -45,  # overdue
                },
                {
                    "id": 11,
                    "name": "INV/2026/002",
                    "date": "2026-08-10",
                    "due_date": "2026-08-31",
                    "invoice_amount": 1500.0,
                    "outstanding_amount": 1000.0,
                    "days": 10,  # current
                },
                {
                    "id": 12,
                    "name": "INV/2026/003",
                    "date": "2026-08-20",
                    "due_date": "2026-08-31",
                    "invoice_amount": 1500.0,
                    "outstanding_amount": 500.0,
                    "days": 5,  # current
                },
            ],
        ]

        service = EmailTrackerService(client=mock_odoo)
        result = service.get_customer_outstanding_lines(5)

        self.assertEqual(result["customer_name"], "Ajman Hotel Group F.Z.E")
        self.assertEqual(result["outstanding_amount"], 3500.0)
        self.assertEqual(len(result["monthly_breakdown"]), 2)

        # Month 1: August 2026 (1000 + 500 = 1500 pending)
        aug_month = next(m for m in result["monthly_breakdown"] if m["month_key"] == "2026-08")
        self.assertEqual(aug_month["month_label"], "August 2026")
        self.assertEqual(aug_month["total_pending"], 1500.0)
        self.assertEqual(aug_month["invoices_count"], 2)
        self.assertEqual(aug_month["overdue_pending"], 0.0)
        self.assertEqual(aug_month["percentage_of_total"], 42.9)

        # Month 2: July 2026 (2000 pending, overdue)
        jul_month = next(m for m in result["monthly_breakdown"] if m["month_key"] == "2026-07")
        self.assertEqual(jul_month["month_label"], "July 2026")
        self.assertEqual(jul_month["total_pending"], 2000.0)
        self.assertEqual(jul_month["invoices_count"], 1)
        self.assertEqual(jul_month["overdue_pending"], 2000.0)
        self.assertEqual(jul_month["percentage_of_total"], 57.1)

    @patch("app.routers.email_tracker.email_tracker_service.get_customer_outstanding_lines")
    def test_get_monthly_pending_endpoint(self, mock_get_lines):
        mock_get_lines.return_value = {
            "outstanding_id": 5,
            "customer_name": "Ajman Hotel Group F.Z.E",
            "email": "ap@hotelajman.com",
            "original_amount": 5000.0,
            "outstanding_amount": 3500.0,
            "due_amount": 3500.0,
            "overdue_amount": 2000.0,
            "invoices": [],
            "monthly_breakdown": [
                {
                    "month_key": "2026-08",
                    "month_label": "August 2026",
                    "total_pending": 1500.0,
                    "total_invoiced": 3000.0,
                    "overdue_pending": 0.0,
                    "current_pending": 1500.0,
                    "invoices_count": 2,
                    "percentage_of_total": 42.9,
                },
                {
                    "month_key": "2026-07",
                    "month_label": "July 2026",
                    "total_pending": 2000.0,
                    "total_invoiced": 2000.0,
                    "overdue_pending": 2000.0,
                    "current_pending": 0.0,
                    "invoices_count": 1,
                    "percentage_of_total": 57.1,
                },
            ],
        }

        response = self.client.get("/api/v1/emails/monthly-pending/5")
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data["customer_name"], "Ajman Hotel Group F.Z.E")
        self.assertEqual(data["total_outstanding"], 3500.0)
        self.assertEqual(len(data["monthly_breakdown"]), 2)
        self.assertEqual(data["monthly_breakdown"][0]["month_label"], "August 2026")
        self.assertEqual(data["monthly_breakdown"][0]["total_pending"], 1500.0)

    def test_odoo_client_thread_isolation(self):
        import threading
        from app.odoo.client import OdooClient
        client = OdooClient(url="http://mock.odoo.local", db="testdb", username="admin", api_key="test")

        proxies = {}

        def thread_task(tid):
            proxies[tid] = (client._object_proxy, client._common_proxy)

        t1 = threading.Thread(target=thread_task, args=(1,))
        t2 = threading.Thread(target=thread_task, args=(2,))
        t1.start()
        t2.start()
        t1.join()
        t2.join()

        self.assertIn(1, proxies)
        self.assertIn(2, proxies)
        # Each thread gets its own distinct ServerProxy instances
        self.assertIsNot(proxies[1][0], proxies[2][0])
        self.assertIsNot(proxies[1][1], proxies[2][1])

    def test_odoo_client_retry_on_transport_error(self):
        import http.client
        from app.odoo.client import OdooClient

        client = OdooClient(url="http://mock.odoo.local", db="testdb", username="admin", api_key="test")
        client._uid = 1  # Pre-authenticate

        first_mock = MagicMock()
        first_mock.execute_kw.side_effect = http.client.CannotSendRequest("Request-sent")

        second_mock = MagicMock()
        second_mock.execute_kw.return_value = [{"id": 1, "name": "Success"}]

        with patch.object(client, "_create_proxy", side_effect=[first_mock, second_mock]):
            # First proxy call fails with CannotSendRequest, resets proxies, recreates with second_mock and succeeds
            result = client.execute_kw("res.partner", "search_read", [[]])
            self.assertEqual(result, [{"id": 1, "name": "Success"}])

    def test_audit_invoice_age_filtering(self):
        from app.odoo.email_tracker import EmailTrackerService
        mock_odoo = MagicMock()
        # 1. search_read for partner.outstanding
        # 2. search_read for mail.message
        # 3. search_read for partner.outstanding.line
        mock_odoo.search_read.side_effect = [
            # partner.outstanding: 2 customers
            [
                {
                    "id": 1,
                    "name": "Customer With Old Invoice",
                    "partner_id": [101, "Old Cust"],
                    "email": "old@example.com",
                    "mobile": "0501111111",
                    "original_amount": 1000.0,
                    "outstanding_amount": 1000.0,
                    "due_amount": 1000.0,
                    "overdue_amount": 1000.0,
                    "outstanding_lines": [10],
                },
                {
                    "id": 2,
                    "name": "Customer With Recent Invoice",
                    "partner_id": [102, "New Cust"],
                    "email": "new@example.com",
                    "mobile": "0502222222",
                    "original_amount": 500.0,
                    "outstanding_amount": 500.0,
                    "due_amount": 500.0,
                    "overdue_amount": 0.0,
                    "outstanding_lines": [20],
                },
            ],
            # mail.message: no emails sent this month
            [],
            # partner.outstanding.line: line 10 is 45 days old, line 20 is 5 days old
            [
                {
                    "id": 10,
                    "name": "INV/001",
                    "date": "2026-08-30",
                    "due_date": "2026-09-30",
                    "days": -14,
                    "invoice_amount": 1000.0,
                    "outstanding_amount": 1000.0,
                },
                {
                    "id": 20,
                    "name": "INV/002",
                    "date": "2026-10-09",
                    "due_date": "2026-11-09",
                    "days": 26,
                    "invoice_amount": 500.0,
                    "outstanding_amount": 500.0,
                },
            ],
        ]

        service = EmailTrackerService(client=mock_odoo)
        audit = service.audit_partner_outstanding_emails(min_balance=0.01, min_invoice_age_days=30)

        # Customer 1 has invoice > 30 days old -> in not_sent_customers (Unsent)
        self.assertEqual(len(audit["not_sent_customers"]), 1)
        self.assertEqual(audit["not_sent_customers"][0]["outstanding_id"], 1)
        self.assertEqual(audit["not_sent_customers"][0]["status"], "unsent")
        self.assertTrue(audit["not_sent_customers"][0]["has_invoice_over_30_days"])

        # Customer 2 has invoice <= 30 days old -> in current_customers (Within terms)
        self.assertEqual(len(audit["current_customers"]), 1)
        self.assertEqual(audit["current_customers"][0]["outstanding_id"], 2)
        self.assertEqual(audit["current_customers"][0]["status"], "current")
        self.assertFalse(audit["current_customers"][0]["has_invoice_over_30_days"])


if __name__ == "__main__":
    unittest.main()

