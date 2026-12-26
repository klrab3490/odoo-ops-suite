import unittest
from unittest.mock import MagicMock

from app.odoo.email_tracker import EmailTrackerService


class TestDebitorFilter(unittest.TestCase):
    def _make_mock_client(self, fields_meta):
        client = MagicMock()
        client.url = "https://example.odoo.com"
        client.db = "test_db"
        client.execute_kw.return_value = fields_meta
        client.search_read.return_value = []
        return client

    def test_boolean_debitor_field_applied_when_debitor_only_true(self):
        client = self._make_mock_client({
            "debitor": {"type": "boolean", "string": "Debitor"},
            "outstanding_amount": {"type": "monetary", "string": "Outstanding"},
        })
        svc = EmailTrackerService(client=client)
        svc.audit_partner_outstanding_emails(min_balance=0.01, debitor_only=True)

        first_call = client.search_read.call_args_list[0]
        self.assertEqual(first_call[0][0], "partner.outstanding")
        domain = first_call[1]["domain"]
        self.assertIn(("outstanding_amount", ">=", 0.01), domain)
        self.assertIn(("debitor", "=", True), domain)

    def test_selection_debitor_field_applied_when_debitor_only_true(self):
        client = self._make_mock_client({
            "partner_type": {
                "type": "selection",
                "string": "Type",
                "selection": [("debitor", "Debitor"), ("creditor", "Creditor")],
            },
        })
        svc = EmailTrackerService(client=client)
        svc.audit_partner_outstanding_emails(min_balance=0.01, debitor_only=True)

        domain = client.search_read.call_args_list[0][1]["domain"]
        self.assertIn(("partner_type", "=", "debitor"), domain)

    def test_debitor_filter_skipped_when_debitor_only_false(self):
        client = self._make_mock_client({
            "debitor": {"type": "boolean", "string": "Debitor"},
        })
        svc = EmailTrackerService(client=client)
        svc.audit_partner_outstanding_emails(min_balance=0.01, debitor_only=False)

        domain = client.search_read.call_args_list[0][1]["domain"]
        self.assertEqual(domain, [("outstanding_amount", ">=", 0.01)])


if __name__ == "__main__":
    unittest.main()
