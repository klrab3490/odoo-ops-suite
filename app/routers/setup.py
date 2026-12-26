import logging
from fastapi import APIRouter, HTTPException, Path, Query

from app.odoo.client import OdooClient
from app.schemas.setup import (
    OdooInstanceUpsert,
    OdooTestRequest,
    OdooTestResponse,
    SetupConfigResponse,
    SetupConfigUpdate,
    SetupLoginRequest,
    SetupLoginResponse,
    SetupUserCreate,
    SetupUserPublic,
    VersionCheckResponse,
    WindowsUpdateInstallResponse,
)
from app.services import setup_service

logger = logging.getLogger("api.setup")
router = APIRouter(prefix="/setup", tags=["Setup & Version"])


@router.get("", response_model=SetupConfigResponse, summary="Get Current Setup Configuration")
def get_setup() -> SetupConfigResponse:
    """Return current Odoo, email, and user-login setup (with secrets masked)."""
    return setup_service.get_setup_config()


@router.put("", response_model=SetupConfigResponse, summary="Update Setup Configuration")
def update_setup(payload: SetupConfigUpdate) -> SetupConfigResponse:
    """Persist setup configuration and immediately reconfigure the Odoo client."""
    return setup_service.update_setup_config(payload)


@router.post("/instances", response_model=SetupConfigResponse, summary="Add or Update Odoo Instance/DB")
def upsert_odoo_instance(payload: OdooInstanceUpsert) -> SetupConfigResponse:
    """Add or update an Odoo instance/DB profile and optionally activate it."""
    return setup_service.upsert_instance(payload)


@router.post("/instances/{instance_id}/activate", response_model=SetupConfigResponse, summary="Switch Active Odoo Instance")
def activate_odoo_instance(instance_id: str = Path(..., description="Instance profile ID")):
    """Switch the active Odoo instance/database immediately."""
    cfg = setup_service.activate_instance(instance_id)
    if not cfg:
        raise HTTPException(status_code=404, detail=f"Instance '{instance_id}' not found.")
    return cfg


@router.delete("/instances/{instance_id}", response_model=SetupConfigResponse, summary="Delete Odoo Instance")
def delete_odoo_instance(instance_id: str = Path(..., description="Instance profile ID")):
    """Delete an Odoo instance profile."""
    ok, err = setup_service.delete_instance(instance_id)
    if not ok:
        raise HTTPException(status_code=400, detail=err or "Cannot delete instance.")
    return setup_service.get_setup_config()


@router.post("/test-odoo", response_model=OdooTestResponse, summary="Test Odoo Connection")
def test_odoo_connection(payload: OdooTestRequest) -> OdooTestResponse:
    """Test Odoo XML-RPC connectivity and authentication without saving."""
    # Never fall back to the active instance's key: that would send a stored credential
    # to whatever URL the caller names. Only reuse a key saved for this exact URL/DB/user.
    api_key = payload.odoo_api_key or setup_service.find_saved_api_key(
        payload.odoo_url, payload.odoo_db, payload.odoo_username
    )
    if not api_key:
        return OdooTestResponse(
            connected=False,
            error="Enter the API key or password for this Odoo instance to test the connection.",
        )
    test_client = OdooClient(
        url=payload.odoo_url.strip().rstrip("/"),
        db=payload.odoo_db.strip(),
        username=payload.odoo_username.strip(),
        api_key=api_key,
        ssl_verify=payload.odoo_ssl_verify,
    )
    try:
        version_info = test_client.get_server_version()
        uid = test_client.authenticate(force=True)
        return OdooTestResponse(
            connected=True,
            server_version=str(version_info.get("server_version") or ""),
            authenticated_uid=uid,
        )
    except Exception as exc:
        return OdooTestResponse(
            connected=False,
            error=str(exc),
        )


@router.post("/users", response_model=SetupUserPublic, summary="Create or Update User Login")
def upsert_setup_user(payload: SetupUserCreate) -> SetupUserPublic:
    """Add or update an app user login."""
    return setup_service.upsert_user(payload)


@router.delete("/users/{username}", summary="Delete User Login")
def delete_setup_user(username: str = Path(..., description="Username to remove")):
    """Remove an app user login."""
    removed = setup_service.delete_user(username)
    if not removed:
        raise HTTPException(status_code=404, detail=f"User '{username}' not found.")
    return {"success": True, "username": username}


@router.post("/login", response_model=SetupLoginResponse, summary="Verify User Login")
def verify_setup_login(payload: SetupLoginRequest) -> SetupLoginResponse:
    """Verify a user login against configured setup users."""
    user = setup_service.verify_user_login(payload.username, payload.password)
    if not user:
        raise HTTPException(status_code=401, detail="Invalid username or password.")
    return SetupLoginResponse(
        authenticated=True,
        user=user,
        message=f"Signed in as {user.display_name}",
    )


@router.get("/version", response_model=VersionCheckResponse, summary="Check App Version & GitHub Releases")
def check_version(refresh: bool = Query(False, description="Bypass 15-minute cache")):
    """Return current app version and check GitHub Releases for a newer Windows Docker release."""
    return setup_service.check_latest_version(force_refresh=refresh)


@router.post("/install-update", response_model=WindowsUpdateInstallResponse, summary="Auto-Download & Install Windows App Update")
def install_windows_update() -> WindowsUpdateInstallResponse:
    """Download the latest Windows installer and launch an automatic upgrade (Windows App only)."""
    try:
        return setup_service.install_windows_update()
    except RuntimeError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Failed to download/install update: {str(exc)}")
