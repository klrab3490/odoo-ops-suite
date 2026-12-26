import logging
import re
from datetime import date, datetime
from typing import List, Optional, Dict, Any, Literal, Union
from app.odoo.client import OdooClient, odoo_client
from app.services.skip_service import skip_service
from app.services.recipient_db import recipient_db

logger = logging.getLogger("odoo.email_tracker")


def _same_email_set(a: Optional[str], b: Optional[str]) -> bool:
    """True when two Odoo email strings ('x@a.com;y@b.com') contain the same addresses."""
    def split(value: Optional[str]) -> set:
        return {e.strip().lower() for e in re.split(r"[;,\s]+", value or "") if "@" in e}
    left, right = split(a), split(b)
    return bool(left) and left == right


def _parse_email_list(val: Any) -> List[str]:
    """Parse comma/semicolon/newline-delimited string or list into a deduplicated list of clean emails."""
    if not val:
        return []
    raw = []
    if isinstance(val, (list, tuple, set)):
        for item in val:
            if isinstance(item, str):
                raw.extend(re.split(r"[;,\n\r]+", item))
    elif isinstance(val, str):
        raw = re.split(r"[;,\n\r]+", val)
    else:
        raw = [str(val)]

    seen = set()
    cleaned = []
    for e in raw:
        em = e.strip()
        if "@" in em and em.lower() not in seen:
            seen.add(em.lower())
            cleaned.append(em)
    return cleaned

# Pre-defined email templates tailored to credit delay levels
REMINDER_TEMPLATES = {
    "standard": {
        "template_id": 25,
        "name": "Partner Outstanding: Sending",
        "subject": "Outstanding Statement of Account from Obaid Gases LLC",
        "intro_p": "Please find attached the <strong>Outstanding Statement of Account (SOA)</strong> as on date, for your kind reference. We kindly request you to review the statement and arrange for the settlement of any pending dues at your earliest convenience.",
        "urgency_badge": None,
    },
    "pending_payment": {
        "template_id": 31,
        "name": "Partner Outstanding: Pending Payment Reminder",
        "subject": "Payment Reminder – Pending Invoices – Obaid Gases LLC",
        "intro_p": "We hope this email finds you well. This is a gentle reminder regarding the <strong>pending payment</strong> on your account as per the attached Statement of Account (SOA). We kindly request you to review the statement and arrange for settlement at your earliest convenience.",
        "urgency_badge": "REMINDER: Pending Invoices Due for Settlement",
    },
    "credit_exceeded": {
        "template_id": 28,
        "name": "Partner Outstanding: Overdue (Credit Period Exceeded)",
        "subject": "Payment Reminder – Invoices Exceeding Credit Period – Obaid Gases LLC",
        "intro_p": "Our records indicate that your account has outstanding invoices that have <strong>exceeded the agreed credit period</strong>. We kindly request you to review the attached Statement of Account (SOA) and arrange for payment at your earliest convenience to maintain your credit facility in good standing.",
        "urgency_badge": "NOTICE: Payment Past Due Credit Terms",
    },
    "urgent_payment": {
        "template_id": 30,
        "name": "Partner Outstanding: Urgent Payment Reminder",
        "subject": "Urgent Payment Reminder – Overdue Invoices – Obaid Gases LLC",
        "intro_p": "This is an <strong>urgent reminder</strong> regarding outstanding invoices on your account that remain unpaid past their due dates. We kindly request your prompt attention and immediate arrangement for settlement to bring your account up to date and avoid further credit action.",
        "urgency_badge": "URGENT REMINDER: Immediate Payment Required for Overdue Invoices",
    },
    "urgent_supply_hold": {
        "template_id": 29,
        "name": "Partner Outstanding: Urgent Notice (Supply Suspension Warning)",
        "subject": "Urgent Payment Reminder – Overdue Account – Obaid Gases LLC",
        "intro_p": "This is an <strong>urgent reminder</strong> regarding overdue invoices on your account that are significantly past the agreed credit terms. We kindly request you to arrange payment <strong>immediately</strong> to prevent any interruption to your account and to ensure the continuous supply of products and services.",
        "urgency_badge": "CRITICAL: Immediate Payment Required to Avoid Supply Suspension",
    },
}


# Mapping for partner.outstanding.followup_schedule selection values
FOLLOWUP_SCHEDULE_LABELS: Dict[str, str] = {
    "1": "Daily (1d)",
    "7": "Weekly (7d)",
    "15": "Biweekly (15d)",
    "30": "Monthly (30d)",
}


def _extract_credit_and_terms(
    outstanding_rec: Dict[str, Any],
    partners_by_id: Dict[int, Dict[str, Any]],
) -> Dict[str, Any]:
    """Extract credit limit, credit terms (follow-up schedule), and payment terms for a company."""
    partner_ref = outstanding_rec.get("partner_id")
    partner_id = partner_ref[0] if isinstance(partner_ref, (list, tuple)) and partner_ref else None
    partner = partners_by_id.get(partner_id, {}) if partner_id else {}

    raw_limit = partner.get("credit_limit")
    credit_limit = round(float(raw_limit), 2) if raw_limit else 0.0

    sched = outstanding_rec.get("followup_schedule")
    credit_terms = FOLLOWUP_SCHEDULE_LABELS.get(str(sched)) if sched else None

    pt = partner.get("property_payment_term_id")
    payment_terms = pt[1] if isinstance(pt, (list, tuple)) and len(pt) > 1 else None

    return {
        "credit_limit": credit_limit,
        "credit_terms": credit_terms,
        "payment_terms": payment_terms,
    }


