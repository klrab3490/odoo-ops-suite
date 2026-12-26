import re
import time
import datetime
import functools
import logging
from typing import List, Optional, Any, Dict
from fastapi import APIRouter, HTTPException, Path, Query, Body
from app.odoo.client import odoo_client
from app.services.instance_scope import current_instance_scope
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
    PriceComparisonLine,
    PriceComparisonSummary,
    PriceComparisonResponse,
    CompanyPricingItem,
    CompanyPricingListResponse,
    ApplyInvoicePriceRequest,
    BatchApplyInvoicePriceRequest,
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
    if "min_quantity" in cleaned and cleaned["min_quantity"] is not None:
        try:
            cleaned["min_quantity"] = float(max(1, round(float(cleaned["min_quantity"]))))
        except (ValueError, TypeError):
            cleaned["min_quantity"] = 1.0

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
        # No made-up fallback IDs: currency IDs differ between databases, so a guessed
        # list could create price lists in the wrong currency.
        logger.error(f"Error fetching currencies: {e}")
        raise HTTPException(status_code=502, detail=f"Failed to fetch currencies from Odoo: {str(e)}")


def _resolve_currency_id(code: str = "AED") -> int:
    """ID of the currency with this ISO code on the active database (IDs differ per DB)."""
    recs = odoo_client.search_read(
        "res.currency",
        domain=[("name", "=", code), ("active", "in", [True, False])],
        fields=["id"],
        limit=1,
    )
    if recs:
        return recs[0]["id"]
    company = odoo_client.search_read("res.company", domain=[], fields=["currency_id"], limit=1)
    if company and isinstance(company[0].get("currency_id"), (list, tuple)):
        logger.warning(f"Currency {code} not found; using the company currency instead.")
        return company[0]["currency_id"][0]
    raise HTTPException(status_code=400, detail=f"Currency {code} not found in this Odoo database.")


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


_COMPANIES_OVERVIEW_CACHE: Dict[str, Any] = {"data": None, "timestamp": 0.0, "scope": None}
_CACHE_TTL_SECONDS = 60.0
# Bumped on every invalidation so an overview computed before a mutation is not stored after it.
_COMPANIES_OVERVIEW_GENERATION = 0


def invalidate_companies_overview_cache():
    global _COMPANIES_OVERVIEW_CACHE, _COMPANIES_OVERVIEW_GENERATION
    _COMPANIES_OVERVIEW_GENERATION += 1
    _COMPANIES_OVERVIEW_CACHE = {"data": None, "timestamp": 0.0, "scope": None}


def _invalidates_caches(audit: bool = False):
    """
    Clear the companies overview cache after a pricelist/partner mutation finishes
    (successfully or not, since a failure may follow a partial write). With
    `audit=True`, also drop stored SOA audit snapshots (e.g. customer email changes).
    """
    def decorator(func):
        @functools.wraps(func)
        def wrapper(*args, **kwargs):
            try:
                return func(*args, **kwargs)
            finally:
                invalidate_companies_overview_cache()
                if audit:
                    from app.services.scheduler_service import invalidate_audit_cache
                    invalidate_audit_cache()
        return wrapper
    return decorator


