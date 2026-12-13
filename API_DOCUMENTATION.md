# Obaid Gases LLC - Statement of Account (SOA) & Email Delivery API Documentation

A comprehensive guide for integrating the Obaid Gases Odoo 18.0 SOA & Email Verification API into external websites, portals, accounting dashboards, and customer-facing apps.

---

## 🌐 1. Base URLs & Environments

| Environment | Base URL | Notes |
| :--- | :--- | :--- |
| **Local Development** | `http://localhost:9000` | Default local FastAPI port |
| **Docker Compose** | `http://api:9000` | Internal container network |
| **Next.js Proxy** | `http://localhost:3004/api` | Webpack / Standalone frontend |
| **Production** | `https://your-domain.com` | SSL secured endpoint |

- All API endpoints are prefixed with `/api/v1`.
- Interactive Swagger UI: `http://localhost:9000/docs`
- ReDoc UI: `http://localhost:9000/redoc`
- OpenAPI JSON Spec: `http://localhost:9000/openapi.json`

---

## 🔒 2. Authentication

Authentication is optional by default and can be enforced by setting `API_KEY` in your `.env` file.

When `API_KEY` is set, all requests must pass an `Authorization` header:

```http
Authorization: Bearer <YOUR_API_KEY>
```

If the key is missing or invalid:
```json
{
  "detail": "Invalid or missing API key in Authorization Bearer header."
}
```
HTTP Status: `401 Unauthorized`

---

## 📡 3. Core API Endpoints

### 3.1 Delivery Audit & Verification

#### `GET /api/v1/emails/audit-outstanding`
Audits all customers on credit from Odoo's `partner.outstanding` screen and checks whether statements were dispatched and delivered.

**Query Parameters:**
| Parameter | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `min_balance` | `float` | `0.01` | Minimum outstanding debt filter in AED |
| `date` | `string` | `null` | Optional date filter (`YYYY-MM-DD`). Default is all dates. |

**Sample Request:**
```bash
curl -X GET "http://localhost:9000/api/v1/emails/audit-outstanding?min_balance=0.01" \
  -H "Accept: application/json"
```

**Sample Response (`200 OK`):**
```json
{
  "check_timestamp": "2026-10-14 20:30:00",
  "target_date": "all",
  "all_emails_sent": false,
  "status_verdict": "ATTENTION: 2 customers with outstanding balances have not been sent statements.",
  "summary": {
    "total_outstanding_customers": 55,
    "successfully_delivered_count": 53,
    "failed_bounced_count": 0,
    "not_sent_count": 2,
    "delivery_rate_percentage": 96.4
  },
  "delivered_customers": [
    {
      "outstanding_id": 5,
      "partner_id": 142,
      "customer_name": "Ajman Hotel Group F.Z.E",
      "email": "ap@hotelajman.com",
      "outstanding_balance": 18450.00,
      "overdue_amount": 6200.00,
      "invoice_count": 4,
      "is_delivered": true,
      "status": "delivered",
      "last_message_date": "2026-10-13 14:22:10",
      "last_message_subject": "Outstanding Statement of Account from Obaid Gases LLC"
    }
  ],
  "failed_customers": [],
  "not_sent_customers": [
    {
      "outstanding_id": 58,
      "partner_id": 210,
      "customer_name": "Al Noor Metal Fabrication",
      "email": null,
      "outstanding_balance": 3120.00,
      "overdue_amount": 0.00,
      "invoice_count": 1,
      "is_delivered": false,
      "status": "unsent",
      "error_reason": "Missing email address in Odoo"
    }
  ]
}
```

---

#### `GET /api/v1/emails/check-all-sent`
Quick boolean check for health monitors or dashboard alert badges: Did all customers receive their statements?

**Sample Request:**
```bash
curl -X GET "http://localhost:9000/api/v1/emails/check-all-sent"
```

