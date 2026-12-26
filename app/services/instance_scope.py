"""
Helpers for keeping local state separate per Odoo instance/database.

The active instance can change at runtime (Setup modal -> activate_instance), and two
databases often reuse the same record IDs. Anything stored locally and keyed by an Odoo
ID (recipient routing, skip registry, caches) must therefore be scoped to the instance,
read at call time from `settings`.
"""
import hashlib
import logging
import os
import shutil
from typing import Optional, Tuple

from app.config import settings

logger = logging.getLogger("app.services.instance_scope")


def _normalize(url: Optional[str], db: Optional[str]) -> Tuple[str, str]:
    return (url or "").strip().rstrip("/").lower(), (db or "").strip()


def current_instance_scope() -> Tuple[str, str]:
    """(url, db) of the active Odoo instance, read at call time."""
    return (settings.ODOO_URL or "").rstrip("/"), settings.ODOO_DB or ""


def instance_key(url: Optional[str] = None, db: Optional[str] = None) -> str:
    """Short, filesystem-safe identifier for an Odoo instance/database."""
    if url is None and db is None:
        url, db = current_instance_scope()
    n_url, n_db = _normalize(url, db)
    return hashlib.sha1(f"{n_url}|{n_db}".encode("utf-8")).hexdigest()[:16]


def scoped_data_path(filename: str) -> str:
    """Path in DATA_DIR for `filename`, suffixed with the active instance key."""
    stem, ext = os.path.splitext(filename)
    return os.path.join(settings.DATA_DIR, f"{stem}_{instance_key()}{ext}")


def _is_legacy_owner() -> bool:
    """
    Data written before instance scoping has no instance attached. It belonged to the
    original single-instance setup, i.e. the 'primary' profile (or the first profile if
    'primary' was removed, or the current settings if nothing was ever saved).
    """
    from app.services import setup_service  # local import: setup_service imports odoo_client

    saved = setup_service._load_raw_config()
    instances, _ = setup_service._ensure_instances_list(saved)
    if not instances:
        return False
    owner = next((i for i in instances if i.get("id") == "primary"), instances[0])
    return _normalize(owner.get("odoo_url"), owner.get("odoo_db")) == _normalize(*current_instance_scope())


def adopt_legacy_file(legacy_path: str, scoped_path: str) -> None:
    """
    Copy an unscoped legacy data file to the owning instance's scoped path, once.
    A marker file records the adoption so no other instance ever inherits the data.
    """
    marker = f"{legacy_path}.adopted"
    if os.path.exists(scoped_path) or not os.path.exists(legacy_path) or os.path.exists(marker):
        return
    try:
        if not _is_legacy_owner():
            return
        shutil.copy2(legacy_path, scoped_path)
        with open(marker, "w", encoding="utf-8") as f:
            f.write(instance_key())
        logger.info(f"Adopted legacy data file {legacy_path} for instance {instance_key()}.")
    except Exception as exc:
        logger.warning(f"Could not adopt legacy data file {legacy_path}: {exc}")