@router.get("/companies-overview", response_model=CompanyPricingListResponse, summary="Get All Companies with Pricelist & Monthly Delivery Conflict Status")
def get_companies_overview(
    refresh: bool = Query(False, description="Force refresh bypass cache"),
):
    """
    Fetch all customer companies from Odoo, mapping each to its custom price list,
    this month's deliveries/invoices, and detecting any invoice price conflicts.
    """
    global _COMPANIES_OVERVIEW_CACHE
    now = time.time()
    scope = current_instance_scope()
    generation = _COMPANIES_OVERVIEW_GENERATION
    cached = _COMPANIES_OVERVIEW_CACHE
    if not refresh and cached["data"] is not None and cached.get("scope") == scope:
        if now - cached["timestamp"] < _CACHE_TTL_SECONDS:
            return cached["data"]

    try:
        # 1. Fetch all customer companies (is_company=True)
        companies_raw = odoo_client.search_read(
            "res.partner",
            domain=[("is_company", "=", True)],
            fields=[
                "id",
                "name",
                "email",
                "phone",
                "mobile",
                "street",
                "street2",
                "city",
                "zip",
                "state_id",
                "country_id",
                "specific_property_product_pricelist",
                "property_product_pricelist",
            ],
            order="name asc",
            limit=1000,
        )

        # 2. Fetch all active pricelists
        pricelists_raw = odoo_client.search_read(
            "product.pricelist",
            domain=[("active", "=", True)],
            fields=["id", "name", "currency_id", "item_ids"],
            order="name asc",
            limit=500,
        )
        pl_by_id = {p["id"]: p for p in pricelists_raw}
        pl_by_clean_name = {}
        for p in pricelists_raw:
            clean = re.sub(r"\(aed\)", "", p["name"], flags=re.I).strip().lower()
            if clean:
                pl_by_clean_name[clean] = p

        # 3. Fetch this month & last month's posted customer invoices
        today = datetime.date.today()
        first_of_this_month = today.replace(day=1)
        prev_month_end = first_of_this_month - datetime.timedelta(days=1)
        start_of_period = prev_month_end.replace(day=1).isoformat()
        invoices_raw = odoo_client.search_read(
            "account.move",
            domain=[
                ("move_type", "in", ["out_invoice", "out_refund"]),
                ("state", "=", "posted"),
                ("invoice_date", ">=", start_of_period),
            ],
            fields=["id", "partner_id", "amount_total", "invoice_date"],
            limit=2000,
        )

        # Partner monthly invoice stats
        partner_inv_counts: Dict[int, int] = {}
        partner_inv_totals: Dict[int, float] = {}
        inv_ids = []
        for inv in invoices_raw:
            inv_ids.append(inv["id"])
            p_field = inv.get("partner_id")
            if p_field and isinstance(p_field, (list, tuple)):
                p_id = p_field[0]
                partner_inv_counts[p_id] = partner_inv_counts.get(p_id, 0) + 1
                partner_inv_totals[p_id] = partner_inv_totals.get(p_id, 0.0) + float(inv.get("amount_total") or 0.0)

        # 4. Resolve partner to pricelist
        partner_to_pl_id: Dict[int, int] = {}
        relevant_pl_ids = set()

        for c in companies_raw:
            c_id = c["id"]
            matched_pl_id = None
            spec = c.get("specific_property_product_pricelist")
            if spec and isinstance(spec, (list, tuple)) and spec[0] in pl_by_id:
                matched_pl_id = spec[0]
            elif c.get("name"):
                c_clean = re.sub(r"\(aed\)", "", c["name"], flags=re.I).strip().lower()
                if c_clean in pl_by_clean_name:
                    matched_pl_id = pl_by_clean_name[c_clean]["id"]

            if matched_pl_id:
                partner_to_pl_id[c_id] = matched_pl_id
                if c_id in partner_inv_counts:
                    relevant_pl_ids.add(matched_pl_id)

        # 5. Fetch rules only for pricelists that had deliveries this month
        rules_by_pl_prod: Dict[tuple[int, int], Dict[str, Any]] = {}
        rules_by_pl_tmpl: Dict[tuple[int, int], Dict[str, Any]] = {}
        rules_by_pl_categ: Dict[tuple[int, int], Dict[str, Any]] = {}
        rules_by_pl_global: Dict[int, Dict[str, Any]] = {}
        if relevant_pl_ids:
            items_raw = odoo_client.search_read(
                "product.pricelist.item",
                domain=[("pricelist_id", "in", list(relevant_pl_ids))],
                fields=["id", "pricelist_id", "applied_on", "product_tmpl_id", "product_id", "categ_id", "fixed_price", "compute_price", "percent_price"],
                limit=5000,
            )
            for it in items_raw:
                pl_ref = it.get("pricelist_id")
                pl_id = pl_ref[0] if isinstance(pl_ref, (list, tuple)) else pl_ref
                app_on = it.get("applied_on")
                if it.get("product_id") and isinstance(it["product_id"], (list, tuple)):
                    rules_by_pl_prod[(pl_id, it["product_id"][0])] = it
                if it.get("product_tmpl_id") and isinstance(it["product_tmpl_id"], (list, tuple)):
                    rules_by_pl_tmpl[(pl_id, it["product_tmpl_id"][0])] = it
                if it.get("categ_id") and isinstance(it["categ_id"], (list, tuple)):
                    rules_by_pl_categ[(pl_id, it["categ_id"][0])] = it
                if app_on == "3_global":
                    rules_by_pl_global[pl_id] = it

        # 6. Fetch lines for this month's invoices to detect price conflicts
        partner_conflicts: Dict[int, List[Dict[str, Any]]] = {}
        if inv_ids:
            lines_raw = odoo_client.search_read(
                "account.move.line",
                domain=[("move_id", "in", inv_ids), ("display_type", "=", "product")],
                fields=["id", "move_id", "partner_id", "product_id", "price_unit", "discount"],
                limit=3000,
            )

            # Pre-fetch product info (template, category, list_price) to match rule hierarchy
            unique_prod_ids = list({
                l["product_id"][0]
                for l in lines_raw
                if l.get("product_id") and isinstance(l["product_id"], (list, tuple))
            })
            prod_info_map: Dict[int, Dict[str, Any]] = {}
            if unique_prod_ids:
                try:
                    products_raw = odoo_client.search_read(
                        "product.product",
                        domain=[("id", "in", unique_prod_ids)],
                        fields=["id", "product_tmpl_id", "categ_id", "list_price"],
                        limit=5000,
                    )
                    for p in products_raw:
                        prod_info_map[p["id"]] = p
                except Exception as e:
                    logger.warning(f"Could not fetch product details for pricing audit: {e}")

            for l in lines_raw:
                p_field = l.get("partner_id")
                prod_field = l.get("product_id")
                if not p_field or not prod_field or not isinstance(p_field, (list, tuple)) or not isinstance(prod_field, (list, tuple)):
                    continue

                p_id = p_field[0]
                prod_id = prod_field[0]
                pl_id = partner_to_pl_id.get(p_id)
                if not pl_id:
                    continue

                # Calculate effective invoiced unit price
                price_unit = float(l.get("price_unit") or 0.0)
                discount = float(l.get("discount") or 0.0)
                eff_price = round(price_unit * (1.0 - (discount / 100.0)), 2)

                p_info = prod_info_map.get(prod_id, {})
                tmpl_info = p_info.get("product_tmpl_id")
                tmpl_id = tmpl_info[0] if isinstance(tmpl_info, (list, tuple)) else None
                categ_info = p_info.get("categ_id")
                categ_id = categ_info[0] if isinstance(categ_info, (list, tuple)) else None

                # Rule hierarchy: variant -> template -> category -> global
                rule = rules_by_pl_prod.get((pl_id, prod_id))
                if not rule and tmpl_id:
                    rule = rules_by_pl_tmpl.get((pl_id, tmpl_id))
                if not rule and categ_id:
                    rule = rules_by_pl_categ.get((pl_id, categ_id))
                if not rule:
                    rule = rules_by_pl_global.get(pl_id)

                if not rule:
                    partner_conflicts.setdefault(p_id, []).append({
                        "type": "not_in_template",
                        "invoiced_price": eff_price,
                        "template_price": None,
                    })
                else:
                    compute = rule.get("compute_price") or "fixed"
                    if compute == "percentage":
                        base_p = float(p_info.get("list_price") or 0.0)
                        pct = float(rule.get("percent_price") or 0.0)
                        template_price = round(base_p * (1.0 - (pct / 100.0)), 2)
                    else:
                        template_price = round(float(rule.get("fixed_price") or 0.0), 2)

                    diff = round(eff_price - template_price, 2)
                    # When exact match, don't show conflict
                    if abs(diff) > 0.01:
                        partner_conflicts.setdefault(p_id, []).append({
                            "type": "price_diff",
                            "invoiced_price": eff_price,
                            "template_price": template_price,
                            "diff": diff,
                        })

        # Map pl_id to list of companies that use it (for shared pricelist detection)
        pl_to_companies: Dict[int, List[str]] = {}
        for c in companies_raw:
            c_id = c["id"]
            c_name = (c.get("name") or c.get("display_name") or f"Company #{c_id}").strip()
            c_pl_id = partner_to_pl_id.get(c_id)
            if c_pl_id:
                pl_to_companies.setdefault(c_pl_id, []).append(c_name)

        # 7. Construct CompanyPricingItem list
        company_items: List[CompanyPricingItem] = []
        for c in companies_raw:
            c_id = c["id"]
            c_name = (c.get("name") or c.get("display_name") or f"Company #{c_id}").strip()
            pl_id = partner_to_pl_id.get(c_id)
            pl_info = pl_by_id.get(pl_id) if pl_id else None

            all_sharing = pl_to_companies.get(pl_id, []) if pl_id else []
            shared_count = len(all_sharing)
            shared_with = [name for name in all_sharing if name != c_name]

            inv_count = partner_inv_counts.get(c_id, 0)
            inv_total = round(partner_inv_totals.get(c_id, 0.0), 2)
            has_delivery = inv_count > 0

            conflicts = partner_conflicts.get(c_id, [])
            diff_count = sum(1 for x in conflicts if x["type"] == "price_diff")
            missing_count = sum(1 for x in conflicts if x["type"] == "not_in_template")

            # Only actual price discrepancies constitute conflicts.
            # When exact match (or prices match template rules), do NOT show conflict.
            has_conflict = diff_count > 0
            conflict_count = diff_count

            conflict_summary = None
            if has_conflict:
                parts = [f"{diff_count} price discrepancy line{'s' if diff_count > 1 else ''}"]
                if missing_count:
                    parts.append(f"{missing_count} product{'s' if missing_count > 1 else ''} not in template")
                conflict_summary = " & ".join(parts)

            pl_name = pl_info.get("name") if (pl_info and pl_info.get("name") is not False) else None

            company_items.append(
                CompanyPricingItem(
                    partner_id=c_id,
                    partner_name=c_name,
                    email=None if c.get("email") is False else c.get("email"),
                    phone=None if c.get("phone") is False else c.get("phone"),
                    mobile=None if c.get("mobile") is False else c.get("mobile"),
                    street=None if c.get("street") is False else c.get("street"),
                    street2=None if c.get("street2") is False else c.get("street2"),
                    city=None if c.get("city") is False else c.get("city"),
                    zip=None if c.get("zip") is False else c.get("zip"),
                    state_id=None if c.get("state_id") is False else c.get("state_id"),
                    country_id=None if c.get("country_id") is False else c.get("country_id"),
                    pricelist_id=pl_id,
                    pricelist_name=pl_name,
                    currency_id=None if not pl_info or pl_info.get("currency_id") is False else pl_info.get("currency_id"),
                    items_count=len(pl_info.get("item_ids") or []) if pl_info else 0,
                    has_pricelist=bool(pl_id),
                    shared_companies_count=shared_count,
                    shared_with_company_names=shared_with,
                    has_delivery_this_month=has_delivery,
                    invoices_this_month_count=inv_count,
                    has_price_conflict_this_month=has_conflict,
                    conflict_count=len(conflicts),
                    conflict_summary=conflict_summary,
                    total_invoiced_this_month=inv_total,
                )
            )

        # Sort order:
        # 1. Price conflict this month (descending by conflict count)
        # 2. Delivered this month (descending by invoice count)
        # 3. Has pricelist
        # 4. Partner name asc
        company_items.sort(
            key=lambda x: (
                0 if x.has_price_conflict_this_month else (1 if x.has_delivery_this_month else (2 if x.has_pricelist else 3)),
                -x.conflict_count,
                -x.invoices_this_month_count,
                x.partner_name.lower(),
            )
        )

        response = CompanyPricingListResponse(
            total_companies=len(company_items),
            companies_with_pricelist=sum(1 for c in company_items if c.has_pricelist),
            companies_without_pricelist=sum(1 for c in company_items if not c.has_pricelist),
            companies_with_deliveries_this_month=sum(1 for c in company_items if c.has_delivery_this_month),
            companies_with_conflicts_this_month=sum(1 for c in company_items if c.has_price_conflict_this_month),
            companies=company_items,
        )

        # Store only if nothing changed while computing: same Odoo instance, no mutation since.
        if generation == _COMPANIES_OVERVIEW_GENERATION and current_instance_scope() == scope:
            _COMPANIES_OVERVIEW_CACHE = {"data": response, "timestamp": now, "scope": scope}
        return response

    except Exception as e:
        logger.error(f"Error generating companies pricing overview: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to generate companies pricing overview: {str(e)}")


