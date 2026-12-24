import calendar
import datetime
import logging
from collections import defaultdict
from typing import Any, Dict, List, Literal, Optional, Tuple

from fastapi import APIRouter, HTTPException, Query

from app.odoo.client import odoo_client
from app.schemas.summary import (
    ProductMonthlyBucket,
    ProductSearchItem,
    ProductSummaryMetrics,
    ProductSummaryResponse,
    ProductTransactionLine,
)

logger = logging.getLogger("api.summary")
router = APIRouter(prefix="/summary", tags=["Product Summary"])

PRODUCT_FIELDS = [
    "id",
    "name",
    "default_code",
    "uom_id",
    "list_price",
    "standard_price",
    "categ_id",
    "sale_ok",
    "purchase_ok",
    "active",
]


def _m2o_name(val: Any) -> Optional[str]:
    """Extract display name from an Odoo many2one [id, name] tuple/list."""
    if isinstance(val, (list, tuple)) and len(val) >= 2:
        return str(val[1])
    return None


def _m2o_id(val: Any) -> Optional[int]:
    """Extract record ID from an Odoo many2one [id, name] tuple/list."""
    if isinstance(val, (list, tuple)) and len(val) >= 1 and isinstance(val[0], int):
        return val[0]
    return None


def _format_product(rec: Dict[str, Any]) -> ProductSearchItem:
    """Convert raw Odoo product.product dict into ProductSearchItem."""
    return ProductSearchItem(
        id=rec["id"],
        name=rec.get("name") or "Unnamed Product",
        default_code=rec.get("default_code") or None,
        uom_name=_m2o_name(rec.get("uom_id")),
        list_price=float(rec.get("list_price") or 0.0),
        standard_price=float(rec.get("standard_price") or 0.0),
        categ_name=_m2o_name(rec.get("categ_id")),
        sale_ok=bool(rec.get("sale_ok", True)),
        purchase_ok=bool(rec.get("purchase_ok", True)),
        active=bool(rec.get("active", True)),
    )


def _resolve_date_range(
    month: Optional[str],
    year: Optional[int],
    date_from: Optional[str],
    date_to: Optional[str],
) -> Tuple[Optional[str], Optional[str], str]:
    """Resolve filter parameters into (date_from, date_to, period_label)."""
    if date_from or date_to:
        for label, val in (("date_from", date_from), ("date_to", date_to)):
            if val:
                try:
                    datetime.date.fromisoformat(val)
                except ValueError:
                    raise HTTPException(status_code=400, detail=f"Invalid {label} format '{val}'. Expected YYYY-MM-DD.")
        if date_from and date_to:
            return date_from, date_to, f"{date_from} to {date_to}"
        if date_from:
            return date_from, None, f"From {date_from}"
        return None, date_to, f"Up to {date_to}"

    if month:
        parts = month.strip().split("-")
        if len(parts) != 2:
            raise HTTPException(status_code=400, detail="Invalid month format. Expected YYYY-MM (e.g., 2026-12).")
        try:
            y, m = int(parts[0]), int(parts[1])
            _, last_day = calendar.monthrange(y, m)
        except (ValueError, calendar.IllegalMonthError):
            raise HTTPException(status_code=400, detail=f"Invalid month value '{month}'. Expected YYYY-MM.")
        start = f"{y:04d}-{m:02d}-01"
        end = f"{y:04d}-{m:02d}-{last_day:02d}"
        label = datetime.date(y, m, 1).strftime("%B %Y")
        return start, end, label

    if year:
        if year < 1900 or year > 2100:
            raise HTTPException(status_code=400, detail="Invalid year.")
        return f"{year:04d}-01-01", f"{year:04d}-12-31", f"Year {year}"

    return None, None, "All time"


