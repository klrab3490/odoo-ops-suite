import ssl
import base64
import logging
import threading
import http.client
import xmlrpc.client
from typing import Any, Dict, List, Optional, Tuple, Union
from app.config import settings

logger = logging.getLogger("odoo.client")

# ORM methods that only read data. Only these are retried after a transport error:
# a dropped connection can happen after Odoo already ran the call, so retrying a
# write (create, write, send_mail, reconcile...) could apply it twice.
_RETRYABLE_READ_METHODS = frozenset({
    "search", "search_read", "read", "search_count", "fields_get",
    "name_search", "name_get", "read_group", "default_get", "check_access_rights",
    "_render_qweb_pdf", "render_qweb_pdf",
})


class OdooClientError(Exception):
    """Base exception for Odoo client errors."""
    pass


class OdooAuthenticationError(OdooClientError):
    """Raised when authentication fails against Odoo."""
    pass


class OdooClient:
    """
    Robust, thread-safe XML-RPC client for interacting with Odoo instances.
    Compatible with Odoo 12, 13, 14, 15, 16, 17, and 18.
    Uses thread-local storage for xmlrpc.client.ServerProxy to safely handle
    concurrent requests from FastAPI worker threads without connection state collisions.
    """

    def __init__(
        self,
        url: Optional[str] = None,
        db: Optional[str] = None,
        username: Optional[str] = None,
        api_key: Optional[str] = None,
        ssl_verify: Optional[bool] = None,
    ):
        self.url = (url or settings.ODOO_URL).rstrip("/")
        self.db = db or settings.ODOO_DB
        self.username = username or settings.ODOO_USERNAME
        self.password = api_key or settings.ODOO_API_KEY
        self.ssl_verify = settings.ODOO_SSL_VERIFY if ssl_verify is None else ssl_verify

        self._uid: Optional[int] = None
        self._auth_lock = threading.Lock()
        self._local = threading.local()
        # Bumped by reconfigure(); each thread rebuilds its proxies when its copy is older.
        self._generation = 0

    def reconfigure(
        self,
        url: Optional[str] = None,
        db: Optional[str] = None,
        username: Optional[str] = None,
        api_key: Optional[str] = None,
        ssl_verify: Optional[bool] = None,
    ) -> None:
        """Update connection credentials at runtime and reset cached auth/proxies."""
        with self._auth_lock:
            if url is not None:
                self.url = url.rstrip("/")
            if db is not None:
                self.db = db
            if username is not None:
                self.username = username
            if api_key is not None:
                self.password = api_key
            if ssl_verify is not None:
                self.ssl_verify = ssl_verify
            self._uid = None
            # Proxies are per thread: bumping the generation makes every thread
            # (not only this one) drop proxies that still point at the old URL.
            self._generation += 1
            self._reset_proxies()
            logger.info(f"Reconfigured OdooClient for {self.url} (DB: {self.db}, user: {self.username})")

    def _get_ssl_context(self) -> ssl.SSLContext:
        try:
            import certifi
            cafile = certifi.where()
        except ImportError:
            cafile = None

        if self.ssl_verify:
            if cafile:
                return ssl.create_default_context(cafile=cafile)
            return ssl.create_default_context()
        ctx = ssl.create_default_context()
        ctx.check_hostname = False
        ctx.verify_mode = ssl.CERT_NONE
        return ctx

    def _create_proxy(self, endpoint: str) -> xmlrpc.client.ServerProxy:
        ssl_ctx = self._get_ssl_context()
        return xmlrpc.client.ServerProxy(
            f"{self.url}/xmlrpc/2/{endpoint}",
            context=ssl_ctx,
            allow_none=True,
        )

    def _init_proxies(self) -> None:
        self._local.common_proxy = self._create_proxy("common")
        self._local.object_proxy = self._create_proxy("object")
        self._local.generation = self._generation

    def _reset_proxies(self) -> None:
        self._local.common_proxy = None
        self._local.object_proxy = None
        self._local.generation = self._generation

    def _drop_stale_proxies(self) -> None:
        """Discard this thread's proxies if the client was reconfigured since they were made."""
        if getattr(self._local, "generation", None) != self._generation:
            self._reset_proxies()

    @property
    def _common_proxy(self) -> xmlrpc.client.ServerProxy:
        self._drop_stale_proxies()
        proxy = getattr(self._local, "common_proxy", None)
        if proxy is None:
            proxy = self._create_proxy("common")
            self._local.common_proxy = proxy
        return proxy

    @_common_proxy.setter
    def _common_proxy(self, val: Any) -> None:
        self._local.common_proxy = val

    @property
    def _object_proxy(self) -> xmlrpc.client.ServerProxy:
        self._drop_stale_proxies()
        proxy = getattr(self._local, "object_proxy", None)
        if proxy is None:
            proxy = self._create_proxy("object")
            self._local.object_proxy = proxy
        return proxy

    @_object_proxy.setter
    def _object_proxy(self, val: Any) -> None:
        self._local.object_proxy = val

    def get_server_version(self) -> Dict[str, Any]:
        """Fetch Odoo server version details."""
        try:
            return self._common_proxy.version()
        except Exception as e:
            self._reset_proxies()
            logger.error(f"Failed to fetch Odoo server version: {e}")
            raise OdooClientError(f"Connection to Odoo failed at {self.url}: {str(e)}")

    def authenticate(self, force: bool = False) -> int:
        """
        Authenticate against Odoo and return user ID (UID).
        Caches UID unless force=True. Thread-safe with double-checked locking.
        """
        if self._uid and not force:
            return self._uid

        with self._auth_lock:
            if self._uid and not force:
                return self._uid

            try:
                uid = self._common_proxy.authenticate(
                    self.db,
                    self.username,
                    self.password,
                    {}
                )
                if not uid:
                    raise OdooAuthenticationError(
                        f"Authentication failed for user '{self.username}' on database '{self.db}'."
                    )
                self._uid = uid
                logger.info(f"Successfully authenticated with Odoo (UID: {uid})")
                return self._uid
            except xmlrpc.client.Fault as fault:
                logger.error(f"Odoo XML-RPC fault during authentication: {fault}")
                raise OdooAuthenticationError(f"Odoo Fault: {fault.faultString}")
            except Exception as e:
                self._reset_proxies()
                logger.error(f"Odoo authentication exception: {e}")
                raise OdooClientError(f"Failed to connect to Odoo server: {str(e)}")

    @property
    def uid(self) -> int:
        if not self._uid:
            return self.authenticate()
        return self._uid

    def execute_kw(
        self,
        model: str,
        method: str,
        args: Optional[List[Any]] = None,
        kwargs: Optional[Dict[str, Any]] = None,
    ) -> Any:
        """
        Execute an Odoo ORM method via XML-RPC execute_kw.
        Automatically re-authenticates if needed and retries once on connection/transport errors.
        """
        if args is None:
            args = []
        if kwargs is None:
            kwargs = {}

        try:
            return self._object_proxy.execute_kw(
                self.db,
                self.uid,
                self.password,
                model,
                method,
                args,
                kwargs
            )
        except xmlrpc.client.Fault as fault:
            # Handle possible expired session or fault
            if "Access Denied" in fault.faultString or "Session expired" in fault.faultString:
                logger.warning("Session might have expired, re-authenticating...")
                self.authenticate(force=True)
                return self._object_proxy.execute_kw(
                    self.db,
                    self.uid,
                    self.password,
                    model,
                    method,
                    args,
                    kwargs
                )
            # In Odoo 18, remote methods returning None/void cause Odoo's internal RPC
            # serializer (allow_none=False) to throw 'cannot marshal None'.
            # The method itself has already completed execution on the Odoo server.
            if "cannot marshal None" in fault.faultString:
                logger.info(f"Odoo method {model}.{method} completed successfully (Odoo 18 None marshal fault handled).")
                return True
            logger.error(f"Error executing {model}.{method}: {fault.faultString}")
            raise OdooClientError(f"Odoo RPC error on {model}.{method}: {fault.faultString}")
        except (http.client.HTTPException, ConnectionError, OSError) as conn_err:
            # Handle broken transport/keepalive disconnect or state error and retry once with a fresh socket.
            # Only read methods are retried: the server may already have run a write.
            if method not in _RETRYABLE_READ_METHODS:
                self._reset_proxies()
                logger.error(
                    f"Transport connection error on {model}.{method}: {conn_err}. Not retrying a non-read call; "
                    "check Odoo before trying again, as it may already have been applied."
                )
                raise OdooClientError(
                    f"Connection to Odoo was lost during {model}.{method}. It may or may not have been applied: "
                    f"check Odoo before retrying. ({conn_err})"
                )
            logger.warning(
                f"Transport connection error on {model}.{method}: {conn_err}. Reconnecting and retrying..."
            )
            self._reset_proxies()
            try:
                return self._object_proxy.execute_kw(
                    self.db,
                    self.uid,
                    self.password,
                    model,
                    method,
                    args,
                    kwargs
                )
            except Exception as retry_err:
                self._reset_proxies()
                logger.error(f"Connection error executing {model}.{method} after retry: {retry_err}")
                raise OdooClientError(f"Failed to execute {model}.{method}: {str(retry_err)}")
        except Exception as e:
            self._reset_proxies()
            logger.error(f"Connection error executing {model}.{method}: {e}")
            raise OdooClientError(f"Failed to execute {model}.{method}: {str(e)}")

    def search_read(
        self,
        model: str,
        domain: Optional[List[Any]] = None,
        fields: Optional[List[str]] = None,
        offset: int = 0,
        limit: Optional[int] = None,
        order: Optional[str] = None,
    ) -> List[Dict[str, Any]]:
        """Convenience helper for search_read."""
        kwargs: Dict[str, Any] = {"offset": offset}
        if fields:
            kwargs["fields"] = fields
        if limit is not None:
            kwargs["limit"] = limit
        if order:
            kwargs["order"] = order

        return self.execute_kw(model, "search_read", [domain or []], kwargs)

    def read(
        self,
        model: str,
        ids: List[int],
        fields: Optional[List[str]] = None,
    ) -> List[Dict[str, Any]]:
        """Convenience helper for reading specific record IDs."""
        kwargs: Dict[str, Any] = {}
        if fields:
            kwargs["fields"] = fields
        return self.execute_kw(model, "read", [ids], kwargs)

    def write(
        self,
        model: str,
        ids: List[int],
        vals: Dict[str, Any],
    ) -> bool:
        """Convenience helper for updating records."""
        return bool(self.execute_kw(model, "write", [ids, vals]))

    def create(
        self,
        model: str,
        vals: Dict[str, Any],
    ) -> int:
        """Convenience helper for creating a record."""
        return int(self.execute_kw(model, "create", [vals]))

    def unlink(
        self,
        model: str,
        ids: List[int],
    ) -> bool:
        """Convenience helper for deleting records."""
        return bool(self.execute_kw(model, "unlink", [ids]))

    def render_report(self, report_xml_id: str, doc_ids: List[int]) -> Optional[bytes]:
        """
        Render a PDF report from Odoo using ir.actions.report.
        Returns decoded PDF bytes or None.
        """
        try:
            # Try newer Odoo method _render_qweb_pdf
            result = self.execute_kw(
                "ir.actions.report",
                "_render_qweb_pdf",
                [report_xml_id, doc_ids]
            )
            if isinstance(result, (list, tuple)) and len(result) > 0:
                raw_data = result[0]
                if isinstance(raw_data, xmlrpc.client.Binary):
                    return raw_data.data
                elif isinstance(raw_data, str):
                    try:
                        return base64.b64decode(raw_data)
                    except Exception:
                        return raw_data.encode("utf-8")
                elif isinstance(raw_data, bytes):
                    return raw_data
        except Exception as e:
            logger.warning(f"Could not render report via _render_qweb_pdf: {e}")

        try:
            # Fallback for older Odoo versions: render_qweb_pdf
            result = self.execute_kw(
                "ir.actions.report",
                "render_qweb_pdf",
                [report_xml_id, doc_ids]
            )
            if isinstance(result, (list, tuple)) and len(result) > 0:
                raw_data = result[0]
                if isinstance(raw_data, xmlrpc.client.Binary):
                    return raw_data.data
                elif isinstance(raw_data, (str, bytes)):
                    return raw_data if isinstance(raw_data, bytes) else base64.b64decode(raw_data)
        except Exception as e:
            logger.warning(f"Could not render report via render_qweb_pdf: {e}")

        return None

    def create_attachment(
        self,
        name: str,
        file_bytes: bytes,
        res_model: Optional[str] = None,
        res_id: Optional[int] = None
    ) -> int:
        """Upload a file to Odoo's ir.attachment."""
        b64_data = base64.b64encode(file_bytes).decode("ascii")
        vals = {
            "name": name,
            "datas": b64_data,
            "type": "binary",
        }
        if res_model:
            vals["res_model"] = res_model
        if res_id:
            vals["res_id"] = res_id

        return self.execute_kw("ir.attachment", "create", [vals])

    def send_odoo_email(
        self,
        subject: str,
        body_html: str,
        email_to: str,
        email_cc: Optional[str] = None,
        attachment_ids: Optional[List[int]] = None,
        partner_id: Optional[int] = None,
    ) -> int:
        """
        Send an email directly through Odoo's outgoing mail server (mail.mail).
        Returns the created mail.mail ID.
        """
        mail_vals: Dict[str, Any] = {
            "subject": subject,
            "body_html": body_html,
            "email_to": email_to,
            "auto_delete": False,
        }
        if email_cc:
            mail_vals["email_cc"] = email_cc
        if attachment_ids:
            mail_vals["attachment_ids"] = [(6, 0, attachment_ids)]
        if partner_id:
            mail_vals["recipient_ids"] = [(4, partner_id)]

        mail_id = self.execute_kw("mail.mail", "create", [mail_vals])
        # Trigger sending
        self.execute_kw("mail.mail", "send", [[mail_id]])
        return mail_id


# Shared singleton client instance
odoo_client = OdooClient()