@router.post("/apply-invoice-price", response_model=PricelistItemResponse, summary="Directly Update or Add Pricelist Rule from Invoice")
@_invalidates_caches()
def apply_invoice_price(payload: ApplyInvoicePriceRequest):
    """
    Directly update an existing price rule or create a new price rule on the template
    to match the invoiced price.
    """
    try:
        target_pricelist_id = payload.pricelist_id

        # 1. If rule_id is provided, update existing rule
        if payload.rule_id:
            rule_recs = odoo_client.search_read(
                "product.pricelist.item",
                domain=[("id", "=", payload.rule_id)],
                fields=["id", "pricelist_id"],
                limit=1,
            )
            if not rule_recs:
                raise HTTPException(status_code=404, detail=f"Price list rule ID {payload.rule_id} not found.")

            odoo_client.write(
                "product.pricelist.item",
                [payload.rule_id],
                {"fixed_price": payload.new_price, "compute_price": "fixed"},
            )
            updated = odoo_client.search_read(
                "product.pricelist.item",
                domain=[("id", "=", payload.rule_id)],
                fields=PRICELIST_ITEM_FIELDS,
                limit=1,
            )
            return _format_item_record(updated[0])

        # 2. If no rule_id, ensure target_pricelist_id exists
        if not target_pricelist_id and payload.partner_id:
            partner_recs = odoo_client.search_read(
                "res.partner",
                domain=[("id", "=", payload.partner_id)],
                fields=["id", "name", "specific_property_product_pricelist"],
                limit=1,
            )
            if partner_recs:
                spec = partner_recs[0].get("specific_property_product_pricelist")
                if spec and isinstance(spec, (list, tuple)):
                    target_pricelist_id = spec[0]
                else:
                    # Create custom pricelist for partner
                    p_name = partner_recs[0]["name"]
                    target_pricelist_id = odoo_client.create(
                        "product.pricelist",
                        {"name": f"{p_name} (AED)", "currency_id": _resolve_currency_id("AED")},
                    )
                    odoo_client.write(
                        "res.partner",
                        [payload.partner_id],
                        {"specific_property_product_pricelist": target_pricelist_id},
                    )

        if not target_pricelist_id:
            raise HTTPException(status_code=400, detail="Missing pricelist_id or partner_id to apply price rule.")

        # Check if the matching rule for this product already exists on this pricelist.
        # Match the quantity tier and only undated variant rules, so applying a base price
        # never overwrites a volume-break or promotional (dated) rule.
        min_qty = payload.min_quantity or 1.0
        existing_rules = odoo_client.search_read(
            "product.pricelist.item",
            domain=[
                ("pricelist_id", "=", target_pricelist_id),
                ("applied_on", "=", "0_product_variant"),
                ("product_id", "=", payload.product_id),
                ("min_quantity", "in", [min_qty, 0.0] if min_qty <= 1.0 else [min_qty]),
                ("date_start", "=", False),
                ("date_end", "=", False),
            ],
            fields=["id"],
            order="min_quantity desc, id asc",
            limit=1,
        )
        if existing_rules:
            existing_id = existing_rules[0]["id"]
            odoo_client.write(
                "product.pricelist.item",
                [existing_id],
                {"fixed_price": payload.new_price, "compute_price": "fixed"},
            )
            updated = odoo_client.search_read(
                "product.pricelist.item",
                domain=[("id", "=", existing_id)],
                fields=PRICELIST_ITEM_FIELDS,
                limit=1,
            )
            return _format_item_record(updated[0])

        # Create new rule
        vals: Dict[str, Any] = {
            "pricelist_id": target_pricelist_id,
            "applied_on": "0_product_variant",
            "product_id": payload.product_id,
            "compute_price": "fixed",
            "fixed_price": payload.new_price,
            "min_quantity": min_qty,
        }
        if payload.product_tmpl_id:
            vals["product_tmpl_id"] = payload.product_tmpl_id

        new_rule_id = odoo_client.create("product.pricelist.item", vals)
        new_rule = odoo_client.search_read(
            "product.pricelist.item",
            domain=[("id", "=", new_rule_id)],
            fields=PRICELIST_ITEM_FIELDS,
            limit=1,
        )
        return _format_item_record(new_rule[0])

    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error applying invoice price to pricelist: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to apply price rule: {str(e)}")