def _fetch_invoice_lines(
    product_id: int,
    uom_fallback: Optional[str],
    date_from: Optional[str],
    date_to: Optional[str],
) -> Tuple[List[ProductTransactionLine], str]:
    """Fetch posted vendor bill and customer invoice lines for a product."""
    domain: List[Any] = [
        ("product_id", "=", product_id),
        ("parent_state", "=", "posted"),
        ("move_type", "in", ["out_invoice", "out_refund", "in_invoice", "in_refund"]),
        ("display_type", "in", ["product", False]),
    ]
    if date_from:
        domain.append(("move_id.invoice_date", ">=", date_from))
    if date_to:
        domain.append(("move_id.invoice_date", "<=", date_to))

    raw_lines = odoo_client.search_read(
        "account.move.line",
        domain=domain,
        fields=[
            "id",
            "move_id",
            "move_type",
            "partner_id",
            "name",
            "quantity",
            "price_unit",
            "discount",
            "price_subtotal",
            "product_uom_id",
            "date",
            "currency_id",
        ],
        order="date desc, id desc",
        limit=5000,
    )

    move_ids = list({
        _m2o_id(r.get("move_id"))
        for r in raw_lines
        if _m2o_id(r.get("move_id")) is not None
    })
    move_map: Dict[int, Dict[str, Any]] = {}
    if move_ids:
        moves = odoo_client.search_read(
            "account.move",
            domain=[("id", "in", move_ids)],
            fields=["id", "name", "invoice_date", "date", "partner_id", "move_type", "currency_id"],
        )
        move_map = {m["id"]: m for m in moves}

    currency = "AED"
    lines: List[ProductTransactionLine] = []

    for r in raw_lines:
        move_id = _m2o_id(r.get("move_id")) or 0
        move = move_map.get(move_id, {})
        move_type = r.get("move_type") or move.get("move_type") or "out_invoice"
        is_refund = move_type in ("in_refund", "out_refund")
        direction: Literal["purchased", "sold"] = (
            "purchased" if move_type in ("in_invoice", "in_refund") else "sold"
        )

        doc_num = move.get("name") or _m2o_name(r.get("move_id")) or f"MOVE#{move_id}"
        inv_date = move.get("invoice_date") or r.get("date") or move.get("date") or ""
        if isinstance(inv_date, str) and len(inv_date) > 10:
            inv_date = inv_date[:10]

        partner_id = _m2o_id(r.get("partner_id")) or _m2o_id(move.get("partner_id"))
        partner_name = _m2o_name(r.get("partner_id")) or _m2o_name(move.get("partner_id")) or "Unknown"
        line_currency = _m2o_name(r.get("currency_id")) or _m2o_name(move.get("currency_id")) or "AED"
        if line_currency:
            currency = line_currency

        lines.append(
            ProductTransactionLine(
                line_id=r["id"],
                move_id=move_id,
                document_number=str(doc_num),
                date=str(inv_date or ""),
                direction=direction,
                move_type=str(move_type),
                is_refund=is_refund,
                partner_id=partner_id,
                partner_name=partner_name,
                description=str(r.get("name") or ""),
                quantity=float(r.get("quantity") or 0.0),
                uom_name=_m2o_name(r.get("product_uom_id")) or uom_fallback,
                price_unit=float(r.get("price_unit") or 0.0),
                discount=float(r.get("discount") or 0.0),
                subtotal=float(r.get("price_subtotal") or 0.0),
                currency=line_currency,
            )
        )

    return lines, currency


