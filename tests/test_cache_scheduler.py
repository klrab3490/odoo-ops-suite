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

    def test_relative_periods_resolve_to_dates_in_key(self):
        fake_now = datetime(2026, 12, 26, 9, 30, 0)
        with patch("app.services.scheduler_service.datetime") as mock_dt:
            mock_dt.now.return_value = fake_now
            self.assertTrue(sched_mod.build_audit_cache_key(0.01, "today", 30, "debtor").endswith(":2026-12-26:30:debtor"))
            self.assertTrue(sched_mod.build_audit_cache_key(0.01, "this_month", 30, "debtor").endswith(":2026-12:30:debtor"))
            self.assertTrue(sched_mod.build_audit_cache_key(0.01, "all", 30, "debtor").endswith(":all:30:debtor"))

    @patch("app.routers.email_tracker.email_tracker_service.audit_partner_outstanding_emails")
    def test_stale_snapshot_is_refetched(self, mock_audit):
        mock_audit.return_value = {"summary": {}}
        key = sched_mod.build_audit_cache_key(0.01, "this_month", 30, "debtor")
        cache_mod.cache_service.save_snapshot(key, {"summary": {"old": True}}, source="scheduled")
        old = (datetime.now().astimezone() - timedelta(hours=48)).isoformat()
        import sqlite3
        with sqlite3.connect(cache_mod.cache_service.db_path) as conn:
            conn.execute("UPDATE cached_snapshots SET updated_at = ? WHERE cache_key = ?", (old, key))
        res = self.client.get("/api/v1/emails/audit-outstanding?period=this_month&partner_type=debtor")
        self.assertFalse(res.json()["cache_meta"]["cached"])
        self.assertEqual(mock_audit.call_count, 1)

    def test_invalidation_during_fetch_skips_save(self):
        import time
        key = sched_mod.build_audit_cache_key(0.01, "this_month", 30, "debtor")
        started = time.monotonic()
        sched_mod.invalidate_audit_cache()
        result = cache_mod.cache_service.save_snapshot(key, {"x": 1}, fetch_started_at=started)
        self.assertFalse(result["saved"])
        self.assertIsNone(cache_mod.cache_service.get_snapshot(key))

    def test_invalidate_prefix_treats_underscore_literally(self):
        cache_mod.cache_service.save_snapshot("audit:u|db_a:k", {"a": 1})
        cache_mod.cache_service.save_snapshot("audit:u|dbxa:k", {"b": 1})
        cache_mod.cache_service.invalidate_prefix("audit:u|db_a:")
        self.assertIsNone(cache_mod.cache_service.get_snapshot("audit:u|db_a:k"))
        self.assertIsNotNone(cache_mod.cache_service.get_snapshot("audit:u|dbxa:k"))

    @patch("app.services.scheduler_service.email_tracker_service.audit_partner_outstanding_emails")
    def test_instance_switch_during_fetch_is_not_stored(self, mock_audit):
        from app.config import settings
        orig_url = settings.ODOO_URL

        def switch_instance(**kwargs):
            settings.ODOO_URL = "https://other.example.com"
            return {"summary": {}}

        mock_audit.side_effect = switch_instance
        try:
            key = sched_mod.build_audit_cache_key(0.01, "this_month", 30, "debtor")
            result = sched_mod.fetch_and_store_audit(0.01, "this_month", 30, "debtor", source="manual")
        finally:
            settings.ODOO_URL = orig_url
        self.assertFalse(result["saved"])
        self.assertIsNone(cache_mod.cache_service.get_snapshot(key))


if __name__ == "__main__":
    unittest.main()