class EmailTrackerService:
    """
    Monitors, audits, and verifies email delivery in Odoo for Partner Outstanding Statements.
    Provides support for customized email bodies based on credit period delays.
    """

    def __init__(self, client: Optional[OdooClient] = None):
        self.odoo = client or odoo_client
        self._partner_type_domain_cache: Dict[tuple, List[Any]] = {}

    def _resolve_partner_type_domain(self, partner_type: str = "debtor") -> List[Any]:
        """Inspect partner.outstanding fields once per DB/type to build Debtor/Creditor filter domain."""
        ptype = (partner_type or "debtor").strip().lower()
        if ptype == "all":
            return []

        cache_key = (getattr(self.odoo, "url", ""), getattr(self.odoo, "db", ""), ptype)
        if cache_key in self._partner_type_domain_cache:
            return list(self._partner_type_domain_cache[cache_key])

        keywords = ("debtor", "debitor") if ptype == "debtor" else ("creditor",)
        domain: List[Any] = []
        try:
            fields_meta = self.odoo.execute_kw(
                "partner.outstanding",
                "fields_get",
                [],
                {"attributes": ["type", "string", "selection"]},
            )
            if isinstance(fields_meta, dict):
                for fname, meta in fields_meta.items():
                    if not isinstance(meta, dict):
                        continue
                    ftype = meta.get("type")
                    label = str(meta.get("string") or "").lower()
                    if ftype == "boolean" and any(kw in fname.lower() or kw in label for kw in keywords):
                        domain = [(fname, "=", True)]
                        break
                    if ftype == "selection":
                        for sel in meta.get("selection") or []:
                            if isinstance(sel, (list, tuple)) and len(sel) >= 2:
                                key, sel_label = sel[0], str(sel[1]).lower()
                                if any(kw in str(key).lower() or kw in sel_label for kw in keywords):
                                    domain = [(fname, "=", key)]
                                    break
                        if domain:
                            break
        except Exception as exc:
            logger.debug(f"Could not inspect partner.outstanding {ptype} field: {exc}")

        self._partner_type_domain_cache[cache_key] = domain
        return list(domain)

    def _search_read_all(
        self,
        model: str,
        domain: List[Any],
        fields: List[str],
        order: Optional[str] = None,
        page_size: int = 500,
    ) -> List[Dict[str, Any]]:
        """search_read every matching record, page by page (no silent truncation)."""
        results: List[Dict[str, Any]] = []
        offset = 0
        while True:
            page = self.odoo.search_read(
                model,
                domain=domain,
                fields=fields,
                offset=offset,
                limit=page_size,
                order=order,
            ) or []
            results.extend(page)
            if len(page) < page_size:
                return results
            offset += page_size

    def audit_partner_outstanding_emails(
        self,
        min_balance: float = 0.01,
        target_date: Optional[str] = None,
        min_invoice_age_days: int = 30,
        debitor_only: Optional[bool] = None,
        partner_type: str = "debtor",
    ) -> Dict[str, Any]:
        """
        Audits all customers from the 'Outstanding' screen (`partner.outstanding`).
        - partner_type: 'debtor' (default, customers who owe you), 'creditor' (vendors), or 'all'.
        - Determines whether statements were dispatched in the active statement cycle (defaults to current month).
        - For accounts that have not received an SOA, classifies them as 'unsent' only if they have
          invoices older than 30 days (min_invoice_age_days).
        - Accounts whose invoices are all within 30-day terms are classified as 'current' (within terms).
        """
        effective_type = "all" if debitor_only is False else partner_type
        domain: List[Any] = [("outstanding_amount", ">=", min_balance)]
        domain.extend(self._resolve_partner_type_domain(effective_type))

        # Read every matching account (paged): a fixed cap would drop the smallest
        # balances from the audit and still report "all emails sent".
        recs = self._search_read_all(
            "partner.outstanding",
            domain=domain,
            fields=[
                "id", "name", "partner_id", "email", "mobile",
                "original_amount", "outstanding_amount", "due_amount", "overdue_amount", "outstanding_lines",
                "followup_email", "followup_schedule",
            ],
            order="outstanding_amount desc, id asc",
        )

        total_customers = len(recs)
        res_ids = [r["id"] for r in recs]

        msg_domain: List[Any] = [
            ("model", "=", "partner.outstanding"),
            ("res_id", "in", res_ids),
            ("subject", "ilike", "Outstanding"),
        ]
        # Determine statement cycle / audit period (defaults to 'this_month')
        now = datetime.now()
        current_month_prefix = now.strftime("%Y-%m")
        current_month_start = f"{current_month_prefix}-01 00:00:00"
        today_prefix = now.strftime("%Y-%m-%d")

        period = "this_month"
        if isinstance(target_date, str) and target_date.strip():
            clean = target_date.strip().lower()
            if clean in ("all", "all_time", "history"):
                period = "all"
            elif clean in ("today",):
                period = "today"
            elif clean in ("this_month", "month", "current_month"):
                period = "this_month"
            elif len(clean) in (7, 10) and clean[4] == "-":
                period = clean

        # Query messages for all outstanding customers
        msgs = self._search_read_all(
            "mail.message",
            domain=msg_domain,
            fields=["id", "res_id", "subject", "date", "notification_ids"],
            order="date desc, id desc",
        ) if res_ids else []

        msgs_by_res: Dict[int, List[Dict[str, Any]]] = {}
        notif_ids: List[int] = []
        for m in msgs:
            msgs_by_res.setdefault(m["res_id"], []).append(m)
            notif_ids.extend(m.get("notification_ids") or [])

        notifs: Dict[int, Dict[str, Any]] = {}
        for i in range(0, len(notif_ids), 1000):
            chunk = notif_ids[i:i + 1000]
            notif_records = self.odoo.search_read(
                "mail.notification",
                domain=[("id", "in", chunk)],
                fields=["id", "notification_status", "failure_reason", "failure_type"],
                limit=len(chunk),
            )
            for nr in notif_records:
                notifs[nr["id"]] = nr

        # Also batch fetch any mail.mail exceptions for these partner.outstanding records
        failed_mail_by_res: Dict[int, Dict[str, Any]] = {}
        try:
            failed_mails = self._search_read_all(
                "mail.mail",
                domain=[
                    ("model", "=", "partner.outstanding"),
                    ("res_id", "in", [r["id"] for r in recs]),
                    ("state", "=", "exception"),
                ],
                fields=["id", "res_id", "failure_reason", "date"],
                order="date desc, id desc",
            ) if recs else []
            for fm in failed_mails:
                if fm.get("res_id") and fm["res_id"] not in failed_mail_by_res:
                    failed_mail_by_res[fm["res_id"]] = fm
        except Exception as me:
            logger.warning(f"Could not batch read failed mail.mail records: {me}")

        # Batch fetch all outstanding lines to evaluate invoice age (> 30 days)
        all_line_ids: List[int] = []
        for r in recs:
            all_line_ids.extend(r.get("outstanding_lines") or [])

        lines_by_id: Dict[int, Dict[str, Any]] = {}
        if all_line_ids:
            try:
                for i in range(0, len(all_line_ids), 1000):
                    chunk = all_line_ids[i:i + 1000]
                    line_records = self.odoo.search_read(
                        "partner.outstanding.line",
                        domain=[("id", "in", chunk)],
                        fields=["id", "name", "date", "due_date", "days", "invoice_amount", "outstanding_amount"],
                        limit=len(chunk) + 100,
                    )
                    for lr in line_records:
                        lines_by_id[lr["id"]] = lr
            except Exception as e:
                logger.warning(f"Could not batch read partner.outstanding.line records: {e}")

        today = now.date()
        delivered_list: List[Dict[str, Any]] = []
        failed_list: List[Dict[str, Any]] = []
        not_sent_list: List[Dict[str, Any]] = []
        current_list: List[Dict[str, Any]] = []
        skipped_list: List[Dict[str, Any]] = []

        # Batch load saved SQL recipient routing
        saved_sql_recipients: Dict[int, Dict[str, Any]] = {}
        try:
            for item in recipient_db.list_all_saved_recipients():
                saved_sql_recipients[item["outstanding_id"]] = item
        except Exception as se:
            logger.warning(f"Could not load saved SQL recipient routing: {se}")

        # Batch load credit limit & payment terms from res.partner
        partner_ids = list({
            r["partner_id"][0]
            for r in recs
            if isinstance(r.get("partner_id"), (list, tuple)) and r["partner_id"]
        })
        partners_by_id: Dict[int, Dict[str, Any]] = {}
        if partner_ids:
            try:
                for i in range(0, len(partner_ids), 500):
                    chunk = partner_ids[i:i + 500]
                    partner_records = self.odoo.search_read(
                        "res.partner",
                        domain=[("id", "in", chunk)],
                        fields=["id", "credit_limit", "property_payment_term_id"],
                        limit=len(chunk) + 50,
                    )
                    for pr in partner_records:
                        partners_by_id[pr["id"]] = pr
            except Exception as pe:
                logger.warning(f"Could not batch read res.partner credit/payment terms: {pe}")

        for r in recs:
            rid = r["id"]
            cust_msgs = msgs_by_res.get(rid, [])
            latest_ever = cust_msgs[0] if cust_msgs else None
            partner_ref_id = r["partner_id"][0] if r.get("partner_id") else None
            followup_email = r.get("followup_email")

            # Resolve To and CC emails from SQL if saved, else default auto-split
            sql_item = saved_sql_recipients.get(rid)
            if sql_item:
                cust_to_emails = sql_item["to_emails"]
                cust_cc_emails = sql_item["cc_emails"]
                has_custom_routing = True
            else:
                raw_list = _parse_email_list(r.get("email"))
                cust_to_emails = [raw_list[0]] if raw_list else []
                cust_cc_emails = raw_list[1:] if len(raw_list) > 1 else []
                has_custom_routing = False

            original_amt = float(r.get("original_amount") or 0.0)
            outstanding_amt = float(r.get("outstanding_amount") or 0.0)
            overdue_amt = float(r.get("overdue_amount") or 0.0)
            due_amt = float(r.get("due_amount") or 0.0)
            inv_count = len(r.get("outstanding_lines") or [])
            terms_info = _extract_credit_and_terms(r, partners_by_id)

            # Check if this account is configured to skip SOA
            if skip_service.is_account_skipped(
                outstanding_id=rid,
                partner_id=partner_ref_id,
                name=r.get("name"),
                followup_email=followup_email,
            ):
                skipped_list.append({
                    "outstanding_id": rid,
                    "partner_id": partner_ref_id,
                    "customer_name": r["name"],
                    "email": r["email"] or None,
                    "to_emails": cust_to_emails,
                    "cc_emails": cust_cc_emails,
                    "has_custom_routing": has_custom_routing,
                    "original_amount": round(original_amt, 2),
                    "outstanding_balance": round(outstanding_amt, 2),
                    "overdue_amount": round(overdue_amt, 2),
                    "due_amount": round(due_amt, 2),
                    "invoices_count": inv_count,
                    "is_delivered": False,
                    "status": "skipped",
                    "is_skipped": True,
                    "has_invoice_over_30_days": False,
                    "oldest_invoice_date": None,
                    "oldest_invoice_age_days": 0,
                    "last_email_date": latest_ever["date"] if latest_ever else None,
                    "last_message_date": latest_ever["date"] if latest_ever else None,
                    "last_message_subject": latest_ever["subject"] if latest_ever else None,
                    "reason": "SOA skipped for this account (Follow-up email disabled)",
                    **terms_info,
                })
                continue

            # Filter messages belonging to the active statement period
            if period == "this_month":
                period_msgs = [m for m in cust_msgs if (m.get("date") or "") >= current_month_start]
            elif period == "today":
                period_msgs = [m for m in cust_msgs if (m.get("date") or "").startswith(today_prefix)]
            elif period == "all":
                period_msgs = cust_msgs
            else:
                # Specific date YYYY-MM-DD or month YYYY-MM
                period_msgs = [m for m in cust_msgs if (m.get("date") or "").startswith(period)]


            # Calculate invoice age across open lines
            cust_line_ids = r.get("outstanding_lines") or []
            cust_lines = [lines_by_id[lid] for lid in cust_line_ids if lid in lines_by_id]

            oldest_invoice_days = 0
            oldest_invoice_date: Optional[str] = None
            has_invoice_over_age = False

            for line in cust_lines:
                raw_d = line.get("date")
                if raw_d:
                    try:
                        clean_d = str(raw_d)[:10]
                        dt = datetime.strptime(clean_d, "%Y-%m-%d").date()
                        age = (today - dt).days
                        if age > oldest_invoice_days:
                            oldest_invoice_days = age
                            oldest_invoice_date = clean_d
                        if age > min_invoice_age_days:
                            has_invoice_over_age = True
                    except Exception:
                        pass

                # If days remaining is negative, line is overdue
                days_rem = line.get("days")
                if days_rem is not None and days_rem < 0:
                    has_invoice_over_age = True

            # If partner has overdue amount > 0, they have open dues past credit terms
            if overdue_amt > 0.01:
                has_invoice_over_age = True
                if oldest_invoice_days < (min_invoice_age_days + 1):
                    oldest_invoice_days = max(oldest_invoice_days, min_invoice_age_days + 1)

            if not period_msgs:
                # Customer was NOT sent a statement in the audited period
                if has_invoice_over_age:
                    # Overdue or invoice > 30 days old: flag as Unsent (Needs Dispatch)
                    reason = f"Invoice > {min_invoice_age_days}d old"
                    if not r["email"]:
                        reason = "Missing email address in Odoo"
                    elif latest_ever:
                        last_d = latest_ever["date"].split(" ")[0] if latest_ever.get("date") else "earlier"
                        reason = f"Invoice > {min_invoice_age_days}d old ({oldest_invoice_days}d) – Not sent this month (Last: {last_d})"
                    else:
                        reason = f"Invoice > {min_invoice_age_days}d old ({oldest_invoice_days}d) – Never sent"

                    not_sent_list.append({
                        "outstanding_id": rid,
                        "partner_id": r["partner_id"][0] if r.get("partner_id") else None,
                        "customer_name": r["name"],
                        "email": r["email"] or None,
                        "to_emails": cust_to_emails,
                        "cc_emails": cust_cc_emails,
                        "has_custom_routing": has_custom_routing,
                        "original_amount": round(original_amt, 2),
                        "outstanding_balance": round(outstanding_amt, 2),
                        "overdue_amount": round(overdue_amt, 2),
                        "due_amount": round(due_amt, 2),
                        "invoices_count": inv_count,
                        "is_delivered": False,
                        "status": "unsent",
                        "has_invoice_over_30_days": True,
                        "oldest_invoice_date": oldest_invoice_date,
                        "oldest_invoice_age_days": oldest_invoice_days,
                        "last_email_date": latest_ever["date"] if latest_ever else None,
                        "last_message_date": latest_ever["date"] if latest_ever else None,
                        "last_message_subject": latest_ever["subject"] if latest_ever else None,
                        "reason": reason,
                        **terms_info,
                    })
                else:
                    # All invoices are within 30-day terms (< 30 days old): classify as Current
                    age_str = f"{oldest_invoice_days}d" if oldest_invoice_days > 0 else "recent"
                    current_list.append({
                        "outstanding_id": rid,
                        "partner_id": r["partner_id"][0] if r.get("partner_id") else None,
                        "customer_name": r["name"],
                        "email": r["email"] or None,
                        "to_emails": cust_to_emails,
                        "cc_emails": cust_cc_emails,
                        "has_custom_routing": has_custom_routing,
                        "original_amount": round(original_amt, 2),
                        "outstanding_balance": round(outstanding_amt, 2),
                        "overdue_amount": round(overdue_amt, 2),
                        "due_amount": round(due_amt, 2),
                        "invoices_count": inv_count,
                        "is_delivered": False,
                        "status": "current",
                        "has_invoice_over_30_days": False,
                        "oldest_invoice_date": oldest_invoice_date,
                        "oldest_invoice_age_days": oldest_invoice_days,
                        "last_email_date": latest_ever["date"] if latest_ever else None,
                        "last_message_date": latest_ever["date"] if latest_ever else None,
                        "last_message_subject": latest_ever["subject"] if latest_ever else None,
                        "reason": f"Within 30-day terms (Oldest invoice: {age_str})",
                        **terms_info,
                    })
            else:
                latest = period_msgs[0]
                nids = latest.get("notification_ids") or []
                statuses = [notifs[nid]["notification_status"] for nid in nids if nid in notifs]
                fail_reasons = [notifs[nid]["failure_reason"] for nid in nids if notifs.get(nid, {}).get("failure_reason")]

                mail_err = failed_mail_by_res.get(rid)
                if mail_err and mail_err.get("failure_reason") and not fail_reasons:
                    fail_reasons.append(mail_err["failure_reason"])

                status_label = statuses[0] if statuses else "sent"
                is_failed = any(s in ("exception", "bounce") for s in statuses) or bool(mail_err)

                item_info = {
                    "outstanding_id": rid,
                    "partner_id": r["partner_id"][0] if r.get("partner_id") else None,
                    "customer_name": r["name"],
                    "email": r["email"],
                    "to_emails": cust_to_emails,
                    "cc_emails": cust_cc_emails,
                    "has_custom_routing": has_custom_routing,
                    "original_amount": round(original_amt, 2),
                    "outstanding_balance": round(outstanding_amt, 2),
                    "overdue_amount": round(overdue_amt, 2),
                    "due_amount": round(due_amt, 2),
                    "invoices_count": inv_count,
                    "is_delivered": not is_failed,
                    "has_invoice_over_30_days": has_invoice_over_age,
                    "oldest_invoice_date": oldest_invoice_date,
                    "oldest_invoice_age_days": oldest_invoice_days,
                    "last_email_date": latest["date"],
                    "last_message_date": latest["date"],
                    "subject": latest["subject"],
                    "last_message_subject": latest["subject"],
                    "status": "failed" if is_failed else "delivered",
                    "failure_reason": fail_reasons[0] if fail_reasons else None,
                    **terms_info,
                }

                if is_failed:
                    failed_list.append(item_info)
                else:
                    delivered_list.append(item_info)

        all_sent = (len(failed_list) == 0 and len(not_sent_list) == 0)

        period_desc = (
            f"This Month ({now.strftime('%B %Y')})"
            if period == "this_month"
            else f"Today ({today_prefix})"
            if period == "today"
            else "All-Time History"
            if period == "all"
            else f"Period ({period})"
        )

        return {
            "check_timestamp": datetime.now().isoformat(),
            "target_date": period,
            "period": period,
            "period_label": period_desc,
            "min_invoice_age_days": min_invoice_age_days,
            "all_emails_sent": all_sent,
            "summary": {
                "total_outstanding_customers": total_customers,
                "successfully_delivered_count": len(delivered_list),
                "failed_bounced_count": len(failed_list),
                "not_sent_count": len(not_sent_list),
                "current_within_terms_count": len(current_list),
                "skipped_count": len(skipped_list),
                "delivery_rate_percentage": round((len(delivered_list) / (len(delivered_list) + len(not_sent_list) + len(failed_list)) * 100), 1) if (len(delivered_list) + len(not_sent_list) + len(failed_list)) > 0 else 100.0,
            },
            "status_verdict": (
                f"ALL SENT: Every customer with invoices > {min_invoice_age_days}d old was emailed for {period_desc}."
                if all_sent
                else f"CYCLE STATUS ({period_desc}): {len(delivered_list)} delivered, {len(not_sent_list)} unsent (>30d), {len(current_list)} within terms (<30d), {len(skipped_list)} skipped, {len(failed_list)} failed."
            ),
            "delivered_customers": delivered_list,
            "failed_customers": failed_list,
            "not_sent_customers": not_sent_list,
            "current_customers": current_list,
            "skipped_customers": skipped_list,
        }

    def render_customized_html_body(
        self,
        partner_name: str,
        outstanding_amount: float,
        reminder_level: str = "credit_exceeded",
        custom_note: Optional[str] = None,
    ) -> str:
        """
        Renders an HTML email body customized to the customer's credit delay level.
        Preserves Obaid Gases LLC branding, typography, and sign-off.
        """
        config = REMINDER_TEMPLATES.get(reminder_level, REMINDER_TEMPLATES["credit_exceeded"])
        intro_text = config["intro_p"]
        badge_html = ""
        if config["urgency_badge"]:
            if reminder_level == "urgent_supply_hold":
                badge_color = "#C53030"
                badge_bg = "#FFF5F5"
            elif reminder_level in ("urgent_payment", "urgent_payment_reminder", "urgent"):
                badge_color = "#C2410C"
                badge_bg = "#FFF7ED"
            elif reminder_level in ("pending_payment", "pending_payment_reminder", "pending"):
                badge_color = "#0369A1"
                badge_bg = "#F0F9FF"
            else:
                badge_color = "#C05621"
                badge_bg = "#FFFAF0"
            badge_html = f"""
            <div style="background-color: {badge_bg}; border-left: 4px solid {badge_color}; padding: 10px 14px; margin-bottom: 14px; font-size: 13px; font-weight: bold; color: {badge_color};">
                {config["urgency_badge"]}
            </div>
            """

        note_html = ""
        if custom_note:
            note_html = f"""
            <br/>
            <div style="background-color: #EBF8FF; border-left: 4px solid #3182CE; padding: 10px 14px; margin: 10px 0; font-size: 13px; color: #2B6CB0;">
                <strong>Special Note from Accounts:</strong><br/>
                {custom_note}
            </div>
            """

        # Format partner name greeting (handles both resolved partner name and QWeb tag)
        greeting_line = f"Dear {partner_name},"

        return f"""<div style="margin: 2px; padding: 2px;" data-oe-version="1.2">
    {badge_html}
    <p style="margin: 2px; padding: 2px; font-size: 14px;">
        {greeting_line}
        <br/><br/>
    </p>
    <p style="margin: 2px; padding: 2px; font-size: 14px;">
        Greetings from&nbsp;<strong>Obaid Gases LLC</strong>.
    </p>
    <br/>
    <p style="margin: 2px; padding: 2px; font-size: 14px;">
        {intro_text}
    </p>
    {note_html}
    <br/>
    <p style="margin: 2px; padding: 2px; font-size: 14px;">
        If there are any discrepancies or if you require further clarification, please do not hesitate to contact our Finance Department.
    </p>
    <br/>
    <p style="margin: 2px; padding: 2px; font-size: 14px;">
        We appreciate your continued business and prompt cooperation.
    </p>
    <br/>
    <div>
        <p style="margin: 16px 0 2px 0; font-size: 14px; line-height: 1.5; color: #495057;">
            Best regards,<br/>
            <strong>Rahul A B,</strong><br/>
            Finance Department,<br/>
            <strong>Obaid Gases LLC</strong><br/>
            +971523535577<br/>
            <a href="https://www.obaidgases.com" style="color: #008f8c; text-decoration: none;">https://www.obaidgases.com</a>
        </p>
    </div>
</div>"""

    def send_customized_statement_email(
        self,
        outstanding_id: int,
        reminder_level: str = "credit_exceeded",
        custom_subject: Optional[str] = None,
        custom_note: Optional[str] = None,
        recipient_email_override: Optional[str] = None,
        to_emails: Optional[Union[List[str], str]] = None,
        cc_emails: Optional[Union[List[str], str]] = None,
        force_send: bool = True,
        bypass_skip: bool = False,
    ) -> Dict[str, Any]:
        """
        Send a customized Statement of Account email to a customer with an updated body
        matching their credit delay severity.
        Supports multiple 'To' and multiple 'CC' recipients.
        Uses Odoo 18's mail.template.send_mail which natively attaches Report 627 (PDF)
        and sends via Odoo's SMTP mail server.
        """
        # 1. Fetch partner.outstanding record
        recs = self.odoo.search_read(
            "partner.outstanding",
            domain=[("id", "=", outstanding_id)],
            fields=["id", "name", "partner_id", "email", "outstanding_amount", "overdue_amount", "followup_email"],
            limit=1,
        )
        if not recs:
            raise ValueError(f"partner.outstanding ID {outstanding_id} not found.")

        rec = recs[0]
        partner_ref_id = rec["partner_id"][0] if rec.get("partner_id") else None

        # Guard: check if account is configured to skip SOA
        if not bypass_skip and skip_service.is_account_skipped(
            outstanding_id=outstanding_id,
            partner_id=partner_ref_id,
            name=rec.get("name"),
            followup_email=rec.get("followup_email"),
        ):
            raise ValueError(
                f"Account '{rec['name']}' (#{outstanding_id}) is configured to skip SOA. Email dispatch was prevented."
            )

        # Resolve To and CC lists
        to_list: List[str] = []
        cc_list: List[str] = []

        if to_emails:
            to_list = _parse_email_list(to_emails)
        elif recipient_email_override:
            to_list = _parse_email_list(recipient_email_override)
        else:
            # Check SQL database for saved customer routing preference
            saved_sql = recipient_db.get_recipients(outstanding_id)
            if saved_sql and saved_sql.get("to_emails"):
                to_list = saved_sql["to_emails"]
                if cc_emails is None:
                    cc_list = saved_sql.get("cc_emails", [])
            else:
                raw_emails = _parse_email_list(rec.get("email"))
                if cc_emails is not None:
                    # CC was explicitly supplied, so existing raw_emails stay in To
                    to_list = raw_emails
                else:
                    # Smart auto-split by default: 1st email -> To, remaining -> CC
                    to_list = [raw_emails[0]] if raw_emails else []
                    cc_list = raw_emails[1:] if len(raw_emails) > 1 else []

        if cc_emails is not None:
            cc_list = _parse_email_list(cc_emails)

        # Deduplicate CC so no email is both in To and CC
        to_lower = {e.lower() for e in to_list}
        cc_list = [e for e in cc_list if e.lower() not in to_lower]

        if not to_list:
            raise ValueError(f"No recipient email found for {rec['name']} (ID {outstanding_id}).")

        # Persist to SQL if explicit To or CC was specified for this dispatch
        if to_emails or cc_emails is not None:
            try:
                recipient_db.save_recipients(
                    outstanding_id=outstanding_id,
                    partner_id=partner_ref_id,
                    customer_name=rec["name"],
                    to_emails=to_list,
                    cc_emails=cc_list,
                )
            except Exception as se:
                logger.warning(f"Could not persist recipient routing to SQL: {se}")

        to_str = ", ".join(to_list)
        cc_str = ", ".join(cc_list) if cc_list else False

        # 2. Determine subject & template
        if reminder_level in ("urgent", "urgent_payment_reminder"):
            reminder_level = "urgent_payment"
        elif reminder_level in ("pending", "pending_payment_reminder"):
            reminder_level = "pending_payment"

        template_cfg = REMINDER_TEMPLATES.get(reminder_level, REMINDER_TEMPLATES["credit_exceeded"])
        template_id = self._resolve_template_id(template_cfg)
        subject = custom_subject or template_cfg["subject"]

        # 3. Dispatch using Odoo 18 native mail.template.send_mail
        # In Odoo 18:
        # - mail.template.send_mail automatically renders Report 627 (SOA PDF) internally on the server
        # - It attaches the PDF to the email automatically
        # - It wraps the email in mail.mail_notification_light (white card with Obaid Gases logo)
        # - auto_delete: False preserves the email in Odoo's mail records and partner chatter
        # - It returns the integer mail_id (preventing XML-RPC None-marshaling faults)
        body_html = self.render_customized_html_body(
            partner_name=rec["name"],
            outstanding_amount=rec["outstanding_amount"],
            reminder_level=reminder_level,
            custom_note=custom_note,
        )

        email_values: Dict[str, Any] = {
            "subject": subject,
            "body_html": body_html,
            "reply_to": "finance@obaidgases.com",
            "email_to": to_str,
            "email_cc": cc_str,
            "recipient_ids": [(5, 0, 0)],
            "auto_delete": False,
        }

        logger.info(
            f"Sending SOA email for '{rec['name']}' (Outstanding ID: {outstanding_id}) "
            f"To: [{to_str}] | CC: [{cc_str or 'None'}] using template ID {template_id}..."
        )

        mail_id = self.odoo.execute_kw(
            "mail.template",
            "send_mail",
            [template_id, outstanding_id],
            {
                "force_send": force_send,
                "email_values": email_values,
            }
        )

        recipient_summary = to_str
        if cc_str:
            recipient_summary += f" (CC: {cc_str})"

        return {
            "status": "sent",
            "outstanding_id": outstanding_id,
            "customer_name": rec["name"],
            "recipient_email": to_str,
            "to_emails": to_list,
            "cc_emails": cc_list,
            "mail_id": mail_id,
            "subject": subject,
            "reminder_level": reminder_level,
            "outstanding_balance": rec["outstanding_amount"],
            "message": f"Successfully sent customized {reminder_level} statement to {rec['name']} ({recipient_summary}).",
        }

    def _find_outstanding_template(self, cfg: Dict[str, Any]) -> Optional[int]:
        """
        Find a partner.outstanding mail.template for this reminder config: by name first
        (IDs differ between databases and after registration), then by the configured
        ID, but only if that record really is a partner.outstanding template.
        """
        found = self.odoo.search_read(
            "mail.template",
            domain=[("name", "=", cfg["name"]), ("model", "=", "partner.outstanding")],
            fields=["id"],
            limit=1,
        )
        if found:
            return found[0]["id"]
        if cfg.get("template_id"):
            found = self.odoo.search_read(
                "mail.template",
                domain=[("id", "=", cfg["template_id"]), ("model", "=", "partner.outstanding")],
                fields=["id"],
                limit=1,
            )
            if found:
                return found[0]["id"]
        return None

    def _resolve_template_id(self, template_cfg: Dict[str, Any]) -> int:
        """
        Resolve the mail.template to send with on the active database. Never sends with a
        template bound to another model: send_mail would render it against an unrelated
        record that happens to share the outstanding ID.
        """
        template_id = self._find_outstanding_template(template_cfg)
        if template_id:
            return template_id
        standard = REMINDER_TEMPLATES["standard"]
        if template_cfg is not standard:
            logger.warning(
                f"Template '{template_cfg['name']}' not found for partner.outstanding; "
                f"falling back to '{standard['name']}'."
            )
            template_id = self._find_outstanding_template(standard)
            if template_id:
                return template_id
        raise ValueError(
            "No Outstanding Statement mail template for partner.outstanding was found in this Odoo database. "
            "Register the templates (POST /api/v1/emails/register-odoo-templates) and try again."
        )

    def _resolve_statement_report_ids(self) -> List[int]:
        """IDs of the partner.outstanding PDF report(s) to attach (report 627 on the original DB)."""
        try:
            reports = self.odoo.search_read(
                "ir.actions.report",
                domain=[("id", "=", 627), ("model", "=", "partner.outstanding")],
                fields=["id"],
                limit=1,
            )
            if not reports:
                reports = self.odoo.search_read(
                    "ir.actions.report",
                    domain=[("model", "=", "partner.outstanding"), ("report_type", "=", "qweb-pdf")],
                    fields=["id"],
                    limit=1,
                )
            return [r["id"] for r in reports]
        except Exception as e:
            logger.warning(f"Could not resolve partner.outstanding statement report: {e}")
            return []

    def register_odoo_mail_templates(self) -> Dict[str, Any]:
        """
        Creates the additional reminder templates permanently inside Odoo's mail.template model
        so they are available in Odoo's dropdown menu as well.
        """
        report_template_ids = self._resolve_statement_report_ids()  # Outstanding Statement PDF report
        created = []

        for level, cfg in REMINDER_TEMPLATES.items():
            if level == "standard":
                continue  # Template 25 already exists for standard

            # Check if template with this name already exists
            existing = self.odoo.search_read(
                "mail.template",
                domain=[("name", "=", cfg["name"]), ("model", "=", "partner.outstanding")],
                fields=["id"],
                limit=1,
            )
            sample_body = self.render_customized_html_body(
                partner_name='<t t-esc="object.partner_id.name or object.name"/>',
                outstanding_amount=0.0,
                reminder_level=level,
            )

            vals = {
                "name": cfg["name"],
                "model_id": self.odoo.search_read("ir.model", [("model", "=", "partner.outstanding")], ["id"])[0]["id"],
                "subject": cfg["subject"],
                "body_html": sample_body,
                "partner_to": "{{ object.partner_id.id }}",
                "reply_to": "finance@obaidgases.com",
                "report_template_ids": [(6, 0, report_template_ids)],
                "auto_delete": False,
            }
            if existing:
                self.odoo.execute_kw("mail.template", "write", [[existing[0]["id"]], vals])
                created.append({"level": level, "name": cfg["name"], "id": existing[0]["id"], "status": "updated"})
                continue

            new_id = self.odoo.execute_kw("mail.template", "create", [vals])
            created.append({"level": level, "name": cfg["name"], "id": new_id, "status": "created"})

        return {"status": "success", "templates": created}

    def retry_failed_emails(self) -> Dict[str, Any]:
        """Reset failed emails in Odoo and trigger immediate send."""
        domain: List[Any] = [("state", "=", "exception")]
        records = self.odoo.search_read("mail.mail", domain=domain, fields=["id"], limit=200)
        mail_ids = [r["id"] for r in records]

        if not mail_ids:
            return {"retried_count": 0, "message": "No failed emails found in exception state."}

        self.odoo.execute_kw("mail.mail", "write", [mail_ids, {"state": "outgoing", "failure_reason": False}])
        self.odoo.execute_kw("mail.mail", "send", [mail_ids])
        return {"retried_count": len(mail_ids), "mail_ids": mail_ids, "message": f"Retried {len(mail_ids)} emails."}

    def flush_outgoing_queue(self) -> Dict[str, Any]:
        """Force Odoo to process pending outgoing mail queue."""
        try:
            self.odoo.execute_kw("mail.mail", "process_email_queue", [])
            return {"success": True, "message": "Triggered Odoo mail queue processing successfully."}
        except Exception:
            outgoing = self.odoo.search_read("mail.mail", domain=[("state", "=", "outgoing")], fields=["id"], limit=100)
            ids = [r["id"] for r in outgoing]
            if ids:
                self.odoo.execute_kw("mail.mail", "send", [ids])
                return {"success": True, "message": f"Directly sent {len(ids)} outgoing emails."}
            return {"success": True, "message": "No outgoing emails pending in queue."}

    def update_customer_emails(
        self,
        outstanding_id: int,
        to_emails: List[str],
        cc_emails: Optional[List[str]] = None,
    ) -> Dict[str, Any]:
        """
        Updates the stored email string in Odoo (partner.outstanding and res.partner)
        preserving the specified order (To emails first, followed by CC emails).
        """
        recs = self.odoo.search_read(
            "partner.outstanding",
            domain=[("id", "=", outstanding_id)],
            fields=["id", "name", "partner_id", "email"],
            limit=1,
        )
        if not recs:
            raise ValueError(f"partner.outstanding ID {outstanding_id} not found.")

        rec = recs[0]
        cleaned_to = _parse_email_list(to_emails)
        cleaned_cc = _parse_email_list(cc_emails or [])
        to_lower = {e.lower() for e in cleaned_to}
        cleaned_cc = [e for e in cleaned_cc if e.lower() not in to_lower]

        all_ordered = cleaned_to + cleaned_cc
        combined_email_str = ";".join(all_ordered)
        partner_ref_id = rec["partner_id"][0] if rec.get("partner_id") else None

        # 1. Save in SQL database (SQLite)
        sql_record = recipient_db.save_recipients(
            outstanding_id=outstanding_id,
            partner_id=partner_ref_id,
            customer_name=rec["name"],
            to_emails=cleaned_to,
            cc_emails=cleaned_cc,
        )

        # 2. Update partner.outstanding in Odoo
        self.odoo.execute_kw(
            "partner.outstanding",
            "write",
            [[outstanding_id], {"email": combined_email_str}],
        )

        # 3. Update linked res.partner in Odoo if available
        if partner_ref_id:
            try:
                self.odoo.execute_kw(
                    "res.partner",
                    "write",
                    [[partner_ref_id], {"email": combined_email_str}],
                )
            except Exception as e:
                logger.warning(f"Could not update res.partner #{partner_ref_id} email: {e}")

        # 4. Post internal audit note in Odoo Chatter
        chatter_msg = (
            f"<p><strong>SOA Email Routing Configured:</strong><br/>"
            f"<b>TO ({len(cleaned_to)}):</b> {', '.join(cleaned_to) if cleaned_to else 'None'}<br/>"
            f"<b>CC ({len(cleaned_cc)}):</b> {', '.join(cleaned_cc) if cleaned_cc else 'None'}</p>"
        )
        try:
            self.odoo.execute_kw(
                "partner.outstanding",
                "message_post",
                [outstanding_id],
                {"body": chatter_msg, "message_type": "comment", "subtype_xmlid": "mail.mt_note"},
            )
        except Exception as e:
            logger.warning(f"Could not post chatter note on partner.outstanding: {e}")

        if partner_ref_id:
            try:
                self.odoo.execute_kw(
                    "res.partner",
                    "message_post",
                    [partner_ref_id],
                    {"body": chatter_msg, "message_type": "comment", "subtype_xmlid": "mail.mt_note"},
                )
            except Exception as e:
                logger.warning(f"Could not post chatter note on res.partner: {e}")

        logger.info(
            f"Updated emails in SQL and Odoo for '{rec['name']}' (Outstanding ID: {outstanding_id}): "
            f"To: [{', '.join(cleaned_to)}] | CC: [{', '.join(cleaned_cc)}]"
        )

        return {
            "success": True,
            "outstanding_id": outstanding_id,
            "customer_name": rec["name"],
            "email": combined_email_str,
            "to_emails": cleaned_to,
            "cc_emails": cleaned_cc,
            "sql_saved": True,
            "odoo_saved": True,
            "message": f"Saved in SQL and Odoo for {rec['name']} ({len(cleaned_to)} To, {len(cleaned_cc)} CC).",
        }

    def get_customer_outstanding_lines(self, outstanding_id: int) -> Dict[str, Any]:
        """
        Retrieves the itemized breakdown of unpaid invoices/bills for a customer on credit.
        """
        recs = self.odoo.search_read(
            "partner.outstanding",
            domain=[("id", "=", outstanding_id)],
            fields=[
                "id", "name", "partner_id", "original_amount", "outstanding_amount",
                "due_amount", "overdue_amount", "email", "outstanding_lines", "followup_schedule",
            ],
            limit=1,
        )
        if not recs:
            raise ValueError(f"partner.outstanding ID {outstanding_id} not found.")

        rec = recs[0]
        partners_by_id: Dict[int, Dict[str, Any]] = {}
        if isinstance(rec.get("partner_id"), (list, tuple)) and rec["partner_id"]:
            try:
                pid = rec["partner_id"][0]
                partner_recs = self.odoo.search_read(
                    "res.partner",
                    domain=[("id", "=", pid)],
                    fields=["id", "credit_limit", "property_payment_term_id"],
                    limit=1,
                )
                if partner_recs:
                    partners_by_id[pid] = partner_recs[0]
            except Exception as pe:
                logger.warning(f"Could not read res.partner terms for outstanding ID {outstanding_id}: {pe}")
        terms_info = _extract_credit_and_terms(rec, partners_by_id)
        line_ids = rec.get("outstanding_lines") or []
        invoices = []
        payments = []
        total_payments = 0.0
        total_invoiced_pending = 0.0

        if line_ids:
            lines_data = self.odoo.search_read(
                "partner.outstanding.line",
                domain=[("id", "in", line_ids)],
                fields=["id", "name", "date", "due_date", "invoice_amount", "outstanding_amount", "days"],
                order="due_date asc, id asc",
            )
            for ld in lines_data:
                inv_amt = float(ld.get("invoice_amount") or 0.0)
                out_amt = float(ld.get("outstanding_amount") or 0.0)
                name_str = str(ld.get("name") or "")

                is_payment = (
                    inv_amt < 0
                    or out_amt < 0
                    or name_str.startswith(("PBNK", "PCSH", "PAY", "BNK", "CSH"))
                )

                if is_payment:
                    pay_amt = abs(out_amt if out_amt != 0 else inv_amt)
                    total_payments += pay_amt
                    method = (
                        "Bank Transfer"
                        if "PBNK" in name_str or "BNK" in name_str
                        else ("Cash" if "PCSH" in name_str or "CSH" in name_str else "Payment")
                    )
                    payments.append({
                        "id": ld["id"],
                        "payment_number": name_str or f"PAY#{ld['id']}",
                        "payment_date": ld.get("date") or ld.get("due_date") or "",
                        "date": ld.get("date") or ld.get("due_date") or "",
                        "amount": round(pay_amt, 2),
                        "outstanding_amount": round(out_amt, 2),
                        "days": ld.get("days") or 0,
                        "method": method,
                    })
                else:
                    days_raw = ld.get("days") or 0
                    is_overdue = days_raw < 0
                    days_overdue = abs(days_raw) if is_overdue else 0
                    total_invoiced_pending += out_amt
                    invoices.append({
                        "id": ld["id"],
                        "invoice_number": name_str or f"INV#{ld['id']}",
                        "invoice_date": ld.get("date") or "",
                        "due_date": ld.get("due_date") or "",
                        "invoice_amount": inv_amt,
                        "outstanding_amount": out_amt,
                        "is_overdue": is_overdue,
                        "days_overdue": days_overdue,
                    })

        total_outstanding = float(rec.get("outstanding_amount") or 0.0)

        # Monthly aggregation of pending dues (invoices only; payments excluded from monthly buckets)
        monthly_map: Dict[str, Dict[str, Any]] = {}
        for line in invoices:
            raw_date = line.get("invoice_date") or line.get("due_date") or ""
            if raw_date and len(raw_date) >= 7:
                month_key = raw_date[:7]
                try:
                    dt = datetime.strptime(month_key, "%Y-%m")
                    month_label = dt.strftime("%B %Y")
                except Exception:
                    month_label = month_key
            else:
                month_key = "unknown"
                month_label = "Unspecified Date"

            if month_key not in monthly_map:
                monthly_map[month_key] = {
                    "month_key": month_key,
                    "month_label": month_label,
                    "total_pending": 0.0,
                    "total_invoiced": 0.0,
                    "overdue_pending": 0.0,
                    "current_pending": 0.0,
                    "invoices_count": 0,
                    "unpaid_invoices_count": 0,
                    "invoices": [],
                }

            entry = monthly_map[month_key]
            entry["total_pending"] += line["outstanding_amount"]
            entry["total_invoiced"] += line["invoice_amount"]
            if line["is_overdue"]:
                entry["overdue_pending"] += line["outstanding_amount"]
            else:
                entry["current_pending"] += line["outstanding_amount"]
            entry["invoices_count"] += 1
            entry["unpaid_invoices_count"] += 1
            entry["invoices"].append(line)

        monthly_breakdown = sorted(monthly_map.values(), key=lambda x: x["month_key"], reverse=True)
        base_calc_total = total_invoiced_pending if total_invoiced_pending > 0 else (total_outstanding if total_outstanding > 0 else 1.0)
        for m in monthly_breakdown:
            m["total_pending"] = round(m["total_pending"], 2)
            m["total_invoiced"] = round(m["total_invoiced"], 2)
            m["overdue_pending"] = round(m["overdue_pending"], 2)
            m["current_pending"] = round(m["current_pending"], 2)
            m["percentage_of_total"] = (
                round((m["total_pending"] / base_calc_total * 100), 1) if base_calc_total > 0 else 0.0
            )

        return {
            "outstanding_id": outstanding_id,
            "customer_name": rec["name"],
            "email": rec.get("email"),
            "original_amount": float(rec.get("original_amount") or 0.0),
            "outstanding_amount": total_outstanding,
            "total_outstanding": total_outstanding,
            "due_amount": float(rec.get("due_amount") or 0.0),
            "overdue_amount": float(rec.get("overdue_amount") or 0.0),
            "total_overdue": float(rec.get("overdue_amount") or 0.0),
            "invoiced_pending": round(total_invoiced_pending, 2),
            "total_payments": round(total_payments, 2),
            "invoices": invoices,
            "payments": payments,
            "monthly_breakdown": monthly_breakdown,
            **terms_info,
        }


email_tracker_service = EmailTrackerService()
