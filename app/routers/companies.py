import logging
from typing import List, Optional, Any, Dict
from fastapi import APIRouter, HTTPException, Path
from app.odoo.client import odoo_client
from app.schemas.company import (
    CompanyResponse,
    CompanyUpdate,
    LocationItem,
    LocationMetadataResponse,
)

logger = logging.getLogger("api.companies")
router = APIRouter(prefix="/companies", tags=["Company Management"])

COMPANY_FIELDS = [
    "id",
    "name",
    "email",
    "phone",
    "mobile",
    "website",
    "vat",
    "company_registry",
    "street",
    "street2",
    "city",
    "zip",
    "state_id",
    "country_id",
    "currency_id",
]


def _clean_company_record(rec: Dict[str, Any]) -> Dict[str, Any]:
    """Convert Odoo False values to None for clean Pydantic serialization."""
    cleaned: Dict[str, Any] = {}
    for k, v in rec.items():
        if v is False:
            cleaned[k] = None
        else:
            cleaned[k] = v
    return cleaned


@router.get("", response_model=List[CompanyResponse], summary="List All Companies")
def list_companies():
    """Retrieve all companies from Odoo."""
    try:
        records = odoo_client.search_read(
            "res.company",
            domain=[],
            fields=COMPANY_FIELDS,
            order="id asc",
        )
        return [_clean_company_record(r) for r in records]
    except Exception as e:
        logger.error(f"Error fetching companies: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to fetch companies: {str(e)}")


@router.get("/logo", summary="Get Active Odoo Company Logo")
def get_company_logo() -> Dict[str, Optional[str]]:
    """Fetch the primary Odoo company name and base64 logo data URL."""
    try:
        records = odoo_client.search_read(
            "res.company",
            domain=[],
            fields=["id", "name", "logo"],
            order="id asc",
            limit=1,
        )
        if not records:
            return {"company_name": None, "logo_data_url": None}
        rec = records[0]
        raw_logo = rec.get("logo")
        company_name = rec.get("name") or None
        if not raw_logo or not isinstance(raw_logo, str):
            return {"company_name": company_name, "logo_data_url": None}

        if raw_logo.startswith("/9j/"):
            mime = "image/jpeg"
        elif raw_logo.startswith("PHN2"):
            mime = "image/svg+xml"
        elif raw_logo.startswith("UklGR"):
            mime = "image/webp"
        else:
            mime = "image/png"

        return {
            "company_name": company_name,
            "logo_data_url": f"data:{mime};base64,{raw_logo}",
        }
    except Exception as e:
        logger.debug(f"Could not fetch Odoo company logo: {e}")
        return {"company_name": None, "logo_data_url": None}


@router.get("/metadata/locations", response_model=LocationMetadataResponse, summary="Get Countries & States")
def get_locations_metadata(country_id: Optional[int] = None):
    """Retrieve countries and states for company address configuration."""
    try:
        countries = odoo_client.search_read(
            "res.country",
            domain=[],
            fields=["id", "name", "code"],
            order="name asc",
            limit=250,
        )

        state_domain = []
        if country_id:
            state_domain.append(("country_id", "=", country_id))

        states = odoo_client.search_read(
            "res.country.state",
            domain=state_domain,
            fields=["id", "name", "code"],
            order="name asc",
            limit=300,
        )

        return {
            "countries": [
                LocationItem(id=c["id"], name=c["name"], code=c.get("code") or None)
                for c in countries
            ],
            "states": [
                LocationItem(id=s["id"], name=s["name"], code=s.get("code") or None)
                for s in states
            ],
        }
    except Exception as e:
        logger.error(f"Error fetching location metadata: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to fetch location metadata: {str(e)}")


@router.get("/{company_id}", response_model=CompanyResponse, summary="Get Company by ID")
def get_company(company_id: int = Path(..., description="Odoo res.company ID")):
    """Retrieve full company details by ID."""
    try:
        records = odoo_client.search_read(
            "res.company",
            domain=[("id", "=", company_id)],
            fields=COMPANY_FIELDS,
            limit=1,
        )
        if not records:
            raise HTTPException(status_code=404, detail=f"Company with ID {company_id} not found.")
        return _clean_company_record(records[0])
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error fetching company {company_id}: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to fetch company: {str(e)}")


@router.put("/{company_id}", response_model=CompanyResponse, summary="Update Company Profile")
def update_company(
    company_id: int = Path(..., description="Odoo res.company ID"),
    payload: CompanyUpdate = ...,
):
    """
    Update company details in Odoo.
    Allows editing name, email, phone, mobile, website, vat, registry, and address.
    """
    try:
        # Check company existence
        existing = odoo_client.search_read(
            "res.company",
            domain=[("id", "=", company_id)],
            fields=["id"],
            limit=1,
        )
        if not existing:
            raise HTTPException(status_code=404, detail=f"Company with ID {company_id} not found.")

        # Construct write payload, ignoring unset None values unless explicitly intended
        vals: Dict[str, Any] = {}
        payload_dict = payload.model_dump(exclude_unset=True)

        # Odoo requires a company name: clearing it would fail the whole write.
        if "name" in payload_dict and not (payload_dict["name"] or "").strip():
            raise HTTPException(status_code=400, detail="Company name cannot be empty.")

        for field, val in payload_dict.items():
            if val is None:
                vals[field] = False
            else:
                vals[field] = val

        if vals:
            odoo_client.write("res.company", [company_id], vals)
            logger.info(f"Updated company {company_id} with vals: {list(vals.keys())}")

        # Fetch updated record
        updated_records = odoo_client.search_read(
            "res.company",
            domain=[("id", "=", company_id)],
            fields=COMPANY_FIELDS,
            limit=1,
        )
        return _clean_company_record(updated_records[0])
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error updating company {company_id}: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to update company: {str(e)}")
