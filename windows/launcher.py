"""
Windows Native Desktop Launcher for Odoo Ops Suite.
Runs FastAPI (uvicorn) + Next.js standalone UI silently in the background
(no console window), persists user data in %LOCALAPPDATA%\\OdooSOA\\data,
and opens the dashboard in a single Edge App Mode window.
"""
import ctypes
import json
import os
import shutil
import socket
import subprocess
import sys
import threading
import time
import traceback
import urllib.error
import urllib.request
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


_STATE_PATH = os.path.join(_DATA_DIR, "launcher_state.json")
_INSTANCE_MUTEX = None  # held for the life of the process


def _acquire_single_instance() -> bool:
    """
    True if this is the only running launcher. A second launch (e.g. opening the app
    while an earlier session still runs in the background) used to start a second
    backend and UI server that fought over the same ports, which could leave the window
    on a server that was shutting down and show "Not Found".
    """
    global _INSTANCE_MUTEX
    if sys.platform != "win32":
        return True
    try:
        kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
        kernel32.CreateMutexW.restype = ctypes.c_void_p
        kernel32.CreateMutexW.argtypes = [ctypes.c_void_p, ctypes.c_bool, ctypes.c_wchar_p]
        handle = kernel32.CreateMutexW(None, False, "Local\\OdooOpsSuite.Launcher")
        if not handle:
            return True
        if ctypes.get_last_error() == 183:  # ERROR_ALREADY_EXISTS
            return False
        _INSTANCE_MUTEX = handle
        return True
    except Exception as exc:
        _log(f"Warning: single-instance check failed: {exc}")
        return True


def _write_state(url: str) -> None:
    try:
        with open(_STATE_PATH, "w", encoding="utf-8") as f:
            json.dump({"url": url, "pid": os.getpid()}, f)
    except Exception as exc:
        _log(f"Warning: could not write launcher state: {exc}")


def _clear_state() -> None:
    try:
        os.remove(_STATE_PATH)
    except OSError:
        pass


def _read_state_url() -> Optional[str]:
    try:
        with open(_STATE_PATH, "r", encoding="utf-8") as f:
            return json.load(f).get("url")
    except Exception:
        return None


def _wait_for_http_ok(url: str, timeout: float) -> bool:
    """Wait until `url` answers with a non-error HTTP status (the page is really being served)."""
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            with urllib.request.urlopen(url, timeout=3.0) as resp:
                if resp.status < 400:
                    return True
        except (urllib.error.URLError, OSError, ValueError):
            pass
        time.sleep(0.5)
    return False


def _port_in_use(host: str, port: int) -> bool:
    try:
        with socket.create_connection((host, port), timeout=0.5):
            return True
    except OSError:
        return False


# Kept for the life of the process: closing it (including on os._exit or a crash)
# makes Windows kill every process assigned to the job.
_UI_JOB_HANDLE = None


def _kill_ui_with_launcher(proc: subprocess.Popen) -> None:
    """
    Put the Next.js node process in a Windows Job Object with KILL_ON_JOB_CLOSE, so it
    can never outlive this launcher. Without it, an abrupt exit (the auto-updater calls
    os._exit) left the old node.exe running, and the next launch kept serving the old UI.
    """
    global _UI_JOB_HANDLE
    if sys.platform != "win32":
        return
    try:
        from ctypes import wintypes

        class IO_COUNTERS(ctypes.Structure):
            _fields_ = [(name, ctypes.c_ulonglong) for name in (
                "ReadOperationCount", "WriteOperationCount", "OtherOperationCount",
                "ReadTransferCount", "WriteTransferCount", "OtherTransferCount",
            )]

        class JOBOBJECT_BASIC_LIMIT_INFORMATION(ctypes.Structure):
            _fields_ = [
                ("PerProcessUserTimeLimit", ctypes.c_longlong),
                ("PerJobUserTimeLimit", ctypes.c_longlong),
                ("LimitFlags", wintypes.DWORD),
                ("MinimumWorkingSetSize", ctypes.c_size_t),
                ("MaximumWorkingSetSize", ctypes.c_size_t),
                ("ActiveProcessLimit", wintypes.DWORD),
                ("Affinity", ctypes.c_size_t),
                ("PriorityClass", wintypes.DWORD),
                ("SchedulingClass", wintypes.DWORD),
            ]

        class JOBOBJECT_EXTENDED_LIMIT_INFORMATION(ctypes.Structure):
            _fields_ = [
                ("BasicLimitInformation", JOBOBJECT_BASIC_LIMIT_INFORMATION),
                ("IoInfo", IO_COUNTERS),
                ("ProcessMemoryLimit", ctypes.c_size_t),
                ("JobMemoryLimit", ctypes.c_size_t),
                ("PeakProcessMemoryUsed", ctypes.c_size_t),
                ("PeakJobMemoryUsed", ctypes.c_size_t),
            ]

        kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
        kernel32.CreateJobObjectW.restype = wintypes.HANDLE
        kernel32.CreateJobObjectW.argtypes = [ctypes.c_void_p, wintypes.LPCWSTR]
        kernel32.SetInformationJobObject.restype = wintypes.BOOL
        kernel32.SetInformationJobObject.argtypes = [wintypes.HANDLE, ctypes.c_int, ctypes.c_void_p, wintypes.DWORD]
        kernel32.AssignProcessToJobObject.restype = wintypes.BOOL
        kernel32.AssignProcessToJobObject.argtypes = [wintypes.HANDLE, wintypes.HANDLE]

        job = kernel32.CreateJobObjectW(None, None)
        if not job:
            raise ctypes.WinError(ctypes.get_last_error())
        info = JOBOBJECT_EXTENDED_LIMIT_INFORMATION()
        info.BasicLimitInformation.LimitFlags = 0x2000  # JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
        if not kernel32.SetInformationJobObject(job, 9, ctypes.byref(info), ctypes.sizeof(info)):  # ExtendedLimitInformation
            raise ctypes.WinError(ctypes.get_last_error())
        if not kernel32.AssignProcessToJobObject(job, wintypes.HANDLE(int(proc._handle))):
            raise ctypes.WinError(ctypes.get_last_error())
        _UI_JOB_HANDLE = job
    except Exception as exc:
        _log(f"Warning: could not tie the UI process to the launcher's lifetime: {exc}")


