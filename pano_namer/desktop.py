from __future__ import annotations

import errno
import json
import os
import random
import re
import socket
import sqlite3
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path

from pano_namer import __version__
from pano_namer.config import default_data_dir
from pano_namer.desktop_downloads import download_filename
from pano_namer.desktop_migration import migrate_data

_APP_DIR = Path(os.environ.get("LOCALAPPDATA") or Path.home() / "AppData" / "Local") / "PANO PRO"
_DESKTOP_STATE_FILE = _APP_DIR / "desktop_state.json"
_DESKTOP_LOG_FILE = _APP_DIR / "logs" / "desktop.log"


def enable_crash_logging(log_path: Path = _DESKTOP_LOG_FILE) -> Path | None:
    """Capture crashes to a log file so silent exits become diagnosable.

    The launcher console only shows "exited, error should be shown above"
    with nothing above it when the process dies from a native fault or an
    exception on a background thread. faulthandler catches hard crashes
    (segfaults, aborts, OOM kills) with a Python traceback for every
    thread, and the exception hooks catch the rest.
    """
    import atexit
    import faulthandler
    import traceback
    from datetime import datetime

    try:
        log_path.parent.mkdir(parents=True, exist_ok=True)
        handle = log_path.open("a", encoding="utf-8", errors="replace")
        handle.write(
            f"\n=== PANO PRO v{__version__} started {datetime.now().isoformat(timespec='seconds')} pid={os.getpid()} ===\n"
        )
        handle.flush()
    except OSError:
        return None

    faulthandler.enable(file=handle, all_threads=True)

    def log_exception(exc_type, exc, tb) -> None:
        try:
            handle.write(f"--- unhandled exception {datetime.now().isoformat(timespec='seconds')} ---\n")
            traceback.print_exception(exc_type, exc, tb, file=handle)
            handle.flush()
        except OSError:
            pass
        sys.__excepthook__(exc_type, exc, tb)

    def log_thread_exception(args) -> None:
        log_exception(args.exc_type, args.exc_value, args.exc_traceback)

    sys.excepthook = log_exception
    threading.excepthook = log_thread_exception
    atexit.register(handle.flush)
    _append_recent_windows_faults(handle)
    return log_path


def _append_recent_windows_faults(handle) -> None:
    """Record the faulting module of recent native crashes into the log.

    A native access violation (e.g. inside Qt6WebEngineCore.dll) is caught by
    faulthandler as a thread dump, but the dump can't name the guilty DLL —
    only Windows' Application event log records "Faulting module name". On
    startup we pull the last day's Application Error entries for our Python
    process and append them, so the crash log is self-contained and no one
    has to open Event Viewer. Runs in a background thread so it never delays
    launch.
    """
    if sys.platform != "win32":
        return

    def worker() -> None:
        script = (
            "$ErrorActionPreference='SilentlyContinue';"
            "Get-WinEvent -FilterHashtable @{LogName='Application';"
            "ProviderName='Application Error';Level=2;"
            "StartTime=(Get-Date).AddHours(-24)} |"
            " Where-Object { $_.Message -match 'python' } |"
            " Select-Object -First 5 | ForEach-Object {"
            " $line = ($_.Message -split \"`r?`n\" |"
            " Select-String 'Faulting (module name|application name)') -join ' ';"
            " $_.TimeCreated.ToString('s') + '  ' + $line }"
        )
        try:
            result = subprocess.run(
                ["powershell", "-NoProfile", "-NonInteractive", "-Command", script],
                capture_output=True,
                text=True,
                timeout=20,
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
            )
        except (OSError, subprocess.SubprocessError):
            return
        output = (result.stdout or "").strip()
        if not output:
            return
        try:
            handle.write("--- recent Windows faulting modules (Application event log) ---\n")
            handle.write(output + "\n")
            handle.flush()
        except OSError:
            pass

    threading.Thread(target=worker, name="fault-log-scan", daemon=True).start()


_RENDER_STATE_FILE = Path.home() / ".pano_namer_render_state.json"


