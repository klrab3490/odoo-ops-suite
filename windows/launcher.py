"""
Windows Native Desktop Launcher for Odoo Ops Suite.
Runs FastAPI (uvicorn) + Next.js standalone UI silently in the background
(no console window), persists user data in %LOCALAPPDATA%\\OdooSOA\\data,
and opens the dashboard in a single Edge App Mode window.
"""
import ctypes
import os
import shutil
import socket
import subprocess
import sys
import threading
import time
import traceback
import webbrowser
from typing import Optional


def _get_base_dir() -> str:
    if getattr(sys, "frozen", False):
        return os.path.dirname(sys.executable)
    return os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def _get_data_dir() -> str:
    local_app_data = os.environ.get("LOCALAPPDATA") or os.path.expanduser("~")
    data_dir = os.path.join(local_app_data, "OdooSOA", "data")
    os.makedirs(data_dir, exist_ok=True)
    return data_dir


# Ensure DATA_DIR, sys.path, and stdout/stderr (when console=False) are set before importing app.main
_BASE_DIR = _get_base_dir()
_DATA_DIR = _get_data_dir()
_LOG_PATH = os.path.join(_DATA_DIR, "launcher.log")
os.environ["DATA_DIR"] = _DATA_DIR
os.environ["IS_WINDOWS_APP"] = "1"
os.environ.setdefault("PYTHONUNBUFFERED", "1")
if _BASE_DIR not in sys.path:
    sys.path.insert(0, _BASE_DIR)

if sys.stdout is None or sys.stderr is None:
    _log_stream = open(_LOG_PATH, "a", encoding="utf-8", buffering=1)
    if sys.stdout is None:
        sys.stdout = _log_stream
    if sys.stderr is None:
        sys.stderr = _log_stream


def _log(msg: str) -> None:
    timestamp = time.strftime("%Y-%m-%d %H:%M:%S")
    line = f"[{timestamp}] {msg}"
    try:
        print(line, flush=True)
    except Exception:
        pass
    try:
        with open(_LOG_PATH, "a", encoding="utf-8") as f:
            f.write(line + "\n")
    except Exception:
        pass


def _show_error_box(message: str) -> None:
    try:
        ctypes.windll.user32.MessageBoxW(0, message, "Odoo Ops Suite — Startup Error", 0x10)
    except Exception:
        pass


def _wait_for_port(host: str, port: int, timeout: float = 25.0) -> bool:
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            with socket.create_connection((host, port), timeout=1.0):
                return True
        except OSError:
            time.sleep(0.25)
    return False


def _open_app_window(url: str) -> Optional[subprocess.Popen]:
    local_app_data = os.environ.get("LOCALAPPDATA") or os.path.expanduser("~")
    edge_profile = os.path.join(local_app_data, "OdooSOA", "edge-profile")
    os.makedirs(edge_profile, exist_ok=True)

    edge_candidates = [
        os.path.join(os.environ.get("ProgramFiles(x86)", ""), "Microsoft", "Edge", "Application", "msedge.exe"),
        os.path.join(os.environ.get("ProgramFiles", ""), "Microsoft", "Edge", "Application", "msedge.exe"),
        shutil.which("msedge") or "",
    ]
    for edge in edge_candidates:
        if edge and os.path.exists(edge):
            try:
                return subprocess.Popen([
                    edge,
                    f"--app={url}",
                    f"--user-data-dir={edge_profile}",
                    "--no-first-run",
                    "--no-default-browser-check",
                    "--window-size=1440,920",
                ])
            except Exception:
                pass

    webbrowser.open(url)
    return None


def main() -> None:
    api_port = int(os.environ.get("PORT", "9000"))
    ui_port = int(os.environ.get("UI_PORT", "3004"))
    os.environ["PORT"] = str(api_port)

    _log(f"Starting Odoo Ops Suite (base={_BASE_DIR}, data={_DATA_DIR})...")

    import uvicorn
    from app.main import app as fastapi_app

    api_config = uvicorn.Config(
        fastapi_app,
        host="127.0.0.1",
        port=api_port,
        log_level="info",
        use_colors=False,
    )
    api_server = uvicorn.Server(api_config)
    api_thread = threading.Thread(target=api_server.run, daemon=True)
    api_thread.start()

    if not _wait_for_port("127.0.0.1", api_port, timeout=20.0):
        raise RuntimeError(f"FastAPI backend failed to bind on 127.0.0.1:{api_port}")

    # Start Next.js standalone UI silently (no console window)
    ui_dir = os.path.join(_BASE_DIR, "ui")
    node_exe = os.path.join(_BASE_DIR, "node", "node.exe")
    if not os.path.exists(node_exe):
        node_exe = shutil.which("node") or "node"

    server_js = os.path.join(ui_dir, "server.js")
    ui_proc = None
    if os.path.exists(server_js):
        ui_env = os.environ.copy()
        ui_env["PORT"] = str(ui_port)
        ui_env["HOSTNAME"] = "127.0.0.1"
        ui_env["BACKEND_URL"] = f"http://127.0.0.1:{api_port}"
        ui_env["NODE_ENV"] = "production"
        creation_flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
        ui_proc = subprocess.Popen(
            [node_exe, server_js],
            cwd=ui_dir,
            env=ui_env,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            creationflags=creation_flags,
        )
        if not _wait_for_port("127.0.0.1", ui_port, timeout=25.0):
            _log(f"Warning: UI server did not respond on 127.0.0.1:{ui_port} within 25s")
        target_url = f"http://127.0.0.1:{ui_port}"
    else:
        _log(f"Warning: Next.js server.js not found at {server_js}; falling back to API URL.")
        target_url = f"http://127.0.0.1:{api_port}"

    app_win_proc = _open_app_window(target_url)
    _log(f"Odoo Ops Suite running at {target_url}")

    try:
        while True:
            time.sleep(1.0)
            if app_win_proc is not None and app_win_proc.poll() is not None:
                _log("App window closed; shutting down background servers.")
                break
            if ui_proc is not None and ui_proc.poll() is not None:
                _log(f"UI process exited with code {ui_proc.returncode}")
                break
    except KeyboardInterrupt:
        pass
    finally:
        api_server.should_exit = True
        if ui_proc is not None and ui_proc.poll() is None:
            ui_proc.terminate()


if __name__ == "__main__":
    try:
        main()
    except Exception:
        err = traceback.format_exc()
        _log(f"FATAL ERROR:\n{err}")
        _show_error_box(f"Odoo Ops Suite failed to start.\n\nSee log:\n{_LOG_PATH}")
        sys.exit(1)
