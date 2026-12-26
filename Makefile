# ==============================================================================
# Makefile - Odoo Ops Suite
# ==============================================================================

-include .env
export

PORT ?= 9000
UI_PORT ?= 3004
HOST ?= 0.0.0.0

PYTHON ?= .venv/bin/python3
PIP ?= .venv/bin/pip
UVICORN ?= .venv/bin/uvicorn

GIT_USER_NAME := Rahul A B
GIT_USER_EMAIL := abrahul02@gmail.com

.PHONY: help install venv run dev test check-backend coverage check-frontend check-windows ci lint-backend lint-frontend lint format-backend format-frontend format release check-emails check-failed retry-failed flush-queue clean docker-build docker-up docker-down docker-logs commit git-setup

help: ## Show this help message
	@echo "Available commands (override port anytime with PORT=xxxx):"
	@grep -hE '^[a-zA-Z_-]+:.*?## .*$$' $(firstword $(MAKEFILE_LIST)) | sort | awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[36m%-20s\033[0m %s\n", $$1, $$2}'

# ------------------------------------------------------------------------------
# Environment & Dependencies (Managed by UV)
# ------------------------------------------------------------------------------

venv: ## Create virtual environment if it does not exist
	@if [ ! -d ".venv" ]; then \
		echo "Creating virtual environment..."; \
		if command -v uv >/dev/null 2>&1; then \
			uv venv .venv; \
		else \
			python3 -m venv .venv; \
		fi \
	fi

install: venv ## Install project dependencies using uv
	@echo "Installing dependencies with uv..."
	@if command -v uv >/dev/null 2>&1; then \
		uv pip install -r requirements.txt -r requirements-dev.txt; \
	else \
		$(PIP) install -r requirements.txt -r requirements-dev.txt; \
	fi

# ------------------------------------------------------------------------------
# Application Execution (Supports custom PORT, e.g. make run PORT=8080)
# ------------------------------------------------------------------------------

run: ## Start FastAPI server (custom port: make run PORT=9000)
	@echo "Starting server on http://$(HOST):$(PORT)..."
	@$(PYTHON) run.py --port $(PORT) --host $(HOST)

dev: ## Start development server with live reload (make dev PORT=9000)
	@echo "Starting development server on http://$(HOST):$(PORT) with live reload..."
	@$(UVICORN) app.main:app --host $(HOST) --port $(PORT) --reload

test: ## Run unit test suite
	@echo "Running unit tests..."
	@$(PYTHON) -m unittest discover tests

# ------------------------------------------------------------------------------
# CI / Code Checks (Matches .github/workflows/ci.yml)
# ------------------------------------------------------------------------------

check-backend: ## Run backend syntax check, all unit tests and the coverage gate (same as CI)
	@$(PYTHON) -m compileall -q app tests
	@$(PYTHON) -m coverage run -m unittest discover tests -v
	@$(PYTHON) -m coverage report

coverage: ## Run all unit tests and show the coverage report
	@$(PYTHON) -m coverage run -m unittest discover tests
	@$(PYTHON) -m coverage report

check-frontend: ## Run frontend TypeScript check & production build
	@cd frontend && npx tsc --noEmit && npm run build

check-windows: ## Verify Windows launcher, PyInstaller spec & assets
	@$(PYTHON) -m py_compile windows/launcher.py
	@$(PYTHON) -c "import ast; ast.parse(open('windows/odoo_soa.spec', encoding='utf-8').read())"
	@test -f windows/app.ico && test -f windows/installer.iss
	@echo "Windows packaging checks passed."

ci: check-backend check-frontend check-windows ## Run all CI checks locally

# ------------------------------------------------------------------------------
# Linting & Formatting
# ------------------------------------------------------------------------------

lint-backend: ## Lint Python backend (uses ruff if installed, else compileall)
	@if command -v ruff >/dev/null 2>&1; then \
		ruff check app windows tests; \
	elif [ -x ".venv/bin/ruff" ]; then \
		.venv/bin/ruff check app windows tests; \
	else \
		echo "ruff not found (install with: uv pip install ruff); running syntax check..."; \
		$(PYTHON) -m compileall -q app windows tests; \
	fi

lint-frontend: ## Run ESLint on Next.js frontend
	@cd frontend && npm run lint

lint: lint-backend lint-frontend ## Run all backend & frontend linters

format-backend: ## Format Python backend using ruff
	@if command -v ruff >/dev/null 2>&1; then \
		ruff format app windows tests; \
	elif [ -x ".venv/bin/ruff" ]; then \
		.venv/bin/ruff format app windows tests; \
	else \
		echo "ruff not found. Install with: uv pip install ruff"; \
		exit 1; \
	fi

format-frontend: ## Auto-fix formatting/lint issues in frontend
	@cd frontend && npx eslint --fix src/

format: format-backend format-frontend ## Format backend & frontend code

# ------------------------------------------------------------------------------
# Frontend (Next.js) Commands
# ------------------------------------------------------------------------------

frontend-install: ## Install frontend npm dependencies
	@echo "Installing frontend dependencies..."
	@cd frontend && npm install

frontend-dev: ## Run Next.js frontend in development mode on port 3004
	@echo "Starting Next.js frontend on http://localhost:$(UI_PORT)..."
	@cd frontend && npm run dev

frontend-build: ## Build Next.js production bundle
	@echo "Building Next.js frontend..."
	@cd frontend && npm run build

frontend-start: ## Start built Next.js production server on port 3004
	@echo "Starting production Next.js frontend on http://localhost:$(UI_PORT)..."
	@cd frontend && npm run start

# ------------------------------------------------------------------------------
# Odoo Email Delivery Verification & Actions
# ------------------------------------------------------------------------------

check-emails: ## Check if all Outstanding Statement emails were sent (make check-emails PORT=9000)
	@curl -s http://localhost:$(PORT)/api/v1/emails/audit-outstanding | python3 -m json.tool

check-health: ## Check API health & Odoo connection status
	@curl -s http://localhost:$(PORT)/api/v1/health | python3 -m json.tool

check-failed: ## List all failed emails with error reasons
	@curl -s http://localhost:$(PORT)/api/v1/emails/failed | python3 -m json.tool

retry-failed: ## Retry sending all failed emails in Odoo
	@curl -s -X POST http://localhost:$(PORT)/api/v1/emails/retry-failed \
		-H "Content-Type: application/json" \
		-d '{}' | python3 -m json.tool

flush-queue: ## Flush Odoo outgoing mail queue immediately
	@curl -s -X POST http://localhost:$(PORT)/api/v1/emails/flush-queue | python3 -m json.tool

register-price-change-template: ## Register or update Sales Price Change Notice email template in Odoo
	@$(PYTHON) scripts/register_quotation_template.py

register-quote-request-template: ## Register or update Sales Quote Request email template & signature in Odoo
	@$(PYTHON) scripts/register_quote_request_template.py



# ------------------------------------------------------------------------------
# Docker Commands (UV powered, supports custom PORT e.g. make docker-up PORT=9000)
# ------------------------------------------------------------------------------

docker-build: ## Build Docker container using uv
	@echo "Building Docker image with uv..."
	@docker build -t odoo-ops-suite:latest .

docker-up: ## Start Docker container (custom port: make docker-up PORT=9000)
	@echo "Starting container on port $(PORT)..."
	@PORT=$(PORT) docker compose up -d --build

docker-down: ## Stop Docker containers
	@echo "Stopping container..."
	@docker compose down

docker-logs: ## View Docker container logs
	@docker compose logs -f

# ------------------------------------------------------------------------------
# Git & Version Control
# ------------------------------------------------------------------------------

git-setup: ## Configure git user name and email
	@git config user.name "$(GIT_USER_NAME)"
	@git config user.email "$(GIT_USER_EMAIL)"
	@echo "Configured git user: $(GIT_USER_NAME) <$(GIT_USER_EMAIL)>"

commit: git-setup ## Stage changes and commit (usage: make commit MSG="Your commit message")
	@if [ -z "$(MSG)" ]; then \
		echo "\033[31mError:\033[0m Commit message missing. Use: make commit MSG=\"Your message\""; \
		exit 1; \
	fi
	@git add .
	@git commit -m "$(MSG)" --author="$(GIT_USER_NAME) <$(GIT_USER_EMAIL)>"
	@echo "\033[32mSuccessfully committed as $(GIT_USER_NAME) <$(GIT_USER_EMAIL)>\033[0m"

release: ## Tag & push a release from main (usage: make release VERSION=1.0.5)
	@if [ -z "$(VERSION)" ]; then \
		echo "\033[31mError:\033[0m VERSION missing. Use: make release VERSION=1.0.5"; \
		exit 1; \
	fi
	@git tag "v$(VERSION)" && git push origin "v$(VERSION)"
	@echo "Pushed tag v$(VERSION) to trigger release workflow."

# ------------------------------------------------------------------------------
# Cleanup
# ------------------------------------------------------------------------------

clean: ## Clean up Python cache and temporary files
	@find . -type d -name "__pycache__" -exec rm -rf {} +
	@find . -type f -name "*.pyc" -delete
	@find . -type f -name "*.pyo" -delete
	@echo "Cleaned cache and temporary files."
