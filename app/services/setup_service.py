import datetime
import hashlib
import hmac
import json
import logging
import os
import re
import secrets
import subprocess
import sys
import tempfile
import threading
import time
from typing import Any, Dict, List, Optional, Tuple

import httpx

from app.config import settings
from app.odoo.client import odoo_client
from app.schemas.setup import (
    OdooInstanceProfile,
    OdooInstanceUpsert,
    SetupConfigResponse,
    SetupConfigUpdate,
    SetupUserCreate,
    SetupUserPublic,
    VersionCheckResponse,
    WindowsUpdateInstallResponse,
)

logger = logging.getLogger("app.setup")

# Default path (can be overridden in tests or via settings.DATA_DIR)
SETUP_FILE_PATH: Optional[str] = None

_VERSION_CACHE: Dict[str, Any] = {"timestamp": 0.0, "data": None}

# Credentials from .env as loaded at startup, before any saved instance overwrites
# `settings`. Used only for the 'primary' profile when that profile has no key saved.
_ENV_ODOO_URL = (settings.ODOO_URL or "").rstrip("/")
_ENV_ODOO_DB = settings.ODOO_DB
_ENV_ODOO_API_KEY = settings.ODOO_API_KEY
_VERSION_CACHE_TTL = 900.0  # 15 minutes


def _get_setup_file_path() -> str:
    if SETUP_FILE_PATH:
        return SETUP_FILE_PATH
    return os.path.join(settings.DATA_DIR, "setup_config.json")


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


def _slugify_id(name: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", name.strip().lower()).strip("-")
    return slug or f"instance-{secrets.token_hex(3)}"


def _load_raw_config() -> Dict[str, Any]:
    path = _get_setup_file_path()
    if not os.path.exists(path):
        return {}
    try:
        with open(path, "r", encoding="utf-8") as f:
            data = json.load(f)
            return data if isinstance(data, dict) else {}
    except Exception as exc:
        logger.warning(f"Failed to read setup config {path}: {exc}")
        return {}


def _save_raw_config(data: Dict[str, Any]) -> None:
    path = _get_setup_file_path()
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2)


def _ensure_instances_list(saved: Dict[str, Any]) -> Tuple[List[Dict[str, Any]], Optional[str]]:
    """Return normalized (instances, active_instance_id), migrating legacy single-instance config if needed."""
    instances = saved.get("instances")
    active_id = saved.get("active_instance_id")

    if isinstance(instances, list) and instances:
        if not active_id or not any(i.get("id") == active_id for i in instances):
            active_id = instances[0].get("id")
        return instances, active_id

    url = saved.get("odoo_url") or settings.ODOO_URL
    db = saved.get("odoo_db") or settings.ODOO_DB
    username = saved.get("odoo_username") or settings.ODOO_USERNAME
    api_key = saved.get("odoo_api_key") or settings.ODOO_API_KEY
    ssl_verify = saved.get("odoo_ssl_verify")
    if ssl_verify is None:
        ssl_verify = settings.ODOO_SSL_VERIFY

    primary = {
        "id": "primary",
        "name": f"Primary ({db})" if db and db != "your_database" else "Primary Odoo",
        "odoo_url": url,
        "odoo_db": db,
        "odoo_username": username,
        "odoo_api_key": api_key,
        "odoo_ssl_verify": bool(ssl_verify),
    }
    return [primary], "primary"


def _instance_api_key(inst: Dict[str, Any]) -> str:
    """
    The API key that belongs to this instance profile, never another instance's.
    A profile without a key gets an empty key (authentication then fails), so the
    previously active instance's key is never sent to this instance's URL.
    """
    key = inst.get("odoo_api_key")
    if key:
        return str(key)
    if (
        inst.get("id") == "primary"
        and str(inst.get("odoo_url") or "").rstrip("/") == _ENV_ODOO_URL
        and str(inst.get("odoo_db") or "") == _ENV_ODOO_DB
    ):
        return _ENV_ODOO_API_KEY or ""
    return ""


