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
ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    UV_SYSTEM_PYTHON=1

# Copy dependency specifications first for Docker layer caching
COPY pyproject.toml requirements.txt ./

# Install dependencies using uv into system Python
RUN uv pip install --no-cache -r requirements.txt

# Copy application source code
COPY app/ ./app/
COPY run.py ./

# Expose API port
EXPOSE 8000

# Healthcheck to verify FastAPI is responding
HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
    CMD python3 -c "import urllib.request; urllib.request.urlopen('http://localhost:8000/api/v1/health')" || exit 1

# Start server using uvicorn
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
