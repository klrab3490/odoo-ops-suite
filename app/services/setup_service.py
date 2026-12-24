import datetime
import hashlib
import hmac
import json
import logging
import os
import re
import secrets
import time
from typing import Any, Dict, List, Optional, Tuple

import httpx

from app.config import settings
from app.odoo.client import odoo_client
from app.schemas.setup import (
    SetupConfigResponse,
    SetupConfigUpdate,
    SetupUserCreate,
    SetupUserPublic,
    VersionCheckResponse,
)

logger = logging.getLogger("app.setup")

SETUP_FILE_PATH = os.path.join(
    os.path.dirname(os.path.dirname(__file__)),
    "data",
    "setup_config.json",
)

_VERSION_CACHE: Dict[str, Any] = {"timestamp": 0.0, "data": None}
_VERSION_CACHE_TTL = 900.0  # 15 minutes


def _mask_secret(val: Optional[str]) -> str:
    if not val:
        return ""
    if len(val) <= 4:
        return "••••"
    return f"{'•' * min(12, len(val) - 4)}{val[-4:]}"


def _hash_password(password: str, salt: Optional[str] = None) -> Tuple[str, str]:
    salt_hex = salt or secrets.token_hex(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), bytes.fromhex(salt_hex), 120_000)
    return salt_hex, dk.hex()


def _verify_password(password: str, salt_hex: str, expected_hash: str) -> bool:
    _, computed = _hash_password(password, salt_hex)
    return hmac.compare_digest(computed, expected_hash)


def _parse_version(version_str: str) -> Tuple[int, ...]:
    cleaned = version_str.strip().lstrip("vV")
    nums = [int(x) for x in re.findall(r"\d+", cleaned.split("-")[0])]
    return tuple(nums) if nums else (0,)


def _load_raw_config() -> Dict[str, Any]:
    if not os.path.exists(SETUP_FILE_PATH):
        return {}
    try:
        with open(SETUP_FILE_PATH, "r", encoding="utf-8") as f:
            data = json.load(f)
            return data if isinstance(data, dict) else {}
    except Exception as exc:
        logger.warning(f"Failed to read setup config {SETUP_FILE_PATH}: {exc}")
        return {}


def _save_raw_config(data: Dict[str, Any]) -> None:
    os.makedirs(os.path.dirname(SETUP_FILE_PATH), exist_ok=True)
    with open(SETUP_FILE_PATH, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2)


def apply_saved_setup() -> None:
    """Load persisted setup_config.json (if present) and apply to settings + odoo_client."""
    saved = _load_raw_config()
    if not saved:
        return

    mapping = {
        "odoo_url": "ODOO_URL",
        "odoo_db": "ODOO_DB",
        "odoo_username": "ODOO_USERNAME",
        "odoo_api_key": "ODOO_API_KEY",
        "odoo_ssl_verify": "ODOO_SSL_VERIFY",
        "email_mode": "EMAIL_MODE",
        "smtp_host": "SMTP_HOST",
        "smtp_port": "SMTP_PORT",
        "smtp_user": "SMTP_USER",
        "smtp_password": "SMTP_PASSWORD",
        "smtp_from_email": "SMTP_FROM_EMAIL",
        "smtp_from_name": "SMTP_FROM_NAME",
        "api_key": "API_KEY",
    }
    for json_key, attr in mapping.items():
        if json_key in saved and saved[json_key] is not None:
            setattr(settings, attr, saved[json_key])

    odoo_client.reconfigure(
        url=settings.ODOO_URL,
        db=settings.ODOO_DB,
        username=settings.ODOO_USERNAME,
        api_key=settings.ODOO_API_KEY,
        ssl_verify=settings.ODOO_SSL_VERIFY,
    )


def get_setup_config() -> SetupConfigResponse:
    saved = _load_raw_config()
    users_raw: List[Dict[str, Any]] = saved.get("users", [])
    users = [
        SetupUserPublic(
            username=u["username"],
            display_name=u.get("display_name") or u["username"],
            role=u.get("role", "user"),
            created_at=u.get("created_at", ""),
        )
        for u in users_raw
        if isinstance(u, dict) and u.get("username")
    ]

    is_configured = bool(
        settings.ODOO_URL
        and "your-odoo-instance.com" not in settings.ODOO_URL
        and settings.ODOO_DB
        and settings.ODOO_DB != "your_database"
        and settings.ODOO_USERNAME
        and settings.ODOO_API_KEY
        and settings.ODOO_API_KEY != "your_api_key_or_password"
    )

    return SetupConfigResponse(
        odoo_url=settings.ODOO_URL,
        odoo_db=settings.ODOO_DB,
        odoo_username=settings.ODOO_USERNAME,
        has_odoo_api_key=bool(settings.ODOO_API_KEY and settings.ODOO_API_KEY != "your_api_key_or_password"),
        odoo_api_key_masked=_mask_secret(settings.ODOO_API_KEY),
        odoo_ssl_verify=settings.ODOO_SSL_VERIFY,
        email_mode=settings.EMAIL_MODE,
        smtp_host=settings.SMTP_HOST,
        smtp_port=settings.SMTP_PORT,
        smtp_user=settings.SMTP_USER,
        has_smtp_password=bool(settings.SMTP_PASSWORD),
        smtp_from_email=settings.SMTP_FROM_EMAIL,
        smtp_from_name=settings.SMTP_FROM_NAME,
        require_login=bool(saved.get("require_login", False)),
        has_api_key=bool(settings.API_KEY),
        users=users,
        is_configured=is_configured,
    )


