# Odoo Outstanding Statement (SOA) & Email Delivery API

A Python server API built with **FastAPI** that connects directly to your Odoo ERP via XML-RPC to monitor, audit, and verify **"Outstanding Statement of Account"** emails, check delivery statuses, and retry failed emails.

---

## 🌟 Highlights for Your Setup

Based on your Odoo **Outstanding** screen (e.g. *Obaid Gases LLC*, *Send by Email*, *Outstanding Statement of Account*):
- **Verify All Emails Sent**: Instantly answers whether all outstanding emails dispatched reached the `sent` state or if any failed or are stuck.
- **Inspect Failed Deliveries**: Shows exactly which customer emails failed and returns the real Odoo / SMTP error reason.
- **Customer Delivery Audit**: Checks every customer with an outstanding balance against email delivery history.
- **One-Click Retry**: Re-queues and triggers resend for failed emails (`state='exception'`) without having to manually click through Odoo.
- **Queue Flusher**: Forces Odoo to immediately flush and send pending outgoing emails (`state='outgoing'`).
- **Interactive Swagger Docs**: Test every endpoint live from your browser at `http://localhost:8000/docs`.

---

## 🚀 Quick Start

### 1. Configure `.env`
Edit the `.env` file in the project root with your Odoo instance details:

```ini
# Odoo Server Connection Settings
ODOO_URL=https://your-odoo-domain.com
ODOO_DB=your_database_name
ODOO_USERNAME=your_login_email@example.com
ODOO_API_KEY=your_odoo_api_key_or_password

# Email Settings (optional direct SMTP fallback or leave default)
EMAIL_MODE=odoo
COMPANY_NAME="Obaid Gases LLC"
COMPANY_CURRENCY_SYMBOL="AED "
```

> **Tip:** In Odoo, generate an API Key by clicking your avatar in the top right &rarr; **Preferences / Profile** &rarr; **Account Security** &rarr; **New API Key**.

### 2. Start the Server
Using the Makefile or direct command:

```bash
# Start server locally
make run

# Or in development mode with live auto-reload
make dev

# Or with Docker (uses uv package manager):
make docker-up
```

### 3. Docker Deployment (UV Powered)

The project includes a lightweight Dockerfile using **Astral `uv`** for package installation:

```bash
# Build Docker image
make docker-build

# Start with Docker Compose
make docker-up

# View logs
make docker-logs

# Stop containers
make docker-down
```

### 4. Git Commit Helper

You can commit your code at any time with the pre-configured author (`abrahul02@gmail.com`):

```bash
make commit MSG="feat: updated email templates"
```