def find_saved_api_key(odoo_url: str, odoo_db: str, odoo_username: str) -> Optional[str]:
    """
    Saved API key of the profile that matches this exact URL, DB and username, if any.
    Lets the Setup modal test a saved profile without retyping its key, without ever
    sending a stored key to a URL it was not saved for.
    """
    url = (odoo_url or "").strip().rstrip("/").lower()
    db = (odoo_db or "").strip()
    user = (odoo_username or "").strip().lower()
    instances, _ = _ensure_instances_list(_load_raw_config())
    for inst in instances:
        if (
            str(inst.get("odoo_url") or "").strip().rstrip("/").lower() == url
            and str(inst.get("odoo_db") or "").strip() == db
            and str(inst.get("odoo_username") or "").strip().lower() == user
        ):
            key = _instance_api_key(inst)
            return key or None
    return None


def _apply_instance_to_runtime(inst: Dict[str, Any]) -> None:
    settings.ODOO_URL = str(inst.get("odoo_url") or settings.ODOO_URL).rstrip("/")
    settings.ODOO_DB = str(inst.get("odoo_db") or settings.ODOO_DB)
    settings.ODOO_USERNAME = str(inst.get("odoo_username") or settings.ODOO_USERNAME)
    settings.ODOO_API_KEY = _instance_api_key(inst)
    if "odoo_ssl_verify" in inst:
        settings.ODOO_SSL_VERIFY = bool(inst["odoo_ssl_verify"])

    odoo_client.reconfigure(
        url=settings.ODOO_URL,
        db=settings.ODOO_DB,
        username=settings.ODOO_USERNAME,
        api_key=settings.ODOO_API_KEY,
        ssl_verify=settings.ODOO_SSL_VERIFY,
    )