**Sample Response (`200 OK`):**
```json
{
  "all_emails_sent": false,
  "status_verdict": "ATTENTION: 2 statement emails pending.",
  "summary": {
    "total_outstanding_customers": 55,
    "successfully_delivered_count": 53,
    "not_sent_count": 2,
    "delivery_rate_percentage": 96.4
  },
  "not_sent_count": 2,
  "failed_count": 0
}
```

---

### 3.2 Invoices & Monthly Aging Breakdown

#### `GET /api/v1/emails/outstanding-lines/{outstanding_id}`
Returns itemized unpaid invoices for an account on credit.

**Path Parameters:**
- `outstanding_id` (`integer`, required): Odoo record ID from `partner.outstanding`.

**Sample Request:**
```bash
curl -X GET "http://localhost:9000/api/v1/emails/outstanding-lines/5"
```

**Sample Response (`200 OK`):**
```json
{
  "outstanding_id": 5,
  "partner_id": 142,
  "customer_name": "Ajman Hotel Group F.Z.E",
  "email": "ap@hotelajman.com",
  "outstanding_amount": 18450.00,
  "overdue_amount": 6200.00,
  "original_amount": 24000.00,
  "invoices": [
    {
      "invoice_id": 1042,
      "invoice_number": "INV/2026/00812",
      "invoice_date": "2026-08-15",
      "due_date": "2026-09-15",
      "invoice_amount": 6200.00,
      "outstanding_amount": 6200.00,
      "is_overdue": true,
      "days_overdue": 29
    },
    {
      "invoice_id": 1115,
      "invoice_number": "INV/2026/00945",
      "invoice_date": "2026-09-20",
      "due_date": "2026-10-20",
      "invoice_amount": 12250.00,
      "outstanding_amount": 12250.00,
      "is_overdue": false,
      "days_overdue": 0
    }
  ],
  "monthly_breakdown": [
    {
      "month_key": "2026-08",
      "month_label": "August 2026",
      "total_pending": 6200.00,
      "original_invoiced": 6200.00,
      "unpaid_invoices_count": 1,
      "overdue_pending": 6200.00,
      "percentage_of_total": 33.6
    },
    {
      "month_key": "2026-09",
      "month_label": "September 2026",
      "total_pending": 12250.00,
      "original_invoiced": 12250.00,
      "unpaid_invoices_count": 1,
      "overdue_pending": 0.00,
      "percentage_of_total": 66.4
    }
  ]
}
```

---

#### `GET /api/v1/emails/monthly-pending/{outstanding_id}`
Returns customer monthly debt breakdown with percentage shares of total debt.

**Sample Request:**
```bash
curl -X GET "http://localhost:9000/api/v1/emails/monthly-pending/5"
```

**Sample Response (`200 OK`):**
```json
{
  "outstanding_id": 5,
  "customer_name": "Ajman Hotel Group F.Z.E",
  "email": "ap@hotelajman.com",
  "total_outstanding": 18450.00,
  "total_overdue": 6200.00,
  "monthly_breakdown": [
    {
      "month_key": "2026-08",
      "month_label": "August 2026",
      "total_pending": 6200.00,
      "original_invoiced": 6200.00,
      "unpaid_invoices_count": 1,
      "overdue_pending": 6200.00,
      "percentage_of_total": 33.6
    }
  ],
  "invoices": [...]
}
```

---

### 3.3 Customized Statement Dispatching

#### `GET /api/v1/emails/reminder-templates`
Lists available reminder escalation levels and subjects configured in Odoo.

**Sample Request:**
```bash
curl -X GET "http://localhost:9000/api/v1/emails/reminder-templates"
```

