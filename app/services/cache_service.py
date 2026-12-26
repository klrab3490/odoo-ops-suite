import json
import logging
import os
import sqlite3
import threading
import time
from datetime import datetime, timezone
from typing import Any, Dict, Optional

from app.config import settings

logger = logging.getLogger("app.services.cache_service")


class SnapshotCacheService:
    """
    Persistent SQLite temporary storage for fetched Odoo snapshots.
    Allows the UI to read immediately from local storage while scheduled
    (e.g. 8:00 AM daily) or user-triggered refreshes update the stored data.
    """

    def __init__(self, db_path: Optional[str] = None):
        self._explicit_db_path = db_path
        self._lock = threading.Lock()
        # prefix -> time.monotonic() of the last invalidation, so a fetch that started
        # before a mutation cannot store its (now stale) result afterwards.
        self._invalidated_at: Dict[str, float] = {}
        self._ensure_storage()

    @property
    def db_path(self) -> str:
        if self._explicit_db_path:
            return self._explicit_db_path
        return os.path.join(settings.DATA_DIR, "ui_cache.db")

    def _ensure_storage(self) -> None:
        os.makedirs(os.path.dirname(self.db_path), exist_ok=True)
        with sqlite3.connect(self.db_path) as conn:
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS cached_snapshots (
                    cache_key TEXT PRIMARY KEY,
                    payload_json TEXT NOT NULL,
                    source TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );
                """
            )
            conn.commit()

    def get_snapshot(self, cache_key: str) -> Optional[Dict[str, Any]]:
        """Retrieve a stored snapshot by key, or None if not cached."""
        self._ensure_storage()
        with self._lock, sqlite3.connect(self.db_path) as conn:
            row = conn.execute(
                "SELECT payload_json, source, updated_at FROM cached_snapshots WHERE cache_key = ?",
                (cache_key,),
            ).fetchone()
        if not row:
            return None
        try:
            payload = json.loads(row[0])
        except json.JSONDecodeError:
            return None
        return {
            "data": payload,
            "source": row[1],
            "updated_at": row[2],
        }

    def save_snapshot(
        self,
        cache_key: str,
        data: Dict[str, Any],
        source: str = "manual",
        fetch_started_at: Optional[float] = None,
    ) -> Dict[str, Any]:
        """
        Insert or replace a snapshot in temporary storage.

        Pass `fetch_started_at` (a `time.monotonic()` value taken before fetching) to
        skip the save when the key was invalidated while the fetch was running; the
        result then has `"saved": False`.
        """
        self._ensure_storage()
        now_iso = datetime.now(timezone.utc).isoformat()
        payload_str = json.dumps(data)
        with self._lock:
            if fetch_started_at is not None and any(
                cache_key.startswith(prefix) and inv_at >= fetch_started_at
                for prefix, inv_at in self._invalidated_at.items()
            ):
                logger.info(f"Not storing snapshot {cache_key}: invalidated while it was being fetched.")
                return {"data": data, "source": source, "updated_at": now_iso, "saved": False}
        with self._lock, sqlite3.connect(self.db_path) as conn:
            conn.execute(
                """
                INSERT INTO cached_snapshots (cache_key, payload_json, source, updated_at)
                VALUES (?, ?, ?, ?)
                ON CONFLICT(cache_key) DO UPDATE SET
                    payload_json = excluded.payload_json,
                    source = excluded.source,
                    updated_at = excluded.updated_at;
                """,
                (cache_key, payload_str, source, now_iso),
            )
            conn.commit()
        return {
            "data": data,
            "source": source,
            "updated_at": now_iso,
            "saved": True,
        }

    def invalidate_prefix(self, prefix: str) -> int:
        """Delete all cached snapshots matching a key prefix (e.g. after a mutation)."""
        self._ensure_storage()
        with self._lock, sqlite3.connect(self.db_path) as conn:
            self._invalidated_at[prefix] = time.monotonic()
            # Exact prefix match: LIKE would treat '_' and '%' in DB names as wildcards.
            cur = conn.execute(
                "DELETE FROM cached_snapshots WHERE substr(cache_key, 1, ?) = ?",
                (len(prefix), prefix),
            )
            conn.commit()
            return cur.rowcount or 0


cache_service = SnapshotCacheService()