@router.post("/batch-apply-invoice-price", summary="Batch Apply Multiple Invoice Prices to Pricelist")
def batch_apply_invoice_price(payload: BatchApplyInvoicePriceRequest):
    """Batch apply multiple invoice prices to their pricelists."""
    applied = 0
    errors = []
    for item in payload.items:
        try:
            apply_invoice_price(item)
            applied += 1
        except Exception as e:
            errors.append(str(e))
    return {
        "success": True,
        "applied_count": applied,
        "failed_count": len(errors),
        "errors": errors,
    }


@router.post("/create-for-partner/{partner_id}", response_model=PricelistDetailResponse, summary="Create & Assign New Price List for Customer")
@_invalidates_caches()
def create_pricelist_for_partner(
    partner_id: int = Path(..., description="Customer ID"),
    currency_id: Optional[int] = Query(None, description="Currency ID (defaults to AED on the active database)"),
):
    """
    1-click creation of a custom price list for a company that does not have one,
    automatically linking the partner's specific_property_product_pricelist.
    """
    try:
        partner_recs = odoo_client.search_read(
            "res.partner",
            domain=[("id", "=", partner_id)],
            fields=PARTNER_FIELDS + ["specific_property_product_pricelist"],
            limit=1,
        )
        if not partner_recs:
            raise HTTPException(status_code=404, detail=f"Customer ID {partner_id} not found.")

        p = partner_recs[0]
        pl_name = f"{p['name']} (AED)"

        # Reuse only this partner's own specific price list. Matching by name would link
        # the customer to another same-named customer's list.
        spec = p.get("specific_property_product_pricelist")
        if spec and isinstance(spec, (list, tuple)):
            return get_pricelist_detail(spec[0])

        pl_id = odoo_client.create(
            "product.pricelist",
            {"name": pl_name, "currency_id": currency_id or _resolve_currency_id("AED")},
        )

        # Link to partner
        odoo_client.write("res.partner", [partner_id], {"specific_property_product_pricelist": pl_id})

        # Return detail response
        return get_pricelist_detail(pl_id)

    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error creating price list for partner {partner_id}: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to create price list: {str(e)}")


