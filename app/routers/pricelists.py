import re
import logging
from typing import List, Optional, Any, Dict
from fastapi import APIRouter, HTTPException, Path, Query, Body
from app.odoo.client import odoo_client
from app.schemas.pricelist import (
    PricelistSummary,
    PricelistDetailResponse,
    PricelistCreate,
    PricelistUpdate,
    PricelistItemResponse,
    PricelistItemCreate,
    PricelistItemUpdate,
    ProductOption,
    PricelistPartnerInfo,
    PricelistPartnerUpdate,
    CustomerOption,
)

logger = logging.getLogger("api.pricelists")
router = APIRouter(prefix="/pricelists", tags=["Price List Management"])

PRICELIST_FIELDS = [
    "id",
    "name",
    "active",
    "currency_id",
    "company_id",
    "item_ids",
]

PRICELIST_ITEM_FIELDS = [
    "id",
    "pricelist_id",
    "applied_on",
    "product_tmpl_id",
    "product_id",
    "categ_id",
    "min_quantity",
    "compute_price",
    "fixed_price",
    "percent_price",
    "price_discount",
    "date_start",
    "date_end",
    "display_name",
]

PARTNER_FIELDS = [
    "id",
    "name",
    "is_company",
    "parent_id",
    "email",
    "phone",
    "mobile",
    "street",
    "street2",
    "city",
    "zip",
    "state_id",
    "country_id",
]


def _extract_name_code(display_str: Optional[str]) -> tuple[Optional[str], Optional[str]]:
    """Extract product name and SKU code from Odoo's '[CODE] Name' string."""
    if not display_str:
        return None, None
    m = re.match(r"^\[(.*?)\]\s*(.*)$", display_str)
    if m:
        return m.group(2).strip(), m.group(1).strip()
    return display_str.strip(), None


def _format_item_record(rec: Dict[str, Any]) -> PricelistItemResponse:
    """Format and clean a product.pricelist.item dictionary for API response."""
    cleaned: Dict[str, Any] = {}
    for k, v in rec.items():
        cleaned[k] = None if v is False else v

    # Extract human-readable product name and code
    target_str = None
    if rec.get("product_tmpl_id") and isinstance(rec["product_tmpl_id"], (list, tuple)):
        target_str = rec["product_tmpl_id"][1]
    elif rec.get("product_id") and isinstance(rec["product_id"], (list, tuple)):
        target_str = rec["product_id"][1]
    elif rec.get("display_name"):
        target_str = rec["display_name"]

    prod_name, prod_code = _extract_name_code(target_str)
    cleaned["product_name"] = prod_name or cleaned.get("display_name") or "Unnamed Item"
    cleaned["product_code"] = prod_code

    return PricelistItemResponse(**cleaned)


def _format_partner_record(rec: Dict[str, Any]) -> PricelistPartnerInfo:
    """Format and clean a res.partner dictionary for API response."""
    cleaned: Dict[str, Any] = {}
    for k, v in rec.items():
        if k in ("is_company", "active"):
            cleaned[k] = bool(v)
        elif v is False:
            cleaned[k] = None
        else:
            cleaned[k] = v
    if "is_company" not in cleaned:
        cleaned["is_company"] = True
    return PricelistPartnerInfo(**cleaned)


