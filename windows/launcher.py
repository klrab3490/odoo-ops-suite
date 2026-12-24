"""
Windows Native Desktop Launcher for Odoo SOA & Summary Dashboard.
Starts FastAPI (uvicorn) + Next.js standalone UI, persists user data in
%LOCALAPPDATA%\\OdooSOA\\data, and opens the dashboard in Edge App Mode (or default browser).
"""
import os
import shutil
import socket
import subprocess
import sys
import threading
import time
import urllib.request
import webbrowser


def _get_base_dir() -> str:
    if getattr(sys, "frozen", False):
        return os.path.dirname(sys.executable)
    return os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def _get_data_dir() -> str:
    local_app_data = os.environ.get("LOCALAPPDATA") or os.path.expanduser("~")
    data_dir = os.path.join(local_app_data, "OdooSOA", "data")
    os.makedirs(data_dir, exist_ok=True)
    return data_dir


def _wait_for_port(host: str, port: int, timeout: float = 25.0) -> bool:
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            with socket.create_connection((host, port), timeout=1.0):
                return True
        except OSError:
            time.sleep(0.25)
    return False


def _open_app_window(url: str) -> None:
    edge_candidates = [
        os.path.join(os.environ.get("ProgramFiles(x86)", ""), "Microsoft", "Edge", "Application", "msedge.exe"),
        os.path.join(os.environ.get("ProgramFiles", ""), "Microsoft", "Edge", "Application", "msedge.exe"),
        shutil.which("msedge") or "",
    ]
    for edge in edge_candidates:
        if edge and os.path.exists(edge):
            try:
                subprocess.Popen([edge, f"--app={url}", "--window-size=1440,920"])
                return
            except Exception:
                pass
    webbrowser.open(url)


def main() -> None:
    base_dir = _get_base_dir()
    data_dir = _get_data_dir()

    api_port = int(os.environ.get("PORT", "9000"))
    ui_port = int(os.environ.get("UI_PORT", "3004"))

    os.environ["DATA_DIR"] = data_dir
    os.environ["PORT"] = str(api_port)
    os.environ.setdefault("PYTHONUNBUFFERED", "1")

    # Start FastAPI backend in background thread
    import uvicorn
    from app.main import app as fastapi_app

    api_config = uvicorn.Config(
        fastapi_app,
        host="127.0.0.1",
        port=api_port,
        log_level="info",
    )
    api_server = uvicorn.Server(api_config)
    api_thread = threading.Thread(target=api_server.run, daemon=True)
    api_thread.start()

    _wait_for_port("127.0.0.1", api_port, timeout=20.0)

    # Start Next.js standalone UI
    ui_dir = os.path.join(base_dir, "ui")
    node_exe = os.path.join(base_dir, "node", "node.exe")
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
            creationflags=creation_flags,
        )
        _wait_for_port("127.0.0.1", ui_port, timeout=25.0)
        target_url = f"http://127.0.0.1:{ui_port}"
    else:
        target_url = f"http://127.0.0.1:{api_port}"

    _open_app_window(target_url)

    print(f"Odoo SOA & Summary Dashboard running at {target_url}")
    print(f"Data & DB directory: {data_dir}")
    print("Close this window or press Ctrl+C to stop the server.")

    try:
        while True:
            time.sleep(1.0)
            if ui_proc and ui_proc.poll() is not None:
                break
    except KeyboardInterrupt:
        pass
    finally:
        api_server.should_exit = True
        if ui_proc and ui_proc.poll() is None:
            ui_proc.terminate()


if __name__ == "__main__":
    main()
