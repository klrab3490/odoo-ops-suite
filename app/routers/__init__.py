from .health import router as health_router
from .customers import router as customers_router
from .soa import router as soa_router
from .email_tracker import router as email_tracker_router
from .companies import router as companies_router
from .pricelists import router as pricelists_router
from .unmapped_payments import router as unmapped_payments_router
from .summary import router as summary_router
from .setup import router as setup_router

__all__ = [
    "health_router",
    "customers_router",
    "soa_router",
    "email_tracker_router",
    "companies_router",
    "pricelists_router",
    "unmapped_payments_router",
    "summary_router",
    "setup_router",
]