@router.get("", response_model=List[PricelistSummary], summary="List All Price Lists")
def list_pricelists(
    search: Optional[str] = Query(None, description="Search term for pricelist name"),
    active_only: bool = Query(False, description="Filter for only active pricelists"),
    limit: int = Query(250, ge=1, le=1000, description="Max pricelists to return"),
):
    """Retrieve all price lists in Odoo with rule counts, customer name, email, and location."""
    try:
        domain: List[Any] = []
        if active_only:
            domain.append(("active", "=", True))
        if search:
            domain.append(("name", "ilike", search))

        records = odoo_client.search_read(
            "product.pricelist",
            domain=domain,
            fields=PRICELIST_FIELDS,
            order="name asc",
            limit=limit,
        )

        # Batch query partners linked via specific_property_product_pricelist
        partner_mappings: Dict[int, Dict[str, Any]] = {}
        try:
            linked_partners = odoo_client.search_read(
                "res.partner",
                domain=[("specific_property_product_pricelist", "!=", False)],
                fields=["id", "name", "email", "city", "specific_property_product_pricelist", "is_company"],
                order="is_company desc, id asc",
            )
            for p in linked_partners:
                pl_prop = p.get("specific_property_product_pricelist")
                if pl_prop and isinstance(pl_prop, (list, tuple)):
                    pl_id = pl_prop[0]
                    # Keep first (prioritized by company)
                    if pl_id not in partner_mappings:
                        partner_mappings[pl_id] = p
        except Exception as pe:
            logger.warning(f"Could not batch fetch partner pricelist mappings: {pe}")

        results: List[PricelistSummary] = []
        for r in records:
            pl_id = r["id"]
            item_ids = r.get("item_ids") or []
            partner = partner_mappings.get(pl_id)

            results.append(
                PricelistSummary(
                    id=pl_id,
                    name=r["name"],
                    active=bool(r.get("active", True)),
                    currency_id=None if r.get("currency_id") is False else r.get("currency_id"),
                    company_id=None if r.get("company_id") is False else r.get("company_id"),
                    items_count=len(item_ids),
                    partner_name=partner.get("name") if partner else None,
                    partner_email=partner.get("email") if partner and partner.get("email") else None,
                    partner_city=partner.get("city") if partner and partner.get("city") else None,
                )
            )
        return results
    except Exception as e:
        logger.error(f"Error fetching pricelists: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to fetch pricelists: {str(e)}")


@router.get("/products/options", response_model=List[ProductOption], summary="Get Products for Selection")
def get_products_options(
    search: Optional[str] = Query(None, description="Search product name or code"),
    limit: int = Query(150, ge=1, le=500, description="Max products to return"),
):
    """Get active sellable products to easily add or update rules in pricelists."""
    try:
        domain: List[Any] = [("sale_ok", "=", True)]
        if search:
            domain.extend([
                "|",
                ("name", "ilike", search),
                ("default_code", "ilike", search),
            ])

        records = odoo_client.search_read(
            "product.product",
            domain=domain,
            fields=["id", "name", "default_code", "list_price", "product_tmpl_id", "uom_id"],
            order="name asc",
            limit=limit,
        )

        results: List[ProductOption] = []
        for r in records:
            tmpl_id = None
            tmpl_name = None
            if r.get("product_tmpl_id") and isinstance(r["product_tmpl_id"], (list, tuple)):
                tmpl_id = r["product_tmpl_id"][0]
                tmpl_name = r["product_tmpl_id"][1]

            uom_name = None
            if r.get("uom_id") and isinstance(r["uom_id"], (list, tuple)):
                uom_name = r["uom_id"][1]

            results.append(
                ProductOption(
                    id=r["id"],
                    name=r["name"],
                    default_code=r.get("default_code") or None,
                    list_price=float(r.get("list_price") or 0.0),
                    product_tmpl_id=tmpl_id,
                    product_tmpl_name=tmpl_name,
                    uom_name=uom_name,
                )
            )
        return results
    except Exception as e:
        logger.error(f"Error fetching product options: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to fetch product options: {str(e)}")


@router.get("/customers/options", response_model=List[CustomerOption], summary="Get Customers for Linking")
def get_customers_options(
    search: Optional[str] = Query(None, description="Search customer name or email"),
    limit: int = Query(100, ge=1, le=300, description="Max customers to return"),
):
    """Retrieve customers from Odoo to link to a price list."""
    try:
        domain: List[Any] = []
        if search:
            domain.extend([
                "|",
                ("name", "ilike", search),
                ("email", "ilike", search),
            ])

        records = odoo_client.search_read(
            "res.partner",
            domain=domain,
            fields=["id", "name", "email", "phone", "city", "street"],
            order="name asc",
            limit=limit,
        )

        results: List[CustomerOption] = []
        for r in records:
            results.append(
                CustomerOption(
                    id=r["id"],
                    name=r["name"],
                    email=None if r.get("email") is False else r.get("email"),
                    phone=None if r.get("phone") is False else r.get("phone"),
                    city=None if r.get("city") is False else r.get("city"),
                    street=None if r.get("street") is False else r.get("street"),
                )
            )
        return results
    except Exception as e:
        logger.error(f"Error fetching customer options: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to fetch customer options: {str(e)}")


