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

---

## 📖 New User Setup & Usage Guide

### 1. Choose How You Want to Run It

Every version published on **GitHub Releases** includes three ready-to-use packages:

#### Option A: Windows Desktop App (Recommended — No Docker Needed)
1. Download **`OdooSOA-Setup-v<version>.exe`** from the latest GitHub Release.
2. Double-click the installer and follow the wizard (creates Start Menu and Desktop shortcuts).
3. Launch **Odoo SOA Dashboard**. It opens automatically in an app window at `http://127.0.0.1:3004`.
4. Your settings, Odoo instances, user logins, and local database are stored persistently in:
   ```text
   %LOCALAPPDATA%\OdooSOA\data
   ```

#### Option B: Docker Compose (Windows / Mac / Linux)
1. Install **Docker Desktop**.
2. Download **`odoo-docker-compose-v<version>.zip`** from the latest GitHub Release and extract it.
3. On Windows, double-click **`start-windows.bat`** (or run `docker compose pull && docker compose up -d`).
4. Open `http://localhost:3004`. Your persistent data lives in `./data`.

#### Option C: Production Server (Cloudflare Tunnel + Access)
1. Download **`odoo-server-v<version>.zip`** from the latest GitHub Release and extract it on your server.
2. Copy `.env.example` to `.env` and fill in `API_KEY`, `CLOUDFLARE_TUNNEL_TOKEN`, `CF_ACCESS_TEAM_DOMAIN`, and `CF_ACCESS_AUD`.
3. Create a writable `./data` folder (`mkdir -p data`) so your Odoo instances, user logins, and SQLite DB persist across upgrades.
4. Run:
   ```bash
   docker compose -f docker-compose.server.yml pull
   docker compose -f docker-compose.server.yml up -d
   ```

---

### 2. First-Time Setup (Odoo Login, Token & Existing DB)

When you open the dashboard for the first time, click **Setup** in the top-right navigation bar:

1. **Odoo Login & Token tab**:
   - **Instance label**: Give your connection a name (e.g., `Production`, `Company 2`, or `My Existing DB`).
   - **Odoo URL**: Your Odoo server URL (e.g., `https://your-company.odoo.com`).
   - **Database name**: Your Odoo database name.
   - **Odoo username / email**: Your Odoo login email.
   - **Odoo API token / password**: Generate an API Key in Odoo under **Avatar → Preferences / Profile → Account Security → New API Key**, then paste it here.
   - Click **Test connection** to verify connectivity and UID, then click **Save setup**.
2. **Multiple Odoo Instances / Own Existing DB**:
   - Click **Add instance / DB** in the Setup modal to add a second Odoo instance or your own existing Odoo database.
   - Use **Use** in Setup—or the **Instance switcher** dropdown in the top navbar—to switch between instances live without restarting.
   - If you already have an existing `customer_recipients.db`, place it in your `data` folder (`%LOCALAPPDATA%\OdooSOA\data` on Windows App, or `./data` in Docker/Server).
3. **User Logins tab (Optional Dashboard Lock)**:
   - Add local user accounts (`username`, `display name`, `password`, `role`).
   - Check **Require user login** and click **Save setup** if you want users to sign in before viewing the dashboard.
4. **Email / SMTP tab**:
   - Choose **Direct SMTP** (e.g., Gmail/Microsoft 365 app password) or **Odoo Mail Engine (`mail.mail`)** and save.

---

### 3. Using the Dashboard

- **Dispatch**: Filter customers with outstanding balances, pick a reminder template, add an optional note, preview emails, and send Statements of Account (with PDF attached).
- **Monthly breakdown**: Inspect pending invoices month-by-month per customer.
- **Delivery audit**: Verify which emails were delivered, pending, or failed, flush the outgoing queue, or retry failed emails in one click.
- **Unmapped payments**: Match unallocated customer payments to open invoices.
- **Summary**: Search any product by name or SKU code (e.g., `CGR05` for *Carbon Dioxide Refilling 0.5 kg*), filter by **Month**, **Year**, **Custom range**, or **All time**, and switch between **Invoices & Bills** or **PO & SO Orders** to see:
  - Total units **Purchased** & purchase line/document counts
  - Total units **Sold** & sales line/document counts
  - **Product line used** (total times the product line appeared across all documents)
  - **Net movement (Purchased − Sold)**, monthly breakdown, and CSV export
- **Price lists & Company data**: Manage customer price lists, compare invoiced prices, and update company profile details in Odoo.

---

### 4. Updating to a New Version

- The dashboard automatically checks GitHub Releases. When a new version is published, an **Update** badge and banner appear with direct download links for **Windows App (.exe)**, **Docker Compose (.zip)**, and **Server Release (.zip)**.
- **Windows App**: Run the new `OdooSOA-Setup-v<version>.exe` installer; your data in `%LOCALAPPDATA%\OdooSOA\data` is preserved.
- **Docker Compose**: Double-click `update-windows.bat` (or run `docker compose pull && docker compose up -d`).