**Sample Response (`200 OK`):**
```json
{
  "available_levels": [
    "standard",
    "pending_payment",
    "credit_exceeded",
    "urgent_payment",
    "urgent_supply_hold"
  ],
  "templates": {
    "standard": {
      "template_id": 25,
      "name": "Partner Outstanding: Sending",
      "subject": "Outstanding Statement of Account from Obaid Gases LLC",
      "intro_p": "Please find attached the Outstanding Statement of Account (SOA)..."
    },
    "pending_payment": {
      "template_id": 31,
      "name": "Partner Outstanding: Pending Payment Reminder",
      "subject": "Payment Reminder – Pending Invoices – Obaid Gases LLC"
    },
    "credit_exceeded": {
      "template_id": 28,
      "name": "Partner Outstanding: Overdue (Credit Period Exceeded)",
      "subject": "Payment Reminder – Invoices Exceeding Credit Period – Obaid Gases LLC"
    },
    "urgent_payment": {
      "template_id": 30,
      "name": "Partner Outstanding: Urgent Payment Reminder",
      "subject": "Urgent Payment Reminder – Overdue Invoices – Obaid Gases LLC"
    },
    "urgent_supply_hold": {
      "template_id": 29,
      "name": "Partner Outstanding: Urgent Notice (Supply Suspension Warning)",
      "subject": "Urgent Payment Reminder – Overdue Account – Obaid Gases LLC"
    }
  }
}
```

---

#### `POST /api/v1/emails/send-customized-statement`
Dispatches a customized Statement of Account email with attached PDF and logs the action in Odoo chatter.

**Request Body (`application/json`):**
| Field | Type | Required | Description |
| :--- | :--- | :--- | :--- |
| `outstanding_id` | `integer` | Yes | Target account ID in `partner.outstanding` |
| `reminder_level` | `string` | No | `"standard"`, `"pending_payment"`, `"credit_exceeded"`, `"urgent_payment"`, or `"urgent_supply_hold"` (default: `"credit_exceeded"`) |
| `custom_note` | `string` | No | Optional special instruction injected into email body |
| `custom_subject` | `string` | No | Subject line override |
| `recipient_email_override` | `string` | No | Legacy recipient email override (single string) |
| `to_emails` | `array of strings` | No | Explicit list of recipient email addresses for `To` |
| `cc_emails` | `array of strings` | No | Explicit list of recipient email addresses for `Cc` |
| `force_send` | `boolean` | No | If `true`, dispatches immediately without waiting for cron (default: `true`) |
| `bypass_skip` | `boolean` | No | If `true`, overrides protection for accounts configured to skip SOA (default: `false`) |


**Sample Request:**
```bash
curl -X POST "http://localhost:9000/api/v1/emails/send-customized-statement" \
  -H "Content-Type: application/json" \
  -d '{
    "outstanding_id": 5,
    "reminder_level": "credit_exceeded",
    "custom_note": "Please arrange payment before Thursday to avoid holds on upcoming gas deliveries.",
    "force_send": true
  }'
```

**Sample Response (`200 OK`):**
```json
{
  "status": "success",
  "message": "Customized statement dispatched to ap@hotelajman.com",
  "mail_id": 3418,
  "customer_name": "Ajman Hotel Group F.Z.E",
  "template_used": 28
}
```

---

### 3.4 Recipient Routing & SQL Persistence (To / CC Split)

To satisfy enterprise customer requirements where statements must be addressed to primary contacts in **`To`** and financial controllers/management in **`Cc`**, the system provides persistent recipient routing stored in SQLite (`app/data/customer_recipients.db`) and synchronized to Odoo (`res.partner` and `partner.outstanding`).

#### `PUT /api/v1/emails/{outstanding_id}/emails`
Updates recipient routing for a customer, saving it into SQLite, updating both `partner.outstanding` and `res.partner` in Odoo, and logging an internal audit note in Odoo Chatter.

**Request Body (`application/json`):**
| Field | Type | Required | Description |
| :--- | :--- | :--- | :--- |
| `to_emails` | `array of strings` | Yes | List of emails designated as primary `To` recipients |
| `cc_emails` | `array of strings` | No | List of emails designated as `Cc` recipients |

**Sample Request:**
```bash
curl -X PUT "http://localhost:9000/api/v1/emails/11/emails" \
  -H "Content-Type: application/json" \
  -d '{
    "to_emails": ["ap1@avalon.com", "ap2@avalon.com"],
    "cc_emails": ["cfo@avalon.com", "manager@avalon.com"]
  }'
```