def _stop_stale_ui_servers() -> None:
    """Stop node.exe processes left running from this install (e.g. by an older version)."""
    if sys.platform != "win32":
        return
    base = _BASE_DIR.replace("'", "''")
    script = (
        "Get-Process node -ErrorAction SilentlyContinue | "
        f"Where-Object {{ $_.Path -and $_.Path.StartsWith('{base}', 'OrdinalIgnoreCase') }} | "
        "Stop-Process -Force -ErrorAction SilentlyContinue"
    )
    try:
        subprocess.run(
            ["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", script],
            timeout=15,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
    except Exception as exc:
        _log(f"Warning: could not stop stale UI servers: {exc}")


def _choose_ui_port(preferred: int) -> int:
    """
    The preferred UI port, freed of stale servers from this install if needed. If another
    program holds it, use the next free port, so the window never opens on a server this
    launcher did not start (which is how an old UI kept showing after an update).
    """
    if not _port_in_use("127.0.0.1", preferred):
        return preferred
    _log(f"UI port {preferred} is busy; stopping stale UI servers from this install...")
    _stop_stale_ui_servers()
    deadline = time.time() + 5.0
    while time.time() < deadline:
        if not _port_in_use("127.0.0.1", preferred):
            return preferred
        time.sleep(0.25)
    for candidate in range(preferred + 1, preferred + 50):
        if not _port_in_use("127.0.0.1", candidate):
            _log(f"UI port {preferred} is held by another program; using {candidate} instead.")
            return candidate
    raise RuntimeError(f"No free port found for the UI near {preferred}.")


def _edge_profile_dir() -> str:
    local_app_data = os.environ.get("LOCALAPPDATA") or os.path.expanduser("~")
    return os.path.join(local_app_data, "OdooSOA", "edge-profile")


def _edge_profile_in_use() -> bool:
    """
    True while any Edge window/process uses the app's profile. Edge holds the profile's
    `lockfile` open (without delete sharing) while it runs, so it can only be removed
    once every window of the app is closed. Removing a stale, unused lockfile is harmless.
    """
    lock_path = os.path.join(_edge_profile_dir(), "lockfile")
    if not os.path.exists(lock_path):
        return False
    try:
        os.remove(lock_path)
        return False
    except PermissionError:
        return True
    except OSError:
        return False


def _open_app_window(url: str) -> Optional[subprocess.Popen]:
    edge_profile = _edge_profile_dir()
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


def _open_existing_instance() -> None:
    """Another launcher is already running: open a window on it instead of starting a second copy."""
    deadline = time.time() + 45.0
    url = None
    while time.time() < deadline:
        url = _read_state_url()
        if url and _wait_for_http_ok(url, timeout=2.0):
            _log(f"Odoo Ops Suite is already running; opening a window at {url}")
            _open_app_window(url)
            return
        time.sleep(0.5)
    _show_error_box(
        "Odoo Ops Suite is already running but its window could not be opened.\n\n"
        "Close it from Task Manager (OdooSOA) and start it again.\n\n"
        f"Log: {_LOG_PATH}"
    )


def main() -> None:
    if not _acquire_single_instance():
        _open_existing_instance()
        return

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
        ui_port = _choose_ui_port(ui_port)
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
        _kill_ui_with_launcher(ui_proc)
        # Let the auto-updater stop the UI before it exits the app.
        os.environ["ODOO_SOA_UI_PID"] = str(ui_proc.pid)
        # Wait for real HTTP responses, not just an open port, before showing the window.
        if not _wait_for_http_ok(f"http://127.0.0.1:{ui_port}/", timeout=45.0):
            _log(f"Warning: UI server did not serve pages on 127.0.0.1:{ui_port} within 45s")
        if ui_proc.poll() is not None:
            raise RuntimeError(
                f"The UI server exited during startup (code {ui_proc.returncode}); "
                f"port {ui_port} may be in use by another program."
            )
        target_url = f"http://127.0.0.1:{ui_port}"
    else:
        _log(f"Warning: Next.js server.js not found at {server_js}; falling back to API URL.")
        target_url = f"http://127.0.0.1:{api_port}"

    _write_state(target_url)
    app_win_proc = _open_app_window(target_url)
    _log(f"Odoo Ops Suite running at {target_url}")

    # One server, many windows: later launches open extra windows on these servers
    # (see _open_existing_instance), so the app is only closed once no Edge process holds
    # its profile. The msedge.exe we start can also exit at once when Edge is already
    # running for the profile (it hands the window over); treating that as "closed" used
    # to stop the servers under the new window, which then showed "Not Found".
    started_at = time.time()
    closed_checks = 0
    try:
        while True:
            time.sleep(1.0)
            if app_win_proc is not None and app_win_proc.poll() is not None:
                if time.time() - started_at > 15.0 and not _edge_profile_in_use():
                    closed_checks += 1
                else:
                    closed_checks = 0
                if closed_checks >= 3:
                    _log("All app windows closed; shutting down background servers.")
                    break
            if ui_proc is not None and ui_proc.poll() is not None:
                _log(f"UI process exited with code {ui_proc.returncode}")
                break
    except KeyboardInterrupt:
        pass
    finally:
        _clear_state()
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
