"""Loading-screen (splash) artwork for the desktop host."""

from pathlib import Path

from PySide6.QtCore import QRectF, QSize, QSizeF, Qt
from PySide6.QtGui import QColor, QPainter, QPen, QPixmap

SPLASH_LOGICAL_SIZE = 450  # long side, in logical (device-independent) pixels
SPLASH_MAX_SCREEN_HEIGHT = 0.45  # never taller than this share of the screen's available height
SPLASH_BORDER = QColor("#d5dde6")
# This package module sits at <_MEIPASS>/pano_namer/ in the installed app, beside the
# assets PANO-PRO.spec bundles. desktop.py can't use its own __file__ for them: it is
# PyInstaller's entry script, which runs from <_MEIPASS>/desktop.py, outside the package.
ASSETS_DIR = Path(__file__).resolve().parent / "assets"


def asset_path(name: str) -> Path:
    """A file from pano_namer/assets (the splash logo, the window icon), frozen or not."""
    return ASSETS_DIR / name


def splash_pixmap(path: Path, screen=None, logical_size: int = SPLASH_LOGICAL_SIZE,
                  max_height_fraction: float = SPLASH_MAX_SCREEN_HEIGHT) -> QPixmap:
    """Load the splash logo, sized for `screen` and sharp at its display scaling.

    The result is `logical_size` logical px on its long side (smaller on short screens), holds
    devicePixelRatio times as many real pixels, and carries that ratio so Qt draws it 1:1.
    A null pixmap is returned unchanged if the file cannot be loaded.
    """
    source = QPixmap(str(path))
    if source.isNull():
        return source
    ratio = screen.devicePixelRatio() if screen is not None else 1.0
    logical = QSizeF(source.size()).scaled(QSizeF(logical_size, logical_size), Qt.AspectRatioMode.KeepAspectRatio)
    if screen is not None:
        limit = screen.availableGeometry().height() * max_height_fraction
        if 0 < limit < logical.height():
            logical = logical * (limit / logical.height())
    device = QSize(max(1, round(logical.width() * ratio)), max(1, round(logical.height() * ratio)))
    pixmap = source.scaled(device, Qt.AspectRatioMode.KeepAspectRatio, Qt.TransformationMode.SmoothTransformation)
    pixmap.setDevicePixelRatio(ratio)
    # A hairline frame so the white card does not melt into a white window behind it.
    painter = QPainter(pixmap)
    painter.setPen(QPen(SPLASH_BORDER, 1))
    painter.drawRect(QRectF(0.5, 0.5, pixmap.width() / ratio - 1, pixmap.height() / ratio - 1))
    painter.end()
    return pixmap
