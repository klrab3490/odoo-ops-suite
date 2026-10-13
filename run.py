#!/usr/bin/env python3
import argparse
import os
import uvicorn
from app.config import settings

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=f"Run {settings.APP_NAME}")
    parser.add_argument(
        "--port",
        type=int,
        default=settings.PORT,
        help=f"Port to run server on (default: {settings.PORT})",
    )
    parser.add_argument(
        "--host",
        type=str,
        default=settings.HOST,
        help=f"Host interface to bind to (default: {settings.HOST})",
    )
    args = parser.parse_args()

    port = args.port
    host = args.host

    print(f"==================================================")
    print(f"🚀 Starting {settings.APP_NAME}")
    print(f"🔗 Target Odoo Instance: {settings.ODOO_URL}")
    print(f"📦 Target Database:      {settings.ODOO_DB}")
    print(f"🌐 Server Address:       http://{host}:{port}")
    print(f"📖 Swagger Docs:         http://{host}:{port}/docs")
    print(f"✅ Check Emails:         http://{host}:{port}/api/v1/emails/audit-outstanding")
    print(f"==================================================")

    uvicorn.run(
        "app.main:app",
        host=host,
        port=port,
        reload=settings.DEBUG,
    )
