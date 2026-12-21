"""Full screen in the desktop window: Esc and F11 leave it, and the page follows.

Runs Qt offscreen with the stand-in web view from conftest.py. It never starts the desktop app.
"""
import pytest

QtWidgets = pytest.importorskip("PySide6.QtWidgets")
from PySide6.QtCore import QEvent, QSettings, Qt  # noqa: E402
from PySide6.QtTest import QTest  # noqa: E402


class FakeRequest:
    """Stands in for QWebEngineFullScreenRequest."""

    def __init__(self, on):
        self.on = on
        self.accepted = False

    def toggleOn(self):
        return self.on

    def accept(self):
        self.accepted = True


@pytest.fixture
def window(fake_view, tmp_path):
    from pano_namer.desktop_window import DesktopWindow

    settings = QSettings(str(tmp_path / "desktop.ini"), QSettings.Format.IniFormat)
    win = DesktopWindow(fake_view, settings, tmp_path, tmp_path / "desktop.log")
    win.show()
    win.activateWindow()
    assert QTest.qWaitForWindowActive(win)
    win.view.setFocus()
    yield win
    win.close()
    win.deleteLater()
    QtWidgets.QApplication.sendPostedEvents(None, QEvent.Type.DeferredDelete)


def press(win, key, modifiers=Qt.KeyboardModifier.NoModifier):
    # Through the window handle, so Qt's shortcut handling runs as it does for real keys.
    QTest.keyClick(win.windowHandle(), key, modifiers)


