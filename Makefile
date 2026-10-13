# ==============================================================================
# Makefile - Odoo Outstanding Statement (SOA) & Email Delivery API
# ==============================================================================

PYTHON ?= .venv/bin/python3
PIP ?= .venv/bin/pip
UVICORN ?= .venv/bin/uvicorn
UV ?= $(shell which uv 2>/dev/null || echo ".venv/bin/pip")

GIT_USER_NAME := Rahul A B
GIT_USER_EMAIL := abrahul02@gmail.com

.PHONY: help install venv run dev test check-emails check-failed retry-failed flush-queue clean docker-build docker-up docker-down docker-logs commit git-setup

help: ## Show this help message
	@echo "Available commands:"
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) | sort | awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[36m%-20s\033[0m %s\n", $$1, $$2}'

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
		uv pip install -r requirements.txt; \
	else \
		$(PIP) install -r requirements.txt; \
	fi

# ------------------------------------------------------------------------------
# Application Execution
# ------------------------------------------------------------------------------

run: ## Start the FastAPI server (production mode)
	@echo "Starting server on http://localhost:8000..."
	@$(PYTHON) run.py

dev: ## Start the server with live reloading
	@echo "Starting development server with live reload..."
	@$(UVICORN) app.main:app --host 0.0.0.0 --port 8000 --reload

test: ## Run unit test suite
	@echo "Running unit tests..."
	@$(PYTHON) -m unittest discover tests

# ------------------------------------------------------------------------------
# Odoo Email Delivery Verification & Actions
# ------------------------------------------------------------------------------

check-emails: ## Check if all Outstanding Statement emails were sent
	@curl -s http://localhost:8000/api/v1/emails/audit-outstanding | python3 -m json.tool

check-health: ## Check API health & Odoo connection status
	@curl -s http://localhost:8000/api/v1/health | python3 -m json.tool

check-failed: ## List all failed emails with error reasons
	@curl -s http://localhost:8000/api/v1/emails/failed | python3 -m json.tool

retry-failed: ## Retry sending all failed emails in Odoo
	@curl -s -X POST http://localhost:8000/api/v1/emails/retry-failed \
		-H "Content-Type: application/json" \
		-d '{}' | python3 -m json.tool

flush-queue: ## Flush Odoo outgoing mail queue immediately
	@curl -s -X POST http://localhost:8000/api/v1/emails/flush-queue | python3 -m json.tool

# ------------------------------------------------------------------------------
# Docker Commands (UV powered)
# ------------------------------------------------------------------------------

docker-build: ## Build Docker container using uv
	@echo "Building Docker image with uv..."
	@docker build -t odoo-soa-api:latest .

docker-up: ## Start Docker container with docker compose
	@echo "Starting container in background..."
	@docker compose up -d --build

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

# ------------------------------------------------------------------------------
# Cleanup
# ------------------------------------------------------------------------------

clean: ## Clean up Python cache and temporary files
	@find . -type d -name "__pycache__" -exec rm -rf {} +
	@find . -type f -name "*.pyc" -delete
	@find . -type f -name "*.pyo" -delete
	@echo "Cleaned cache and temporary files."
