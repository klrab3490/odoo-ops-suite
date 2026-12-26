"""
FastAPI Router for Unmapped Payments & Payment-to-Invoice Reconciliations.
"""
import logging
from typing import List, Dict, Any, Optional
from fastapi import APIRouter, HTTPException, Query, status

from app.odoo.client import odoo_client, OdooClientError
from app.services.scheduler_service import invalidate_audit_cache
from app.schemas.unmapped_payments import (
    OpenInvoiceOption,
    UnmappedPaymentItem,
    UnmappedPaymentsSummary,
    UnmappedPaymentsResponse,
    ReconcilePaymentRequest,
    ReconcilePaymentResponse,
)

logger = logging.getLogger("api.unmapped_payments")
router = APIRouter(prefix="/payments", tags=["Unmapped Payments"])


@router.get("/unmapped", response_model=UnmappedPaymentsResponse)
def get_unmapped_payments(refresh: bool = False):
    """
    Fetch all received customer payments and credit lines that have not yet been mapped
    or reconciled to customer invoices.
    """
    try:
        # Search all receivable credit lines where amount_residual != 0 or reconciled = False
        domain = [
            ("account_type", "=", "asset_receivable"),
            ("credit", ">", 0),
            ("parent_state", "!=", "cancel"),
            "|",
            ("amount_residual", "!=", 0),
            ("reconciled", "=", False),
        ]
        fields = [
            "id", "name", "payment_id", "move_id", "partner_id",
            "credit", "amount_residual", "date", "parent_state",
            "ref", "journal_id", "currency_id"
        ]
        credit_lines = odoo_client.search_read(
            "account.move.line",
            domain=domain,
            fields=fields,
            order="date desc",
            limit=100
        )

        partner_ids = list({cl["partner_id"][0] for cl in credit_lines if cl.get("partner_id")})

        # Batch fetch partner contact details (email, city)
        partner_info_map: Dict[int, Dict[str, Any]] = {}
        if partner_ids:
            p_records = odoo_client.search_read(
                "res.partner",
                domain=[("id", "in", partner_ids)],
                fields=["id", "name", "email", "city"],
                limit=len(partner_ids)
            )
            for p in p_records:
                partner_info_map[p["id"]] = p

        # Batch fetch open debit receivable lines (open customer invoices) for these partners
        open_inv_lines: List[Dict[str, Any]] = []
        if partner_ids:
            inv_domain = [
                ("partner_id", "in", partner_ids),
                ("account_type", "=", "asset_receivable"),
                ("debit", ">", 0),
                ("parent_state", "=", "posted"),
                ("reconciled", "=", False),
            ]
            inv_fields = [
                "id", "move_id", "partner_id", "name", "date", "debit", "amount_residual", "ref"
            ]
            open_inv_lines = odoo_client.search_read(
                "account.move.line",
                domain=inv_domain,
                fields=inv_fields,
                order="date asc",
                limit=200
            )

        # Also get invoice total amount from account.move if possible
        move_ids = list({il["move_id"][0] for il in open_inv_lines if il.get("move_id")})
        move_info_map: Dict[int, Dict[str, Any]] = {}
        if move_ids:
            moves = odoo_client.search_read(
                "account.move",
                domain=[("id", "in", move_ids)],
                fields=["id", "name", "invoice_date", "amount_total", "amount_residual", "payment_state"],
                limit=len(move_ids)
            )
            for m in moves:
                move_info_map[m["id"]] = m

        # Group open invoice options by partner_id
        partner_open_invoices: Dict[int, List[OpenInvoiceOption]] = {pid: [] for pid in partner_ids}
        for il in open_inv_lines:
            pid = il["partner_id"][0] if il.get("partner_id") else None
            if not pid or pid not in partner_open_invoices:
                continue
            mid = il["move_id"][0] if il.get("move_id") else 0
            m_info = move_info_map.get(mid, {})
            inv_opt = OpenInvoiceOption(
                id=mid,
                name=m_info.get("name") or (il["move_id"][1] if il.get("move_id") else il["name"]),
                invoice_date=m_info.get("invoice_date") or il.get("date"),
                amount_total=float(m_info.get("amount_total") or il.get("debit") or 0.0),
                amount_residual=float(m_info.get("amount_residual") or il.get("amount_residual") or 0.0),
                payment_state=m_info.get("payment_state") or "not_paid",
                currency_id=128,
                currency_name="AED",
                debit_line_id=il["id"],
            )
            partner_open_invoices[pid].append(inv_opt)

        # Assemble unmapped payment items
        payment_items: List[UnmappedPaymentItem] = []
        total_unmapped = 0.0
        total_received = 0.0
        payments_with_candidates = 0
        seen_partners = set()

        for cl in credit_lines:
            tot_amt = float(cl.get("credit") or 0.0)
            res_val = float(cl.get("amount_residual") or 0.0)
            unmapped_amt = abs(res_val) if res_val != 0.0 else tot_amt
            allocated_amt = max(0.0, tot_amt - unmapped_amt)

            pid = cl["partner_id"][0] if cl.get("partner_id") else None
            p_name = cl["partner_id"][1] if cl.get("partner_id") else "Unassigned Customer"
            p_info = partner_info_map.get(pid, {}) if pid else {}

            candidate_invs = partner_open_invoices.get(pid, []) if pid else []
            has_candidates = len(candidate_invs) > 0
            if has_candidates:
                payments_with_candidates += 1

            if pid:
                seen_partners.add(pid)

            total_unmapped += unmapped_amt
            total_received += tot_amt

            item = UnmappedPaymentItem(
                id=cl["id"],
                payment_id=cl["payment_id"][0] if cl.get("payment_id") else None,
                payment_name=cl["payment_id"][1] if cl.get("payment_id") else None,
                move_id=cl["move_id"][0] if cl.get("move_id") else cl["id"],
                move_name=cl["move_id"][1] if cl.get("move_id") else (cl.get("name") or "Journal Entry"),
                date=str(cl.get("date") or ""),
                partner_id=pid,
                partner_name=p_name,
                partner_email=p_info.get("email") if p_info.get("email") else None,
                partner_city=p_info.get("city") if p_info.get("city") else None,
                total_amount=round(tot_amt, 2),
                unmapped_amount=round(unmapped_amt, 2),
                allocated_amount=round(allocated_amt, 2),
                journal_id=cl["journal_id"][0] if cl.get("journal_id") else None,
                journal_name=cl["journal_id"][1] if cl.get("journal_id") else None,
                currency_id=cl["currency_id"][0] if cl.get("currency_id") else 128,
                currency_name=cl["currency_id"][1] if cl.get("currency_id") else "AED",
                reference=cl.get("ref") if cl.get("ref") else None,
                state=cl.get("parent_state") or "posted",
                has_candidate_invoices=has_candidates,
                candidate_invoices=candidate_invs,
            )
            payment_items.append(item)

        summary = UnmappedPaymentsSummary(
            total_unmapped_count=len(payment_items),
            total_unmapped_amount=round(total_unmapped, 2),
            total_received_amount=round(total_received, 2),
            customers_with_unmapped=len(seen_partners),
            payments_with_open_invoices_count=payments_with_candidates,
        )

        return UnmappedPaymentsResponse(
            summary=summary,
            payments=payment_items,
        )

    except OdooClientError as e:
        logger.error(f"Failed to fetch unmapped payments: {e}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Odoo error fetching unmapped payments: {str(e)}",
        )
    except Exception as e:
        logger.exception("Unexpected error fetching unmapped payments")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Internal server error: {str(e)}",
        )