def _fetch_order_lines(
    product_id: int,
    uom_fallback: Optional[str],
    date_from: Optional[str],
    date_to: Optional[str],
) -> Tuple[List[ProductTransactionLine], str, Optional[str]]:
    """Fetch confirmed purchase.order.line and sale.order.line records for a product."""
    lines: List[ProductTransactionLine] = []
    warnings: List[str] = []
    currency = "AED"

    order_configs = [
        {
            "line_model": "purchase.order.line",
            "order_model": "purchase.order",
            "direction": "purchased",
            "states": ["purchase", "done"],
            "qty_field": "product_qty",
            "partner_field": "partner_id",
            "fields": ["id", "order_id", "partner_id", "name", "product_qty", "price_unit", "price_subtotal", "product_uom", "currency_id"],
        },
        {
            "line_model": "sale.order.line",
            "order_model": "sale.order",
            "direction": "sold",
            "states": ["sale", "done"],
            "qty_field": "product_uom_qty",
            "partner_field": "order_partner_id",
            "fields": ["id", "order_id", "order_partner_id", "name", "product_uom_qty", "price_unit", "discount", "price_subtotal", "product_uom", "currency_id"],
        },
    ]

    for cfg in order_configs:
        domain: List[Any] = [
            ("product_id", "=", product_id),
            ("state", "in", cfg["states"]),
        ]
        if date_from:
            domain.append(("order_id.date_order", ">=", f"{date_from} 00:00:00"))
        if date_to:
            domain.append(("order_id.date_order", "<=", f"{date_to} 23:59:59"))

        try:
            raw_lines = odoo_client.search_read(
                cfg["line_model"],
                domain=domain,
                fields=cfg["fields"],
                order="id desc",
                limit=5000,
            )
        except Exception as exc:
            logger.warning(f"Could not query {cfg['line_model']}: {exc}")
            warnings.append(f"{cfg['order_model']} unavailable in Odoo")
            continue

        order_ids = list({
            _m2o_id(r.get("order_id"))
            for r in raw_lines
            if _m2o_id(r.get("order_id")) is not None
        })
        order_map: Dict[int, Dict[str, Any]] = {}
        if order_ids:
            orders = odoo_client.search_read(
                cfg["order_model"],
                domain=[("id", "in", order_ids)],
                fields=["id", "name", "date_order", "partner_id", "currency_id"],
            )
            order_map = {o["id"]: o for o in orders}

        for r in raw_lines:
            order_id = _m2o_id(r.get("order_id")) or 0
            order = order_map.get(order_id, {})
            doc_num = order.get("name") or _m2o_name(r.get("order_id")) or f"ORD#{order_id}"
            raw_date = str(order.get("date_order") or "")
            order_date = raw_date[:10] if len(raw_date) >= 10 else raw_date

            partner_id = _m2o_id(r.get(cfg["partner_field"])) or _m2o_id(order.get("partner_id"))
            partner_name = _m2o_name(r.get(cfg["partner_field"])) or _m2o_name(order.get("partner_id")) or "Unknown"
            line_currency = _m2o_name(r.get("currency_id")) or _m2o_name(order.get("currency_id")) or "AED"
            if line_currency:
                currency = line_currency

            lines.append(
                ProductTransactionLine(
                    line_id=r["id"],
                    move_id=order_id,
                    document_number=str(doc_num),
                    date=order_date,
                    direction=cfg["direction"],  # type: ignore[arg-type]
                    move_type=cfg["order_model"],
                    is_refund=False,
                    partner_id=partner_id,
                    partner_name=partner_name,
                    description=str(r.get("name") or ""),
                    quantity=float(r.get(cfg["qty_field"]) or 0.0),
                    uom_name=_m2o_name(r.get("product_uom")) or uom_fallback,
                    price_unit=float(r.get("price_unit") or 0.0),
                    discount=float(r.get("discount") or 0.0),
                    subtotal=float(r.get("price_subtotal") or 0.0),
                    currency=line_currency,
                )
            )

    warning_msg = "; ".join(warnings) if warnings else None
    return lines, currency, warning_msg


def _aggregate_summary(lines: List[ProductTransactionLine]) -> Tuple[ProductSummaryMetrics, List[ProductMonthlyBucket]]:
    """Compute overall metrics and chronological monthly breakdown from transaction lines."""
    purchased_qty = 0.0
    purchased_lines = 0
    purchased_docs: set[int] = set()
    purchased_amount = 0.0

    sold_qty = 0.0
    sold_lines = 0
    sold_docs: set[int] = set()
    sold_amount = 0.0

    monthly: Dict[str, Dict[str, Any]] = defaultdict(
        lambda: {
            "purchased_qty": 0.0,
            "purchased_lines": 0,
            "purchased_amount": 0.0,
            "sold_qty": 0.0,
            "sold_lines": 0,
            "sold_amount": 0.0,
        }
    )

    for line in lines:
        sign = -1.0 if line.is_refund else 1.0
        signed_qty = line.quantity * sign
        signed_amt = line.subtotal * sign
        month_key = line.date[:7] if len(line.date) >= 7 else "Unknown"

        if line.direction == "purchased":
            purchased_qty += signed_qty
            purchased_lines += 1
            purchased_docs.add(line.move_id)
            purchased_amount += signed_amt
            monthly[month_key]["purchased_qty"] += signed_qty
            monthly[month_key]["purchased_lines"] += 1
            monthly[month_key]["purchased_amount"] += signed_amt
        else:
            sold_qty += signed_qty
            sold_lines += 1
            sold_docs.add(line.move_id)
            sold_amount += signed_amt
            monthly[month_key]["sold_qty"] += signed_qty
            monthly[month_key]["sold_lines"] += 1
            monthly[month_key]["sold_amount"] += signed_amt

    avg_purchase = round(purchased_amount / purchased_qty, 2) if purchased_qty > 0 else 0.0
    avg_sale = round(sold_amount / sold_qty, 2) if sold_qty > 0 else 0.0

    metrics = ProductSummaryMetrics(
        purchased_qty=round(purchased_qty, 2),
        purchased_lines=purchased_lines,
        purchased_documents=len(purchased_docs),
        purchased_amount=round(purchased_amount, 2),
        avg_purchase_price=avg_purchase,
        sold_qty=round(sold_qty, 2),
        sold_lines=sold_lines,
        sold_documents=len(sold_docs),
        sold_amount=round(sold_amount, 2),
        avg_sale_price=avg_sale,
        total_times_used=purchased_lines + sold_lines,
        total_documents=len(purchased_docs) + len(sold_docs),
        net_qty=round(purchased_qty - sold_qty, 2),
    )

    buckets: List[ProductMonthlyBucket] = []
    for m_key in sorted(monthly.keys()):
        data = monthly[m_key]
        if len(m_key) == 7 and "-" in m_key:
            try:
                y, m = int(m_key[:4]), int(m_key[5:7])
                m_label = datetime.date(y, m, 1).strftime("%b %Y")
            except ValueError:
                m_label = m_key
        else:
            m_label = m_key

        buckets.append(
            ProductMonthlyBucket(
                month=m_key,
                month_label=m_label,
                purchased_qty=round(data["purchased_qty"], 2),
                purchased_lines=data["purchased_lines"],
                purchased_amount=round(data["purchased_amount"], 2),
                sold_qty=round(data["sold_qty"], 2),
                sold_lines=data["sold_lines"],
                sold_amount=round(data["sold_amount"], 2),
                total_lines=data["purchased_lines"] + data["sold_lines"],
            )
        )

    return metrics, buckets