# Step down a render tier once this many crashes are seen within the window.
_CRASH_FALLBACK_THRESHOLD = 3
_CRASH_WINDOW_DAYS = 30

# Render tiers, most to least hardware-accelerated:
#   gpu       - full hardware acceleration incl. GPU compositing. Crashes the
#               field machines, so it is now opt-in via PANOPRO_FORCE_GPU only.
#   gpu_safe  - DEFAULT. GPU + WebGL still hardware-accelerated, but GPU
#               compositing is disabled so the browser presents the final frame
#               on the CPU. This removes the "Scanout" shared-image path that
#               faults inside Qt6WebEngineCore (issues #21/#26/#39/#42/#53) while
#               keeping the 360 viewer. Reproduced and then prevented on real
#               hardware: --disable-gpu-compositing stops the SharedImage crash
#               and WebGL stays on the GPU. --disable-direct-composition alone
#               (the first attempt) was insufficient on FH-UAV-II.
#   software  - GPU off entirely; stable on broken drivers, no WebGL viewer.
_RENDER_TIERS = ("gpu", "gpu_safe", "software")

# Tiers the auto crash-fallback is allowed to pick. Full "gpu" is opt-in only.
_AUTO_RENDER_TIERS = ("gpu_safe", "software")


def _next_render_tier(tier: str) -> str:
    try:
        index = _RENDER_TIERS.index(tier)
    except ValueError:
        return "gpu_safe"
    return _RENDER_TIERS[min(index + 1, len(_RENDER_TIERS) - 1)]


def _now_iso() -> str:
    from datetime import datetime, timezone

    return datetime.now(timezone.utc).isoformat()


def _recent_crashes(timestamps: list, now_iso: str) -> list:
    """Keep only crash timestamps within the rolling window (unparseable kept)."""
    from datetime import datetime, timedelta

    def parse(value):
        try:
            return datetime.fromisoformat(str(value))
        except (TypeError, ValueError):
            return None

    now = parse(now_iso)
    if now is None:
        return list(timestamps)
    cutoff = now - timedelta(days=_CRASH_WINDOW_DAYS)
    kept = []
    for value in timestamps:
        parsed = parse(value)
        if parsed is None or parsed >= cutoff:
            kept.append(value)
    return kept


