from __future__ import annotations

import ast
import json
import os
import struct
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
PACKAGE = ROOT / "pano_namer"
SPLASH = PACKAGE / "assets" / "pano_pro_splash.png"

# Runs in a fresh process: a Qt platform plugin that cannot start aborts the process instead of raising.
_QT_PROBE = r"""
import json, sys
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


def test_desktop_uses_splash_logo_and_keeps_ico_for_windows():
    source = (PACKAGE / "desktop.py").read_text(encoding="utf-8")
    assert 'splash_pixmap(assets / "pano_pro_splash.png"' in source
    assert 'QIcon(str(assets / "pano_pro.ico"))' in source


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
def qt_splash():
    env = {**os.environ, "QT_QPA_PLATFORM": "offscreen",
           "PYTHONPATH": os.pathsep.join(filter(None, [str(ROOT), os.environ.get("PYTHONPATH")]))}
    try:
        done = subprocess.run([sys.executable, "-c", _QT_PROBE, str(SPLASH)], cwd=ROOT, env=env,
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