@router.post("/register-quotation-template", summary="Register Price Change Notice Email Template in Odoo")
def register_price_change_quotation_template():
    """
    Registers or updates the 'Sales: Price Change Notice' template directly in Odoo's mail.template model.
    Attaches the Quotation PDF report (sale.report_saleorder) and configures dynamic placeholders for
    customer greeting, quotation reference, validity date, and total amount.
    """
    try:
        from scripts.register_quotation_template import register_price_change_template
        res = register_price_change_template(client=odoo_client)
        return {
            "success": True,
            "message": f"Successfully {res['status']} template '{res['name']}' in Odoo.",
            "data": res,
        }
    except Exception as e:
        logger.error(f"Error registering quotation template in Odoo: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/quotation-template", summary="Get Price Change Notice Template Details from Odoo")
def get_price_change_quotation_template():
    """
    Fetches the current status and configuration of the 'Sales: Price Change Notice' template in Odoo.
    """
    try:
        tpls = odoo_client.search_read(
            "mail.template",
            domain=[("name", "=", "Sales: Price Change Notice"), ("model", "=", "sale.order")],
            fields=["id", "name", "model", "model_id", "subject", "report_template_ids", "email_from", "partner_to", "write_date"],
            limit=1,
        )
        if not tpls:
            raise HTTPException(status_code=404, detail="Price Change Notice template not found in Odoo.")
        return tpls[0]
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error fetching quotation template from Odoo: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/register-quote-request-template", summary="Register Quote Request Email Template & Signature in Odoo")
def register_quote_request_email_template():
    """
    Registers or updates the 'Sales: Quote Request' template and sets the Akshay Kumar / Sales Department
    signature across Odoo.
    """
    try:
        from scripts.register_quote_request_template import (
            register_quote_request_template,
            update_akshay_user_signature,
            update_default_quotation_template_signature,
        )
        user_res = update_akshay_user_signature(client=odoo_client)
        tpl_res = register_quote_request_template(client=odoo_client)
        def_res = update_default_quotation_template_signature(client=odoo_client)
        return {
            "success": True,
            "message": f"Successfully {tpl_res['status']} template '{tpl_res['name']}' in Odoo.",
            "template": tpl_res,
            "user": user_res,
            "default_template_signature": def_res,
        }
    except Exception as e:
        logger.error(f"Error registering quote request template in Odoo: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/quote-request-template", summary="Get Quote Request Template Details from Odoo")
