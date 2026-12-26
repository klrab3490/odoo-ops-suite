import json
import logging
import os
import sqlite3
from datetime import datetime
from typing import Dict, List, Optional, Any
from app.config import settings
from app.services.instance_scope import adopt_legacy_file, scoped_data_path

logger = logging.getLogger("app.services.recipient_db")

LEGACY_DB_NAME = "customer_recipients.db"


class CustomerRecipientDB:
    """
    SQL persistence layer (SQLite) for customer To/CC email routing preferences.
    Allows querying and auditing exact recipient assignments across accounts.
    """

    def __init__(self, db_path: Optional[str] = None):
        self._explicit_db_path = db_path
        if db_path:
            self._ensure_storage()

    @property
    def db_path(self) -> str:
        """
        One database per Odoo instance/DB: outstanding IDs repeat across databases, so a
        shared file would route one customer's statement to another customer's addresses.
        """
        if self._explicit_db_path:
            return self._explicit_db_path
        return scoped_data_path(LEGACY_DB_NAME)

    def _ensure_storage(self) -> None:
        """Create database directory and initialize tables if they don't exist."""
        os.makedirs(os.path.dirname(self.db_path), exist_ok=True)
        if not self._explicit_db_path:
            adopt_legacy_file(os.path.join(settings.DATA_DIR, LEGACY_DB_NAME), self.db_path)
        with sqlite3.connect(self.db_path) as conn:
            cursor = conn.cursor()
            # Itemized table: one row per recipient email
            cursor.execute("""
                CREATE TABLE IF NOT EXISTS customer_email_recipients (
                    outstanding_id INTEGER NOT NULL,
                    partner_id INTEGER,
                    customer_name TEXT,
                    email TEXT NOT NULL,
                    role TEXT NOT NULL CHECK(role IN ('to', 'cc')),
                    sort_order INTEGER DEFAULT 0,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    PRIMARY KEY (outstanding_id, email)
                );
            """)
            cursor.execute("""
                CREATE INDEX IF NOT EXISTS idx_recipients_outstanding
                ON customer_email_recipients(outstanding_id);
            """)
            cursor.execute("""
                CREATE INDEX IF NOT EXISTS idx_recipients_partner
                ON customer_email_recipients(partner_id);
            """)
            cursor.execute("""
                CREATE INDEX IF NOT EXISTS idx_recipients_role
                ON customer_email_recipients(role);
            """)

            # Summary table for fast JSON retrieval
            cursor.execute("""
                CREATE TABLE IF NOT EXISTS customer_recipient_summary (
                    outstanding_id INTEGER PRIMARY KEY,
                    partner_id INTEGER,
                    customer_name TEXT,
                    to_emails_json TEXT NOT NULL,
                    cc_emails_json TEXT,
                    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                );
            """)
            conn.commit()

    def get_connection(self) -> sqlite3.Connection:
        """Get an SQLite connection with Row factory enabled."""
        conn = sqlite3.connect(self.db_path)
        conn.row_factory = sqlite3.Row
        return conn

    def save_recipients(
        self,
        outstanding_id: int,
        partner_id: Optional[int],
        customer_name: str,
        to_emails: List[str],
        cc_emails: Optional[List[str]] = None,
    ) -> Dict[str, Any]:
        """
        Saves or updates the To and CC email routing in the SQL database.
        Replaces any previous records for this customer.
        """
        self._ensure_storage()
        cc_list = cc_emails or []
        now_str = datetime.utcnow().isoformat()

        with sqlite3.connect(self.db_path) as conn:
            cursor = conn.cursor()

            # 1. Clear existing rows for this customer
            cursor.execute(
                "DELETE FROM customer_email_recipients WHERE outstanding_id = ?",
                (outstanding_id,),
            )

            # 2. Insert TO recipients
            sort_order = 0
            for email in to_emails:
                clean_email = email.strip()
                if clean_email:
                    cursor.execute("""
                        INSERT INTO customer_email_recipients
                        (outstanding_id, partner_id, customer_name, email, role, sort_order, updated_at)
                        VALUES (?, ?, ?, ?, 'to', ?, ?)
                    """, (outstanding_id, partner_id, customer_name, clean_email, sort_order, now_str))
                    sort_order += 1

            # 3. Insert CC recipients
            for email in cc_list:
                clean_email = email.strip()
                if clean_email:
                    cursor.execute("""
                        INSERT INTO customer_email_recipients
                        (outstanding_id, partner_id, customer_name, email, role, sort_order, updated_at)
                        VALUES (?, ?, ?, ?, 'cc', ?, ?)
                    """, (outstanding_id, partner_id, customer_name, clean_email, sort_order, now_str))
                    sort_order += 1

            # 4. Upsert into summary table
            cursor.execute("""
                INSERT INTO customer_recipient_summary
                (outstanding_id, partner_id, customer_name, to_emails_json, cc_emails_json, updated_at)
                VALUES (?, ?, ?, ?, ?, ?)
                ON CONFLICT(outstanding_id) DO UPDATE SET
                    partner_id = excluded.partner_id,
                    customer_name = excluded.customer_name,
                    to_emails_json = excluded.to_emails_json,
                    cc_emails_json = excluded.cc_emails_json,
                    updated_at = excluded.updated_at
            """, (
                outstanding_id,
                partner_id,
                customer_name,
                json.dumps(to_emails),
                json.dumps(cc_list),
                now_str,
            ))

            conn.commit()

        logger.info(
            f"Saved SQL recipient routing for '{customer_name}' (#{outstanding_id}): "
            f"{len(to_emails)} To, {len(cc_list)} CC"
        )

        return {
            "outstanding_id": outstanding_id,
            "partner_id": partner_id,
            "customer_name": customer_name,
            "to_emails": to_emails,
            "cc_emails": cc_list,
            "updated_at": now_str,
        }

    def get_recipients(self, outstanding_id: int) -> Optional[Dict[str, Any]]:
        """
        Retrieves the saved recipient routing for a customer from SQL.
        Returns None if no custom routing has been saved yet.
        """
        self._ensure_storage()
        with self.get_connection() as conn:
            cursor = conn.cursor()
            cursor.execute(
                "SELECT * FROM customer_recipient_summary WHERE outstanding_id = ?",
                (outstanding_id,),
            )
            row = cursor.fetchone()
            if not row:
                return None

            to_list = json.loads(row["to_emails_json"]) if row["to_emails_json"] else []
            cc_list = json.loads(row["cc_emails_json"]) if row["cc_emails_json"] else []

            return {
                "outstanding_id": row["outstanding_id"],
                "partner_id": row["partner_id"],
                "customer_name": row["customer_name"],
                "to_emails": to_list,
                "cc_emails": cc_list,
                "updated_at": row["updated_at"],
            }

    def list_all_saved_recipients(self) -> List[Dict[str, Any]]:
        """List all saved customer recipient routing records in SQL."""
        self._ensure_storage()
        results = []
        with self.get_connection() as conn:
            cursor = conn.cursor()
            cursor.execute("SELECT * FROM customer_recipient_summary ORDER BY customer_name ASC")
            for row in cursor.fetchall():
                results.append({
                    "outstanding_id": row["outstanding_id"],
                    "partner_id": row["partner_id"],
                    "customer_name": row["customer_name"],
                    "to_emails": json.loads(row["to_emails_json"]) if row["to_emails_json"] else [],
                    "cc_emails": json.loads(row["cc_emails_json"]) if row["cc_emails_json"] else [],
                    "updated_at": row["updated_at"],
                })
        return results

    def query_itemized_recipients(self, role: Optional[str] = None) -> List[Dict[str, Any]]:
        """Returns all individual recipient rows from customer_email_recipients table."""
        self._ensure_storage()
        results = []
        with self.get_connection() as conn:
            cursor = conn.cursor()
            if role:
                cursor.execute(
                    "SELECT * FROM customer_email_recipients WHERE role = ? ORDER BY customer_name, sort_order",
                    (role,),
                )
            else:
                cursor.execute(
                    "SELECT * FROM customer_email_recipients ORDER BY customer_name, sort_order"
                )
            for row in cursor.fetchall():
                results.append(dict(row))
        return results


recipient_db = CustomerRecipientDB()