@router.get("/products", response_model=List[ProductSearchItem], summary="Search Products for Summary")
def search_summary_products(
    search: Optional[str] = Query(None, description="Search by product name, code (e.g. CGR05), or barcode"),
    limit: int = Query(50, ge=1, le=200, description="Maximum products to return"),
):
    """Search active Odoo products (both purchasable and sellable) for the Summary report."""
    try:
        domain: List[Any] = []
        if search and search.strip():
            term = search.strip()
            domain.extend([
                "|",
                "|",
                ("name", "ilike", term),
                ("default_code", "ilike", term),
                ("barcode", "ilike", term),
            ])

        records = odoo_client.search_read(
            "product.product",
            domain=domain,
            fields=PRODUCT_FIELDS,
            order="name asc",
            limit=limit,
        )
        return [_format_product(r) for r in records]
    except Exception as e:
        logger.error(f"Error searching products for summary: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to search products: {str(e)}")


@router.get("/product-report", response_model=ProductSummaryResponse, summary="Get Product Purchase & Sales Summary")
def get_product_summary_report(
    product_id: Optional[int] = Query(None, description="Odoo product.product ID"),
    product_code: Optional[str] = Query(None, description="Product internal reference code (e.g. CGR05)"),
    month: Optional[str] = Query(None, description="Filter by month (YYYY-MM)"),
    year: Optional[int] = Query(None, description="Filter by full year (YYYY)"),
    date_from: Optional[str] = Query(None, description="Custom start date (YYYY-MM-DD)"),
    date_to: Optional[str] = Query(None, description="Custom end date (YYYY-MM-DD)"),
    source: Literal["invoices", "orders"] = Query(
        "invoices",
        description="Data source: 'invoices' (posted Bills & Invoices) or 'orders' (confirmed POs & SOs)",
    ),
):
    """
    Generate a purchase, sales, and product-line usage summary for a single product
    over a selected month, year, custom date range, or all time.
    """
    if product_id is None and not (product_code and product_code.strip()):
        raise HTTPException(status_code=400, detail="Provide either product_id or product_code.")

    date_start, date_end, period_label = _resolve_date_range(month, year, date_from, date_to)

    try:
        if product_id is not None:
            prod_records = odoo_client.search_read(
                "product.product",
                domain=[("id", "=", product_id)],
                fields=PRODUCT_FIELDS,
                limit=1,
            )
        else:
            prod_records = odoo_client.search_read(
                "product.product",
                domain=[("default_code", "=ilike", product_code.strip())],
                fields=PRODUCT_FIELDS,
                limit=1,
            )

        if not prod_records:
            raise HTTPException(status_code=404, detail="Product not found in Odoo.")

        product = _format_product(prod_records[0])
        warning: Optional[str] = None

        if source == "invoices":
            lines, currency = _fetch_invoice_lines(product.id, product.uom_name, date_start, date_end)
        else:
            lines, currency, warning = _fetch_order_lines(product.id, product.uom_name, date_start, date_end)

        lines.sort(key=lambda x: (x.date or "", x.line_id), reverse=True)
        metrics, monthly_breakdown = _aggregate_summary(lines)

        return ProductSummaryResponse(
            product=product,
            source=source,
            period_label=period_label,
            date_from=date_start,
            date_to=date_end,
            currency=currency,
            metrics=metrics,
            monthly_breakdown=monthly_breakdown,
            lines=lines,
            warning=warning,
        )
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error generating product summary report: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to generate product summary: {str(e)}")
