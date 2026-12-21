from __future__ import annotations

import ast
import json
import os
import shutil
import struct
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
PACKAGE = ROOT / "pano_namer"
SPLASH = PACKAGE / "assets" / "pano_pro_splash.png"
ICON = PACKAGE / "assets" / "pano_pro.ico"

# Runs in a fresh process: a Qt platform plugin that cannot start aborts the process instead of raising.
_QT_PROBE = r"""
import json, runpy, sys
from pathlib import Path
from PySide6.QtCore import QRect
from PySide6.QtWidgets import QApplication, QSplashScreen
app = QApplication([])
print("QT_READY", flush=True)
from pano_namer.desktop_splash import splash_pixmap

class Screen:
    def __init__(self, ratio, height):
        self.ratio, self.height = ratio, height
    def devicePixelRatio(self):
        return self.ratio
    def availableGeometry(self):
        return QRect(0, 0, 1920, self.height)

def describe(pixmap):
    size = pixmap.deviceIndependentSize()
    return {"null": pixmap.isNull(), "alpha": pixmap.hasAlpha(), "ratio": pixmap.devicePixelRatio(),
            "pixels": [pixmap.width(), pixmap.height()], "logical": [size.width(), size.height()]}

def frozen_entry(entry):
    # As installed, desktop.py is PyInstaller's entry script at <_MEIPASS>/desktop.py, outside the
    # package. Load a copy placed like that (not as __main__, so main() never runs) and show its splash.
    sys.frozen, sys._MEIPASS = True, str(entry.parent)
    splash = runpy.run_path(str(entry), run_name="frozen_entry_probe")["show_splash"](app)
    icon = app.windowIcon()
    return {"splash": describe(splash.pixmap()), "window": [splash.width(), splash.height()],
            "icon_null": icon.isNull(), "icon_sizes": sorted(size.width() for size in icon.availableSizes())}

asset = Path(sys.argv[1])
primary = app.primaryScreen()
pixmap = splash_pixmap(asset, primary)
splash = QSplashScreen(primary, pixmap)
print(json.dumps({
    "screen": {"ratio": primary.devicePixelRatio(), "height": primary.availableGeometry().height()},
    "primary": describe(pixmap),
    "window": [splash.width(), splash.height()],
    "hidpi": describe(splash_pixmap(asset, Screen(2.0, 1040))),
    "fractional": describe(splash_pixmap(asset, Screen(1.5, 860))),
    "short": describe(splash_pixmap(asset, Screen(1.25, 400))),
    "missing": describe(splash_pixmap(asset.with_name("missing-splash.png"), Screen(2.0, 1040))),
    "frozen_entry": frozen_entry(Path(sys.argv[2])),
}))
"""


def _png_size(path: Path) -> tuple[int, int]:
    header = path.read_bytes()[:24]
    assert header[:8] == b"\x89PNG\r\n\x1a\n" and header[12:16] == b"IHDR"
    return struct.unpack(">II", header[16:24])


def test_splash_asset_is_sharp_but_small():
    width, height = _png_size(SPLASH)
    # Enough pixels for the ~450 logical px card at 200% Windows scaling, without bloating the installer.
    assert 800 <= max(width, height) <= 1000
    assert min(width, height) >= 400
    assert SPLASH.stat().st_size < 300_000


def _ico_sizes(path: Path) -> list[int]:
    data = path.read_bytes()
    reserved, kind, count = struct.unpack("<HHH", data[:6])
    assert (reserved, kind) == (0, 1)
    return sorted(data[6 + 16 * index] or 256 for index in range(count))


def test_asset_path_finds_the_splash_logo_and_windows_icon_in_the_package():
    pytest.importorskip("PySide6.QtGui")
    from pano_namer.desktop_splash import asset_path

    assert asset_path("pano_pro_splash.png") == SPLASH.resolve()
    assert asset_path("pano_pro.ico") == ICON.resolve()
    assert asset_path("pano_pro.ico").is_file()


def _spec_package_data_includes() -> list[str]:
    tree = ast.parse((ROOT / "PANO-PRO.spec").read_text(encoding="utf-8"))
    for node in ast.walk(tree):
        if (isinstance(node, ast.Call) and getattr(node.func, "id", None) == "collect_data_files"
                and node.args and ast.literal_eval(node.args[0]) == "pano_namer"):
            return next(ast.literal_eval(keyword.value) for keyword in node.keywords if keyword.arg == "includes")
    raise AssertionError("PANO-PRO.spec does not collect pano_namer data files")


def test_frozen_build_bundles_splash_logo():
    # PyInstaller's collect_data_files globs each include pattern under the package directory.
    bundled = {match.resolve() for pattern in _spec_package_data_includes() for match in PACKAGE.glob(pattern)}
    assert SPLASH.resolve() in bundled


@pytest.fixture(scope="module")
def qt_splash(tmp_path_factory):
    entry = tmp_path_factory.mktemp("frozen") / "_internal" / "desktop.py"
    entry.parent.mkdir()
    shutil.copyfile(PACKAGE / "desktop.py", entry)
    env = {**os.environ, "QT_QPA_PLATFORM": "offscreen",
           "PYTHONPATH": os.pathsep.join(filter(None, [str(ROOT), os.environ.get("PYTHONPATH")]))}
    try:
        done = subprocess.run([sys.executable, "-c", _QT_PROBE, str(SPLASH), str(entry)], cwd=ROOT, env=env,
                              capture_output=True, text=True, timeout=120)
    except subprocess.TimeoutExpired:
        pytest.skip("PySide6 did not start offscreen in time")
    if "QT_READY" not in done.stdout:
        pytest.skip("PySide6 cannot start offscreen: " + done.stderr.strip()[-300:])
    assert done.returncode == 0, done.stderr
    return json.loads(done.stdout.strip().splitlines()[-1])


def test_splash_pixmap_fits_primary_screen(qt_splash):
    pixmap, screen = qt_splash["primary"], qt_splash["screen"]
    assert not pixmap["null"] and not pixmap["alpha"]
    assert pixmap["ratio"] == screen["ratio"]
    width, height = pixmap["logical"]
    assert 400 <= width <= 460 and width > height
    assert height <= 0.45 * screen["height"] + 0.5
    assert qt_splash["window"] == [round(width), round(height)]


def test_splash_pixmap_is_sharp_at_display_scaling(qt_splash):
    hidpi, fractional = qt_splash["hidpi"], qt_splash["fractional"]
    assert hidpi["ratio"] == 2.0
    assert hidpi["pixels"] == [900, 450] and hidpi["logical"] == [450, 225]
    assert fractional["ratio"] == 1.5
    assert fractional["pixels"][0] == 675 and fractional["logical"][0] == pytest.approx(450)


def test_splash_pixmap_shrinks_on_short_screens_and_tolerates_missing_file(qt_splash):
    short = qt_splash["short"]
    assert short["ratio"] == 1.25
    assert short["logical"][1] <= 0.45 * 400 + 0.5
    assert qt_splash["missing"]["null"]


def test_frozen_entry_script_still_shows_the_splash_logo_and_windows_icon(qt_splash):
    # Used to look beside the entry script, in <_MEIPASS>/assets: a 0x0 splash and no window icon.
    frozen = qt_splash["frozen_entry"]
    assert frozen["splash"] == qt_splash["primary"] and not frozen["splash"]["null"]
    assert frozen["window"] == qt_splash["window"]
    assert not frozen["icon_null"]
    # The multi-size .ico, so Windows has a sharp taskbar and title-bar icon at every scaling.
    assert frozen["icon_sizes"] == _ico_sizes(ICON)
