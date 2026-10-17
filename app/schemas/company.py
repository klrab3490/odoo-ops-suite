from typing import Optional, List, Any
from pydantic import BaseModel, Field


class CompanyResponse(BaseModel):
    id: int
    name: str
    email: Optional[str] = None
    phone: Optional[str] = None
    mobile: Optional[str] = None
    website: Optional[str] = None
    vat: Optional[str] = Field(None, description="Tax ID / TRN number")
    company_registry: Optional[str] = Field(None, description="Company Registry ID")
    street: Optional[str] = None
    street2: Optional[str] = None
    city: Optional[str] = None
    zip: Optional[str] = None
    state_id: Optional[List[Any]] = None
    country_id: Optional[List[Any]] = None
    currency_id: Optional[List[Any]] = None


class CompanyUpdate(BaseModel):
    name: Optional[str] = None
    email: Optional[str] = None
    phone: Optional[str] = None
    mobile: Optional[str] = None
    website: Optional[str] = None
    vat: Optional[str] = None
    company_registry: Optional[str] = None
    street: Optional[str] = None
    street2: Optional[str] = None
    city: Optional[str] = None
    zip: Optional[str] = None
    state_id: Optional[int] = None
    country_id: Optional[int] = None


class LocationItem(BaseModel):
    id: int
    name: str
    code: Optional[str] = None


class LocationMetadataResponse(BaseModel):
    countries: List[LocationItem] = []
    states: List[LocationItem] = []
