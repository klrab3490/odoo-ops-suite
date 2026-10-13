import logging
from typing import Dict, Any
from fastapi import APIRouter, HTTPException, Depends
from app.odoo.client import odoo_client, OdooClientError
from app.schemas.odoo import OdooExecuteRequest
from app.config import settings

logger = logging.getLogger("api.health")
router = APIRouter(prefix="", tags=["System & Odoo Health"])


@router.get("/health", summary="Health Check & Odoo Connection Test")
def health_check() -> Dict[str, Any]:
    """
    Verify server health and test connectivity to Odoo XML-RPC endpoints.
    """
    odoo_status = "disconnected"
    odoo_version = None
    authenticated_uid = None
    error_detail = None

    try:
        # Check server version & authenticate
        version_info = odoo_client.get_server_version()
        odoo_version = version_info.get("server_version")
        uid = odoo_client.authenticate()
        authenticated_uid = uid
        odoo_status = "connected"
    except Exception as e:
        error_detail = str(e)
        logger.warning(f"Odoo health check failed: {e}")

    return {
        "status": "online",
        "app_name": settings.APP_NAME,
        "environment": settings.APP_ENV,
        "email_mode": settings.EMAIL_MODE,
        "odoo": {
            "status": odoo_status,
            "url": settings.ODOO_URL,
            "database": settings.ODOO_DB,
            "username": settings.ODOO_USERNAME,
            "server_version": odoo_version,
            "authenticated_uid": authenticated_uid,
            "error": error_detail,
        },
    }


@router.post("/odoo/execute", summary="Execute Raw Odoo ORM Method")
def execute_odoo_call(req: OdooExecuteRequest) -> Any:
    """
    Directly execute any Odoo model method via XML-RPC.
    Allows extending this API to do any custom Odoo task (create records, call action buttons, etc.).
    """
    try:
        result = odoo_client.execute_kw(
            model=req.model,
            method=req.method,
            args=req.args,
            kwargs=req.kwargs,
        )
        return {"success": True, "result": result}
    except OdooClientError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Unexpected error: {str(e)}")
