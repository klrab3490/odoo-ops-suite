import unittest
from unittest.mock import MagicMock

from app.odoo.email_tracker import EmailTrackerService


class TestPartnerTypeFilter(unittest.TestCase):
    def _make_mock_client(self, fields_meta):
        client = MagicMock()
        client.url = "https://example.odoo.com"
        client.db = "test_db"
        client.execute_kw.return_value = fields_meta
        client.search_read.return_value = []
        return client

    def test_selection_partner_type_debtor_applied_by_default(self):
        client = self._make_mock_client({
            "partner_type": {
                "type": "selection",
                "string": "Partner Type",
                "selection": [["debtor", "Debtor"], ["creditor", "Creditor"]],
            },
        })
        svc = EmailTrackerService(client=client)
        svc.audit_partner_outstanding_emails(min_balance=0.01)

        domain = client.search_read.call_args_list[0][1]["domain"]
        self.assertIn(("outstanding_amount", ">=", 0.01), domain)
        self.assertIn(("partner_type", "=", "debtor"), domain)

    def test_selection_partner_type_creditor_applied(self):
        client = self._make_mock_client({
            "partner_type": {
                "type": "selection",
                "string": "Partner Type",
                "selection": [["debtor", "Debtor"], ["creditor", "Creditor"]],
            },
        })
        svc = EmailTrackerService(client=client)
        svc.audit_partner_outstanding_emails(min_balance=0.01, partner_type="creditor")

        domain = client.search_read.call_args_list[0][1]["domain"]
        self.assertIn(("partner_type", "=", "creditor"), domain)

    def test_boolean_debitor_field_still_supported(self):
        client = self._make_mock_client({
            "debitor": {"type": "boolean", "string": "Debitor"},
        })
        svc = EmailTrackerService(client=client)
        svc.audit_partner_outstanding_emails(min_balance=0.01, partner_type="debtor")

        domain = client.search_read.call_args_list[0][1]["domain"]
        self.assertIn(("debitor", "=", True), domain)

    def test_partner_type_all_skips_filter(self):
        client = self._make_mock_client({
            "partner_type": {
                "type": "selection",
                "string": "Partner Type",
                "selection": [["debtor", "Debtor"], ["creditor", "Creditor"]],
            },
        })
        svc = EmailTrackerService(client=client)
        svc.audit_partner_outstanding_emails(min_balance=0.01, partner_type="all")

        domain = client.search_read.call_args_list[0][1]["domain"]
        self.assertEqual(domain, [("outstanding_amount", ">=", 0.01)])


if __name__ == "__main__":
    unittest.main()
