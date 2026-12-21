"""View menu behaviour of the desktop window, driven offscreen with the fake web view from conftest.py."""

from __future__ import annotations

import pytest

pytest.importorskip("PySide6.QtWidgets")

from PySide6.QtCore import QPoint, QSettings  # noqa: E402

from pano_namer.desktop_window import PANO_OVERLAYS_OFF_JS, DesktopWindow  # noqa: E402


@pytest.fixture
def window(fake_view, tmp_path):
    settings = QSettings(str(tmp_path / "desktop.ini"), QSettings.Format.IniFormat)
    window = DesktopWindow(fake_view, settings, tmp_path, tmp_path / "logs" / "desktop.log")
    yield window, fake_view.page()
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
    open_view_menu(window)
    assert page.scripts[-1] == PANO_OVERLAYS_OFF_JS
    page.answer(True)  # switched off
    assert not window.pano_overlays_action.isEnabled()
    # Closing the menu re-arms Ctrl+2; the page itself ignores it while off.
    window.view_menu.hide()
    assert window.pano_overlays_action.isEnabled()


def test_pano_overlays_menu_entry_enabled_while_switched_on(window):
    window, page = window
    open_view_menu(window)
    page.answer(False)
    assert window.pano_overlays_action.isEnabled()


def test_late_answer_after_menu_closed_keeps_shortcut_live(window):
    window, page = window
    open_view_menu(window)
    window.view_menu.hide()
    page.answer(True)  # switched off
    assert window.pano_overlays_action.isEnabled()