@router.post("/reconcile", response_model=ReconcilePaymentResponse)
def reconcile_payment_to_invoices(req: ReconcilePaymentRequest):
    """
    Reconciles an unallocated payment move line to one or more customer invoice receivable lines.
    Odoo performs automatic matching and adjusts residuals on both lines.
    """
    if not req.invoice_move_line_ids:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="At least one target invoice move line ID must be provided.",
        )

    try:
        # Check credit line
        credit_line = odoo_client.search_read(
            "account.move.line",
            domain=[("id", "=", req.payment_move_line_id)],
            fields=["id", "name", "credit", "amount_residual", "reconciled", "move_id", "partner_id"]
        )
        if not credit_line:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Payment move line #{req.payment_move_line_id} not found.",
            )

        # Check invoice lines
        requested_ids = list(dict.fromkeys(req.invoice_move_line_ids))
        debit_lines = odoo_client.search_read(
            "account.move.line",
            domain=[("id", "in", requested_ids)],
            fields=["id", "name", "debit", "amount_residual", "reconciled", "move_id", "partner_id"]
        )
        if not debit_lines:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="None of the specified invoice move lines were found.",
            )
        missing = sorted(set(requested_ids) - {dl["id"] for dl in debit_lines})
        if missing:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Invoice move line(s) not found: {missing}.",
            )

        # Odoo only requires matching accounts, so guard against mapping a payment
        # to another customer's invoice or to lines that are already settled.
        payment_line = credit_line[0]
        if payment_line.get("reconciled"):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Payment move line #{req.payment_move_line_id} is already fully reconciled.",
            )
        already = [dl["id"] for dl in debit_lines if dl.get("reconciled")]
        if already:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Invoice move line(s) already fully reconciled: {already}.",
            )
        pay_partner = payment_line["partner_id"][0] if payment_line.get("partner_id") else None
        if not pay_partner:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="The payment line has no customer; assign a partner in Odoo before mapping it.",
            )
        foreign = [
            dl["id"] for dl in debit_lines
            if (dl["partner_id"][0] if dl.get("partner_id") else None) != pay_partner
        ]
        if foreign:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Invoice move line(s) {foreign} belong to a different customer than the payment.",
            )

        # Call reconcile on account.move.line
        lines_to_reconcile = [req.payment_move_line_id] + [dl["id"] for dl in debit_lines]
        logger.info(f"Reconciling account.move.line IDs: {lines_to_reconcile}")

        odoo_client.execute_kw("account.move.line", "reconcile", [lines_to_reconcile])
        invalidate_audit_cache()

        # Re-check remaining residual on the payment credit line
        updated_credit = odoo_client.search_read(
            "account.move.line",
            domain=[("id", "=", req.payment_move_line_id)],
            fields=["id", "amount_residual", "reconciled"]
        )
        remaining_unmapped = abs(float(updated_credit[0]["amount_residual"])) if updated_credit else 0.0

        return ReconcilePaymentResponse(
            success=True,
            message=f"Successfully mapped payment to {len(debit_lines)} invoice(s).",
            reconciled_pairs_count=len(debit_lines),
            remaining_unmapped_amount=round(remaining_unmapped, 2),
        )

    except OdooClientError as e:
        logger.error(f"Odoo reconciliation error: {e}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to reconcile payment in Odoo: {str(e)}",
        )
    except HTTPException:
        raise
    except Exception as e:
        logger.exception("Unexpected error during payment reconciliation")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Internal error: {str(e)}",
        )