**Sample Response (`200 OK`):**
```json
{
  "success": true,
  "outstanding_id": 11,
  "customer_name": "Avalon Hotel L.L.C",
  "email": "ap1@avalon.com;ap2@avalon.com;cfo@avalon.com;manager@avalon.com",
  "to_emails": ["ap1@avalon.com", "ap2@avalon.com"],
  "cc_emails": ["cfo@avalon.com", "manager@avalon.com"],
  "sql_saved": true,
  "odoo_saved": true,
  "message": "Saved in SQL and Odoo for Avalon Hotel L.L.C (2 To, 2 CC)."
}
```

#### `GET /api/v1/emails/recipients/sql`
Lists all customers with custom To/CC routing saved in the SQL database.

**Sample Response (`200 OK`):**
```json
[
  {
    "outstanding_id": 11,
    "partner_id": 209,
    "customer_name": "Avalon Hotel L.L.C",
    "to_emails": ["ap1@avalon.com", "ap2@avalon.com"],
    "cc_emails": ["cfo@avalon.com", "manager@avalon.com"],
    "updated_at": "2026-11-08T15:20:00"
  }
]
```

#### `GET /api/v1/emails/recipients/sql/itemized`
Queries the itemized `customer_email_recipients` SQL table, returning each recipient email as its own row with designated role (`to` or `cc`), sort order, and timestamps.

**Query Parameters:**
| Parameter | Type | Required | Description |
| :--- | :--- | :--- | :--- |
| `role` | `string` | No | Filter by role: `'to'` or `'cc'` |

**Sample Request:**
```bash
curl -X GET "http://localhost:9000/api/v1/emails/recipients/sql/itemized?role=to"
```

#### `GET /api/v1/emails/{outstanding_id}/recipients`
Retrieves the saved To/CC recipient configuration for a single customer from SQLite.

---

### 3.5 Skipped Accounts & Exclusions (Skip SOA)

Accounts can be marked to skip automated SOA delivery either by unchecking **Send Email** (`followup_email=False`) on `partner.outstanding` in Odoo or via the persistent skip registry (`app/data/skipped_accounts.json`).

Skipped accounts:
- Are omitted from delivery requirement calculations and do not degrade the delivery rate percentage.
- Are placed in `skipped_customers` with status `"skipped"` and clearly badged.
- Are excluded from bulk selection buttons (Select All Filtered, Select Unsent, Select Overdue).
- Are protected against accidental email dispatch in `/api/v1/emails/send-customized-statement` (unless `bypass_skip=true` is explicitly provided).

#### `GET /api/v1/emails/skipped-accounts`
Returns all accounts configured to skip SOA dispatch.

**Sample Response (`200 OK`):**
```json
[
  {
    "outstanding_id": 24,
    "partner_id": 217,
    "name": "Chelsea Plaza Hotel",
    "email": "ar@chelseaplazahoteldubai.com",
    "reason": "Manually excluded from automated SOA dispatch",
    "skipped_at": "2026-10-17T19:09:30Z"
  }
]
```

#### `POST /api/v1/emails/skip-soa`
Toggle or set skip status for an account. Updates Odoo's `followup_email` field and local persistent storage.

**Request Body (`application/json`):**
```json
{
  "outstanding_id": 24,
  "skip": true,
  "reason": "Skip SOA for Chelsea Plaza Hotel"
}
```

---

### 3.6 Queue & Failure Operations

#### `POST /api/v1/emails/flush-queue`
Forces Odoo to immediately process and dispatch all queued outgoing emails (`state='outgoing'`).

**Sample Request:**
```bash
curl -X POST "http://localhost:9000/api/v1/emails/flush-queue"
```

**Sample Response (`200 OK`):**
```json
{
  "status": "success",
  "message": "Flushed 4 outgoing emails from Odoo mail queue.",
  "flushed_count": 4
}
```

---