def update_setup_config(payload: SetupConfigUpdate) -> SetupConfigResponse:
    saved = _load_raw_config()
    updates = payload.model_dump(exclude_unset=True)

    # Do not overwrite existing secrets with empty strings unless explicitly intended for api_key
    for secret_field in ("odoo_api_key", "smtp_password"):
        if secret_field in updates and not updates[secret_field]:
            updates.pop(secret_field)

    if "odoo_url" in updates and updates["odoo_url"]:
        updates["odoo_url"] = updates["odoo_url"].strip().rstrip("/")

    if "api_key" in updates:
        if not updates["api_key"]:
            updates["api_key"] = None

    saved.update(updates)
    _save_raw_config(saved)
    apply_saved_setup()
    return get_setup_config()


def upsert_user(payload: SetupUserCreate) -> SetupUserPublic:
    saved = _load_raw_config()
    users: List[Dict[str, Any]] = saved.get("users", [])
    username_clean = payload.username.strip()
    salt, pw_hash = _hash_password(payload.password)
    now_iso = datetime.datetime.now(datetime.timezone.utc).isoformat()

    existing = next((u for u in users if u.get("username", "").lower() == username_clean.lower()), None)
    if existing:
        existing["display_name"] = (payload.display_name or username_clean).strip()
        existing["role"] = payload.role
        existing["salt"] = salt
        existing["password_hash"] = pw_hash
        created_at = existing.get("created_at", now_iso)
    else:
        created_at = now_iso
        users.append(
            {
                "username": username_clean,
                "display_name": (payload.display_name or username_clean).strip(),
                "role": payload.role,
                "salt": salt,
                "password_hash": pw_hash,
                "created_at": created_at,
            }
        )

    saved["users"] = users
    _save_raw_config(saved)
    return SetupUserPublic(
        username=username_clean,
        display_name=(payload.display_name or username_clean).strip(),
        role=payload.role,
        created_at=created_at,
    )


def delete_user(username: str) -> bool:
    saved = _load_raw_config()
    users: List[Dict[str, Any]] = saved.get("users", [])
    new_users = [u for u in users if u.get("username", "").lower() != username.strip().lower()]
    if len(new_users) == len(users):
        return False
    saved["users"] = new_users
    _save_raw_config(saved)
    return True


def verify_user_login(username: str, password: str) -> Optional[SetupUserPublic]:
    saved = _load_raw_config()
    users: List[Dict[str, Any]] = saved.get("users", [])
    for u in users:
        if u.get("username", "").lower() == username.strip().lower():
            if _verify_password(password, u.get("salt", ""), u.get("password_hash", "")):
                return SetupUserPublic(
                    username=u["username"],
                    display_name=u.get("display_name") or u["username"],
                    role=u.get("role", "user"),
                    created_at=u.get("created_at", ""),
                )
            return None
    return None


def check_latest_version(force_refresh: bool = False) -> VersionCheckResponse:
    now = time.time()
    if not force_refresh and _VERSION_CACHE["data"] is not None and (now - _VERSION_CACHE["timestamp"]) < _VERSION_CACHE_TTL:
        return _VERSION_CACHE["data"]

    repo = settings.GITHUB_REPO.strip()
    current = settings.APP_VERSION.strip()
    url = f"https://api.github.com/repos/{repo}/releases/latest"

    try:
        with httpx.Client(timeout=6.0, follow_redirects=True) as client:
            resp = client.get(
                url,
                headers={"Accept": "application/vnd.github+json", "User-Agent": "odoo-soa-app"},
            )
            if resp.status_code == 404:
                result = VersionCheckResponse(
                    current_version=current,
                    github_repo=repo,
                    update_available=False,
                    check_error="No GitHub releases published yet.",
                )
                _VERSION_CACHE.update({"timestamp": now, "data": result})
                return result

            resp.raise_for_status()
            data = resp.json()

        tag_name = str(data.get("tag_name") or "").strip()
        latest_clean = tag_name.lstrip("vV")
        update_available = _parse_version(latest_clean) > _parse_version(current)

        # Prefer a Windows .zip bundle asset if attached to the release
        assets = data.get("assets") or []
        download_url = data.get("html_url")
        for asset in assets:
            name = str(asset.get("name") or "").lower()
            if "windows" in name and name.endswith(".zip"):
                download_url = asset.get("browser_download_url") or download_url
                break
        if download_url == data.get("html_url"):
            for asset in assets:
                name = str(asset.get("name") or "").lower()
                if name.endswith(".zip"):
                    download_url = asset.get("browser_download_url") or download_url
                    break

        result = VersionCheckResponse(
            current_version=current,
            github_repo=repo,
            update_available=update_available,
            latest_version=latest_clean or tag_name,
            release_name=data.get("name") or tag_name,
            release_url=data.get("html_url"),
            download_url=download_url,
            published_at=data.get("published_at"),
            release_notes=data.get("body"),
        )
        _VERSION_CACHE.update({"timestamp": now, "data": result})
        return result
    except Exception as exc:
        logger.debug(f"Version check against GitHub failed: {exc}")
        return VersionCheckResponse(
            current_version=current,
            github_repo=repo,
            update_available=False,
            check_error=str(exc),
        )