@router.delete("/draft-entry/{move_id}")
def delete_or_cancel_draft_entry(move_id: int):
    """
    Cancels / removes an unmapped draft journal entry in Odoo.
    First attempts to unlink (permanently delete) the move; if Odoo's audit trail policy
    restricts unlinking sequenced entries, it executes button_cancel to cancel/void the draft
    entry so it is no longer unmapped and carries no financial impact.
    """
    try:
        moves = odoo_client.search_read(
            "account.move",
            domain=[("id", "=", move_id)],
            fields=["id", "name", "state", "move_type", "partner_id"]
        )
        if not moves:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Journal entry #{move_id} not found in Odoo.",
            )

        move = moves[0]
        if move["state"] not in ["draft", "cancel"]:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Only draft entries can be deleted or canceled. Entry #{move_id} is '{move['state']}'.",
            )

        # 1. Try permanently unlinking first
        try:
            odoo_client.execute_kw("account.move", "unlink", [[move_id]])
            invalidate_audit_cache()
            logger.info(f"Successfully permanently deleted draft entry #{move_id} ({move.get('name')})")
            return {
                "success": True,
                "action": "deleted",
                "message": f"Draft entry #{move_id} ({move.get('name')}) was permanently deleted from Odoo.",
            }
        except OdooClientError as unlink_err:
            # If Odoo raises audit trail restriction, cancel the draft entry via button_cancel
            logger.info(f"Unlink restricted ({unlink_err}), canceling draft entry #{move_id} instead.")
            odoo_client.execute_kw("account.move", "button_cancel", [[move_id]])
            invalidate_audit_cache()
            logger.info(f"Successfully canceled draft entry #{move_id} ({move.get('name')})")
            return {
                "success": True,
                "action": "canceled",
                "message": f"Draft entry #{move_id} ({move.get('name')}) has been canceled and voided in Odoo.",
            }

    except HTTPException:
        raise
    except OdooClientError as e:
        logger.error(f"Odoo error canceling/deleting draft entry #{move_id}: {e}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Odoo error: {str(e)}",
        )
    except Exception as e:
        logger.exception(f"Unexpected error deleting draft entry #{move_id}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Internal error: {str(e)}",
        )

