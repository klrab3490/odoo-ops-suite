# ==============================================================================
# Dockerfile - Odoo Outstanding Statement (SOA) & Email Verification API
# Uses Astral UV for fast, reliable package management.
# ==============================================================================

# Multi-stage: Grab the latest uv binary from Astral official image
FROM ghcr.io/astral-sh/uv:latest AS uv_bin

FROM python:3.11-slim

# Copy the uv binary from the official image
COPY --from=uv_bin /uv /uvx /bin/

# Set working directory
WORKDIR /app

# Enable bytecode compilation and unbuffered stdout/stderr
ARG APP_VERSION=1.0.0
ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    UV_SYSTEM_PYTHON=1 \
    APP_VERSION=${APP_VERSION}

# Copy dependency specifications first for Docker layer caching
COPY pyproject.toml requirements.txt ./

# Install dependencies using uv into system Python
RUN uv pip install --no-cache -r requirements.txt

# Copy application source code
COPY app/ ./app/
COPY run.py ./

# Expose default API port
ENV PORT=8000
EXPOSE 8000

# Healthcheck to verify FastAPI is responding
HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
    CMD python3 -c "import urllib.request, os; port = os.environ.get('PORT', '8000'); req = urllib.request.Request(f'http://localhost:{port}/api/v1/health', headers={'Authorization': 'Bearer ' + os.environ.get('API_KEY', '')}); urllib.request.urlopen(req)" || exit 1

# Start server using uvicorn with dynamic port
CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000}"]
