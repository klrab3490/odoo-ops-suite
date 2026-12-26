# -*- mode: python ; coding: utf-8 -*-
import os
from PyInstaller.utils.hooks import collect_all, collect_submodules

ROOT_DIR = os.path.abspath(os.path.join(SPECPATH, ".."))

datas = [
    (os.path.join(ROOT_DIR, "app", "templates"), os.path.join("app", "templates")),
    (os.path.join(ROOT_DIR, "pyproject.toml"), "."),
]
binaries = []
hiddenimports = (
    collect_submodules("app")
    + collect_submodules("uvicorn")
    + [
        "uvicorn.logging",
        "uvicorn.loops",
        "uvicorn.loops.auto",
        "uvicorn.protocols",
        "uvicorn.protocols.http",
        "uvicorn.protocols.http.auto",
        "uvicorn.protocols.websockets",
        "uvicorn.protocols.websockets.auto",
        "uvicorn.lifespan",
        "uvicorn.lifespan.on",
    ]
)

# Desktop window: pywebview on WebView2, driven through pythonnet (clr / clr_loader).
# Their .NET assemblies and WebView2Loader.dll are data files, so collect everything.
for pkg in ("webview", "pythonnet", "clr_loader"):
    try:
        d, b, h = collect_all(pkg)
    except Exception:
        continue
    datas += d
    binaries += b
    hiddenimports += h
hiddenimports += ["clr", "webview.platforms.winforms", "webview.platforms.edgechromium"]

for pkg in ("fastapi", "pydantic", "pydantic_settings", "reportlab", "httpx", "aiosmtplib", "starlette", "jinja2", "certifi"):
    d, b, h = collect_all(pkg)
    datas += d
    binaries += b
    hiddenimports += h

a = Analysis(
    ["launcher.py"],
    pathex=[ROOT_DIR],
    binaries=binaries,
    datas=datas,
    hiddenimports=hiddenimports,
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=[],
    noarchive=False,
)
pyz = PYZ(a.pure)

exe = EXE(
    pyz,
    a.scripts,
    [],
    exclude_binaries=True,
    name="OdooSOA",
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=True,
    console=False,
    icon="app.ico",
)
coll = COLLECT(
    exe,
    a.binaries,
    a.datas,
    strip=False,
    upx=True,
    upx_exclude=[],
    name="OdooSOA",
)