#### `POST /api/v1/emails/retry-failed`
Resets failed emails (`state='exception'`) in Odoo back to `outgoing` and triggers immediate redelivery.

**Sample Request:**
```bash
curl -X POST "http://localhost:9000/api/v1/emails/retry-failed"
```

**Sample Response (`200 OK`):**
```json
{
  "status": "success",
  "message": "Reset 1 failed email to outgoing and triggered delivery.",
  "retried_count": 1
}
```

---

### 3.7 Company Profile Management

#### `GET /api/v1/companies`
Retrieve all companies configured in Odoo with full details (name, email, phone, mobile, website, TRN/VAT, company registry, address, currency).

#### `GET /api/v1/companies/{company_id}`
Retrieve a single company profile by its Odoo `res.company` ID.

#### `PUT /api/v1/companies/{company_id}`
Update company profile fields in Odoo (name, email, phone, mobile, website, vat, registry, street, street2, city, zip, state_id, country_id).

**Sample Request Body (`PUT /api/v1/companies/1`):**
```json
{
  "name": "Obaid Gases LLC",
  "phone": "+971 6 743 4444",
  "email": "info@obaidgases.com",
  "website": "https://www.obaidgases.com",
  "vat": "100284395900003",
  "city": "Ajman"
}
```

---

### 3.8 Price List & Pricing Rules Management

#### `GET /api/v1/pricelists/quotation-template`
Fetch the current configuration and status of the **Sales: Price Change Notice** email template in Odoo.

#### `POST /api/v1/pricelists/register-quotation-template`
Permanently registers or updates the **Sales: Price Change Notice** email template in Odoo (`mail.template` model for `sale.order`). Natively attaches the Quotation PDF report (`sale.report_saleorder`, ID 313) so that salespeople can send formal price change notices with attached quotations in one click from Odoo Sales.

#### `GET /api/v1/pricelists/quote-request-template`
Fetch the current configuration and status of the **Sales: Quote Request** email template in Odoo.

#### `POST /api/v1/pricelists/register-quote-request-template`
Permanently registers or updates the **Sales: Quote Request** email template in Odoo (`mail.template` model for `sale.order`) and sets the **Akshay Kumar / Sales Department** signature and mobile (`+971 50 638 8772`) across Odoo user records (`res.users`), partner records (`res.partner`), and quotation template fallbacks. Natively attaches the Quotation PDF report (`sale.report_saleorder`, ID 313).


#### `GET /api/v1/pricelists`
Retrieve all customer price lists with their active status, currency, and count of configured pricing rules.
- Optional query parameter: `search=hotel`, `active_only=true`.

#### `GET /api/v1/pricelists/{pricelist_id}`
Retrieve full details of a specific price list along with all its active pricing rules and rates for products.

#### `POST /api/v1/pricelists`
Create a new customer price list in Odoo with optional currency and direct customer linkage.
```json
{
  "name": "Grand Millennium Hotel (AED)",
  "currency_id": 128,
  "partner_id": 205
}
```

#### `DELETE /api/v1/pricelists/{pricelist_id}`
Permanently delete a price list from Odoo. Disassociates any linked customers (`specific_property_product_pricelist`) and unlinks all child pricing rules before safely removing the price list record.

#### `GET /api/v1/pricelists/currencies/options`
Retrieve active currencies in Odoo (e.g. AED, USD) for price list creation.

#### `PUT /api/v1/pricelists/{pricelist_id}`
Update a price list header (name, active flag, currency).

#### `PUT /api/v1/pricelists/{pricelist_id}/partner`
Update the customer's legal name, primary email, phone, mobile, and physical address directly in Odoo `res.partner`.

#### `POST /api/v1/pricelists/{pricelist_id}/link-partner`
Link an existing Odoo customer to this price list.

#### `GET /api/v1/pricelists/customers/options`
Searchable list of Odoo customers with name, email, phone, city, and street.

#### `POST /api/v1/pricelists/items`
Add a new pricing rule for a product template or product to a price list.
```json
{
  "pricelist_id": 38,
  "product_tmpl_id": 145,
  "min_quantity": 1.0,
  "fixed_price": 20.0
}
```