@router.get("/currencies/options", summary="Get Currency Options")
def get_currencies_options():
    """Retrieve active currencies for price lists."""
    try:
        return odoo_client.search_read(
            "res.currency",
            domain=[("active", "=", True)],
            fields=["id", "name", "symbol"],
            order="name asc",
        )
    except Exception as e:
        logger.error(f"Error fetching currencies: {e}")
        return [{"id": 128, "name": "AED", "symbol": "AED"}, {"id": 1, "name": "USD", "symbol": "$"}]


@router.get("/items/all", response_model=List[PricelistItemResponse], summary="Search All Price Rules")
def search_all_pricelist_items(
    pricelist_id: Optional[int] = Query(None, description="Filter by pricelist ID"),
    search: Optional[str] = Query(None, description="Search term for product name"),
    limit: int = Query(100, ge=1, le=500, description="Max items to return"),
    offset: int = Query(0, ge=0, description="Pagination offset"),
):
    """Search or list pricing rules across pricelists."""
    try:
        domain: List[Any] = []
        if pricelist_id:
            domain.append(("pricelist_id", "=", pricelist_id))
        if search:
            domain.extend([
                "|",
                ("product_tmpl_id.name", "ilike", search),
                ("product_tmpl_id.default_code", "ilike", search),
            ])

        records = odoo_client.search_read(
            "product.pricelist.item",
            domain=domain,
            fields=PRICELIST_ITEM_FIELDS,
            order="pricelist_id asc, id desc",
            offset=offset,
            limit=limit,
        )
        return [_format_item_record(r) for r in records]
    except Exception as e:
        logger.error(f"Error querying pricelist items: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to query pricelist items: {str(e)}")


@router.get("/{pricelist_id}", response_model=PricelistDetailResponse, summary="Get Price List Details, Items & Partner")
def get_pricelist_detail(
    pricelist_id: int = Path(..., description="Odoo product.pricelist ID"),
):
    """Retrieve full pricelist details along with pricing rules, customer address, and email."""
    try:
        pl_records = odoo_client.search_read(
            "product.pricelist",
            domain=[("id", "=", pricelist_id)],
            fields=PRICELIST_FIELDS,
            limit=1,
        )
        if not pl_records:
            raise HTTPException(status_code=404, detail=f"Price list with ID {pricelist_id} not found.")

        pl = pl_records[0]

        # Fetch all pricing items for this pricelist
        items = odoo_client.search_read(
            "product.pricelist.item",
            domain=[("pricelist_id", "=", pricelist_id)],
            fields=PRICELIST_ITEM_FIELDS,
            order="id desc",
        )
        formatted_items = [_format_item_record(it) for it in items]

        # Fetch partner(s) linked to this pricelist
        partner_domain = [("specific_property_product_pricelist", "=", pricelist_id)]
        partners_rec = odoo_client.search_read(
            "res.partner",
            domain=partner_domain,
            fields=PARTNER_FIELDS,
            order="is_company desc, id asc",
        )

        # Fallback: search partner by clean pricelist name if not directly linked
        if not partners_rec:
            clean_name = pl["name"].replace("(AED)", "").strip()
            if clean_name and clean_name.lower() != "default":
                partners_rec = odoo_client.search_read(
                    "res.partner",
                    domain=[("name", "ilike", clean_name)],
                    fields=PARTNER_FIELDS,
                    order="is_company desc, id asc",
                    limit=5,
                )

        formatted_partners = [_format_partner_record(p) for p in partners_rec]
        main_partner = formatted_partners[0] if formatted_partners else None

        return PricelistDetailResponse(
            id=pl["id"],
            name=pl["name"],
            active=bool(pl.get("active", True)),
            currency_id=None if pl.get("currency_id") is False else pl.get("currency_id"),
            company_id=None if pl.get("company_id") is False else pl.get("company_id"),
            items=formatted_items,
            partner=main_partner,
            partners=formatted_partners,
        )
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error retrieving pricelist {pricelist_id}: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to retrieve pricelist: {str(e)}")


