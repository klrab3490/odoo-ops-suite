import logging
import threading
from datetime import datetime, timedelta
from typing import Optional

from app.config import settings
from app.odoo.email_tracker import email_tracker_service
from app.services.cache_service import cache_service

logger = logging.getLogger("app.services.scheduler")


def build_audit_cache_key(
    min_balance: float,
    period: str,
    min_invoice_age_days: int,
    partner_type: str,
) -> str:
    """Build a deterministic cache key scoped to the active Odoo instance/DB and filters."""
    url = (settings.ODOO_URL or "").rstrip("/")
    db = settings.ODOO_DB or ""
    return f"audit:{url}|{db}:{min_balance}:{period}:{min_invoice_age_days}:{partner_type}"


def run_scheduled_audit_sync(source: str = "scheduled") -> bool:
    """Fetch the default Outstanding (Debtors) view from Odoo and store it in temporary storage."""
    if not settings.ODOO_URL or "your-odoo-instance.com" in settings.ODOO_URL:
        return False

    try:
        data = email_tracker_service.audit_partner_outstanding_emails(
            min_balance=0.01,
            target_date="this_month",
            min_invoice_age_days=30,
            partner_type="debtor",
        )
        key = build_audit_cache_key(0.01, "this_month", 30, "debtor")
        cache_service.save_snapshot(key, data, source=source)
        logger.info(f"Completed {source} Odoo audit sync into temporary storage.")
        return True
    except Exception as exc:
        logger.warning(f"Scheduled Odoo audit sync ({source}) failed: {exc}")
        return False


class DailySyncScheduler:
    """Background scheduler that fetches Odoo data at a set daily time (default 08:00 AM)."""

    def __init__(self) -> None:
        self._stop_event = threading.Event()
        self._thread: Optional[threading.Thread] = None

    def start(self) -> None:
        if not settings.AUTO_SYNC_ENABLED:
            logger.info("Daily auto-sync scheduler is disabled.")
            return
        if self._thread and self._thread.is_alive():
            return
        self._stop_event.clear()
        self._thread = threading.Thread(target=self._run_loop, name="daily-odoo-sync", daemon=True)
        self._thread.start()
        logger.info(
            f"Daily auto-sync scheduler started (scheduled at {settings.AUTO_SYNC_HOUR:02d}:{settings.AUTO_SYNC_MINUTE:02d} local time)."
        )

    def stop(self) -> None:
        self._stop_event.set()
        if self._thread and self._thread.is_alive():
            self._thread.join(timeout=2.0)

    def _maybe_startup_catchup(self) -> None:
        """If today's scheduled run was missed (e.g. desktop app was closed at 8 AM), sync once on startup."""
        now = datetime.now()
        today_schedule = now.replace(
            hour=settings.AUTO_SYNC_HOUR,
            minute=settings.AUTO_SYNC_MINUTE,
            second=0,
            microsecond=0,
        )
        if now < today_schedule:
            return

        key = build_audit_cache_key(0.01, "this_month", 30, "debtor")
        snap = cache_service.get_snapshot(key)
        if snap and snap.get("updated_at"):
            try:
                updated_dt = datetime.fromisoformat(snap["updated_at"]).astimezone().replace(tzinfo=None)
                if updated_dt >= today_schedule:
                    return
            except Exception:
                pass

        run_scheduled_audit_sync(source="startup_catchup")

    def _seconds_until_next_run(self) -> float:
        now = datetime.now()
        target = now.replace(
            hour=settings.AUTO_SYNC_HOUR,
            minute=settings.AUTO_SYNC_MINUTE,
            second=0,
            microsecond=0,
        )
        if now >= target:
            target += timedelta(days=1)
        return max(1.0, (target - now).total_seconds())

    def _run_loop(self) -> None:
        # Short delay so server binds cleanly before initial catch-up check
        if self._stop_event.wait(3.0):
            return
        self._maybe_startup_catchup()

        while not self._stop_event.is_set():
            wait_secs = self._seconds_until_next_run()
            if self._stop_event.wait(wait_secs):
                break
            run_scheduled_audit_sync(source="scheduled")


sync_scheduler = DailySyncScheduler()