The application will be available at:
- **Next.js Modern Web Dashboard UI:** `http://localhost:3004`
- **FastAPI Server Base:** `http://localhost:8000`
- **Interactive Swagger UI:** `http://localhost:8000/docs`
- **ReDoc Documentation:** `http://localhost:8000/redoc`
- **Full Integration Guide:** [API_DOCUMENTATION.md](file:///Users/rahul/Desktop/Projects/Personal/Odoo/API_DOCUMENTATION.md) (Endpoints, schemas, TypeScript client & Next.js proxy snippets)

### 5. Run the Next.js UI

```bash
# Install frontend packages (first time)
make frontend-install

# Start Next.js dev server on http://localhost:3004
make frontend-dev

# Build for production
make frontend-build
make frontend-start
```

---

## 📡 Key Endpoints

### 1. Check if All Outstanding Statement Emails Were Sent
**Endpoint:** `GET /api/v1/emails/check-outstanding-statement-emails`

Inspects Odoo's outgoing queue (`mail.mail`) and chatter messages (`mail.message`) for emails with the subject *"Outstanding"*:

```bash
# Check today's statement emails
curl http://localhost:8000/api/v1/emails/check-outstanding-statement-emails

# Check for all dates
curl "http://localhost:8000/api/v1/emails/check-outstanding-statement-emails?date=all"
```

**Sample Response:**
```json
{
  "check_date": "2026-10-13",
  "subject_filter": "Outstanding",
  "all_emails_sent": true,
  "summary": {
    "total_in_queue": 58,
    "sent_count": 58,
    "failed_count": 0,
    "pending_outgoing_count": 0,
    "chatter_messages_logged": 58
  },
  "status_verdict": "SUCCESS: All Outstanding Statement emails were sent successfully.",
  "failed_emails": [],
  "pending_emails": []
}
```

---

### 2. General Email Delivery Checker
**Endpoint:** `GET /api/v1/emails/check-all-sent`

Checks the entire email queue for a given date or subject filter:

```bash
# Check today
curl http://localhost:8000/api/v1/emails/check-all-sent

# Check a specific date
curl "http://localhost:8000/api/v1/emails/check-all-sent?date=2026-10-13"
```

Returns:
- `all_emails_sent`: `true` or `false`
- `sent_count`, `pending_outgoing_count`, `failed_exception_count`
- Detailed lists of any failed or pending emails.

---

### 3. List Failed Emails (With Error Reason)
**Endpoint:** `GET /api/v1/emails/failed`

```bash
curl http://localhost:8000/api/v1/emails/failed
```

**Sample Response:**
```json
[
  {
    "id": 412,
    "subject": "Outstanding Statement of Account from Obaid Gases LLC",
    "email_to": "ap@hotelajman.com",
    "recipient_partner_name": "Ajman Hotel Group F.Z.E",
    "state": "exception",
    "date": "2026-10-13 10:15:32",
    "failure_reason": "SMTPDataError: 550 Recipient address rejected: Access denied"
  }
]
```

---

### 4. Check a Specific Customer
**Endpoint:** `GET /api/v1/emails/check-customer/{partner_id}`

```bash
# Example: check customer with ID 101
curl http://localhost:8000/api/v1/emails/check-customer/101
```

Returns whether an email was sent to this customer, last email date, subject, and delivery state.

---

### 5. Retry Failed Emails in Odoo
**Endpoint:** `POST /api/v1/emails/retry-failed`

Resets emails with `state='exception'` back to `outgoing` and instructs Odoo to re-dispatch them:

```bash
# Retry all failed emails from today
curl -X POST http://localhost:8000/api/v1/emails/retry-failed \
  -H "Content-Type: application/json" \
  -d '{}'
```

---

### 6. Flush Outgoing Mail Queue
**Endpoint:** `POST /api/v1/emails/flush-queue`

Forces Odoo to trigger `process_email_queue()` to send out any emails waiting in the outgoing buffer:

```bash
curl -X POST http://localhost:8000/api/v1/emails/flush-queue
```

---

### 7. Full Outstanding Delivery Audit
**Endpoint:** `GET /api/v1/emails/outstanding-audit`

Cross-references all customers who have open invoice balances against sent emails to give a complete audit breakdown:
- `customers_delivered`
- `customers_failed`
- `customers_pending`
- `customers_not_contacted`

```bash
curl http://localhost:8000/api/v1/emails/outstanding-audit
```

---

## 📂 Project Architecture

```
Odoo/
├── run.py                       # Server launcher script
├── requirements.txt             # Frozen dependencies
├── .env                         # Odoo credentials & server config
├── .env.example                 # Environment variables reference
├── app/
│   ├── main.py                  # FastAPI application with OpenAPI docs
│   ├── config.py                # Pydantic Settings configuration
│   ├── odoo/
│   │   ├── client.py            # XML-RPC client (auth, error recovery, RPC)
│   │   ├── email_tracker.py     # Email delivery checking & retry service
│   │   └── statement.py         # Customer balances & aging calculation
│   ├── routers/
│   │   ├── health.py            # Odoo health check & raw RPC execution
│   │   ├── email_tracker.py     # Email delivery verification endpoints
│   │   ├── customers.py         # Customer statements, PDF & preview
│   │   └── soa.py               # Single & batch SOA sending operations
│   ├── schemas/
│   │   ├── tracker.py           # Verification models & audit reports
│   │   ├── odoo.py              # Invoices & statement models
│   │   └── email.py             # Email request & response models
│   ├── services/
│   │   ├── email_service.py     # Email dispatching & HTML renderer
│   │   └── pdf_generator.py     # Built-in Statement of Account PDF generator
│   └── templates/
│       └── soa_email.html       # Responsive HTML email template
└── tests/
    └── test_api.py              # Unit tests for endpoints & services
```

---

## 🧪 Running Tests

To run the unit test suite:

```bash
.venv/bin/python3 -m unittest discover tests
```