def wait_until(condition, timeout_ms=2000):
    for _ in range(timeout_ms // 10):
        if condition():
            return True
        QTest.qWait(10)
    return condition()


def test_f11_toggles_full_screen_although_the_menu_bar_is_hidden(window):
    press(window, Qt.Key.Key_F11)
    assert window.isFullScreen()
    assert window.menuBar().isHidden()
    press(window, Qt.Key.Key_F11)  # used to do nothing: hidden menu bar, dead shortcut
    assert not window.isFullScreen()
    assert window.menuBar().isVisible()


def test_view_shortcuts_still_work_in_full_screen(window):
    press(window, Qt.Key.Key_F11)
    press(window, Qt.Key.Key_Equal, Qt.KeyboardModifier.ControlModifier)
    assert window.view.zoom == pytest.approx(1.1)


@pytest.mark.parametrize("maximized", [False, True])
def test_escape_exits_full_screen_and_restores_the_previous_state(window, maximized):
    if maximized:
        window.showMaximized()
    press(window, Qt.Key.Key_F11)
    assert window.isFullScreen()
    assert window.exit_fullscreen_action.isEnabled()
    press(window, Qt.Key.Key_Escape)
    assert not window.isFullScreen()
    assert window.isMaximized() == maximized
    assert window.menuBar().isVisible()
    assert not window.exit_fullscreen_action.isEnabled()
    assert window.view.keys == []  # the shell took Esc; the page never saw it


def test_escape_reaches_the_page_when_not_full_screen(window):
    assert not window.exit_fullscreen_action.isEnabled()
    press(window, Qt.Key.Key_Escape)
    assert window.view.keys == [Qt.Key.Key_Escape]
    assert not window.isFullScreen()


@pytest.mark.parametrize("already_f11", [False, True])
@pytest.mark.parametrize("leave", ["escape", "f11", "menu"])
def test_leaving_full_screen_takes_the_page_out_of_element_fullscreen(window, leave, already_f11):
    page = window.view.page()
    if already_f11:
        press(window, Qt.Key.Key_F11)
    request = FakeRequest(True)
    window.handle_page_fullscreen_request(request)
    assert request.accepted
    assert window.isFullScreen() and window.page_fullscreen
    if leave == "menu":
        next(a for a in window.view_menu.actions() if a.text() == "Full screen").trigger()
    else:
        press(window, Qt.Key.Key_Escape if leave == "escape" else Qt.Key.Key_F11)
    assert not window.isFullScreen()
    assert window.menuBar().isVisible()
    assert page.actions == [page.WebAction.ExitFullScreen]
    # The page then reports that it left: the window stays put, nothing loops.
    window.handle_page_fullscreen_request(FakeRequest(False))
    assert not window.isFullScreen() and not window.page_fullscreen
    assert page.actions == [page.WebAction.ExitFullScreen]


def test_page_exit_reported_during_trigger_does_not_recurse(window):
    page = window.view.page()
    # As if Qt emitted fullScreenRequested(False) from inside triggerAction.
    page.on_action = lambda action: window.handle_page_fullscreen_request(FakeRequest(False))
    window.handle_page_fullscreen_request(FakeRequest(True))
    press(window, Qt.Key.Key_Escape)
    assert not window.isFullScreen() and not window.page_fullscreen
    assert page.actions == [page.WebAction.ExitFullScreen]


def test_page_leaving_element_fullscreen_restores_the_window(window):
    page = window.view.page()
    window.handle_page_fullscreen_request(FakeRequest(True))
    window.handle_page_fullscreen_request(FakeRequest(False))
    assert not window.isFullScreen()
    assert window.menuBar().isVisible()
    assert page.actions == []


@pytest.mark.parametrize("maximized", [False, True])
def test_page_leaving_element_fullscreen_keeps_an_f11_full_screen(window, maximized):
    page = window.view.page()
    if maximized:
        window.showMaximized()
    press(window, Qt.Key.Key_F11)
    window.handle_page_fullscreen_request(FakeRequest(True))
    assert window.isFullScreen() and window.page_fullscreen
    # The 360 viewer's own button leaves element fullscreen: F11 full screen stays (it used to drop).
    window.handle_page_fullscreen_request(FakeRequest(False))
    assert window.isFullScreen() and not window.page_fullscreen
    assert window.menuBar().isHidden() and window.exit_fullscreen_action.isEnabled()
    assert page.actions == []
    # Esc then leaves F11 full screen as usual, back to the state before it.
    press(window, Qt.Key.Key_Escape)
    assert not window.isFullScreen()
    assert window.isMaximized() == maximized
    assert window.view.keys == []
    assert page.actions == []


def test_late_page_exit_does_not_undo_a_new_f11_full_screen(window):
    window.handle_page_fullscreen_request(FakeRequest(True))  # the page puts the window in full screen
    press(window, Qt.Key.Key_Escape)  # leaves both; the page is asked to exit
    press(window, Qt.Key.Key_F11)  # full screen again before the page reports back
    window.handle_page_fullscreen_request(FakeRequest(False))
    assert window.isFullScreen()
    assert window.menuBar().isHidden()


def test_hint_shows_on_entering_and_hides_on_leaving(window):
    hint = window.fullscreen_hint
    assert hint.isHidden()
    press(window, Qt.Key.Key_F11)
    QtWidgets.QApplication.processEvents()
    assert hint.isVisible()
    assert hint.text() == "Press Esc or F11 to exit full screen"
    assert hint.testAttribute(Qt.WidgetAttribute.WA_TransparentForMouseEvents)
    assert window.fullscreen_hint_timer.isActive()
    assert window.fullscreen_hint_timer.interval() == 3000
    assert abs(hint.geometry().center().x() - window.width() // 2) <= 1
    assert hint.y() < window.height() // 4
    press(window, Qt.Key.Key_Escape)
    assert hint.isHidden()
    assert not window.fullscreen_hint_timer.isActive()


def test_hint_hides_itself_after_a_moment(window):
    window.fullscreen_hint_timer.setInterval(20)
    press(window, Qt.Key.Key_F11)
    assert window.fullscreen_hint.isVisible()
    assert wait_until(window.fullscreen_hint.isHidden)
    assert window.isFullScreen()
