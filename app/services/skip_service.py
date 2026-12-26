import json
import logging
import os
from datetime import datetime
from typing import List, Dict, Any, Optional
from app.config import settings
from app.services.instance_scope import adopt_legacy_file, scoped_data_path

logger = logging.getLogger("app.services.skip_service")

LEGACY_DATA_FILE_NAME = "skipped_accounts.json"


class SkipService:
    """
    Manages accounts excluded / skipped from Statement of Account (SOA) emails.
    Synchronizes both with local persistent registry and Odoo's native 'followup_email' flag.
    """

    def __init__(self, data_file: Optional[str] = None):
        self._explicit_data_file = data_file
        if data_file:
            self._ensure_storage()

    @property
    def data_file(self) -> str:
        """
        One registry per Odoo instance/DB: outstanding and partner IDs repeat across
        databases, so a shared file would skip unrelated accounts on other instances.
        """
        if self._explicit_data_file:
            return self._explicit_data_file
        return scoped_data_path(LEGACY_DATA_FILE_NAME)

    def _ensure_storage(self) -> None:
        os.makedirs(os.path.dirname(self.data_file), exist_ok=True)
        if not self._explicit_data_file:
            adopt_legacy_file(os.path.join(settings.DATA_DIR, LEGACY_DATA_FILE_NAME), self.data_file)
        if not os.path.exists(self.data_file):
            with open(self.data_file, "w", encoding="utf-8") as f:
                json.dump([], f, indent=2)

    def load_skipped_accounts(self) -> List[Dict[str, Any]]:
        self._ensure_storage()
        try:
            with open(self.data_file, "r", encoding="utf-8") as f:
                data = json.load(f)
                if isinstance(data, list):
                    return data
                return []
        except Exception as e:
            logger.error(f"Failed to read skipped accounts file {self.data_file}: {e}")
            return []

    def save_skipped_accounts(self, accounts: List[Dict[str, Any]]) -> None:
        self._ensure_storage()
        try:
            with open(self.data_file, "w", encoding="utf-8") as f:
                json.dump(accounts, f, indent=2)
        except Exception as e:
            logger.error(f"Failed to write skipped accounts file {self.data_file}: {e}")

    def is_account_skipped(
        self,
        outstanding_id: Optional[int] = None,
        partner_id: Optional[int] = None,
        name: Optional[str] = None,
        followup_email: Optional[bool] = None,
    ) -> bool:
        """
        Returns True if the account is flagged to skip SOA.
        An account is skipped if:
        1. 'followup_email' on partner.outstanding is False (Send Email unchecked in Odoo)
        2. Its outstanding_id, partner_id, or name is in the persistent skipped accounts registry
        3. Its name/id is in the SOA_SKIPPED_ACCOUNTS environment variable
        """
        # 1. Native Odoo Send Email flag check
        if followup_email is False:
            return True

        # 2. Environment variable override check (comma-separated IDs or names)
        env_skipped = os.environ.get("SOA_SKIPPED_ACCOUNTS", "")
        if env_skipped:
            tokens = [t.strip().lower() for t in env_skipped.split(",") if t.strip()]
            if outstanding_id is not None and str(outstanding_id) in tokens:
                return True
            if partner_id is not None and str(partner_id) in tokens:
                return True
            if name and name.strip().lower() in tokens:
                return True

        # 3. Local persistent registry check
        skipped_list = self.load_skipped_accounts()
        for item in skipped_list:
            if outstanding_id is not None and item.get("outstanding_id") == outstanding_id:
                return True
            if partner_id is not None and item.get("partner_id") == partner_id:
                return True
            if name and item.get("name") and item["name"].strip().lower() == name.strip().lower():
                return True

        return False

    def skip_account(
        self,
        outstanding_id: int,
        reason: Optional[str] = None,
        partner_id: Optional[int] = None,
        name: Optional[str] = None,
        email: Optional[str] = None,
        sync_odoo: bool = True,
        odoo_client: Optional[Any] = None,
    ) -> Dict[str, Any]:
        """
        Marks an account to skip SOA. Updates Odoo's followup_email field to False
        and records in local persistent registry.
        """
        from app.odoo.client import odoo_client as default_odoo_client
        client = odoo_client or default_odoo_client

        # Fetch Odoo details if not provided
        if not name or not email or partner_id is None:
            try:
                recs = client.search_read(
                    "partner.outstanding",
                    domain=[("id", "=", outstanding_id)],
                    fields=["id", "name", "partner_id", "email", "outstanding_amount", "followup_email"],
                    limit=1,
                )
                if recs:
                    r = recs[0]
                    name = name or r.get("name")
                    email = email or r.get("email")
                    if partner_id is None and r.get("partner_id"):
                        partner_id = r["partner_id"][0]
            except Exception as e:
                logger.warning(f"Could not read details from Odoo for ID {outstanding_id}: {e}")

        # Update Odoo followup_email = False if requested
        if sync_odoo:
            try:
                client.execute_kw(
                    "partner.outstanding",
                    "write",
                    [[outstanding_id], {"followup_email": False}],
                )
                logger.info(f"Updated Odoo partner.outstanding #{outstanding_id} followup_email to False.")
            except Exception as e:
                logger.error(f"Failed to update Odoo followup_email for ID {outstanding_id}: {e}")

        # Update local file
        accounts = self.load_skipped_accounts()
        # Check if already in list
        existing = next((a for a in accounts if a.get("outstanding_id") == outstanding_id), None)
        entry = {
            "outstanding_id": outstanding_id,
            "partner_id": partner_id,
            "name": name or f"Account #{outstanding_id}",
            "email": email,
            "reason": reason or "Manually excluded from automated SOA dispatch",
            "skipped_at": datetime.now().isoformat(),
        }

        if existing:
            existing.update(entry)
        else:
            accounts.append(entry)

        self.save_skipped_accounts(accounts)
        return entry

    def unskip_account(
        self,
        outstanding_id: int,
        sync_odoo: bool = True,
        odoo_client: Optional[Any] = None,
    ) -> Dict[str, Any]:
        """
        Removes skip status for an account. Updates Odoo's followup_email field to True
        and removes from local persistent registry.
        """
        from app.odoo.client import odoo_client as default_odoo_client
        client = odoo_client or default_odoo_client

        if sync_odoo:
            try:
                client.execute_kw(
                    "partner.outstanding",
                    "write",
                    [[outstanding_id], {"followup_email": True}],
                )
                logger.info(f"Updated Odoo partner.outstanding #{outstanding_id} followup_email to True.")
            except Exception as e:
                logger.error(f"Failed to re-enable Odoo followup_email for ID {outstanding_id}: {e}")

        accounts = self.load_skipped_accounts()
        updated = [a for a in accounts if a.get("outstanding_id") != outstanding_id]
        self.save_skipped_accounts(updated)

        return {
            "outstanding_id": outstanding_id,
            "status": "unskipped",
            "message": f"Successfully re-enabled SOA for account #{outstanding_id}.",
        }

    def get_all_skipped_accounts(self, odoo_client: Optional[Any] = None) -> List[Dict[str, Any]]:
        """
        Returns all accounts marked as skipped in local storage and/or Odoo.
        """
        local_skipped = self.load_skipped_accounts()
        seen_ids = {a.get("outstanding_id") for a in local_skipped if a.get("outstanding_id")}

        # Also query Odoo for any records where followup_email is False
        from app.odoo.client import odoo_client as default_odoo_client
        client = odoo_client or default_odoo_client
        try:
            odoo_records = client.search_read(
                "partner.outstanding",
                domain=[("followup_email", "=", False), ("outstanding_amount", ">=", 0.01)],
                fields=["id", "name", "partner_id", "email", "outstanding_amount", "followup_email"],
                limit=100,
            )
            for r in odoo_records:
                if r["id"] not in seen_ids:
                    local_skipped.append({
                        "outstanding_id": r["id"],
                        "partner_id": r["partner_id"][0] if r.get("partner_id") else None,
                        "name": r["name"],
                        "email": r.get("email") if r.get("email") else None,
                        "reason": "Send Email disabled in Odoo (followup_email=False)",
                        "skipped_at": None,
                    })
                    seen_ids.add(r["id"])
        except Exception as e:
            logger.warning(f"Could not query Odoo for followup_email=False records: {e}")

        return local_skipped


skip_service = SkipService()
