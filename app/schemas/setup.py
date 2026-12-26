from typing import List, Literal, Optional
from pydantic import BaseModel, Field


class SetupUserPublic(BaseModel):
    """Public representation of a configured app user login (without password hash)."""
    username: str
    display_name: str
    role: Literal["admin", "user"] = "user"
    created_at: str


class SetupUserCreate(BaseModel):
    """Request to create or update an app user login."""
    username: str = Field(..., min_length=2, max_length=64)
    display_name: Optional[str] = Field(None, max_length=100)
    password: str = Field(..., min_length=4, max_length=128)
    role: Literal["admin", "user"] = "user"


class SetupLoginRequest(BaseModel):
    """Request to verify a user login."""
    username: str
    password: str


class SetupLoginResponse(BaseModel):
    """Response from user login verification."""
    authenticated: bool
    user: Optional[SetupUserPublic] = None
    message: str


class OdooInstanceProfile(BaseModel):
    """Saved Odoo instance / database connection profile (secret masked)."""
    id: str
    name: str
    odoo_url: str
    odoo_db: str
    odoo_username: str
    has_odoo_api_key: bool
    odoo_api_key_masked: str
    odoo_ssl_verify: bool = True
    is_active: bool = False


class OdooInstanceUpsert(BaseModel):
    """Create or update an Odoo instance / database profile."""
    id: Optional[str] = Field(None, max_length=64)
    name: str = Field(..., min_length=1, max_length=100)
    odoo_url: str
    odoo_db: str
    odoo_username: str
    odoo_api_key: Optional[str] = None
    odoo_ssl_verify: bool = True
    activate: bool = True


class SetupConfigResponse(BaseModel):
    """Current setup configuration returned to the UI (secrets masked)."""
    odoo_url: str
    odoo_db: str
    odoo_username: str
    has_odoo_api_key: bool
    odoo_api_key_masked: str
    odoo_ssl_verify: bool
    active_instance_id: Optional[str] = None
    instances: List[OdooInstanceProfile] = Field(default_factory=list)
    data_dir: str = ""
    db_path: str = ""
    db_exists: bool = False
    email_mode: Literal["smtp", "odoo"]
    smtp_host: str
    smtp_port: int
    smtp_user: str
    has_smtp_password: bool
    smtp_from_email: str
    smtp_from_name: str
    require_login: bool
    has_api_key: bool
    users: List[SetupUserPublic] = Field(default_factory=list)
    is_configured: bool = False


class SetupConfigUpdate(BaseModel):
    """Partial or full update to setup configuration."""
    odoo_url: Optional[str] = None
    odoo_db: Optional[str] = None
    odoo_username: Optional[str] = None
    odoo_api_key: Optional[str] = None
    odoo_ssl_verify: Optional[bool] = None
    email_mode: Optional[Literal["smtp", "odoo"]] = None
    smtp_host: Optional[str] = None
    smtp_port: Optional[int] = None
    smtp_user: Optional[str] = None
    smtp_password: Optional[str] = None
    smtp_from_email: Optional[str] = None
    smtp_from_name: Optional[str] = None
    require_login: Optional[bool] = None
    api_key: Optional[str] = None


class OdooTestRequest(BaseModel):
    """Credentials to test Odoo XML-RPC connection before saving."""
    odoo_url: str
    odoo_db: str
    odoo_username: str
    odoo_api_key: Optional[str] = None
    odoo_ssl_verify: bool = True


class OdooTestResponse(BaseModel):
    """Result of testing Odoo connection."""
    connected: bool
    server_version: Optional[str] = None
    authenticated_uid: Optional[int] = None
    error: Optional[str] = None


class VersionCheckResponse(BaseModel):
    """Current app version and latest GitHub release info."""
    current_version: str
    github_repo: str
    update_check_enabled: bool = True
    is_windows_app: bool = False
    update_available: bool = False
    latest_version: Optional[str] = None
    release_name: Optional[str] = None
    release_url: Optional[str] = None
    download_url: Optional[str] = None
    windows_installer_url: Optional[str] = None
    docker_compose_url: Optional[str] = None
    server_release_url: Optional[str] = None
    published_at: Optional[str] = None
    release_notes: Optional[str] = None
    check_error: Optional[str] = None


class WindowsUpdateInstallResponse(BaseModel):
    """Result of triggering an automatic Windows app update."""
    started: bool
    version: Optional[str] = None
    installer_path: Optional[str] = None
    message: str
