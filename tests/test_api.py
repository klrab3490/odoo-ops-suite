import os
import tempfile
import unittest
from unittest.mock import MagicMock, patch
from app.schemas.odoo import StatementData, AgingSummary, InvoiceItem
from app.services.pdf_generator import generate_soa_pdf
from app.services.email_service import email_service
from app.main import app
from fastapi.testclient import TestClient
from app.config import settings
from app.services import setup_service


class TestOdooAPI(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)
        # Keep local state (recipients, skip registry, caches, setup) out of the real DATA_DIR.
        self.tmpdir = tempfile.TemporaryDirectory()
        self.orig_data_dir = settings.DATA_DIR
        self.orig_setup_path = setup_service.SETUP_FILE_PATH
        settings.DATA_DIR = self.tmpdir.name
        setup_service.SETUP_FILE_PATH = os.path.join(self.tmpdir.name, "setup_config.json")

    def tearDown(self):
        settings.DATA_DIR = self.orig_data_dir
        setup_service.SETUP_FILE_PATH = self.orig_setup_path
        self.tmpdir.cleanup()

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
            to_emails=None,
            cc_emails=None,
            force_send=True,
            bypass_skip=False,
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
            # 3. partner email resolution
            [{"id": 101, "email": "ap@hotelajman.com"}],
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

    def test_email_tracker_service_send_with_multiple_to_and_cc(self):
        from app.odoo.email_tracker import EmailTrackerService
        mock_odoo = MagicMock()
        mock_odoo.search_read.side_effect = [
            # 1. partner.outstanding record
            [{
                "id": 11,
                "name": "Avalon Hotel L.L.C",
                "partner_id": [201, "Avalon Hotel"],
                "email": "primary@avalon.com",
                "outstanding_amount": 5000.0,
                "overdue_amount": 5000.0,
            }],
            # 2. template check
            [{"id": 28}],
        ]
        mock_odoo.execute_kw.return_value = 99887

        service = EmailTrackerService(client=mock_odoo)
        result = service.send_customized_statement_email(
            outstanding_id=11,
            reminder_level="credit_exceeded",
            to_emails=["ap1@avalon.com", "ap2@avalon.com"],
            cc_emails=["cfo@avalon.com", "manager@avalon.com"],
        )

        self.assertEqual(result["status"], "sent")
        self.assertEqual(result["mail_id"], 99887)
        self.assertEqual(result["to_emails"], ["ap1@avalon.com", "ap2@avalon.com"])
        self.assertEqual(result["cc_emails"], ["cfo@avalon.com", "manager@avalon.com"])
        self.assertEqual(result["recipient_email"], "ap1@avalon.com, ap2@avalon.com")

        mock_odoo.execute_kw.assert_called_once()
        args, kwargs = mock_odoo.execute_kw.call_args
        email_vals = args[3]["email_values"]
        self.assertEqual(email_vals["email_to"], "ap1@avalon.com, ap2@avalon.com")
        self.assertEqual(email_vals["email_cc"], "cfo@avalon.com, manager@avalon.com")
        self.assertEqual(email_vals["recipient_ids"], [(5, 0, 0)])

    def test_email_tracker_service_auto_split_semicolon_emails(self):
        from app.odoo.email_tracker import EmailTrackerService
        mock_odoo = MagicMock()
        mock_odoo.search_read.side_effect = [
            # 1. partner.outstanding record with multiple semicolon-separated emails
            [{
                "id": 15,
                "name": "Bab Al Shams Desert Hotel",
                "partner_id": [301, "Bab Al Shams"],
                "email": "ap@babalshams.com; manager@babalshams.com; cfo@babalshams.com",
                "outstanding_amount": 12000.0,
                "overdue_amount": 12000.0,
            }],
            # 2. template check
            [{"id": 28}],
        ]
        mock_odoo.execute_kw.return_value = 88776

        service = EmailTrackerService(client=mock_odoo)
        result = service.send_customized_statement_email(
            outstanding_id=15,
            reminder_level="credit_exceeded",
        )

        self.assertEqual(result["status"], "sent")
        self.assertEqual(result["to_emails"], ["ap@babalshams.com"])
        self.assertEqual(result["cc_emails"], ["manager@babalshams.com", "cfo@babalshams.com"])

        mock_odoo.execute_kw.assert_called_once()
        args, kwargs = mock_odoo.execute_kw.call_args
        email_vals = args[3]["email_values"]
        self.assertEqual(email_vals["email_to"], "ap@babalshams.com")
        self.assertEqual(email_vals["email_cc"], "manager@babalshams.com, cfo@babalshams.com")
        self.assertEqual(email_vals["recipient_ids"], [(5, 0, 0)])

    def test_update_customer_emails(self):
        from app.odoo.email_tracker import EmailTrackerService
        mock_odoo = MagicMock()
        mock_odoo.search_read.return_value = [{
            "id": 11,
            "name": "Avalon Hotel L.L.C",
            "partner_id": [209, "Avalon Hotel L.L.C"],
            "email": "old@avalon.com",
        }]

        service = EmailTrackerService(client=mock_odoo)
        res = service.update_customer_emails(
            outstanding_id=11,
            to_emails=["ap1@avalon.com", "ap2@avalon.com"],
            cc_emails=["cfo@avalon.com"],
        )

        self.assertTrue(res["success"])
        self.assertEqual(res["to_emails"], ["ap1@avalon.com", "ap2@avalon.com"])
        self.assertEqual(res["cc_emails"], ["cfo@avalon.com"])
        self.assertEqual(res["email"], "ap1@avalon.com;ap2@avalon.com;cfo@avalon.com")

        # Verify partner.outstanding write, res.partner write, and chatter notes were called
        self.assertEqual(mock_odoo.execute_kw.call_count, 4)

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
            # 3. partner email resolution
            [{"id": 101, "email": "ap@hotelajman.com"}],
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
            # 3. partner email resolution
            [{"id": 101, "email": "ap@hotelajman.com"}],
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

    def test_odoo_client_reconfigure_resets_proxies_in_all_threads(self):
        import threading
        from app.odoo.client import OdooClient
        client = OdooClient(url="http://old.odoo.local", db="a", username="u", api_key="k")
        seen = {}
        ready, go, done = threading.Event(), threading.Event(), threading.Event()

        def worker():
            seen["before"] = client._object_proxy
            ready.set()
            go.wait(5)
            seen["after"] = client._object_proxy
            done.set()

        t = threading.Thread(target=worker)
        t.start()
        ready.wait(5)
        client.reconfigure(url="http://new.odoo.local", db="b")
        go.set()
        done.wait(5)
        t.join(5)
        self.assertIsNot(seen["before"], seen["after"])
        self.assertIn("new.odoo.local", seen["after"]._ServerProxy__host)

    def test_odoo_client_does_not_retry_writes_on_transport_error(self):
        import http.client
        from app.odoo.client import OdooClient, OdooClientError
        client = OdooClient(url="http://mock.odoo.local", db="testdb", username="admin", api_key="test")
        client._uid = 1
        first_mock = MagicMock()
        first_mock.execute_kw.side_effect = http.client.RemoteDisconnected("gone")
        second_mock = MagicMock()
        with patch.object(client, "_create_proxy", side_effect=[first_mock, second_mock]):
            with self.assertRaises(OdooClientError):
                client.execute_kw("mail.template", "send_mail", [28, 5])
        second_mock.execute_kw.assert_not_called()

    def test_recipient_and_skip_storage_are_scoped_per_instance(self):
        from app.services.recipient_db import recipient_db
        from app.services.skip_service import skip_service
        orig_url, orig_db = settings.ODOO_URL, settings.ODOO_DB
        try:
            settings.ODOO_URL, settings.ODOO_DB = "https://a.odoo.com", "a_db"
            recipient_db.save_recipients(42, 1, "Customer X", ["x@a.com"], [])
            skip_service.save_skipped_accounts([{"outstanding_id": 42, "name": "Customer X"}])
            self.assertIsNotNone(recipient_db.get_recipients(42))
            self.assertTrue(skip_service.is_account_skipped(outstanding_id=42))

            settings.ODOO_URL, settings.ODOO_DB = "https://b.odoo.com", "b_db"
            self.assertIsNone(recipient_db.get_recipients(42))
            self.assertFalse(skip_service.is_account_skipped(outstanding_id=42))
        finally:
            settings.ODOO_URL, settings.ODOO_DB = orig_url, orig_db

    def test_send_rejects_template_bound_to_other_model(self):
        from app.odoo.email_tracker import EmailTrackerService
        mock_odoo = MagicMock()
        mock_odoo.search_read.side_effect = [
            [{"id": 5, "name": "Cust", "partner_id": [101, "Cust"], "email": "a@b.com",
              "outstanding_amount": 10.0, "overdue_amount": 10.0}],
            [], [],  # credit_exceeded template: not found by name, ID 28 is not a partner.outstanding template
            [], [],  # standard template: not found either
        ]
        service = EmailTrackerService(client=mock_odoo)
        with self.assertRaises(ValueError):
            service.send_customized_statement_email(outstanding_id=5, reminder_level="credit_exceeded")
        mock_odoo.execute_kw.assert_not_called()

    def test_reconcile_rejects_other_customers_invoice(self):
        with patch("app.routers.unmapped_payments.odoo_client") as mock_client:
            def fake(model, domain=None, fields=None, **kwargs):
                ids = dict((t[0], t[2]) for t in domain if isinstance(t, tuple))["id"]
                if ids == 501:
                    return [{"id": 501, "reconciled": False, "partner_id": [10, "X"], "move_id": [1, "P"]}]
                return [{"id": 601, "reconciled": False, "partner_id": [20, "Y"], "move_id": [2, "I"]}]
            mock_client.search_read.side_effect = fake
            resp = self.client.post("/api/v1/payments/reconcile", json={
                "payment_move_line_id": 501, "invoice_move_line_ids": [601],
            })
            self.assertEqual(resp.status_code, 400)
            mock_client.execute_kw.assert_not_called()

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


    def test_companies_endpoints(self):
        from unittest.mock import patch
        with patch("app.routers.companies.odoo_client") as mock_client:
            mock_client.search_read.return_value = [{
                "id": 1,
                "name": "Obaid Gases LLC",
                "email": False,
                "phone": "+971500000000",
                "mobile": False,
                "website": "https://www.obaidgases.com",
                "vat": "100284395900003",
                "company_registry": False,
                "street": "Al- Rawda 2",
                "street2": False,
                "city": "Ajman",
                "zip": "13480",
                "state_id": [547, "Ajman (AE)"],
                "country_id": [2, "United Arab Emirates"],
                "currency_id": [128, "AED"],
            }]
            mock_client.write.return_value = True

            # 1. GET /api/v1/companies
            resp = self.client.get("/api/v1/companies")
            self.assertEqual(resp.status_code, 200)
            data = resp.json()
            self.assertEqual(len(data), 1)
            self.assertEqual(data[0]["name"], "Obaid Gases LLC")
            self.assertIsNone(data[0]["email"])

            # 2. GET /api/v1/companies/1
            resp_one = self.client.get("/api/v1/companies/1")
            self.assertEqual(resp_one.status_code, 200)
            self.assertEqual(resp_one.json()["vat"], "100284395900003")

            # 3. PUT /api/v1/companies/1
            resp_update = self.client.put("/api/v1/companies/1", json={
                "phone": "+971511111111",
                "email": "finance@obaidgases.com",
            })
            self.assertEqual(resp_update.status_code, 200)
            mock_client.write.assert_called_once()

    def test_pricelists_endpoints(self):
        from unittest.mock import patch
        with patch("app.routers.pricelists.odoo_client") as mock_client:
            def fake_search_read(model, domain=None, fields=None, **kwargs):
                if model == "product.pricelist":
                    return [{
                        "id": 1,
                        "name": "Default Pricelist",
                        "active": True,
                        "currency_id": [128, "AED"],
                        "company_id": [1, "Obaid Gases LLC"],
                        "item_ids": [10, 11],
                    }]
                elif model == "res.partner":
                    return [{
                        "id": 50,
                        "name": "Sample Customer LLC",
                        "is_company": True,
                        "email": "customer@example.com",
                        "phone": "+971501234567",
                        "mobile": False,
                        "street": "123 Industrial Area",
                        "street2": False,
                        "city": "Sharjah",
                        "zip": "00000",
                        "state_id": False,
                        "country_id": [2, "United Arab Emirates"],
                        "specific_property_product_pricelist": [1, "Default Pricelist"],
                    }]
                elif model == "product.pricelist.item":
                    return [{
                        "id": 10,
                        "pricelist_id": [1, "Default Pricelist"],
                        "applied_on": "1_product",
                        "product_tmpl_id": [145, "[DICE] Dry Ice"],
                        "product_id": False,
                        "categ_id": False,
                        "min_quantity": 1.0,
                        "compute_price": "fixed",
                        "fixed_price": 25.0,
                        "percent_price": 0.0,
                        "price_discount": 0.0,
                        "date_start": False,
                        "date_end": False,
                        "display_name": "[DICE] Dry Ice",
                    }]
                return []

            mock_client.search_read.side_effect = fake_search_read
            mock_client.write.return_value = True
            mock_client.unlink.return_value = True

            # 1. GET /api/v1/pricelists
            resp = self.client.get("/api/v1/pricelists")
            self.assertEqual(resp.status_code, 200)
            pls = resp.json()
            self.assertEqual(len(pls), 1)
            self.assertEqual(pls[0]["items_count"], 2)
            self.assertEqual(pls[0]["partner_name"], "Sample Customer LLC")
            self.assertEqual(pls[0]["partner_email"], "customer@example.com")

            # 2. GET /api/v1/pricelists/1
            resp_detail = self.client.get("/api/v1/pricelists/1")
            self.assertEqual(resp_detail.status_code, 200)
            detail = resp_detail.json()
            self.assertEqual(detail["name"], "Default Pricelist")
            self.assertEqual(len(detail["items"]), 1)
            self.assertEqual(detail["items"][0]["product_code"], "DICE")
            self.assertEqual(detail["items"][0]["product_name"], "Dry Ice")
            self.assertEqual(detail["items"][0]["fixed_price"], 25.0)
            self.assertIsNotNone(detail["partner"])
            self.assertEqual(detail["partner"]["email"], "customer@example.com")
            self.assertEqual(detail["partner"]["city"], "Sharjah")

            # 3. PUT /api/v1/pricelists/1/partner
            resp_partner = self.client.put(
                "/api/v1/pricelists/1/partner",
                json={
                    "partner_id": 50,
                    "email": "updated@example.com",
                    "city": "Dubai",
                    "street": "Al Quoz",
                },
            )
            self.assertEqual(resp_partner.status_code, 200)
            mock_client.write.assert_called()

            # 4. POST /api/v1/pricelists (Create)
            mock_client.create.return_value = 99
            resp_create = self.client.post(
                "/api/v1/pricelists",
                json={"name": "New Test Pricelist", "currency_id": 128, "partner_id": 50},
            )
            self.assertEqual(resp_create.status_code, 200)
            mock_client.create.assert_called()

            # 5. GET /api/v1/pricelists/currencies/options
            resp_curr = self.client.get("/api/v1/pricelists/currencies/options")
            self.assertEqual(resp_curr.status_code, 200)

            # 6. DELETE /api/v1/pricelists/1 (Delete)
            resp_del = self.client.delete("/api/v1/pricelists/1")
            self.assertEqual(resp_del.status_code, 200)
            self.assertTrue(resp_del.json()["success"])
            mock_client.unlink.assert_called()

    def test_pricelist_price_comparison(self):
        with patch("app.routers.pricelists.odoo_client") as mock_client:
            def mock_search_read(model, domain=None, fields=None, **kwargs):
                if model == "product.pricelist":
                    return [{"id": 1, "name": "Test Pricelist (AED)", "currency_id": [128, "AED"]}]
                elif model == "product.pricelist.item":
                    return [
                        {
                            "id": 10,
                            "applied_on": "1_product",
                            "product_tmpl_id": [100, "[CGR] CO2 Refill"],
                            "product_id": False,
                            "categ_id": False,
                            "min_quantity": 0.0,
                            "compute_price": "fixed",
                            "fixed_price": 65.0,
                            "percent_price": 0.0,
                            "date_start": False,
                            "date_end": False,
                        }
                    ]
                elif model == "res.partner":
                    return [
                        {
                            "id": 50,
                            "name": "Test Hotel LLC",
                            "specific_property_product_pricelist": [1, "Test Pricelist (AED)"],
                            "property_product_pricelist": [1, "Test Pricelist (AED)"],
                        }
                    ]
                elif model == "account.move":
                    return [
                        {
                            "id": 1001,
                            "name": "INV/2026/001",
                            "invoice_date": "2026-10-01",
                            "state": "posted",
                            "partner_id": [50, "Test Hotel LLC"],
                            "invoice_line_ids": [501, 502],
                        }
                    ]
                elif model == "account.move.line":
                    return [
                        {
                            "id": 501,
                            "move_id": [1001, "INV/2026/001"],
                            "product_id": [201, "[CGR] CO2 Refill"],
                            "quantity": 2.0,
                            "price_unit": 65.0,
                            "discount": 0.0,
                            "price_subtotal": 130.0,
                            "name": "CO2 Refill",
                        },
                        {
                            "id": 502,
                            "move_id": [1001, "INV/2026/001"],
                            "product_id": [202, "[OTHER] Other Product"],
                            "quantity": 1.0,
                            "price_unit": 100.0,
                            "discount": 0.0,
                            "price_subtotal": 100.0,
                            "name": "Other Product",
                        },
                    ]
                elif model == "product.product":
                    return [
                        {
                            "id": 201,
                            "name": "CO2 Refill",
                            "default_code": "CGR",
                            "product_tmpl_id": [100, "CO2 Refill"],
                            "categ_id": [1, "All"],
                            "list_price": 65.0,
                        },
                        {
                            "id": 202,
                            "name": "Other Product",
                            "default_code": "OTHER",
                            "product_tmpl_id": [101, "Other"],
                            "categ_id": [1, "All"],
                            "list_price": 100.0,
                        },
                    ]
                return []

            mock_client.search_read.side_effect = mock_search_read

            # Test GET /api/v1/pricelists/1/compare-invoices
            resp = self.client.get("/api/v1/pricelists/1/compare-invoices")
            self.assertEqual(resp.status_code, 200)
            data = resp.json()
            self.assertEqual(data["pricelist_id"], 1)
            self.assertEqual(data["pricelist_name"], "Test Pricelist (AED)")
            self.assertEqual(data["date_filter"], "this_or_last_month")
            self.assertEqual(data["summary"]["total_lines"], 2)
            self.assertEqual(data["summary"]["matched_lines"], 1)
            self.assertEqual(data["summary"]["not_in_pricelist_lines"], 1)
            self.assertEqual(data["summary"]["match_rate_percentage"], 50.0)

            # Check individual lines
            line_match = [l for l in data["lines"] if l["id"] == 501][0]
            self.assertEqual(line_match["status"], "match")
            self.assertEqual(line_match["pricelist_unit_price"], 65.0)
            self.assertEqual(line_match["invoiced_unit_price"], 65.0)
            self.assertEqual(line_match["price_diff"], 0.0)

            line_other = [l for l in data["lines"] if l["id"] == 502][0]
            self.assertEqual(line_other["status"], "not_in_pricelist")

            # Test GET /api/v1/pricelists/compare/invoice/1001
            resp_inv = self.client.get("/api/v1/pricelists/compare/invoice/1001")
            self.assertEqual(resp_inv.status_code, 200)
            inv_data = resp_inv.json()
            self.assertEqual(inv_data["summary"]["total_lines"], 2)

            # Test GET /api/v1/pricelists/compare/partner/50
            resp_part = self.client.get("/api/v1/pricelists/compare/partner/50")
            self.assertEqual(resp_part.status_code, 200)
            part_data = resp_part.json()
            self.assertEqual(part_data["summary"]["total_lines"], 2)

    def test_companies_overview_and_apply_invoice_price(self):
        from unittest.mock import patch
        with patch("app.routers.pricelists.odoo_client") as mock_client:
            def mock_search_read(model, domain=None, fields=None, **kwargs):
                if model == "res.partner":
                    return [
                        {
                            "id": 101,
                            "name": "Hotel Alpha LLC",
                            "is_company": True,
                            "email": "info@hotelalpha.com",
                            "phone": "+971501111111",
                            "mobile": False,
                            "street": "Beach Road",
                            "street2": False,
                            "city": "Dubai",
                            "zip": False,
                            "state_id": False,
                            "country_id": [2, "United Arab Emirates"],
                            "specific_property_product_pricelist": [1, "Hotel Alpha (AED)"],
                            "property_product_pricelist": False,
                        },
                        {
                            "id": 102,
                            "name": "Beta Resort LLC",
                            "is_company": True,
                            "email": False,
                            "phone": False,
                            "mobile": False,
                            "street": False,
                            "street2": False,
                            "city": "Ajman",
                            "zip": False,
                            "state_id": False,
                            "country_id": False,
                            "specific_property_product_pricelist": False,
                            "property_product_pricelist": False,
                        },
                    ]
                elif model == "product.pricelist":
                    return [
                        {
                            "id": 1,
                            "name": "Hotel Alpha (AED)",
                            "currency_id": [128, "AED"],
                            "item_ids": [10],
                        }
                    ]
                elif model == "account.move":
                    return [
                        {
                            "id": 501,
                            "partner_id": [101, "Hotel Alpha LLC"],
                            "amount_total": 450.0,
                            "invoice_date": "2026-10-05",
                        }
                    ]
                elif model == "account.move.line":
                    return [
                        {
                            "id": 901,
                            "move_id": [501, "INV/2026/001"],
                            "partner_id": [101, "Hotel Alpha LLC"],
                            "product_id": [201, "CO2 Cylinder"],
                            "price_unit": 90.0,
                            "discount": 0.0,
                        }
                    ]
                elif model == "product.pricelist.item":
                    return [
                        {
                            "id": 10,
                            "pricelist_id": [1, "Hotel Alpha (AED)"],
                            "applied_on": "0_product_variant",
                            "product_tmpl_id": False,
                            "product_id": [201, "CO2 Cylinder"],
                            "fixed_price": 75.0,  # Conflict: invoiced 90 vs template 75!
                            "compute_price": "fixed",
                        }
                    ]
                return []

            mock_client.search_read.side_effect = mock_search_read
            mock_client.write.return_value = True
            mock_client.create.return_value = 11

            # 1. GET /api/v1/pricelists/companies-overview (with refresh=True)
            resp = self.client.get("/api/v1/pricelists/companies-overview?refresh=true")
            self.assertEqual(resp.status_code, 200)
            data = resp.json()
            self.assertEqual(data["total_companies"], 2)
            self.assertEqual(data["companies_with_pricelist"], 1)
            self.assertEqual(data["companies_without_pricelist"], 1)
            self.assertEqual(data["companies_with_deliveries_this_month"], 1)
            self.assertEqual(data["companies_with_conflicts_this_month"], 1)

            # Check company with conflict
            c1 = [c for c in data["companies"] if c["partner_id"] == 101][0]
            self.assertTrue(c1["has_price_conflict_this_month"])
            self.assertTrue(c1["has_delivery_this_month"])
            self.assertEqual(c1["conflict_count"], 1)

            # Check company without pricelist
            c2 = [c for c in data["companies"] if c["partner_id"] == 102][0]
            self.assertFalse(c2["has_pricelist"])
            self.assertFalse(c2["has_delivery_this_month"])

            # 2. POST /api/v1/pricelists/apply-invoice-price
            update_resp = self.client.post("/api/v1/pricelists/apply-invoice-price", json={
                "pricelist_id": 1,
                "partner_id": 101,
                "product_id": 201,
                "rule_id": 10,
                "new_price": 90.0,
            })
            self.assertEqual(update_resp.status_code, 200)
            mock_client.write.assert_called_once()

    def test_unmapped_payments_endpoints(self):
        with patch("app.routers.unmapped_payments.odoo_client") as mock_client:
            def mock_search_read(model, domain=None, fields=None, **kwargs):
                if model == "account.move.line":
                    # Check if searching for credit (payments) or debit (invoices)
                    is_credit_search = any(term[0] == "credit" for term in (domain or []) if isinstance(term, tuple))
                    if is_credit_search:
                        return [
                            {
                                "id": 501,
                                "name": "Bank Transfer",
                                "payment_id": [10, "PBNK1/2026/00100"],
                                "move_id": [100, "PBNK1/2026/00100"],
                                "partner_id": [201, "Test Customer Hotel"],
                                "credit": 500.0,
                                "amount_residual": -200.0,
                                "date": "2026-10-15",
                                "parent_state": "posted",
                                "ref": "REF-501",
                                "journal_id": [6, "Bank Baroda"],
                                "currency_id": [128, "AED"],
                            }
                        ]
                    else:
                        # Open invoice debit lines
                        return [
                            {
                                "id": 601,
                                "move_id": [200, "16500"],
                                "partner_id": [201, "Test Customer Hotel"],
                                "name": "16500",
                                "date": "2026-10-10",
                                "debit": 200.0,
                                "amount_residual": 200.0,
                                "ref": False,
                            }
                        ]
                elif model == "res.partner":
                    return [{"id": 201, "name": "Test Customer Hotel", "email": "finance@testhotel.com", "city": "Dubai"}]
                elif model == "account.move":
                    return [
                        {
                            "id": 200,
                            "name": "16500",
                            "invoice_date": "2026-10-10",
                            "amount_total": 200.0,
                            "amount_residual": 200.0,
                            "payment_state": "not_paid",
                        }
                    ]
                return []

            mock_client.search_read.side_effect = mock_search_read
            mock_client.execute_kw.return_value = True

            # 1. GET /api/v1/payments/unmapped
            resp = self.client.get("/api/v1/payments/unmapped")
            self.assertEqual(resp.status_code, 200)
            data = resp.json()
            self.assertEqual(data["summary"]["total_unmapped_count"], 1)
            self.assertEqual(data["summary"]["total_unmapped_amount"], 200.0)
            self.assertEqual(data["summary"]["total_received_amount"], 500.0)
            self.assertEqual(data["summary"]["payments_with_open_invoices_count"], 1)

            payment = data["payments"][0]
            self.assertEqual(payment["id"], 501)
            self.assertEqual(payment["partner_name"], "Test Customer Hotel")
            self.assertEqual(payment["unmapped_amount"], 200.0)
            self.assertEqual(payment["allocated_amount"], 300.0)
            self.assertTrue(payment["has_candidate_invoices"])
            self.assertEqual(len(payment["candidate_invoices"]), 1)
            self.assertEqual(payment["candidate_invoices"][0]["name"], "16500")

            # 2. POST /api/v1/payments/reconcile
            def mock_reconcile_search(model, domain=None, fields=None, **kwargs):
                if model == "account.move.line":
                    dom_dict = dict((term[0], term[2]) for term in (domain or []) if isinstance(term, tuple))
                    if "id" in dom_dict:
                        target_id = dom_dict["id"]
                        if target_id == 501 or target_id == [501]:
                            return [{"id": 501, "credit": 500.0, "amount_residual": 0.0, "reconciled": False, "move_id": [100, "PBNK"], "partner_id": [10, "Cust"]}]
                        elif target_id == [601] or target_id == 601:
                            return [{"id": 601, "debit": 200.0, "amount_residual": 0.0, "reconciled": False, "move_id": [200, "16500"], "partner_id": [10, "Cust"]}]
                return [{"id": 501, "amount_residual": 0.0, "reconciled": True}]

            mock_client.search_read.side_effect = mock_reconcile_search
            reconcile_resp = self.client.post("/api/v1/payments/reconcile", json={
                "payment_move_line_id": 501,
                "invoice_move_line_ids": [601]
            })
            self.assertEqual(reconcile_resp.status_code, 200)
            rec_data = reconcile_resp.json()
            self.assertTrue(rec_data["success"])
            self.assertEqual(rec_data["reconciled_pairs_count"], 1)
            self.assertEqual(rec_data["remaining_unmapped_amount"], 0.0)
            mock_client.execute_kw.assert_called_with("account.move.line", "reconcile", [[501, 601]])

            # 3. DELETE /api/v1/payments/draft-entry/{move_id}
            mock_client.search_read.side_effect = None
            mock_client.search_read.return_value = [
                {"id": 8350, "name": "Draft Entry PBNK", "state": "draft"}
            ]
            mock_client.execute_kw.return_value = True

            del_resp = self.client.delete("/api/v1/payments/draft-entry/8350")
            self.assertEqual(del_resp.status_code, 200)
            del_data = del_resp.json()
            self.assertTrue(del_data["success"])
            self.assertIn("Draft entry #8350", del_data["message"])

    def test_skipped_accounts_endpoints(self):
        from app.services.skip_service import skip_service
        skip_service.save_skipped_accounts([{
            "outstanding_id": 24,
            "partner_id": 217,
            "name": "Chelsea Plaza Hotel",
            "email": "ar@chelseaplazahoteldubai.com",
            "reason": "test",
            "skipped_at": None,
        }])
        resp = self.client.get("/api/v1/emails/skipped-accounts")
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertIsInstance(data, list)
        chelsea = [a for a in data if "chelsea" in a["name"].lower()]
        self.assertTrue(len(chelsea) > 0, "Chelsea Plaza Hotel should be in skipped accounts")

    @patch("app.odoo.email_tracker.email_tracker_service.odoo")
    def test_send_blocked_when_account_skipped(self, mock_odoo):
        mock_odoo.search_read.return_value = [{
            "id": 24,
            "name": "Chelsea Plaza Hotel",
            "partner_id": [217, "Chelsea Plaza Hotel"],
            "email": "ar@chelseaplazahoteldubai.com",
            "outstanding_amount": 1349.25,
            "overdue_amount": 1349.25,
            "followup_email": False,
        }]

        # Without bypass_skip, should raise 400
        resp = self.client.post("/api/v1/emails/send-customized-statement", json={
            "outstanding_id": 24,
            "reminder_level": "credit_exceeded",
        })
        self.assertEqual(resp.status_code, 400)
        self.assertIn("configured to skip SOA", resp.json()["detail"])

        # With bypass_skip, should call mail.template
        mock_odoo.search_read.side_effect = [
            [{
                "id": 24,
                "name": "Chelsea Plaza Hotel",
                "partner_id": [217, "Chelsea Plaza Hotel"],
                "email": "ar@chelseaplazahoteldubai.com",
                "outstanding_amount": 1349.25,
                "overdue_amount": 1349.25,
                "followup_email": False,
            }],
            [{"id": 28}],  # template check
            [{"id": 217, "email": "ar@chelseaplazahoteldubai.com"}],  # partner email check
        ]
        mock_odoo.execute_kw.return_value = 9999
        resp2 = self.client.post("/api/v1/emails/send-customized-statement", json={
            "outstanding_id": 24,
            "reminder_level": "credit_exceeded",
            "bypass_skip": True,
        })
        self.assertEqual(resp2.status_code, 200)
        self.assertEqual(resp2.json()["mail_id"], 9999)

    @patch("app.routers.pricelists.odoo_client")
    def test_quotation_template_endpoints(self, mock_odoo):
        """Test getting and registering quotation price change template."""
        mock_odoo.search_read.side_effect = [
            # 1. get_price_change_quotation_template
            [{
                "id": 33,
                "name": "Sales: Price Change Notice",
                "model": "sale.order",
                "model_id": [519, "Sales Order"],
                "subject": "Notice of Price Revision",
                "report_template_ids": [313],
            }],
            # 2. register: model lookup
            [{"id": 519}],
            # 3. register: report lookup
            [{"id": 313, "name": "PDF Quote", "report_name": "sale.report_saleorder"}],
            # 4. register: existing template lookup
            [{"id": 33, "name": "Sales: Price Change Notice"}],
        ]
        mock_odoo.execute_kw.return_value = True

        # Test GET
        get_resp = self.client.get("/api/v1/pricelists/quotation-template")
        self.assertEqual(get_resp.status_code, 200)
        self.assertEqual(get_resp.json()["name"], "Sales: Price Change Notice")

        # Test POST
        post_resp = self.client.post("/api/v1/pricelists/register-quotation-template")
        self.assertEqual(post_resp.status_code, 200)
        self.assertTrue(post_resp.json()["success"])
        self.assertEqual(post_resp.json()["data"]["id"], 33)

    @patch("app.routers.pricelists.odoo_client")
    def test_quote_request_template_endpoints(self, mock_odoo):
        mock_odoo.search_read.side_effect = [
            # 1. get quote request template
            [{
                "id": 34,
                "name": "Sales: Quote Request",
                "model": "sale.order",
                "model_id": [519, "Sales Order"],
                "subject": "Obaid Gases LLC Quotation",
                "report_template_ids": [313],
            }],
            # 2. update_akshay_user_signature: search user
            [{
                "id": 7,
                "name": "Akshay Kumar",
                "email": "sales.obaidgases@gmail.com",
                "partner_id": [8, "Akshay Kumar"],
                "mobile": "+971 50 6388762",
            }],
            # 3. register: model lookup
            [{"id": 519}],
            # 4. register: report lookup
            [{"id": 313, "name": "PDF Quote", "report_name": "sale.report_saleorder"}],
            # 5. register: existing template lookup
            [{"id": 34, "name": "Sales: Quote Request"}],
            # 6. update default t10 template
            [{"id": 10, "name": "Sales: Send Quotation", "body_html": "<p>Hello</p>"}],
        ]
        mock_odoo.execute_kw.return_value = True

        # Test GET
        get_resp = self.client.get("/api/v1/pricelists/quote-request-template")
        self.assertEqual(get_resp.status_code, 200)
        self.assertEqual(get_resp.json()["name"], "Sales: Quote Request")

        # Test POST
        post_resp = self.client.post("/api/v1/pricelists/register-quote-request-template")
        self.assertEqual(post_resp.status_code, 200)
        self.assertTrue(post_resp.json()["success"])
        self.assertEqual(post_resp.json()["template"]["id"], 34)

    def test_sql_recipient_db(self):
        import tempfile
        import os
        from app.services.recipient_db import CustomerRecipientDB

        with tempfile.NamedTemporaryFile(suffix=".db", delete=False) as f:
            temp_db = f.name

        try:
            db = CustomerRecipientDB(db_path=temp_db)
            saved = db.save_recipients(
                outstanding_id=999,
                partner_id=888,
                customer_name="Test Recipient Corp",
                to_emails=["to1@corp.com", "to2@corp.com"],
                cc_emails=["cc1@corp.com"],
            )
            self.assertEqual(saved["outstanding_id"], 999)
            self.assertEqual(saved["to_emails"], ["to1@corp.com", "to2@corp.com"])
            self.assertEqual(saved["cc_emails"], ["cc1@corp.com"])

            # Verify get_recipients
            fetched = db.get_recipients(999)
            self.assertIsNotNone(fetched)
            self.assertEqual(fetched["customer_name"], "Test Recipient Corp")
            self.assertEqual(fetched["to_emails"], ["to1@corp.com", "to2@corp.com"])
            self.assertEqual(fetched["cc_emails"], ["cc1@corp.com"])

            # Verify list_all_saved_recipients
            all_saved = db.list_all_saved_recipients()
            self.assertEqual(len(all_saved), 1)
            self.assertEqual(all_saved[0]["outstanding_id"], 999)

            # Verify query_itemized_recipients
            itemized_all = db.query_itemized_recipients()
            self.assertEqual(len(itemized_all), 3)
            itemized_to = db.query_itemized_recipients(role="to")
            self.assertEqual(len(itemized_to), 2)
            itemized_cc = db.query_itemized_recipients(role="cc")
            self.assertEqual(len(itemized_cc), 1)
            self.assertEqual(itemized_cc[0]["email"], "cc1@corp.com")
        finally:
            if os.path.exists(temp_db):
                os.remove(temp_db)

    @patch("app.routers.email_tracker.email_tracker_service.update_customer_emails")
    def test_put_update_customer_emails_api(self, mock_update):
        mock_update.return_value = {
            "success": True,
            "outstanding_id": 11,
            "customer_name": "Avalon Hotel L.L.C",
            "email": "ap1@avalon.com;ap2@avalon.com;cfo@avalon.com",
            "to_emails": ["ap1@avalon.com", "ap2@avalon.com"],
            "cc_emails": ["cfo@avalon.com"],
            "sql_saved": True,
            "odoo_saved": True,
            "message": "Saved in SQL and Odoo",
        }

        resp = self.client.put(
            "/api/v1/emails/11/emails",
            json={
                "to_emails": ["ap1@avalon.com", "ap2@avalon.com"],
                "cc_emails": ["cfo@avalon.com"],
            },
        )
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertTrue(data["success"])
        self.assertEqual(data["to_emails"], ["ap1@avalon.com", "ap2@avalon.com"])
        self.assertEqual(data["cc_emails"], ["cfo@avalon.com"])

    def test_sql_recipients_endpoints(self):
        resp = self.client.get("/api/v1/emails/recipients/sql")
        self.assertEqual(resp.status_code, 200)
        self.assertIsInstance(resp.json(), list)

        resp_item = self.client.get("/api/v1/emails/recipients/sql/itemized?role=to")
        self.assertEqual(resp_item.status_code, 200)
        self.assertIsInstance(resp_item.json(), list)


if __name__ == "__main__":
    unittest.main()