@router.put("/{pricelist_id}/partner", response_model=PricelistPartnerInfo, summary="Update Customer Address & Email")
def update_pricelist_partner(
    pricelist_id: int = Path(..., description="Odoo product.pricelist ID"),
    payload: PricelistPartnerUpdate = ...,
):
    """
    Update the customer's address and email for this price list.
    If partner_id is provided, updates that partner and links them to this price list.
    """
    try:
        # Determine target partner
        target_partner_id = payload.partner_id
        if not target_partner_id:
            # Look up partner already linked to this pricelist
            existing = odoo_client.search_read(
                "res.partner",
                domain=[("specific_property_product_pricelist", "=", pricelist_id)],
                fields=["id"],
                order="is_company desc, id asc",
                limit=1,
            )
            if existing:
                target_partner_id = existing[0]["id"]

        if not target_partner_id:
            raise HTTPException(
                status_code=400,
                detail="No customer is currently linked to this price list. Please select or provide a customer ID.",
            )

        # Build update dictionary
        vals: Dict[str, Any] = {}
        if payload.name is not None:
            vals["name"] = payload.name.strip()
        if payload.email is not None:
            vals["email"] = payload.email.strip() if payload.email else False
        if payload.phone is not None:
            vals["phone"] = payload.phone.strip() if payload.phone else False
        if payload.mobile is not None:
            vals["mobile"] = payload.mobile.strip() if payload.mobile else False
        if payload.street is not None:
            vals["street"] = payload.street.strip() if payload.street else False
        if payload.street2 is not None:
            vals["street2"] = payload.street2.strip() if payload.street2 else False
        if payload.city is not None:
            vals["city"] = payload.city.strip() if payload.city else False
        if payload.zip is not None:
            vals["zip"] = payload.zip.strip() if payload.zip else False
        if payload.state_id is not None:
            vals["state_id"] = payload.state_id if payload.state_id else False
        if payload.country_id is not None:
            vals["country_id"] = payload.country_id if payload.country_id else False

        # Ensure customer is linked to this pricelist
        vals["specific_property_product_pricelist"] = pricelist_id

        if vals:
            odoo_client.write("res.partner", [target_partner_id], vals)
            logger.info(f"Updated partner {target_partner_id} for pricelist {pricelist_id} with vals: {list(vals.keys())}")

        updated_records = odoo_client.search_read(
            "res.partner",
            domain=[("id", "=", target_partner_id)],
            fields=PARTNER_FIELDS,
            limit=1,
        )
        if not updated_records:
            raise HTTPException(status_code=404, detail="Partner record not found after update.")

        return _format_partner_record(updated_records[0])
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error updating partner for pricelist {pricelist_id}: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to update customer details: {str(e)}")


@router.post("/{pricelist_id}/link-partner", response_model=PricelistPartnerInfo, summary="Link Customer to Price List")
def link_customer_to_pricelist(
    pricelist_id: int = Path(..., description="Odoo product.pricelist ID"),
    partner_id: int = Body(..., embed=True, description="Odoo res.partner ID"),
):
    """Assign an existing customer to this price list."""
    try:
        partner_records = odoo_client.search_read(
            "res.partner",
            domain=[("id", "=", partner_id)],
            fields=PARTNER_FIELDS,
            limit=1,
        )
        if not partner_records:
            raise HTTPException(status_code=404, detail=f"Customer with ID {partner_id} not found.")

        # Update specific_property_product_pricelist
        odoo_client.write("res.partner", [partner_id], {"specific_property_product_pricelist": pricelist_id})
        logger.info(f"Linked partner {partner_id} to pricelist {pricelist_id}")

        updated = odoo_client.search_read(
            "res.partner",
            domain=[("id", "=", partner_id)],
            fields=PARTNER_FIELDS,
            limit=1,
        )[0]
        return _format_partner_record(updated)
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error linking customer {partner_id} to pricelist {pricelist_id}: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to link customer: {str(e)}")


