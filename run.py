#!/usr/bin/env python3
import uvicorn
from app.config import settings

if __name__ == "__main__":
    print(f"==================================================")
    print(f"🚀 Starting {settings.APP_NAME}")
    print(f"🔗 Target Odoo Instance: {settings.ODOO_URL}")
    print(f"📦 Target Database:      {settings.ODOO_DB}")
    print(f"📖 Swagger Docs:         http://localhost:8000/docs")
    print(f"✅ Check Emails:         http://localhost:8000/api/v1/emails/check-all-sent")
    print(f"==================================================")

    uvicorn.run(
        "app.main:app",
        host="0.0.0.0",
        port=8000,
        reload=settings.DEBUG,
    )