def resolve_render_mode(
    state_file: Path = _RENDER_STATE_FILE, now_iso: str | None = None
) -> str:
    """Decide the render tier ('gpu' / 'gpu_safe' / 'software'), self-healing.

    The default is ``gpu_safe``: GPU + WebGL stay hardware-accelerated but GPU
    compositing is disabled, so Chromium never allocates the "Scanout"
    shared-image that faults inside Qt6WebEngineCore.dll on the field machines
    (issues #21/#26/#39/#42/#53). This was reproduced and then prevented on real
    hardware, and confirmed stable on FH-UAV-II under load, so every machine
    gets it from launch #1 — no one has to crash first. Full ``gpu`` (with GPU
    compositing) is opt-in via PANOPRO_FORCE_GPU for anyone who wants it.

    If ``gpu_safe`` itself keeps crashing, the auto-fallback drops to
    ``software`` (GPU off, no WebGL viewer, but rock-solid). Each launch writes a
    "running" sentinel (its start time) that a clean exit removes; a later launch
    that still finds the sentinel records a crash timestamp. Once there are
    ``_CRASH_FALLBACK_THRESHOLD`` crashes within ``_CRASH_WINDOW_DAYS`` days, we
    drop to software and reset the window. The crash history is *rolling*, not
    consecutive — a clean session between crashes no longer resets the count
    (the old "two consecutive" rule never fired in the field, re-reported
    2026-07-15).

    Overrides: PANOPRO_FORCE_GPU=1 pins full GPU (and clears any past fallback
    and crash history); PANOPRO_DISABLE_GPU=1 pins software;
    PANOPRO_RENDER_MODE=gpu|gpu_safe|software pins a specific tier.
    """
    now_iso = now_iso or _now_iso()
    if os.environ.get("PANOPRO_FORCE_GPU") == "1":
        _write_render_state(state_file, {"tier": "gpu", "running": now_iso, "crashes": []})
        return "gpu"
    if os.environ.get("PANOPRO_DISABLE_GPU") == "1":
        return "software"
    pinned = os.environ.get("PANOPRO_RENDER_MODE")
    if pinned in _RENDER_TIERS:
        if pinned != "software":
            _write_render_state(state_file, {"tier": pinned, "running": now_iso, "crashes": []})
        return pinned

    state = _read_render_state(state_file)
    # Legacy hard software pin written by 2.8.x before tiers existed.
    if state.get("mode") == "software":
        state = {}

    # Only gpu_safe/software are auto tiers now. A stored full "gpu" (the old
    # default from <=2.8.1, or a stale value) migrates to the gpu_safe default.
    tier = state.get("tier")
    if tier not in _AUTO_RENDER_TIERS:
        tier = "gpu_safe"
    if tier == "software":
        from datetime import UTC, datetime, timedelta

        if state.get("manual"):
            return "software"
        try:
            since = datetime.fromisoformat(state["since"]).astimezone(UTC)
            elapsed = datetime.fromisoformat(now_iso).astimezone(UTC) - since
            older_version = tuple(map(int, state["version"].split("."))) < tuple(map(int, __version__.split(".")))
            if elapsed < timedelta(days=_CRASH_WINDOW_DAYS) and not older_version:
                return "software"
        except (KeyError, TypeError, AttributeError, ValueError):
            pass  # Older releases did not record when or why software mode began.
        tier = "gpu_safe"
        state = {}

    raw = state.get("crashes")
    crashes = list(raw) if isinstance(raw, list) else []
    running = state.get("running")
    if running:
        # Previous launch never cleared its sentinel -> it crashed. Record when
        # (the crashed run's start time; fall back to now for legacy booleans).
        crashes.append(running if isinstance(running, str) else now_iso)
    crashes = _recent_crashes(crashes, now_iso)

    if len(crashes) >= _CRASH_FALLBACK_THRESHOLD:
        tier = _next_render_tier(tier)
        crashes = []  # fresh window for the new tier
        if tier == "software":
            _write_render_state(state_file, {"tier": "software", "crashes": [], "since": now_iso, "version": __version__})
            return "software"
    _write_render_state(state_file, {"tier": tier, "running": now_iso, "crashes": crashes})
    return tier


def mark_render_clean_exit(state_file: Path = _RENDER_STATE_FILE) -> None:
    """On a clean shutdown, clear only the running sentinel.

    Crucially this preserves the crash history — clearing it here (as an earlier
    version did) is exactly what stopped the auto-fallback from ever firing.
    """
    state = _read_render_state(state_file)
    if state.get("mode") == "software" or state.get("tier") == "software":
        return
    state.pop("running", None)
    _write_render_state(state_file, state)


