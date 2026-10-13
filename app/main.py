import logging
from contextlib import asynccontextmanager
from fastapi import FastAPI, Depends, HTTPException, Security, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from app.config import settings
from app.routers import (
    health_router,
    customers_router,
    soa_router,
    email_tracker_router,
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
        if not credentials or credentials.credentials != settings.API_KEY:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid or missing API key in Authorization Bearer header.",
            )
    return True


@asynccontextmanager
async def lifespan(app: FastAPI):
    logger.info(f"Starting {settings.APP_NAME}...")
    logger.info(f"Odoo URL: {settings.ODOO_URL} | DB: {settings.ODOO_DB}")
    logger.info(f"Email Mode: {settings.EMAIL_MODE.upper()}")
    yield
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
    version="1.0.0",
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


@app.get("/", tags=["Root"])
def root():
    return {
        "message": f"Welcome to {settings.APP_NAME}",
        "documentation": "/docs",
        "health": f"{settings.API_V1_PREFIX}/health",
        "check_emails": f"{settings.API_V1_PREFIX}/emails/check-all-sent",
        "check_soa_emails": f"{settings.API_V1_PREFIX}/emails/check-outstanding-statement-emails",
        "version": "1.0.0",
    }
