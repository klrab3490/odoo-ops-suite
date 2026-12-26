# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

"Odoo Ops Suite": a FastAPI backend that talks to an Odoo ERP over XML-RPC, plus a Next.js dashboard. Its main job is Statement of Account (SOA) emails: auditing which customers with outstanding balances were emailed, sending SOAs (with PDFs), and retrying or flushing Odoo's mail queue. It also covers price lists, company data, unmapped payments and product purchase/sale summaries. It ships three ways: a Windows desktop app (PyInstaller + Inno Setup), Docker Compose, and a server build behind a Cloudflare Tunnel and Access.

## Commands

Backend (Python, venv at `.venv`, dependencies from `requirements.txt`, installed with `uv` if it's available):

```bash
make install                 # create .venv and install requirements.txt + requirements-dev.txt
make dev                     # uvicorn --reload on PORT (Makefile default 9000; app/config.py default 8000)
make test                    # .venv/bin/python3 -m unittest discover tests
make check-backend           # compile check + all tests under coverage + coverage gate (same as CI)
.venv/bin/python3 -m unittest tests.test_setup -v                                  # one test file
.venv/bin/python3 -m unittest tests.test_setup.TestSetupAPI.test_get_and_update_setup_config   # one test
python -m compileall -q app tests                                                  # CI syntax check
```

Run the tests from the repo root so `app` can be imported. pytest isn't installed, so use unittest. CI (`Backend Syntax & Unit Tests`) runs every `tests/test_*.py` under coverage.py and fails if total coverage of `app/` drops below `fail_under` in `pyproject.toml` (68%). Raise that number as coverage improves, never lower it to get a change through. coverage.py lives in `requirements-dev.txt`, not `requirements.txt`, so it isn't bundled into Docker or the Windows app.

Frontend (`frontend/`, Next.js 16 with webpack, React 19, Tailwind 4):

```bash
cd frontend && npm run dev   # http://localhost:3004
npx tsc --noEmit             # CI type check
npm run lint
npm run build                # CI build check
```

`frontend/AGENTS.md` warns that this Next.js version has breaking changes compared with your training data. Read the relevant guide in `frontend/node_modules/next/dist/docs/` before writing Next.js code. One example: middleware is `src/proxy.ts`, not `middleware.ts`.

## Architecture

**Request path:** browser → Next.js catch-all route `frontend/src/app/api/[...path]/route.ts` → `lib/api-proxy.ts` → FastAPI at `BACKEND_URL`. The proxy adds `Authorization: Bearer $API_KEY` on the server side and does not forward browser cookies. The client in `lib/api.ts` uses relative `/api/v1/...` URLs. `src/proxy.ts` checks the Cloudflare Access JWT only when `CF_ACCESS_TEAM_DOMAIN` and `CF_ACCESS_AUD` are set, so it passes everything through in local dev. On the backend, every route sits behind a global `verify_api_key` dependency, which is enforced only when `API_KEY` is set.

**Backend layers (`app/`):**
- `odoo/client.py`: a single `odoo_client` (XML-RPC, with auth, re-auth and `execute_kw`/`search_read` helpers). `odoo/email_tracker.py` (`email_tracker_service`) holds the SOA audit logic and queries `partner.outstanding`, `mail.mail` and `mail.message`. `odoo/statement.py` covers balances and aging.
- `routers/`: one per feature, all mounted under `/api/v1`. `schemas/` holds the Pydantic models, one file per router.
- `services/`: `soa_workflow.py` (send flow), `email_service.py` (`EMAIL_MODE` is `smtp` for direct aiosmtplib, or `odoo` to queue through Odoo `mail.mail`), `pdf_generator.py` (built-in ReportLab SOA PDF, used unless `ODOO_REPORT_XML_ID` is set), `recipient_db.py` and `skip_service.py` (local per-customer recipient and skip state).

**Runtime configuration is mutable.** `app/config.py` `settings` reads `.env`. On startup, though, `setup_service.apply_saved_setup()` loads `DATA_DIR/setup_config.json` and overwrites `settings` and `odoo_client` with the active Odoo instance. Users can add and switch instances from the UI's Setup modal without a restart (`activate_instance` → `odoo_client.reconfigure`). Don't cache `settings.ODOO_URL`/`ODOO_DB` at import time. Anything keyed on the instance, such as cache keys, must read them at call time.

**Local state lives in `DATA_DIR`** (default `app/data/`; `%LOCALAPPDATA%\OdooSOA\data` in the Windows app; `./data` in Docker). It holds `setup_config.json` (instances, hashed dashboard users), `ui_cache.db`, and per-instance `customer_recipients_<key>.db` and `skipped_accounts_<key>.json` (`services/instance_scope.py`; Odoo IDs repeat across databases, so anything keyed by an Odoo ID must be scoped this way). The unsuffixed legacy files are copied once to the 'primary' instance. Tests point `setup_service.SETUP_FILE_PATH` and `settings.DATA_DIR` at a temp dir. Follow that pattern so tests never touch real data.

**Audit cache and scheduler** (`services/cache_service.py`, `services/scheduler_service.py`): `GET /api/v1/emails/audit-outstanding` serves a SQLite snapshot unless `refresh=true` is passed. A daemon thread started in the FastAPI lifespan refreshes the default debtor view daily (`AUTO_SYNC_HOUR`/`AUTO_SYNC_MINUTE`) and catches up on startup. Cache keys are `audit:{url}|{db}:{filters}`, with 'today'/'this_month' resolved to the actual date or month. Snapshots older than `AUDIT_CACHE_MAX_AGE_HOURS` (default 24) are refetched. Call `scheduler_service.invalidate_audit_cache()` after any mutation that changes balances, recipients or sent status.

**Windows app:** `windows/launcher.py` sets `DATA_DIR` and `IS_WINDOWS_APP`, then runs uvicorn plus the Next.js standalone server, packaged by `windows/odoo_soa.spec` and `windows/installer.iss`. It runs one backend and one UI server per user, guarded by a named mutex. The UI shows in the app's own desktop window: pywebview on the WebView2 runtime (`pywebview`/`pythonnet` are Windows-only lines in `requirements.txt`; WebView2 data lives in `%LOCALAPPDATA%\OdooSOA\webview`). Launching the app again asks the running instance for another window over a localhost socket whose port and token are in `DATA_DIR/launcher_state.json`. The servers stop when the last window closes. Without WebView2 (or with `ODOO_SOA_WINDOW=edge`) it falls back to Edge `--app` windows. In that mode the servers stop once no Edge process holds the app's profile lock (`edge-profile/lockfile`), not when the first `msedge.exe` exits, because Edge hands new windows to an already-running process. `node.exe` sits in a kill-on-close Job Object so it can never outlive the launcher. Release builds come from `.github/workflows/windows-docker-release.yml`, triggered by `v*.*.*` tags.

## Gotchas when working against a real Odoo

- `.env` may point at a **live production** Odoo. Treat investigations as read-only unless the user says otherwise. Endpoints such as retry-failed, flush-queue, SOA send and the `scripts/register_*_template.py` scripts send real email or change Odoo data.
- "Was this SOA sent?" is tricky to answer. Odoo's own follow-up cron sends with a template that has Auto Delete enabled, so the `mail.mail` and `mail.message` records disappear after a successful send. The audit's check for a chatter message can therefore show customers as unsent when they were in fact emailed.

## Workflow rules (from `.cursor/rules/require-approval-before-git.mdc`)

- Use a dedicated branch for each piece of work (`feat/`, `fix/`, `chore/`, `ci/`; CI runs on these). **Ask the user before committing or pushing.** When the work is finished, push and open a PR to `main`. PRs are squash-merged.
- Releases come from a `v*.*.*` tag on `main`. A version bump must update `pyproject.toml`, `frontend/package.json` and the fallback in `app/config.py` `_read_pyproject_version()`. The release workflow reads the version from the tag (or `pyproject.toml`) and passes it to `windows/installer.iss` as `MyAppVersion`, so neither file needs editing.

## Committing and pushing changes

Only commit or push after the user approves. Stay on the current work branch unless the user asks for a new one, and never commit directly to `main`.

1. **Check before committing.** Run whichever apply to the files you changed:
   ```bash
   .venv/bin/python3 -m compileall -q app tests
   make check-backend          # all tests + coverage gate, same as CI
   cd frontend && npx tsc --noEmit && npm run lint
   ```
   Don't commit with new failures. Say which failures were there before your change.
2. **Split the work into logical commits.** Make one commit per concern (a fix, a feature, tests, docs), not one commit for everything. Order them so each commit still imports and runs: a module comes in the same commit as its first caller, or an earlier one.
3. **Stage files by name** (`git add path/one path/two`), never `git add -A` or `git add .`. Interactive staging (`git add -p`) isn't available, so when tests for several commits share one file, put the tests in their own `test:` commit.
4. **Never commit local state or secrets:** `.env`, `app/data/setup_config.json`, the `*.db` files, the per-instance `skipped_accounts_*.json` / `*.adopted` files, or `.claude/settings.local.json`.
5. **Use Conventional Commit messages** with a scope, matching the history: `feat(cache): ...`, `fix(security): ...`, `fix(odoo): ...`, `test: ...`, `docs: ...`, `chore: ...`, `ci: ...`. Write the subject in the imperative, keep it under about 72 characters, and add a body explaining why when it isn't obvious. End each message with the co-author trailer the session asks for.
6. **Push the branch:** `git push -u origin <branch>` the first time, then `git push`. Never force-push a shared branch without asking.
7. **Open a PR to `main`** when the work is finished (`gh pr create --base main`). PRs are squash-merged, so the PR title becomes the commit on `main`: give it the same Conventional Commit style.
8. **`main` is protected:** changes only land through a PR. The PR needs these CI checks to pass: `Detect Changed Folders`, `Backend Syntax & Unit Tests` (including the coverage gate), `Frontend TypeScript & Build` and `Windows Packaging & Spec Checks`. Path-filtered jobs that are skipped count as passing. History must stay linear (squash merges only), every review conversation must be resolved, and force-pushes and deleting `main` are blocked, for admins too.
