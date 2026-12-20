"""View menu behaviour of the desktop window, driven offscreen with a fake web view."""

from __future__ import annotations

import pytest

pytest.importorskip("PySide6.QtWidgets")

from PySide6.QtCore import QPoint  # noqa: E402
from PySide6.QtWidgets import QApplication, QWidget  # noqa: E402

from pano_namer.desktop_window import PANO_OVERLAYS_OFF_JS, DesktopWindow  # noqa: E402


@pytest.fixture(scope="module")
def qapp():
    app = QApplication.instance()
    if app is None:
        with pytest.MonkeyPatch.context() as patch:
            patch.setenv("QT_QPA_PLATFORM", "offscreen")
            app = QApplication([])
    return app


class FakePage:
    """Records scripts; like QtWebEngine, answers arrive later (see answer())."""

    def __init__(self):
        self.off = False
        self.scripts = []
        self.callbacks = []

    def runJavaScript(self, script, world_id=0, callback=None):
        self.scripts.append(script)
        if callback is not None:
            self.callbacks.append(callback)

    def answer(self):
        callbacks, self.callbacks = self.callbacks, []
        for callback in callbacks:
            callback(self.off)


class FakeView(QWidget):
    def __init__(self):
        super().__init__()
        self.fake_page = FakePage()
        self.zoom = 1.0

    def page(self):
        return self.fake_page

    def zoomFactor(self):
        return self.zoom

    def setZoomFactor(self, value):
        self.zoom = value

    def reload(self):
        pass


class FakeSettings:
    def value(self, key, default=None, type=None):
        return default

    def setValue(self, key, value):
        pass


@pytest.fixture
def window(qapp, tmp_path):
    view = FakeView()
    window = DesktopWindow(view, FakeSettings(), tmp_path, tmp_path / "logs" / "desktop.log")
    yield window, view.fake_page
    window.view_menu.hide()
    window.deleteLater()


def open_view_menu(window):
    window.view_menu.popup(QPoint(0, 0))
    assert window.view_menu.isVisible()


def test_pano_overlays_menu_entry_switches_section(window):
    window, page = window
    action = window.pano_overlays_action
    assert action.text() == "Pano Overlays"
    assert action.shortcut().toString() == "Ctrl+2"
    action.trigger()
    assert page.scripts[-1] == """document.querySelector('.app-switcher [data-app="pano-overlays"]').click()"""


def test_pano_overlays_menu_entry_greyed_out_while_switched_off(window):
    window, page = window
    page.off = True
    open_view_menu(window)
    assert page.scripts[-1] == PANO_OVERLAYS_OFF_JS
    page.answer()
    assert not window.pano_overlays_action.isEnabled()
    # Closing the menu re-arms Ctrl+2; the page itself ignores it while off.
    window.view_menu.hide()
    assert window.pano_overlays_action.isEnabled()


def test_pano_overlays_menu_entry_enabled_while_switched_on(window):
    window, page = window
    open_view_menu(window)
    page.answer()
    assert window.pano_overlays_action.isEnabled()


def test_late_answer_after_menu_closed_keeps_shortcut_live(window):
    window, page = window
    page.off = True
    open_view_menu(window)
    window.view_menu.hide()
    page.answer()
    assert window.pano_overlays_action.isEnabled()
