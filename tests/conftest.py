"""Desktop-window fixtures: an offscreen QApplication and a stand-in for the web view.

Nothing here starts the desktop app. PySide6 is imported only when a test asks for these.
"""

from __future__ import annotations

import functools
import subprocess
import sys
from types import SimpleNamespace

import pytest

_OFFSCREEN_ARGV = ["pytest", "-platform", "offscreen"]


def _offscreen_qt_starts() -> bool:
    # A Qt platform plugin that fails to load aborts the process, so try it apart first.
    code = f"from PySide6.QtWidgets import QApplication; QApplication({_OFFSCREEN_ARGV!r})"
    try:
        return subprocess.run([sys.executable, "-c", code], capture_output=True, timeout=60).returncode == 0
    except (OSError, subprocess.TimeoutExpired):
        return False


@pytest.fixture(scope="session")
def qapp():
    """The one offscreen QApplication, or a clean skip where Qt cannot start offscreen."""
    QtWidgets = pytest.importorskip("PySide6.QtWidgets")
    app = QtWidgets.QApplication.instance()
    if app is None:
        if not _offscreen_qt_starts():
            pytest.skip("Qt cannot start offscreen here")
        app = QtWidgets.QApplication(_OFFSCREEN_ARGV)
    return app


class FakePage:
    """Stands in for QWebEnginePage: records scripts and web actions.

    Like QtWebEngine, script results arrive later: call answer() to deliver them.
    """

    WebAction = SimpleNamespace(ExitFullScreen="ExitFullScreen")

    def __init__(self):
        self.scripts = []
        self.callbacks = []
        self.actions = []
        # Called with each triggered action, as Qt may signal the window from inside triggerAction.
        self.on_action = None

    def runJavaScript(self, script, world_id=0, callback=None):
        self.scripts.append(script)
        if callback is not None:
            self.callbacks.append(callback)

    def answer(self, result):
        callbacks, self.callbacks = self.callbacks, []
        for callback in callbacks:
            callback(result)

    def triggerAction(self, action, checked=False):
        self.actions.append(action)
        if self.on_action is not None:
            self.on_action(action)


@functools.cache
def _fake_view_type():
    from PySide6.QtCore import Qt
    from PySide6.QtWidgets import QWidget

    class FakeView(QWidget):
        """Stands in for QWebEngineView: a focusable widget that records the keys the page gets."""

        def __init__(self):
            super().__init__()
            self.setFocusPolicy(Qt.FocusPolicy.StrongFocus)
            self.web_page = FakePage()
            self.keys = []
            self.zoom = 1.0

        def page(self):
            return self.web_page

        def zoomFactor(self):
            return self.zoom

        def setZoomFactor(self, value):
            self.zoom = value

        def reload(self):
            pass

        def keyPressEvent(self, event):
            self.keys.append(event.key())

    return FakeView


@pytest.fixture
def fake_view(qapp):
    """A fresh FakeView (QWidget) whose page() is a FakePage."""
    return _fake_view_type()()