def get_quote_request_email_template():
    """
    Fetches the current status and configuration of the 'Sales: Quote Request' template in Odoo.
    """
    try:
        tpls = odoo_client.search_read(
            "mail.template",
            domain=[("name", "=", "Sales: Quote Request"), ("model", "=", "sale.order")],
            fields=["id", "name", "model", "model_id", "subject", "report_template_ids", "email_from", "partner_to", "write_date"],
            limit=1,
        )
        if not tpls:
            raise HTTPException(status_code=404, detail="Quote Request template not found in Odoo.")
        return tpls[0]
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error fetching quote request template from Odoo: {e}")
        raise HTTPException(status_code=500, detail=str(e))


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
@_invalidates_caches(audit=True)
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
@_invalidates_caches()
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
@_invalidates_caches()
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
@_invalidates_caches()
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
@_invalidates_caches()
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
@_invalidates_caches()
def create_pricelist_item(payload: PricelistItemCreate):
    """Add a new pricing rule for a product or template to a pricelist."""
    try:
        vals: Dict[str, Any] = {
            "pricelist_id": payload.pricelist_id,
            "applied_on": payload.applied_on,
            "min_quantity": float(max(1, round(float(payload.min_quantity or 1.0)))),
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
@_invalidates_caches()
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
            vals["min_quantity"] = float(max(1, round(float(payload.min_quantity))))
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
@_invalidates_caches()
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


def _audit_invoices_against_pricelist(
    pricelist_id: int,
    partner_id: Optional[int] = None,
    invoice_id: Optional[int] = None,
    limit_invoices: int = 50,
    state: Optional[str] = None,
    discrepancy_only: bool = False,
    date_filter: Optional[str] = "this_or_last_month",
) -> PriceComparisonResponse:
    """
    Audits invoiced prices against a pricelist template:
    Retrieves invoices and line items from Odoo, compares unit prices charged
    against the rules configured in the pricelist template, and calculates
    financial variance and match rates.
    """
    # 1. Fetch pricelist details
    pl_records = odoo_client.search_read(
        "product.pricelist",
        domain=[("id", "=", pricelist_id)],
        fields=["id", "name", "currency_id"],
        limit=1,
    )
    if not pl_records:
        raise HTTPException(status_code=404, detail=f"Price list with ID {pricelist_id} not found.")

    pl = pl_records[0]
    currency_symbol = "AED"
    if pl.get("currency_id") and isinstance(pl["currency_id"], (list, tuple)):
        currency_symbol = pl["currency_id"][1]

    # 2. Fetch pricelist items
    items = odoo_client.search_read(
        "product.pricelist.item",
        domain=[("pricelist_id", "=", pricelist_id)],
        fields=[
            "id",
            "applied_on",
            "product_tmpl_id",
            "product_id",
            "categ_id",
            "min_quantity",
            "compute_price",
            "fixed_price",
            "percent_price",
            "date_start",
            "date_end",
        ],
        order="id desc",
    )

    # 3. Determine target partner
    resolved_partner_id = partner_id
    resolved_partner_name = None
    if not resolved_partner_id and not invoice_id:
        linked_partners = odoo_client.search_read(
            "res.partner",
            domain=[("specific_property_product_pricelist", "=", pricelist_id)],
            fields=["id", "name"],
            order="is_company desc, id asc",
            limit=1,
        )
        if linked_partners:
            resolved_partner_id = linked_partners[0]["id"]
            resolved_partner_name = linked_partners[0]["name"]
        else:
            clean_name = pl["name"].replace("(AED)", "").strip()
            if clean_name and clean_name.lower() != "default":
                fallback_partners = odoo_client.search_read(
                    "res.partner",
                    domain=[("name", "ilike", clean_name)],
                    fields=["id", "name"],
                    limit=1,
                )
                if fallback_partners:
                    resolved_partner_id = fallback_partners[0]["id"]
                    resolved_partner_name = fallback_partners[0]["name"]
    elif resolved_partner_id:
        p_rec = odoo_client.search_read(
            "res.partner",
            domain=[("id", "=", resolved_partner_id)],
            fields=["id", "name"],
            limit=1,
        )
        if p_rec:
            resolved_partner_name = p_rec[0]["name"]

    # 4. Fetch Invoices
    inv_domain: List[Any] = [("move_type", "in", ["out_invoice", "out_refund"])]
    if invoice_id:
        inv_domain.append(("id", "=", invoice_id))
    else:
        inv_domain.append(("state", "!=", "cancel"))
        if resolved_partner_id:
            inv_domain.append(("partner_id", "=", resolved_partner_id))
        if state:
            inv_domain.append(("state", "=", state))

        # Filter invoices to this month or last month (or requested date period)
        today = datetime.date.today()
        first_of_this_month = today.replace(day=1)
        prev_month_end = first_of_this_month - datetime.timedelta(days=1)
        first_of_prev_month = prev_month_end.replace(day=1)

        if date_filter == "this_month":
            inv_domain.append(("invoice_date", ">=", first_of_this_month.isoformat()))
        elif date_filter == "last_month":
            inv_domain.extend([
                ("invoice_date", ">=", first_of_prev_month.isoformat()),
                ("invoice_date", "<=", prev_month_end.isoformat()),
            ])
        elif date_filter in ("this_or_last_month", "recent", None):
            inv_domain.append(("invoice_date", ">=", first_of_prev_month.isoformat()))
        # elif date_filter == "all": no date constraint

    invoices = odoo_client.search_read(
        "account.move",
        domain=inv_domain,
        fields=["id", "name", "invoice_date", "state", "partner_id", "invoice_line_ids"],
        order="invoice_date desc, id desc",
        limit=limit_invoices,
    )

    if not invoices:
        return PriceComparisonResponse(
            pricelist_id=pl["id"],
            pricelist_name=pl["name"],
            currency_symbol=currency_symbol,
            partner_id=resolved_partner_id,
            partner_name=resolved_partner_name,
            date_filter=date_filter,
            summary=PriceComparisonSummary(),
            lines=[],
        )

    if not resolved_partner_name and invoices[0].get("partner_id") and isinstance(invoices[0]["partner_id"], (list, tuple)):
        resolved_partner_id = invoices[0]["partner_id"][0]
        resolved_partner_name = invoices[0]["partner_id"][1]

    # 5. Fetch Invoice Lines
    invoice_map = {inv["id"]: inv for inv in invoices}
    all_line_ids: List[int] = []
    for inv in invoices:
        all_line_ids.extend(inv.get("invoice_line_ids") or [])

    if not all_line_ids:
        return PriceComparisonResponse(
            pricelist_id=pl["id"],
            pricelist_name=pl["name"],
            currency_symbol=currency_symbol,
            partner_id=resolved_partner_id,
            partner_name=resolved_partner_name,
            date_filter=date_filter,
            summary=PriceComparisonSummary(invoices_audited_count=len(invoices)),
            lines=[],
        )

    lines_data = odoo_client.search_read(
        "account.move.line",
        domain=[
            ("id", "in", all_line_ids),
            ("display_type", "in", ["product", False]),
            ("product_id", "!=", False),
        ],
        fields=["id", "move_id", "product_id", "quantity", "price_unit", "discount", "price_subtotal", "name"],
        order="id desc",
    )

    # 6. Fetch products to get template and category info
    prod_ids = list({
        ld["product_id"][0]
        for ld in lines_data
        if ld.get("product_id") and isinstance(ld["product_id"], (list, tuple))
    })
    products_data = odoo_client.search_read(
        "product.product",
        domain=[("id", "in", prod_ids)],
        fields=["id", "name", "default_code", "product_tmpl_id", "categ_id", "list_price"],
    )
    prod_map = {p["id"]: p for p in products_data}

    # 7. Compare each invoice line with pricelist rules
    comparison_lines: List[PriceComparisonLine] = []
    for ld in lines_data:
        move_info = ld.get("move_id")
        move_id = move_info[0] if isinstance(move_info, (list, tuple)) else ld.get("id")
        inv = invoice_map.get(move_id, {})
        inv_num = inv.get("name") or (move_info[1] if isinstance(move_info, (list, tuple)) else f"INV#{move_id}")
        inv_date = inv.get("invoice_date") or ""
        inv_state = inv.get("state") or "posted"
        inv_partner = inv.get("partner_id")
        part_id = inv_partner[0] if isinstance(inv_partner, (list, tuple)) else (resolved_partner_id or 0)
        part_name = inv_partner[1] if isinstance(inv_partner, (list, tuple)) else (resolved_partner_name or "Unknown")

        p_raw = ld.get("product_id")
        p_id = p_raw[0] if isinstance(p_raw, (list, tuple)) else 0
        p_info = prod_map.get(p_id, {})

        raw_p_name = p_info.get("name") or (p_raw[1] if isinstance(p_raw, (list, tuple)) else ld.get("name") or "Product")
        clean_p_name, extracted_code = _extract_name_code(raw_p_name)
        p_code = p_info.get("default_code") or extracted_code

        tmpl_info = p_info.get("product_tmpl_id")
        tmpl_id = tmpl_info[0] if isinstance(tmpl_info, (list, tuple)) else None

        categ_info = p_info.get("categ_id")
        categ_id = categ_info[0] if isinstance(categ_info, (list, tuple)) else None

        qty = float(ld.get("quantity") or 0.0)
        invoiced_unit_price = float(ld.get("price_unit") or 0.0)
        discount = float(ld.get("discount") or 0.0)
        effective_unit_price = round(invoiced_unit_price * (1.0 - (discount / 100.0)), 2)
        line_subtotal = round(float(ld.get("price_subtotal") or (qty * effective_unit_price)), 2)

        # Match pricelist rule based on date and quantity
        valid_rules: List[Dict[str, Any]] = []
        for r in items:
            d_start = r.get("date_start")
            d_end = r.get("date_end")
            if inv_date:
                if d_start and d_start > inv_date:
                    continue
                if d_end and d_end < inv_date:
                    continue
            min_q = float(r.get("min_quantity") or 0.0)
            if min_q > abs(qty):
                continue
            valid_rules.append(r)

        matched_rule: Optional[Dict[str, Any]] = None

        # 1. Specific variant rule
        for r in valid_rules:
            r_p = r.get("product_id")
            if r_p and isinstance(r_p, (list, tuple)) and r_p[0] == p_id:
                matched_rule = r
                break

        # 2. Template rule
        if not matched_rule and tmpl_id:
            for r in valid_rules:
                r_t = r.get("product_tmpl_id")
                if r_t and isinstance(r_t, (list, tuple)) and r_t[0] == tmpl_id:
                    matched_rule = r
                    break

        # 3. Category rule
        if not matched_rule and categ_id:
            for r in valid_rules:
                r_c = r.get("categ_id")
                if r_c and isinstance(r_c, (list, tuple)) and r_c[0] == categ_id:
                    matched_rule = r
                    break

        # 4. Global rule
        if not matched_rule:
            for r in valid_rules:
                if r.get("applied_on") == "3_global":
                    matched_rule = r
                    break

        # Calculate expected price
        expected_price: Optional[float] = None
        rule_id: Optional[int] = None
        if matched_rule:
            rule_id = matched_rule["id"]
            compute = matched_rule.get("compute_price") or "fixed"
            if compute == "fixed":
                expected_price = round(float(matched_rule.get("fixed_price") or 0.0), 2)
            elif compute == "percentage":
                base_p = float(p_info.get("list_price") or 0.0)
                pct = float(matched_rule.get("percent_price") or 0.0)
                expected_price = round(base_p * (1.0 - (pct / 100.0)), 2)
            else:
                expected_price = round(float(matched_rule.get("fixed_price") or 0.0), 2)

        if expected_price is None:
            status = "not_in_pricelist"
            price_diff = 0.0
            price_diff_percent = 0.0
            line_variance = 0.0
            note = "Product not found in this price list template."
        else:
            price_diff = round(effective_unit_price - expected_price, 2)
            price_diff_percent = round((price_diff / expected_price * 100.0), 1) if expected_price > 0 else 0.0
            line_variance = round(price_diff * qty, 2)
            if abs(price_diff) < 0.01:
                status = "match"
                note = "Price matches template rule."
            elif price_diff > 0:
                status = "overcharge"
                note = f"Charged {price_diff:.2f} {currency_symbol} above template price."
            else:
                status = "undercharge"
                note = f"Charged {abs(price_diff):.2f} {currency_symbol} below template price."

        comparison_lines.append(
            PriceComparisonLine(
                id=ld["id"],
                move_id=move_id,
                invoice_number=inv_num,
                invoice_date=inv_date or None,
                invoice_state=inv_state,
                partner_id=part_id,
                partner_name=part_name,
                product_id=p_id,
                product_name=clean_p_name or raw_p_name,
                product_code=p_code,
                product_tmpl_id=tmpl_id,
                quantity=qty,
                invoiced_unit_price=invoiced_unit_price,
                discount=discount,
                effective_unit_price=effective_unit_price,
                pricelist_unit_price=expected_price,
                pricelist_rule_id=rule_id,
                price_diff=price_diff,
                price_diff_percent=price_diff_percent,
                line_subtotal=line_subtotal,
                line_variance=line_variance,
                status=status,
                note=note,
            )
        )

    # 8. Summary Aggregation
    total_lines = len(comparison_lines)
    matched_lines = sum(1 for l in comparison_lines if l.status == "match")
    overcharged_lines = sum(1 for l in comparison_lines if l.status == "overcharge")
    undercharged_lines = sum(1 for l in comparison_lines if l.status == "undercharge")
    not_in_pricelist_lines = sum(1 for l in comparison_lines if l.status == "not_in_pricelist")
    discrepancy_lines = overcharged_lines + undercharged_lines
    match_rate = round((matched_lines / total_lines * 100.0), 1) if total_lines > 0 else 100.0
    total_invoiced_amt = round(sum(l.line_subtotal for l in comparison_lines), 2)
    net_variance = round(sum(l.line_variance for l in comparison_lines), 2)
    invoices_audited = len(set(l.move_id for l in comparison_lines))
    invoices_with_disc = len(set(l.move_id for l in comparison_lines if l.status in ("overcharge", "undercharge")))

    summary = PriceComparisonSummary(
        total_lines=total_lines,
        matched_lines=matched_lines,
        discrepancy_lines=discrepancy_lines,
        overcharged_lines=overcharged_lines,
        undercharged_lines=undercharged_lines,
        not_in_pricelist_lines=not_in_pricelist_lines,
        match_rate_percentage=match_rate,
        total_invoiced_amount=total_invoiced_amt,
        net_variance_amount=net_variance,
        invoices_audited_count=invoices_audited,
        invoices_with_discrepancies_count=invoices_with_disc,
    )

    if discrepancy_only:
        comparison_lines = [l for l in comparison_lines if l.status != "match"]

    return PriceComparisonResponse(
        pricelist_id=pl["id"],
        pricelist_name=pl["name"],
        currency_symbol=currency_symbol,
        partner_id=resolved_partner_id,
        partner_name=resolved_partner_name,
        date_filter=date_filter,
        summary=summary,
        lines=comparison_lines,
    )


@router.get("/{pricelist_id}/compare-invoices", response_model=PriceComparisonResponse, summary="Compare Invoiced Prices with Price List Template")
def compare_pricelist_invoices(
    pricelist_id: int = Path(..., description="Odoo product.pricelist ID"),
    partner_id: Optional[int] = Query(None, description="Optional customer ID override"),
    invoice_id: Optional[int] = Query(None, description="Optional specific invoice ID filter"),
    limit: int = Query(50, ge=1, le=100, description="Max invoices to audit"),
    state: Optional[str] = Query(None, description="Filter invoice state: 'posted' or 'draft'"),
    discrepancy_only: bool = Query(False, description="Filter only lines with price discrepancies"),
    date_filter: Optional[str] = Query("this_or_last_month", description="Filter invoices by date: 'this_or_last_month', 'this_month', 'last_month', 'all'"),
):
    """
    Compare the prices actually billed on customer invoices against the rules
    configured in this price list template. Flags discrepancies, overcharges,
    undercharges, and items missing from the template.
    """
    try:
        return _audit_invoices_against_pricelist(
            pricelist_id=pricelist_id,
            partner_id=partner_id,
            invoice_id=invoice_id,
            limit_invoices=limit,
            state=state,
            discrepancy_only=discrepancy_only,
            date_filter=date_filter,
        )
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error comparing invoice prices for pricelist {pricelist_id}: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to compare invoice prices: {str(e)}")


@router.get("/compare/invoice/{invoice_id}", response_model=PriceComparisonResponse, summary="Compare Single Invoice with Customer Pricelist")
def compare_single_invoice(
    invoice_id: int = Path(..., description="Odoo account.move invoice ID"),
    pricelist_id: Optional[int] = Query(None, description="Optional explicit pricelist ID override"),
):
    """
    Compare line item prices of a single invoice against its customer's price list template.
    """
    try:
        # If pricelist_id is not provided, look it up from the invoice's customer
        target_pricelist_id = pricelist_id
        if not target_pricelist_id:
            inv_recs = odoo_client.search_read(
                "account.move",
                domain=[("id", "=", invoice_id)],
                fields=["id", "partner_id"],
                limit=1,
            )
            if not inv_recs:
                raise HTTPException(status_code=404, detail=f"Invoice ID {invoice_id} not found.")

            partner_raw = inv_recs[0].get("partner_id")
            if not partner_raw or not isinstance(partner_raw, (list, tuple)):
                raise HTTPException(status_code=400, detail="Invoice has no customer assigned.")

            p_id = partner_raw[0]
            partner_recs = odoo_client.search_read(
                "res.partner",
                domain=[("id", "=", p_id)],
                fields=["id", "specific_property_product_pricelist", "property_product_pricelist"],
                limit=1,
            )
            if partner_recs:
                pl_field = partner_recs[0].get("specific_property_product_pricelist") or partner_recs[0].get("property_product_pricelist")
                if pl_field and isinstance(pl_field, (list, tuple)):
                    target_pricelist_id = pl_field[0]

        if not target_pricelist_id:
            # Fallback to default active pricelist
            default_pl = odoo_client.search_read("product.pricelist", domain=[("active", "=", True)], fields=["id"], limit=1)
            if default_pl:
                target_pricelist_id = default_pl[0]["id"]
            else:
                raise HTTPException(status_code=404, detail="No price list found to compare against.")

        return _audit_invoices_against_pricelist(
            pricelist_id=target_pricelist_id,
            invoice_id=invoice_id,
        )
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error auditing invoice {invoice_id}: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to audit invoice prices: {str(e)}")


@router.get("/compare/partner/{partner_id}", response_model=PriceComparisonResponse, summary="Compare Customer Invoices with Their Pricelist")
def compare_partner_invoices(
    partner_id: int = Path(..., description="Odoo res.partner customer ID"),
    limit: int = Query(50, ge=1, le=100, description="Max invoices to audit"),
    discrepancy_only: bool = Query(False, description="Filter only lines with price discrepancies"),
    date_filter: Optional[str] = Query("this_or_last_month", description="Filter invoices by date: 'this_or_last_month', 'this_month', 'last_month', 'all'"),
):
    """
    Compare all recent invoices for a customer against their assigned price list template.
    """
    try:
        partner_recs = odoo_client.search_read(
            "res.partner",
            domain=[("id", "=", partner_id)],
            fields=["id", "name", "specific_property_product_pricelist", "property_product_pricelist"],
            limit=1,
        )
        if not partner_recs:
            raise HTTPException(status_code=404, detail=f"Customer ID {partner_id} not found.")

        target_pricelist_id = None
        pl_field = partner_recs[0].get("specific_property_product_pricelist") or partner_recs[0].get("property_product_pricelist")
        if pl_field and isinstance(pl_field, (list, tuple)):
            target_pricelist_id = pl_field[0]

        if not target_pricelist_id:
            clean_name = partner_recs[0]["name"].replace("(AED)", "").strip()
            pl_match = odoo_client.search_read(
                "product.pricelist",
                domain=[("name", "ilike", clean_name)],
                fields=["id"],
                limit=1,
            )
            if pl_match:
                target_pricelist_id = pl_match[0]["id"]

        if not target_pricelist_id:
            default_pl = odoo_client.search_read("product.pricelist", domain=[("active", "=", True)], fields=["id"], limit=1)
            if default_pl:
                target_pricelist_id = default_pl[0]["id"]
            else:
                raise HTTPException(status_code=404, detail="No price list found for customer.")

        return _audit_invoices_against_pricelist(
            pricelist_id=target_pricelist_id,
            partner_id=partner_id,
            limit_invoices=limit,
            discrepancy_only=discrepancy_only,
            date_filter=date_filter,
        )
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error auditing partner {partner_id} invoices: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to audit customer invoice prices: {str(e)}")