def apply_saved_setup() -> None:
    """Load persisted setup_config.json (if present) and apply to settings + odoo_client."""
    saved = _load_raw_config()
    if not saved:
        return

    mapping = {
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

    instances, active_id = _ensure_instances_list(saved)
    active_inst = next((i for i in instances if i.get("id") == active_id), instances[0])
    _apply_instance_to_runtime(active_inst)


def get_setup_config() -> SetupConfigResponse:
    saved = _load_raw_config()
    instances_raw, active_id = _ensure_instances_list(saved)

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

    profiles: List[OdooInstanceProfile] = []
    for inst in instances_raw:
        key_val = inst.get("odoo_api_key") or ""
        profiles.append(
            OdooInstanceProfile(
                id=inst["id"],
                name=inst.get("name") or inst.get("odoo_db") or inst["id"],
                odoo_url=inst.get("odoo_url") or "",
                odoo_db=inst.get("odoo_db") or "",
                odoo_username=inst.get("odoo_username") or "",
                has_odoo_api_key=bool(key_val and key_val != "your_api_key_or_password"),
                odoo_api_key_masked=_mask_secret(key_val),
                odoo_ssl_verify=bool(inst.get("odoo_ssl_verify", True)),
                is_active=(inst["id"] == active_id),
            )
        )

    is_configured = bool(
        settings.ODOO_URL
        and "your-odoo-instance.com" not in settings.ODOO_URL
        and settings.ODOO_DB
        and settings.ODOO_DB != "your_database"
        and settings.ODOO_USERNAME
        and settings.ODOO_API_KEY
        and settings.ODOO_API_KEY != "your_api_key_or_password"
    )

    db_path = os.path.join(settings.DATA_DIR, "customer_recipients.db")

    return SetupConfigResponse(
        odoo_url=settings.ODOO_URL,
        odoo_db=settings.ODOO_DB,
        odoo_username=settings.ODOO_USERNAME,
        has_odoo_api_key=bool(settings.ODOO_API_KEY and settings.ODOO_API_KEY != "your_api_key_or_password"),
        odoo_api_key_masked=_mask_secret(settings.ODOO_API_KEY),
        odoo_ssl_verify=settings.ODOO_SSL_VERIFY,
        active_instance_id=active_id,
        instances=profiles,
        data_dir=settings.DATA_DIR,
        db_path=db_path,
        db_exists=os.path.exists(db_path),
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

    for secret_field in ("odoo_api_key", "smtp_password"):
        if secret_field in updates and not updates[secret_field]:
            updates.pop(secret_field)

    if "odoo_url" in updates and updates["odoo_url"]:
        updates["odoo_url"] = updates["odoo_url"].strip().rstrip("/")

    if "api_key" in updates and not updates["api_key"]:
        updates["api_key"] = None

    odoo_keys = {"odoo_url", "odoo_db", "odoo_username", "odoo_api_key", "odoo_ssl_verify"}
    if any(k in updates for k in odoo_keys):
        instances, active_id = _ensure_instances_list(saved)
        active_inst = next((i for i in instances if i.get("id") == active_id), instances[0])
        for k in odoo_keys:
            if k in updates:
                active_inst[k] = updates[k]
        if active_inst.get("id") == "primary" and active_inst.get("odoo_db"):
            active_inst["name"] = f"Primary ({active_inst['odoo_db']})"
        saved["instances"] = instances
        saved["active_instance_id"] = active_inst["id"]

    saved.update(updates)
    _save_raw_config(saved)
    apply_saved_setup()
    return get_setup_config()


def upsert_instance(payload: OdooInstanceUpsert) -> SetupConfigResponse:
    saved = _load_raw_config()
    instances, active_id = _ensure_instances_list(saved)

    inst_id = payload.id.strip() if payload.id else _slugify_id(payload.name)
    existing = next((i for i in instances if i.get("id") == inst_id), None)

    clean_url = payload.odoo_url.strip().rstrip("/")
    if existing:
        existing["name"] = payload.name.strip()
        existing["odoo_url"] = clean_url
        existing["odoo_db"] = payload.odoo_db.strip()
        existing["odoo_username"] = payload.odoo_username.strip()
        existing["odoo_ssl_verify"] = payload.odoo_ssl_verify
        if payload.odoo_api_key:
            existing["odoo_api_key"] = payload.odoo_api_key
    else:
        existing_ids = {i["id"] for i in instances}
        base_id = inst_id
        counter = 2
        while inst_id in existing_ids:
            inst_id = f"{base_id}-{counter}"
            counter += 1
        instances.append(
            {
                "id": inst_id,
                "name": payload.name.strip(),
                "odoo_url": clean_url,
                "odoo_db": payload.odoo_db.strip(),
                "odoo_username": payload.odoo_username.strip(),
                "odoo_api_key": payload.odoo_api_key or "",
                "odoo_ssl_verify": payload.odoo_ssl_verify,
            }
        )

    saved["instances"] = instances
    if payload.activate or not active_id:
        saved["active_instance_id"] = inst_id
    else:
        saved["active_instance_id"] = active_id

    _save_raw_config(saved)
    apply_saved_setup()
    return get_setup_config()


def activate_instance(instance_id: str) -> Optional[SetupConfigResponse]:
    saved = _load_raw_config()
    instances, _ = _ensure_instances_list(saved)
    target = next((i for i in instances if i.get("id") == instance_id), None)
    if not target:
        return None
    saved["instances"] = instances
    saved["active_instance_id"] = instance_id
    _save_raw_config(saved)
    apply_saved_setup()
    return get_setup_config()


def delete_instance(instance_id: str) -> Tuple[bool, Optional[str]]:
    saved = _load_raw_config()
    instances, active_id = _ensure_instances_list(saved)
    if len(instances) <= 1:
        return False, "At least one Odoo instance profile must remain."
    new_instances = [i for i in instances if i.get("id") != instance_id]
    if len(new_instances) == len(instances):
        return False, f"Instance '{instance_id}' not found."
    saved["instances"] = new_instances
    if active_id == instance_id:
        saved["active_instance_id"] = new_instances[0]["id"]
    _save_raw_config(saved)
    apply_saved_setup()
    return True, None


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
    repo = settings.GITHUB_REPO.strip()
    current = settings.APP_VERSION.strip()

    if settings.DISABLE_UPDATE_CHECK:
        return VersionCheckResponse(
            current_version=current,
            github_repo=repo,
            update_check_enabled=False,
            is_windows_app=(os.environ.get("IS_WINDOWS_APP") == "1"),
            update_available=False,
        )

    now = time.time()
    if not force_refresh and _VERSION_CACHE["data"] is not None and (now - _VERSION_CACHE["timestamp"]) < _VERSION_CACHE_TTL:
        return _VERSION_CACHE["data"]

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
                    is_windows_app=(os.environ.get("IS_WINDOWS_APP") == "1"),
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

        assets = data.get("assets") or []
        html_url = data.get("html_url")
        windows_installer_url: Optional[str] = None
        docker_compose_url: Optional[str] = None
        server_release_url: Optional[str] = None

        for asset in assets:
            name = str(asset.get("name") or "").lower()
            dl = asset.get("browser_download_url")
            if not dl:
                continue
            if name.endswith(".exe"):
                windows_installer_url = dl
            elif "server" in name and name.endswith(".zip"):
                server_release_url = dl
            elif ("docker" in name or "windows" in name) and name.endswith(".zip"):
                docker_compose_url = dl

        download_url = windows_installer_url or docker_compose_url or server_release_url or html_url

        result = VersionCheckResponse(
            current_version=current,
            github_repo=repo,
            is_windows_app=(os.environ.get("IS_WINDOWS_APP") == "1"),
            update_available=update_available,
            latest_version=latest_clean or tag_name,
            release_name=data.get("name") or tag_name,
            release_url=html_url,
            download_url=download_url,
            windows_installer_url=windows_installer_url,
            docker_compose_url=docker_compose_url,
            server_release_url=server_release_url,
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
            is_windows_app=(os.environ.get("IS_WINDOWS_APP") == "1"),
            update_available=False,
            check_error=str(exc),
        )


def _stop_ui_and_exit() -> None:
    ui_pid = os.environ.get("ODOO_SOA_UI_PID")
    if ui_pid and ui_pid.isdigit():
        try:
            subprocess.run(
                ["taskkill", "/PID", ui_pid, "/T", "/F"],
                timeout=10,
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
        except Exception as exc:
            logger.warning(f"Could not stop the UI server (pid {ui_pid}) before updating: {exc}")
    os._exit(0)


def install_windows_update() -> WindowsUpdateInstallResponse:
    """Download the latest Windows .exe installer and launch a silent upgrade."""
    if os.environ.get("IS_WINDOWS_APP") != "1" or sys.platform != "win32":
        raise RuntimeError("Automatic installer updates are only supported in the installed Windows App.")

    ver = check_latest_version(force_refresh=True)
    if not ver.update_available or not ver.windows_installer_url:
        return WindowsUpdateInstallResponse(
            started=False,
            version=ver.latest_version,
            message="No newer Windows installer update is available.",
        )

    installer_url = ver.windows_installer_url
    if not installer_url.startswith("https://"):
        raise RuntimeError("Invalid installer URL.")

    filename = f"OdooSOA-Setup-v{ver.latest_version or 'latest'}.exe"
    installer_path = os.path.join(tempfile.gettempdir(), filename)

    with httpx.Client(timeout=120.0, follow_redirects=True) as client:
        with client.stream("GET", installer_url, headers={"User-Agent": "odoo-ops-suite"}) as resp:
            resp.raise_for_status()
            with open(installer_path, "wb") as f:
                for chunk in resp.iter_bytes(chunk_size=65536):
                    if chunk:
                        f.write(chunk)

    # Launch silent Inno Setup upgrade after a short delay so this app can exit cleanly first
    cmd = f'timeout /t 2 /nobreak >nul && start "" "{installer_path}" /SILENT /CLOSEAPPLICATIONS /RESTARTAPPLICATIONS'
    creation_flags = getattr(subprocess, "DETACHED_PROCESS", 0) | getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0)
    subprocess.Popen(["cmd", "/c", cmd], creationflags=creation_flags)

    # Exit shortly after returning the HTTP response so Inno Setup can replace files.
    # Stop the Next.js UI server first: os._exit skips the launcher's cleanup, and a
    # leftover node.exe would keep serving the old UI after the update.
    threading.Timer(0.8, _stop_ui_and_exit).start()

    return WindowsUpdateInstallResponse(
        started=True,
        version=ver.latest_version,
        installer_path=installer_path,
        message=f"Downloaded v{ver.latest_version}. Updating and restarting Odoo Ops Suite…",
    )