#### `PUT /api/v1/pricelists/items/{item_id}`
Instantly update price or minimum quantity on an existing pricing rule (supports inline quick editing).
```json
{
  "fixed_price": 22.5,
  "min_quantity": 1.0
}
```

#### `DELETE /api/v1/pricelists/items/{item_id}`
Remove a pricing rule from a price list.

#### `GET /api/v1/pricelists/products/options`
Searchable list of all 93 active sellable products with their standard list price to easily pick products when setting rates.

#### `GET /api/v1/pricelists/{pricelist_id}/compare-invoices`
Compares unit prices actually billed on customer invoices against the rules configured in this price list template. Flags price matches, overcharges, undercharges, and items without a template rule.

**Query Parameters:**
| Parameter | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `partner_id` | `int` | `null` | Optional customer ID override |
| `invoice_id` | `int` | `null` | Optional specific invoice ID filter |
| `limit` | `int` | `25` | Maximum number of invoices to audit |
| `state` | `string` | `null` | Filter invoice state (`posted` or `draft`) |
| `discrepancy_only` | `bool` | `false` | Return only lines with price discrepancies |

#### `GET /api/v1/pricelists/compare/invoice/{invoice_id}`
Compares line items of a single specific invoice directly against its customer's price list template.

#### `GET /api/v1/pricelists/compare/partner/{partner_id}`
Compares all recent invoices for a specific customer against their assigned price list template.

---

### 3.9 System Health & Odoo Connection

#### `GET /api/v1/health`
Checks whether the API server is up and XML-RPC connection to Odoo ERP is operational.

**Sample Request:**
```bash
curl -X GET "http://localhost:9000/api/v1/health"
```

**Sample Response (`200 OK`):**
```json
{
  "status": "healthy",
  "app_name": "Odoo Outstanding SOA API",
  "odoo_connected": true,
  "odoo_version": "18.0",
  "odoo_db": "ObaidGases_Prod"
}
```

---

## 💻 4. Client Code Snippets (Ready to Copy)

### 4.1 TypeScript / JavaScript API Client
Save this file as `odooApi.ts` in your other website:

```typescript
// odooApi.ts
const API_BASE = process.env.NEXT_PUBLIC_ODOO_API_URL || "http://localhost:9000/api/v1";

async function request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API_BASE}${endpoint}`, {
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
    ...options,
  });

  if (!res.ok) {
    const errorBody = await res.json().catch(() => ({}));
    throw new Error(errorBody.detail || `HTTP ${res.status}: ${res.statusText}`);
  }

  return res.json();
}

