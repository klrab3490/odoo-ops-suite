from .odoo import (
    CustomerSummary,
    InvoiceItem,
    AgingSummary,
    StatementData,
    OdooExecuteRequest,
)
from .email import (
    SendSOARequest,
    BatchSOARequest,
    SOASendResult,
    BatchSOAResponse,
)

__all__ = [
    "CustomerSummary",
    "InvoiceItem",
    "AgingSummary",
    "StatementData",
    "OdooExecuteRequest",
    "SendSOARequest",
    "BatchSOARequest",
    "SOASendResult",
    "BatchSOAResponse",
]
