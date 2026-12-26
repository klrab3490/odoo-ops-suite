import os
import re
from typing import Optional, Literal
from pydantic_settings import BaseSettings, SettingsConfigDict


def _read_pyproject_version() -> str:
    """Read version from pyproject.toml as the single source of truth."""
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    pyproject_path = os.path.join(root, "pyproject.toml")
    if os.path.exists(pyproject_path):
        try:
            with open(pyproject_path, "r", encoding="utf-8") as f:
                m = re.search(r'^version\s*=\s*"([^"]+)"', f.read(), re.MULTILINE)
                if m:
                    return m.group(1)
        except Exception:
            pass
    return "1.0.4"


class Settings(BaseSettings):
    # App Settings
    APP_NAME: str = "Odoo Ops Suite"
    APP_VERSION: str = os.environ.get("APP_VERSION") or _read_pyproject_version()
    GITHUB_REPO: str = os.environ.get("GITHUB_REPO", "klrab3490/odoo-ops-suite")
    DISABLE_UPDATE_CHECK: bool = False
    AUTO_SYNC_ENABLED: bool = True
    AUTO_SYNC_HOUR: int = 8
    AUTO_SYNC_MINUTE: int = 0
    # Stored audit snapshots older than this are refetched from Odoo (0 disables the limit).
    AUDIT_CACHE_MAX_AGE_HOURS: int = 24
    DATA_DIR: str = os.environ.get(
        "DATA_DIR",
        os.path.join(os.path.dirname(os.path.abspath(__file__)), "data"),
    )
    APP_ENV: str = "development"
    DEBUG: bool = True
    API_V1_PREFIX: str = "/api/v1"
    API_KEY: Optional[str] = None  # Optional Bearer Token / X-API-Key for API protection
    HOST: str = "0.0.0.0"
    PORT: int = int(os.environ.get("PORT", os.environ.get("API_PORT", 8000)))

    # Odoo Connection Settings
    ODOO_URL: str = "https://your-odoo-instance.com"
    ODOO_DB: str = "your_database"
    ODOO_USERNAME: str = "admin@example.com"
    ODOO_API_KEY: str = "your_api_key_or_password"
    ODOO_SSL_VERIFY: bool = True
    ODOO_REPORT_XML_ID: Optional[str] = None  # e.g., 'account_followup.report_followup_print' if available

    # Email Transport Mode: "smtp" (direct Python SMTP) or "odoo" (Odoo mail.mail engine)
    EMAIL_MODE: Literal["smtp", "odoo"] = "smtp"

    # Direct SMTP Settings (when EMAIL_MODE="smtp")
    SMTP_HOST: str = "smtp.gmail.com"
    SMTP_PORT: int = 587
    SMTP_USER: str = ""
    SMTP_PASSWORD: str = ""
    SMTP_FROM_EMAIL: str = ""
    SMTP_FROM_NAME: str = "Accounts Receivable"
    SMTP_USE_TLS: bool = True
    SMTP_USE_SSL: bool = False

    # Company Details for SOA PDF and Email Header
    COMPANY_NAME: str = "Your Company LLC"
    COMPANY_EMAIL: str = "billing@yourcompany.com"
    COMPANY_PHONE: str = "+1 (555) 000-0000"
    COMPANY_ADDRESS: str = "123 Business Avenue, Suite 100"
    COMPANY_CURRENCY_SYMBOL: str = "$"
    COMPANY_PAYMENT_TERMS: str = "Payment due within terms specified on each invoice. Bank transfer details on invoice."
    COMPANY_BANK_DETAILS: str = "Bank: Global Bank\nIBAN: GB00XXXX1234567890\nSWIFT/BIC: GLBKUS33"

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore"
    )


settings = Settings()
