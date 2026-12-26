import hmac
import logging
from contextlib import asynccontextmanager
from fastapi import FastAPI, Depends, HTTPException, Security, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from app.config import settings
from app.services.setup_service import apply_saved_setup
from app.services.scheduler_service import sync_scheduler
from app.routers import (
    health_router,
    customers_router,
    soa_router,
    email_tracker_router,
    companies_router,
    pricelists_router,
    unmapped_payments_router,
    summary_router,
    setup_router,
)

# Configure logging
logging.basicConfig(
    level=logging.INFO if not settings.DEBUG else logging.DEBUG,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("app.main")

# Security handler for optional API_KEY authentication
security = HTTPBearer(auto_error=False)


async def verify_api_key(credentials: HTTPAuthorizationCredentials = Security(security)):
    """Enforce API Key if configured in settings.API_KEY."""
    if settings.API_KEY:
        if not credentials or not hmac.compare_digest(credentials.credentials, settings.API_KEY):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid or missing API key in Authorization Bearer header.",
            )
    return True


@asynccontextmanager
async def lifespan(app: FastAPI):
    apply_saved_setup()
    logger.info(f"Starting {settings.APP_NAME} v{settings.APP_VERSION}...")
    logger.info(f"Odoo URL: {settings.ODOO_URL} | DB: {settings.ODOO_DB}")
    logger.info(f"Email Mode: {settings.EMAIL_MODE.upper()}")
    sync_scheduler.start()
    yield
    sync_scheduler.stop()
    logger.info("Shutting down application...")


app = FastAPI(
    title=settings.APP_NAME,
    description="""
## Odoo Statement of Account (SOA) & Email Delivery Verification API

Connects directly to your Odoo ERP via XML-RPC to audit, track, and verify customer Outstanding Statement emails.

### Key Capabilities:
- **Delivery Verification**: Check if all emails were sent out or if any failed (`/api/v1/emails/check-all-sent`).
- **Outstanding SOA Audit**: Dedicated verification for "Outstanding Statement of Account" emails (`/api/v1/emails/check-outstanding-statement-emails`).
- **Failed & Pending Logs**: Inspect exact failure reasons (SMTP rejections, bounces, timeouts) for failed emails (`/api/v1/emails/failed`).
- **One-Click Retry**: Re-queue and re-dispatch failed emails directly without manual Odoo clicking (`/api/v1/emails/retry-failed`).
- **Queue Flusher**: Force Odoo to flush and send all pending outgoing emails immediately (`/api/v1/emails/flush-queue`).
- **Customer SOA Management**: Query balances, open invoices, aging buckets, generate PDFs, and send statements.
    """,
    version=settings.APP_VERSION,
    lifespan=lifespan,
    dependencies=[Depends(verify_api_key)],
)

# CORS Middleware
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Register API Routers
app.include_router(health_router, prefix=settings.API_V1_PREFIX)
app.include_router(customers_router, prefix=settings.API_V1_PREFIX)
app.include_router(soa_router, prefix=settings.API_V1_PREFIX)
app.include_router(email_tracker_router, prefix=settings.API_V1_PREFIX)
app.include_router(companies_router, prefix=settings.API_V1_PREFIX)
app.include_router(pricelists_router, prefix=settings.API_V1_PREFIX)
app.include_router(unmapped_payments_router, prefix=settings.API_V1_PREFIX)
app.include_router(summary_router, prefix=settings.API_V1_PREFIX)
app.include_router(setup_router, prefix=settings.API_V1_PREFIX)


from fastapi.responses import HTMLResponse
import os

templates_dir = os.path.join(os.path.dirname(__file__), "templates")
dashboard_html_path = os.path.join(templates_dir, "dashboard.html")


@app.get("/", response_class=HTMLResponse, tags=["Dashboard UI"])
def dashboard():
    """Interactive Web Dashboard for selecting accounts, templates, and sending SOAs."""
    if os.path.exists(dashboard_html_path):
        with open(dashboard_html_path, "r", encoding="utf-8") as f:
            return HTMLResponse(content=f.read())
    return HTMLResponse("<h1>Dashboard template not found</h1>")


@app.get("/dashboard", response_class=HTMLResponse, tags=["Dashboard UI"])
def dashboard_alias():
    return dashboard()


@app.get("/api", tags=["Root"])
def api_root():
    return {
        "message": f"Welcome to {settings.APP_NAME}",
        "dashboard": "/",
        "documentation": "/docs",
        "health": f"{settings.API_V1_PREFIX}/health",
        "version": settings.APP_VERSION,
    }