def _read_render_state(state_file: Path) -> dict:
    try:
        return json.loads(state_file.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return {}


def _write_render_state(state_file: Path, data: dict) -> None:
    try:
        state_file.write_text(json.dumps(data), encoding="utf-8")
    except OSError:
        pass


def configure_webengine(mode: str) -> str:
    """Apply Chromium flags for the chosen render mode before QtWebEngine init.

    'gpu' keeps full hardware acceleration incl. GPU compositing (opt-in). The
    default 'gpu_safe' keeps the GPU and WebGL hardware-accelerated but adds
    --disable-gpu-compositing (browser presents on the CPU) plus
    --disable-direct-composition, which together remove the "Scanout"
    shared-image path that faults inside Qt6WebEngineCore (issues #39/#53) — the
    360 viewer still works. 'software' disables the GPU entirely — verified
    stable on a broken driver; the viewer's WebGL is unavailable in this mode,
    but the app no longer crashes. PANOPRO_CHROMIUM_FLAGS overrides the string
    entirely.

    Chromium reads QTWEBENGINE_CHROMIUM_FLAGS during QtWebEngine init, so this
    must run before QApplication is constructed. Returns the applied flags.
    """
    if mode == "software":
        default_flags = "--disable-gpu-sandbox --no-sandbox --disable-gpu --disable-gpu-compositing"
    elif mode == "gpu_safe":
        default_flags = "--disable-gpu-sandbox --no-sandbox --disable-gpu-compositing --disable-direct-composition"
    else:
        default_flags = "--disable-gpu-sandbox --no-sandbox"
    flags = os.environ.get("PANOPRO_CHROMIUM_FLAGS", default_flags)
    existing = os.environ.get("QTWEBENGINE_CHROMIUM_FLAGS", "")
    applied = f"{existing} {flags}".strip()
    os.environ["QTWEBENGINE_CHROMIUM_FLAGS"] = applied
    return applied


def ensure_std_streams() -> None:
    """Guarantee sys.stdout/sys.stderr are real writable streams.

    In windowed / pythonw processes (the Start launcher and the frozen
    no-console exe) these are None. uvicorn configures logging against
    sys.stderr on startup, so a None stream crashes the server thread before
    it binds the port, which surfaces as ERR_CONNECTION_REFUSED in the web
    view. Point any missing stream at devnull so logging has somewhere to go.
    """
    devnull = None
    for name in ("stdout", "stderr"):
        if getattr(sys, name, None) is None:
            if devnull is None:
                devnull = open(os.devnull, "w", encoding="utf-8")
            setattr(sys, name, devnull)


def _desktop_port_in_use(error: OSError) -> bool:
    return error.errno == errno.EADDRINUSE or getattr(error, "winerror", None) == 10048


def _bind_loopback(port: int) -> socket.socket:
    sock = socket.socket()
    try:
        if os.name == "nt":
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        else:
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        sock.bind(("127.0.0.1", port))
        return sock
    except BaseException:
        sock.close()
        raise


def bind_desktop_socket(profile_dir: Path) -> tuple[socket.socket, bool]:
    """Return a bound socket and whether the window needs temporary storage."""
    port_file = profile_dir / "port"
    missing = False
    saved = None
    try:
        value = int(port_file.read_text(encoding="ascii"))
        if 1 <= value <= 65535:
            saved = value
    except FileNotFoundError:
        missing = True
    except (OSError, ValueError):
        pass

    temporary = False
    if saved is not None:
        try:
            return _bind_loopback(saved), False
        except OSError as error:
            temporary = _desktop_port_in_use(error)

    # Windows can reserve blocks in the dynamic range after a reboot.
    candidates = random.sample(range(20000, 40000), 21)
    if saved in candidates:
        candidates.remove(saved)
    for port in candidates[:20]:
        try:
            sock = _bind_loopback(port)
            break
        except OSError as error:
            last_error = error
    else:
        raise OSError("Could not bind any of 20 desktop ports in 20000-39999.") from last_error

    if not temporary:
        try:
            profile_dir.mkdir(parents=True, exist_ok=True)
            with tempfile.NamedTemporaryFile(dir=profile_dir, delete=False) as stream:
                draft = Path(stream.name)
                stream.write(str(port).encode("ascii"))
            try:
                if missing:
                    # A simultaneous first launch may already own the saved origin.
                    os.link(draft, port_file)
                else:
                    os.replace(draft, port_file)
            finally:
                draft.unlink(missing_ok=True)
        except OSError:
            # Even a read-only profile directory should allow a temporary launch.
            temporary = True
    return sock, temporary


def wait_for_server(port: int, timeout: float = 30.0) -> bool:
    """Block until the local server accepts a connection, or timeout elapses.

    Replaces a fixed sleep so the web view never loads the URL before uvicorn
    is listening (which showed up as ERR_CONNECTION_REFUSED on slower starts).
    """
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        try:
            with socket.create_connection(("127.0.0.1", port), timeout=0.5):
                return True
        except OSError:
            time.sleep(0.1)
    return False


def start_server(sock: socket.socket) -> None:
    import uvicorn

    from pano_namer.main import app

    server = uvicorn.Server(uvicorn.Config(app, log_level="warning"))
    server.run(sockets=[sock])


def _load_last_picker_dir(state_file: Path = _DESKTOP_STATE_FILE) -> Path | None:
    try:
        payload = json.loads(state_file.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return None
    raw_path = payload.get("last_picker_dir")
    if not raw_path:
        return None
    path = Path(raw_path)
    return path if path.is_dir() else None


def _save_last_picker_dir(directory: Path, state_file: Path = _DESKTOP_STATE_FILE) -> None:
    try:
        state_file.parent.mkdir(parents=True, exist_ok=True)
        state_file.write_text(
            json.dumps({"last_picker_dir": str(directory)}),
            encoding="utf-8",
        )
    except OSError:
        pass


def _selection_directory(selection: list[str]) -> Path | None:
    if not selection:
        return None
    first = Path(selection[0])
    if first.is_dir():
        return first
    if first.parent.exists():
        return first.parent
    return None


def show_splash(app):
    """Set the window icon and show the loading screen; returns the splash to finish later."""
    from PySide6.QtGui import QIcon
    from PySide6.QtWidgets import QSplashScreen

    # Never Path(__file__) here: once frozen this file is the entry script, outside the package.
    from pano_namer.desktop_splash import asset_path, splash_pixmap

    app.setWindowIcon(QIcon(str(asset_path("pano_pro.ico"))))
    screen = app.primaryScreen()
    splash = QSplashScreen(screen, splash_pixmap(asset_path("pano_pro_splash.png"), screen))
    splash.show()
    app.processEvents()
    return splash


def main() -> int:
    import atexit

    import getpass
    from PySide6.QtNetwork import QLocalServer, QLocalSocket

    instance_name = "InlineGroup.PanoPro." + getpass.getuser()
    def activate_existing():
        client = QLocalSocket()
        client.connectToServer(instance_name)
        if not client.waitForConnected(500):
            return False
        client.write(b"activate")
        client.flush()
        client.disconnectFromServer()
        return True

    if activate_existing():
        return 0
    ensure_std_streams()
    log_path = enable_crash_logging()
    if log_path is not None:
        print(f"Crash log: {log_path}")

    # Choose GPU vs software rendering (auto-falls back to software if a prior
    # launch crashed), then set Qt + Chromium flags before any QtWebEngine
    # import so they take effect. On a clean exit the crash sentinel is cleared.
    render_mode = resolve_render_mode()
    if render_mode == "software":
        # Match the verified-stable config: force Qt itself to software GL too,
        # not just Chromium, so the Qt<->Chromium shared-image path stays off
        # the broken driver (the QDxgiVSyncService crash on FH-UAV-II).
        os.environ["QT_OPENGL"] = "software"
    atexit.register(mark_render_clean_exit)
    applied_flags = configure_webengine(render_mode)
    if log_path is not None:
        try:
            with log_path.open("a", encoding="utf-8", errors="replace") as fh:
                fh.write(f"Render mode: {render_mode}\nQtWebEngine flags: {applied_flags}\n")
        except OSError:
            pass

    from PySide6.QtCore import QObject, QStandardPaths, Qt, QTimer, QUrl, Signal, Slot
    from PySide6.QtWebChannel import QWebChannel
    from PySide6.QtGui import QDesktopServices
    from PySide6.QtWebEngineCore import QWebEngineDownloadRequest, QWebEnginePage, QWebEngineProfile, QWebEngineSettings
    from shiboken6 import delete
    from PySide6.QtWebEngineWidgets import QWebEngineView
    from PySide6.QtWidgets import QApplication, QFileDialog, QMessageBox

    desktop_dir = Path.home() / "Desktop"
    fallback_dir = desktop_dir if desktop_dir.exists() else Path.home()

    def pick_directories() -> list[str]:
        nonlocal current_dir
        selections: list[str] = []
        while True:
            directory = QFileDialog.getExistingDirectory(
                None,
                "Select Photo Folder",
                str(current_dir),
                QFileDialog.ShowDirsOnly,
            )
            if not directory:
                break
            if directory not in selections:
                selections.append(directory)
            current_dir = Path(directory)
            _save_last_picker_dir(current_dir)
            choice = QMessageBox.question(
                None,
                "Add Another Folder",
                "Add another folder to this import batch?",
                QMessageBox.Yes | QMessageBox.No,
                QMessageBox.No,
            )
            if choice != QMessageBox.Yes:
                break
        return selections

    class DesktopBridge(QObject):
        selectionReady = Signal(str, str)

        def _open_files(self, title: str, file_filter: str) -> list[str]:
            nonlocal current_dir
            files, _ = QFileDialog.getOpenFileNames(
                None,
                title,
                str(current_dir),
                file_filter,
            )
            if files:
                next_dir = _selection_directory(files)
                if next_dir is not None:
                    current_dir = next_dir
                    _save_last_picker_dir(current_dir)
            return files

        @Slot(str, str)
        def openDialog(self, request_id: str, kind: str) -> None:
            if kind == "dxf":
                files = self._open_files(
                    "Select Area Files",
                    "Area Files (*.dxf *.kml)",
                )
            elif kind == "overlay":
                files = self._open_files(
                    "Select Georeferenced Overlay",
                    "Overlay Files (*.pdf *.png *.jpg *.jpeg)",
                )
            elif kind == "photos":
                files = self._open_files(
                    "Select Photos",
                    "Images (*.jpg *.jpeg *.png)",
                )
            elif kind == "photo-folder":
                files = pick_directories()
            else:
                files = []
            self.selectionReady.emit(request_id, json.dumps(files))

        @Slot(str, str)
        def openPath(self, path_value: str, mode: str) -> None:
            target = Path(path_value)
            if not target.exists():
                return
            if mode == "folder":
                target = target if target.is_dir() else target.parent
                QDesktopServices.openUrl(QUrl.fromLocalFile(str(target)))
                return
            if mode == "reveal":
                subprocess.Popen(["explorer.exe", "/select,", str(target)])
                return
            QDesktopServices.openUrl(QUrl.fromLocalFile(str(target)))

    # Qt recommends sharing GL contexts when QtWebEngine is used; without it
    # WebEngine can hit context conflicts on some drivers. Must be set before
    # the QApplication is created.
    QApplication.setAttribute(Qt.ApplicationAttribute.AA_ShareOpenGLContexts)

    if os.name == "nt":
        import ctypes
        ctypes.windll.shell32.SetCurrentProcessExplicitAppUserModelID("InlineGroup.PanoPro")
    from PySide6.QtCore import QSettings
    from pano_namer.desktop_window import DesktopWindow

    app = QApplication(sys.argv)
    instance = QLocalServer(app)
    instance.setSocketOptions(QLocalServer.SocketOption.UserAccessOption)
    if not instance.listen(instance_name):
        if activate_existing():
            return 0
        QMessageBox.critical(None, "PANO PRO", f"{instance.errorString()}\nLog: {_DESKTOP_LOG_FILE}")
        return 1
    splash = show_splash(app)
    settings = QSettings("Inline Group Inc.", "PANO PRO")
    os.environ.setdefault("PANOPRO_DATA_DIR", str(_APP_DIR / "data"))
    # Frozen, __file__ is <_MEIPASS>/desktop.py: use the exe's folder, where the installer writes legacy-checkout.txt.
    checkout = Path(sys.executable).parent if getattr(sys, "frozen", False) else Path(__file__).resolve().parents[1]
    try:
        roots = [Path.cwd(), checkout]
        hint = checkout / "legacy-checkout.txt"
        if getattr(sys, "frozen", False) and hint.is_file():
            roots.append(Path(hint.read_text(encoding="utf-8-sig").strip()))
        migrated = migrate_data(default_data_dir(), roots)
        old_state = Path.home() / ".pano_namer_desktop_state.json"
        if not _DESKTOP_STATE_FILE.exists() and old_state.is_file():
            _DESKTOP_STATE_FILE.parent.mkdir(parents=True, exist_ok=True)
            _DESKTOP_STATE_FILE.write_bytes(old_state.read_bytes())
    except (OSError, ValueError, sqlite3.Error) as error:
        QMessageBox.critical(None, "PANO PRO", f"Could not initialize desktop data.\n{error}\nLog: {_DESKTOP_LOG_FILE}")
        return 1
    current_dir = _load_last_picker_dir() or fallback_dir
    profile_dir = default_data_dir() / "webengine"
    try:
        sock, temporary = bind_desktop_socket(profile_dir)
    except OSError as error:
        QMessageBox.critical(None, "PANO PRO", f"Could not open the desktop server.\n{error}\nLog: {_DESKTOP_LOG_FILE}")
        return 1
    port = sock.getsockname()[1]
    threading.Thread(target=start_server, args=(sock,), daemon=True).start()
    if not wait_for_server(port):
        QMessageBox.critical(None, "PANO PRO", f"The desktop server did not start.\nLog: {_DESKTOP_LOG_FILE}")
        return 1

    view = QWebEngineView()
    profile = view.page().profile()
    named_profile = None
    if temporary or profile.isOffTheRecord():
        if temporary:
            # A concurrent window must not open the normal Chromium storage directory.
            named_profile = QWebEngineProfile(app)
        else:
            named_profile = QWebEngineProfile("PanoPro", app)
            named_profile.setPersistentStoragePath(str(profile_dir / "storage"))
            named_profile.setCachePath(str(profile_dir / "cache"))
        profile = named_profile
        view.setPage(QWebEnginePage(profile, view))
    window = DesktopWindow(view, settings, default_data_dir(), _DESKTOP_LOG_FILE)

    def activate_window():
        while instance.hasPendingConnections():
            instance.nextPendingConnection().deleteLater()
        if window.isMinimized():
            window.setWindowState(window.windowState() & ~Qt.WindowState.WindowMinimized)
        window.raise_()
        window.activateWindow()

    instance.newConnection.connect(activate_window)
    page = view.page()
    def finish_splash(_ok):
        splash.finish(window)
        page.loadFinished.disconnect(finish_splash)
    page.loadFinished.connect(finish_splash)
    channel = QWebChannel(page)
    bridge = DesktopBridge()
    channel.registerObject("desktopBridge", bridge)
    page.setWebChannel(channel)

    # HTML5 Fullscreen API support. QtWebEngine ignores element.requestFullscreen()
    # unless the setting is enabled AND the page's fullScreenRequested signal is
    # accepted, so the 360 viewer's "Full Screen" button did nothing in the
    # desktop app (it worked in a plain browser). Accept the request and drive
    # the window in/out of fullscreen to match. toggleOn() is true when entering.
    # The window remembers the page is in element fullscreen, so leaving by Esc,
    # F11 or the menu takes the page out of it too. When the user was already in
    # F11 full screen, the page leaving element fullscreen keeps the window there.
    page.settings().setAttribute(
        QWebEngineSettings.WebAttribute.FullScreenSupportEnabled, True
    )
    page.fullScreenRequested.connect(window.handle_page_fullscreen_request)

    title = f"PANO PRO v{__version__}"
    if render_mode == "software":
        title += " · safe graphics (360 view off)"
    window.setWindowTitle(title)
    title_timer = QTimer(view)
    title_timer.setSingleShot(True)
    title_timer.timeout.connect(lambda: window.setWindowTitle(title))
    pending: set[Path] = set()

    def notify(text: str) -> None:
        window.setWindowTitle(f"{title} - {text}")
        title_timer.start(6000)

    graphics = window.view_menu.addMenu("Graphics")
    graphics.addAction(f"Current mode: {render_mode}").setEnabled(False)

    def select_graphics(tier: str) -> None:
        preference = {"tier": tier, "crashes": []}
        if tier == "software":
            preference["manual"] = True
        _write_render_state(_RENDER_STATE_FILE, preference)
        notify("Restart PANO PRO to apply the graphics change.")

    graphics.addAction("Try GPU graphics on next start", lambda: select_graphics("gpu_safe"))
    graphics.addAction("Use safe software graphics on next start", lambda: select_graphics("software"))
    last_saved = None
    reveal = window.file_menu.addAction("Show last saved file", lambda: bridge.openPath(str(last_saved), "reveal"))
    window.file_menu.insertAction(window.exit_action, reveal)
    reveal.setEnabled(False)
    previous_export = None
    choosing_image = None
    deferred_json = None

    def download_requested(request: QWebEngineDownloadRequest) -> None:
        nonlocal previous_export, choosing_image, deferred_json
        suggested = Path(request.suggestedFileName()).name
        name = Path(suggested)
        if (choosing_image and name.suffix.lower() == ".json" and name.stem == choosing_image[0]
                and time.monotonic() - choosing_image[1] <= 3):
            # A native file dialog runs a nested event loop. Qt requires a decision
            # before returning from this signal, so replay the sidecar after Save As.
            deferred_json = (request.url(), suggested)
            request.cancel()
            return
        paired = (previous_export is not None and name.suffix.lower() == ".json"
                  and name.stem == previous_export[0] and time.monotonic() - previous_export[1] <= 3)
        if paired:
            first = previous_export[2]
            previous_export = None
            if first is None:
                request.cancel()
                return
            directory = first.parent
            filename = download_filename(first.stem + name.suffix,
                                         lambda n: (directory / n) in pending or (directory / n).exists())
            path = directory / filename
        else:
            previous_export = None
            downloads = QStandardPaths.writableLocation(QStandardPaths.StandardLocation.DownloadLocation)
            directory = Path(settings.value("saveFolder") or downloads or Path.home() / "Downloads")
            filename = download_filename(suggested, lambda n: (directory / n) in pending or (directory / n).exists())
            if name.suffix.lower() in {".jpg", ".jpeg"}:
                choosing_image = (name.stem, time.monotonic())
            chosen, _ = QFileDialog.getSaveFileName(window, "Save As", str(directory / filename),
                                                    f"{name.suffix[1:].upper()} files (*{name.suffix})" if name.suffix else "All files (*)")
            path = Path(chosen) if chosen else None
            if name.suffix.lower() in {".jpg", ".jpeg"}:
                choosing_image = None
                previous_export = (name.stem, time.monotonic(), path)
                replay = deferred_json
                deferred_json = None
                if path and replay:
                    page.download(*replay)
            if path is None:
                request.cancel()
                return
            settings.setValue("saveFolder", str(path.parent))
        pending.add(path)
        request.setDownloadDirectory(str(path.parent))
        request.setDownloadFileName(path.name)

        def finished() -> None:
            nonlocal last_saved
            pending.discard(path)
            if request.state() == QWebEngineDownloadRequest.DownloadState.DownloadCompleted:
                last_saved = path
                reveal.setEnabled(True)
                notify(f"Saved {path}")
            elif request.state() == QWebEngineDownloadRequest.DownloadState.DownloadInterrupted:
                notify(f"Download failed: {request.interruptReasonString()}")
            request.deleteLater()

        request.isFinishedChanged.connect(finished)
        request.accept()

    def report_requested(request):
        url = request.requestedUrl()
        if (url.scheme() == "http" and url.host() == "127.0.0.1" and url.port() == port
                and re.fullmatch(r"/api/collections/\d+/report\.(csv|pdf)", url.path())):
            page.download(url)

    page.newWindowRequested.connect(report_requested)
    profile.downloadRequested.connect(download_requested)
    view.load(QUrl(f"http://127.0.0.1:{port}/?render={render_mode}"))
    window.show()
    if migrated:
        notify(f"Data now lives in {default_data_dir()}. The original folder remains as a backup.")
    if temporary:
        notify("Temporary window: settings saved here won't carry over.")
    try:
        return app.exec()
    finally:
        # The view owns the page. Flush the disk profile after its page is gone.
        delete(window)
        if named_profile is not None:
            delete(named_profile)


if __name__ == "__main__":
    raise SystemExit(main())