@router.post("", response_model=PricelistSummary, summary="Create Price List")
def create_pricelist(payload: PricelistCreate):
    """Create a new pricelist in Odoo."""
    try:
        vals: Dict[str, Any] = {"name": payload.name.strip()}
        if payload.currency_id:
            vals["currency_id"] = payload.currency_id

        new_id = odoo_client.create("product.pricelist", vals)
        logger.info(f"Created new pricelist ID {new_id} ({payload.name})")

        # If a partner was provided, link them
        partner_name = None
        partner_email = None
        partner_city = None
        if payload.partner_id:
            odoo_client.write("res.partner", [payload.partner_id], {"specific_property_product_pricelist": new_id})
            p = odoo_client.search_read("res.partner", domain=[("id", "=", payload.partner_id)], fields=["name", "email", "city"], limit=1)
            if p:
                partner_name = p[0]["name"]
                partner_email = p[0].get("email") or None
                partner_city = p[0].get("city") or None

        rec = odoo_client.search_read(
            "product.pricelist",
            domain=[("id", "=", new_id)],
            fields=PRICELIST_FIELDS,
            limit=1,
        )[0]

        return PricelistSummary(
            id=rec["id"],
            name=rec["name"],
            active=bool(rec.get("active", True)),
            currency_id=None if rec.get("currency_id") is False else rec.get("currency_id"),
            company_id=None if rec.get("company_id") is False else rec.get("company_id"),
            items_count=0,
            partner_name=partner_name,
            partner_email=partner_email,
            partner_city=partner_city,
        )
    except Exception as e:
        logger.error(f"Error creating pricelist: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to create pricelist: {str(e)}")


@router.put("/{pricelist_id}", response_model=PricelistSummary, summary="Update Price List")
def update_pricelist(
    pricelist_id: int = Path(..., description="Odoo product.pricelist ID"),
    payload: PricelistUpdate = ...,
):
    """Update pricelist header (name, active status, currency)."""
    try:
        vals: Dict[str, Any] = {}
        if payload.name is not None:
            vals["name"] = payload.name.strip()
        if payload.active is not None:
            vals["active"] = payload.active
        if payload.currency_id is not None:
            vals["currency_id"] = payload.currency_id

        if vals:
            odoo_client.write("product.pricelist", [pricelist_id], vals)

        if payload.partner_id is not None:
            odoo_client.write("res.partner", [payload.partner_id], {"specific_property_product_pricelist": pricelist_id})

        rec = odoo_client.search_read(
            "product.pricelist",
            domain=[("id", "=", pricelist_id)],
            fields=PRICELIST_FIELDS,
            limit=1,
        )
        if not rec:
            raise HTTPException(status_code=404, detail=f"Price list with ID {pricelist_id} not found.")

        r = rec[0]
        return PricelistSummary(
            id=r["id"],
            name=r["name"],
            active=bool(r.get("active", True)),
            currency_id=None if r.get("currency_id") is False else r.get("currency_id"),
            company_id=None if r.get("company_id") is False else r.get("company_id"),
            items_count=len(r.get("item_ids") or []),
        )
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error updating pricelist {pricelist_id}: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to update pricelist: {str(e)}")


@router.delete("/{pricelist_id}", summary="Delete Price List")
def delete_pricelist(
    pricelist_id: int = Path(..., description="Odoo product.pricelist ID"),
):
    """
    Delete a price list from Odoo.
    Cleans up customer specific pricelist references and child pricing rules before unlinking.
    """
    try:
        # Check if pricelist exists
        pl_records = odoo_client.search_read(
            "product.pricelist",
            domain=[("id", "=", pricelist_id)],
            fields=["id", "name"],
            limit=1,
        )
        if not pl_records:
            raise HTTPException(status_code=404, detail=f"Price list with ID {pricelist_id} not found.")

        pl_name = pl_records[0]["name"]

        # 1. Unlink any partners specifically mapped to this pricelist
        try:
            linked_partners = odoo_client.search_read(
                "res.partner",
                domain=[("specific_property_product_pricelist", "=", pricelist_id)],
                fields=["id"],
            )
            if linked_partners:
                partner_ids = [p["id"] for p in linked_partners]
                odoo_client.write("res.partner", partner_ids, {"specific_property_product_pricelist": False})
                logger.info(f"Unlinked {len(partner_ids)} partners from pricelist {pricelist_id}")
        except Exception as pe:
            logger.warning(f"Error disassociating partners before deleting pricelist {pricelist_id}: {pe}")

        # 2. Delete any child pricing rules (product.pricelist.item)
        try:
            items = odoo_client.search_read(
                "product.pricelist.item",
                domain=[("pricelist_id", "=", pricelist_id)],
                fields=["id"],
            )
            if items:
                item_ids = [it["id"] for it in items]
                odoo_client.unlink("product.pricelist.item", item_ids)
                logger.info(f"Deleted {len(item_ids)} pricing rules for pricelist {pricelist_id}")
        except Exception as ie:
            logger.warning(f"Error deleting items for pricelist {pricelist_id}: {ie}")

        # 3. Unlink pricelist
        odoo_client.unlink("product.pricelist", [pricelist_id])
        logger.info(f"Successfully deleted pricelist {pricelist_id} ({pl_name})")

        return {
            "success": True,
            "message": f"Price list '{pl_name}' (ID {pricelist_id}) was successfully deleted.",
            "deleted_id": pricelist_id,
        }
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error deleting pricelist {pricelist_id}: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to delete price list: {str(e)}")