export const OdooSOAClient = {
  // 1. Get Audit of all credit customers
  getAudit: (minBalance = 0.01, date?: string) => {
    const query = new URLSearchParams({ min_balance: String(minBalance) });
    if (date) query.append("date", date);
    return request<any>(`/emails/audit-outstanding?${query.toString()}`);
  },

  // 2. Get customer invoices breakdown
  getInvoices: (outstandingId: number) => {
    return request<any>(`/emails/outstanding-lines/${outstandingId}`);
  },

  // 3. Get monthly pending breakdown
  getMonthlyPending: (outstandingId: number) => {
    return request<any>(`/emails/monthly-pending/${outstandingId}`);
  },

  // 4. Send customized statement
  sendStatement: (payload: {
    outstanding_id: number;
    reminder_level?: "standard" | "pending_payment" | "credit_exceeded" | "urgent_payment" | "urgent_supply_hold";
    custom_note?: string;
    custom_subject?: string;
    recipient_email_override?: string;
    to_emails?: string[];
    cc_emails?: string[];
    force_send?: boolean;
    bypass_skip?: boolean;
  }) => {
    return request<any>("/emails/send-customized-statement", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  // 5. Update To/CC recipients in SQL and Odoo
  updateCustomerEmails: (outstandingId: number, toEmails: string[], ccEmails: string[] = []) => {
    return request<any>(`/emails/${outstandingId}/emails`, {
      method: "PUT",
      body: JSON.stringify({ to_emails: toEmails, cc_emails: ccEmails }),
    });
  },

  // 6. Get all saved SQL recipient routings
  getSavedRecipients: () => {
    return request<any[]>("/emails/recipients/sql");
  },

  // 7. Flush outgoing mail queue
  flushQueue: () => {
    return request<any>("/emails/flush-queue", { method: "POST" });
  },

  // 8. Retry failed emails
  retryFailed: () => {
    return request<any>("/emails/retry-failed", { method: "POST" });
  },

  // 9. Check backend health
  checkHealth: () => {
    return request<any>("/health");
  },
};
```

---

### 4.2 Next.js App Router Proxy (Avoids CORS)
If your other website is built with Next.js, create `src/app/api/odoo/[...path]/route.ts`:

```typescript
// src/app/api/odoo/[...path]/route.ts
import { NextRequest, NextResponse } from "next/server";

const ODOO_API_BASE = process.env.ODOO_BACKEND_URL || "http://127.0.0.1:9000/api/v1";

export async function GET(req: NextRequest, { params }: { params: Promise<{ path: string[] }> }) {
  const { path } = await params;
  const subpath = "/" + (path || []).join("/");
  const url = new URL(`${ODOO_API_BASE}${subpath}`);

  req.nextUrl.searchParams.forEach((val, key) => url.searchParams.append(key, val));

  const res = await fetch(url.toString(), {
    headers: { Accept: "application/json" },
  });

  const data = await res.json().catch(() => null);
  return NextResponse.json(data, { status: res.status });
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ path: string[] }> }) {
  const { path } = await params;
  const subpath = "/" + (path || []).join("/");
  const url = new URL(`${ODOO_API_BASE}${subpath}`);

  const body = await req.json().catch(() => undefined);

  const res = await fetch(url.toString(), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });

  const data = await res.json().catch(() => null);
  return NextResponse.json(data, { status: res.status });
}
```

---

### 4.3 Python Integration Client

```python
# odoo_client.py
import requests

class OdooSOAClient:
    def __init__(self, base_url: str = "http://localhost:9000", api_key: str = None):
        self.base_url = f"{base_url.rstrip('/')}/api/v1"
        self.headers = {"Accept": "application/json"}
        if api_key:
            self.headers["Authorization"] = f"Bearer {api_key}"

    def audit_customers(self, min_balance: float = 0.01, date: str = None):
        params = {"min_balance": min_balance}
        if date:
            params["date"] = date
        r = requests.get(f"{self.base_url}/emails/audit-outstanding", headers=self.headers, params=params)
        r.raise_for_status()
        return r.json()

    def send_statement(self, outstanding_id: int, reminder_level: str = "standard", note: str = None):
        payload = {
            "outstanding_id": outstanding_id,
            "reminder_level": reminder_level,
            "custom_note": note,
            "force_send": True
        }
        r = requests.post(f"{self.base_url}/emails/send-customized-statement", headers=self.headers, json=payload)
        r.raise_for_status()
        return r.json()
```

---

## ⚠️ 5. HTTP Error Handling & Status Codes

| Code | Meaning | Cause |
| :--- | :--- | :--- |
| `200 OK` | Success | Request succeeded. |
| `400 Bad Request` | Validation Error | Missing required field (e.g. `outstanding_id`). |
| `401 Unauthorized` | Auth Failed | `API_KEY` enabled on server and token is missing/invalid. |
| `404 Not Found` | Record Not Found | `outstanding_id` does not exist in Odoo `partner.outstanding`. |
| `500 Server Error` | Odoo Fault / Server Error | XML-RPC error with Odoo ERP (error details returned in `detail`). |
| `502 Bad Gateway` | Connection Failure | Backend service is unreachable. |

All errors return JSON in standard format:
```json
{
  "detail": "Descriptive error message explaining what failed"
}
```
