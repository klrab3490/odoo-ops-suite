import os
import tempfile
import unittest
from datetime import datetime, timedelta
from unittest.mock import patch
from fastapi.testclient import TestClient

from app.main import app
from app.services import cache_service as cache_mod
from app.services import scheduler_service as sched_mod


class TestCacheAndScheduler(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)
        self.tmpdir = tempfile.TemporaryDirectory()
        self.orig_db = cache_mod.cache_service._explicit_db_path
        cache_mod.cache_service._explicit_db_path = os.path.join(self.tmpdir.name, "ui_cache.db")
        cache_mod.cache_service._ensure_storage()

    def tearDown(self):
        cache_mod.cache_service._explicit_db_path = self.orig_db
        self.tmpdir.cleanup()

    @patch("app.routers.email_tracker.email_tracker_service.audit_partner_outstanding_emails")
    def test_audit_uses_temporary_storage_until_refresh(self, mock_audit):
        mock_audit.return_value = {
            "all_emails_sent": True,
            "status_verdict": "All sent",
            "summary": {"total_customers": 1},
            "delivered_customers": [],
            "failed_customers": [],
            "not_sent_customers": [],
        }

        # 1. First call (cache miss) -> fetches from Odoo and stores in cache
        res1 = self.client.get("/api/v1/emails/audit-outstanding?period=this_month&partner_type=debtor")
        self.assertEqual(res1.status_code, 200)
        self.assertFalse(res1.json()["cache_meta"]["cached"])
        self.assertEqual(mock_audit.call_count, 1)

        # 2. Second call (default refresh=false) -> reads from temporary storage (no Odoo call)
        res2 = self.client.get("/api/v1/emails/audit-outstanding?period=this_month&partner_type=debtor")
        self.assertEqual(res2.status_code, 200)
        self.assertTrue(res2.json()["cache_meta"]["cached"])
        self.assertEqual(mock_audit.call_count, 1)

        # 3. Explicit refresh=true -> fetches live from Odoo and updates temporary storage
        res3 = self.client.get("/api/v1/emails/audit-outstanding?period=this_month&partner_type=debtor&refresh=true")
        self.assertEqual(res3.status_code, 200)
        self.assertFalse(res3.json()["cache_meta"]["cached"])
        self.assertEqual(mock_audit.call_count, 2)

    @patch("app.services.scheduler_service.run_scheduled_audit_sync")
    def test_startup_catchup_runs_only_when_missed_after_schedule(self, mock_sync):
        sched = sched_mod.DailySyncScheduler()
        fake_now = datetime(2026, 12, 26, 9, 30, 0)

        with patch("app.services.scheduler_service.datetime") as mock_dt:
            mock_dt.now.return_value = fake_now
            mock_dt.fromisoformat.side_effect = datetime.fromisoformat
            sched._maybe_startup_catchup()

        mock_sync.assert_called_once_with(source="startup_catchup")


if __name__ == "__main__":
    unittest.main()