@router.post("/items", response_model=PricelistItemResponse, summary="Add Price Rule to List")
def create_pricelist_item(payload: PricelistItemCreate):
    """Add a new pricing rule for a product or template to a pricelist."""
    try:
        vals: Dict[str, Any] = {
            "pricelist_id": payload.pricelist_id,
            "applied_on": payload.applied_on,
            "min_quantity": payload.min_quantity,
            "compute_price": payload.compute_price,
            "fixed_price": payload.fixed_price,
            "percent_price": payload.percent_price,
        }

        if payload.product_tmpl_id:
            vals["product_tmpl_id"] = payload.product_tmpl_id
            vals["applied_on"] = "1_product"
        elif payload.product_id:
            vals["product_id"] = payload.product_id
            vals["applied_on"] = "0_product_variant"

        if payload.date_start:
            vals["date_start"] = payload.date_start
        if payload.date_end:
            vals["date_end"] = payload.date_end

        new_item_id = odoo_client.create("product.pricelist.item", vals)
        logger.info(f"Created new pricelist item {new_item_id} for pricelist {payload.pricelist_id}")

        item_rec = odoo_client.search_read(
            "product.pricelist.item",
            domain=[("id", "=", new_item_id)],
            fields=PRICELIST_ITEM_FIELDS,
            limit=1,
        )[0]

        return _format_item_record(item_rec)
    except Exception as e:
        logger.error(f"Error creating pricelist item: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to create pricing rule: {str(e)}")


@router.put("/items/{item_id}", response_model=PricelistItemResponse, summary="Update Price Rule (Quick Edit)")
def update_pricelist_item(
    item_id: int = Path(..., description="Odoo product.pricelist.item ID"),
    payload: PricelistItemUpdate = ...,
):
    """
    Update price, min quantity, or dates on an existing pricing rule.
    Supports instant inline price editing from the frontend.
    """
    try:
        vals: Dict[str, Any] = {}
        if payload.fixed_price is not None:
            vals["fixed_price"] = payload.fixed_price
        if payload.min_quantity is not None:
            vals["min_quantity"] = payload.min_quantity
        if payload.compute_price is not None:
            vals["compute_price"] = payload.compute_price
        if payload.percent_price is not None:
            vals["percent_price"] = payload.percent_price
        if payload.date_start is not None:
            vals["date_start"] = payload.date_start if payload.date_start else False
        if payload.date_end is not None:
            vals["date_end"] = payload.date_end if payload.date_end else False

        if vals:
            odoo_client.write("product.pricelist.item", [item_id], vals)
            logger.info(f"Updated pricelist item {item_id}: {vals}")

        rec = odoo_client.search_read(
            "product.pricelist.item",
            domain=[("id", "=", item_id)],
            fields=PRICELIST_ITEM_FIELDS,
            limit=1,
        )
        if not rec:
            raise HTTPException(status_code=404, detail=f"Pricing rule {item_id} not found.")

        return _format_item_record(rec[0])
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error updating pricelist item {item_id}: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to update pricing rule: {str(e)}")


@router.delete("/items/{item_id}", summary="Delete Price Rule")
def delete_pricelist_item(
    item_id: int = Path(..., description="Odoo product.pricelist.item ID"),
):
    """Delete a pricing rule from a pricelist."""
    try:
        odoo_client.unlink("product.pricelist.item", [item_id])
        logger.info(f"Deleted pricelist item {item_id}")
        return {"success": True, "message": f"Pricing rule {item_id} deleted successfully."}
    except Exception as e:
        logger.error(f"Error deleting pricelist item {item_id}: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to delete pricing rule: {str(e)}")
