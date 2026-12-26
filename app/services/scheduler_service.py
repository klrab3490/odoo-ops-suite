import logging
import threading
import time
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Optional

from app.config import settings
from app.odoo.email_tracker import email_tracker_service
from app.services.cache_service import cache_service
from app.services.instance_scope import current_instance_scope

logger = logging.getLogger("app.services.scheduler")


def resolve_period_for_key(period: Optional[str]) -> str:
    """
    Turn relative periods into the concrete dates they mean today, so a snapshot of
    'today' or 'this_month' is never served on a later day or month.
    Mirrors how EmailTrackerService.audit_partner_outstanding_emails reads `target_date`.
    """
    clean = (period or "this_month").strip().lower()
    now = datetime.now()
    if clean == "today":
        return now.strftime("%Y-%m-%d")
    if clean in ("this_month", "month", "current_month", ""):
        return now.strftime("%Y-%m")
    if clean in ("all", "all_time", "history"):
        return "all"
    return clean


def audit_cache_prefix(url: Optional[str] = None, db: Optional[str] = None) -> str:
    """Key prefix shared by every audit snapshot of one Odoo instance/DB."""
    if url is None and db is None:
        url, db = current_instance_scope()
    return f"audit:{(url or '').rstrip('/')}|{db or ''}:"


def build_audit_cache_key(
    min_balance: float,
    period: str,
    min_invoice_age_days: int,
    partner_type: str,
) -> str:
    """Build a deterministic cache key scoped to the active Odoo instance/DB and filters."""
    return (
        f"{audit_cache_prefix()}{min_balance}:{resolve_period_for_key(period)}:"
        f"{min_invoice_age_days}:{partner_type}"
    )


def invalidate_audit_cache() -> None:
    """Drop the active instance's stored audit snapshots (call after any mutation they reflect)."""
    try:
        cache_service.invalidate_prefix(audit_cache_prefix())
    except Exception as exc:
        logger.warning(f"Could not invalidate audit cache: {exc}")


def snapshot_is_fresh(snap: Dict[str, Any]) -> bool:
    """False when a stored snapshot is older than AUDIT_CACHE_MAX_AGE_HOURS (or unreadable)."""
    max_age_hours = settings.AUDIT_CACHE_MAX_AGE_HOURS
    if not max_age_hours or max_age_hours <= 0:
        return True
    try:
        updated = datetime.fromisoformat(snap["updated_at"])
        if updated.tzinfo is None:
            updated = updated.replace(tzinfo=timezone.utc)
    except Exception:
        return False
    return datetime.now(timezone.utc) - updated <= timedelta(hours=max_age_hours)


def fetch_and_store_audit(
    min_balance: float,
    period: str,
    min_invoice_age_days: int,
    partner_type: str,
    source: str,
    debitor_only: Optional[bool] = None,
) -> Dict[str, Any]:
    """
    Fetch an audit live from Odoo and store it. The key and instance are captured before
    fetching: if the active instance changes, or the cache is invalidated, while the
    fetch runs, the result is returned but not stored under the wrong (or a stale) key.
    Returns the cache_service save result (`data`, `source`, `updated_at`, `saved`).
    """
    scope = current_instance_scope()
    cache_key = build_audit_cache_key(min_balance, period, min_invoice_age_days, partner_type)
    started = time.monotonic()
    data = email_tracker_service.audit_partner_outstanding_emails(
        min_balance=min_balance,
        target_date=period,
        min_invoice_age_days=min_invoice_age_days,
        debitor_only=debitor_only,
        partner_type=partner_type,
    )
    if current_instance_scope() != scope:
        logger.info(f"Active Odoo instance changed during audit fetch; not storing {cache_key}.")
        return {
            "data": data,
            "source": source,
            "updated_at": datetime.now(timezone.utc).isoformat(),
            "saved": False,
        }
    return cache_service.save_snapshot(cache_key, data, source=source, fetch_started_at=started)


def run_scheduled_audit_sync(source: str = "scheduled") -> bool:
    """Fetch the default Outstanding (Debtors) view from Odoo and store it in temporary storage."""
    if not settings.ODOO_URL or "your-odoo-instance.com" in settings.ODOO_URL:
        return False

    try:
        result = fetch_and_store_audit(0.01, "this_month", 30, "debtor", source=source)
        if result.get("saved"):
            logger.info(f"Completed {source} Odoo audit sync into temporary storage.")
        return bool(result.get("saved"))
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
