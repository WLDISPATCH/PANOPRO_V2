from pathlib import Path

from PySide6.QtCore import QEvent, Qt, QTimer, QUrl
from PySide6.QtGui import QAction, QDesktopServices
from PySide6.QtWidgets import QApplication, QLabel, QMainWindow, QMessageBox

from pano_namer import __version__

FULLSCREEN_HINT = "Press Esc or F11 to exit full screen"
FULLSCREEN_HINT_MS = 3000
# pano-overlays-setting.js marks <html> when Pano Overlays is switched off.
PANO_OVERLAYS_OFF_JS = "document.documentElement.classList.contains('pano-overlays-off')"


class DesktopWindow(QMainWindow):
    def __init__(self, view, settings, data: Path, log: Path):
        super().__init__()
        self.view = view
        self.settings = settings
        self.was_maximized = False
        # The page's HTML5 element fullscreen (the 360 viewer's Full Screen button).
        # QWebEnginePage has no getter, so handle_page_fullscreen_request tracks it.
        self.page_fullscreen = False
        # Whether the page's element fullscreen is what put the window in full screen. When it
        # was already in F11 full screen, the page leaving element fullscreen keeps it there.
        self.page_owns_fullscreen = False
        self._fullscreen_ui = False
        # Esc leaves full screen. It is enabled only while full screen, so otherwise
        # Esc still reaches the page, where modals and dialogs close on it.
        self.exit_fullscreen_action = QAction("Exit full screen", self)
        self.exit_fullscreen_action.setShortcut("Esc")
        self.exit_fullscreen_action.setEnabled(False)
        self.exit_fullscreen_action.triggered.connect(lambda: self.set_fullscreen(False))
        self.addAction(self.exit_fullscreen_action)
        self.fullscreen_hint = QLabel(FULLSCREEN_HINT, self)
        self.fullscreen_hint.setAttribute(Qt.WidgetAttribute.WA_TransparentForMouseEvents)
        self.fullscreen_hint.setStyleSheet(
            "background: rgba(15, 23, 42, 200); color: white; border-radius: 8px; padding: 8px 18px;")
        self.fullscreen_hint.hide()
        self.fullscreen_hint_timer = QTimer(self)
        self.fullscreen_hint_timer.setSingleShot(True)
        self.fullscreen_hint_timer.setInterval(FULLSCREEN_HINT_MS)
        self.fullscreen_hint_timer.timeout.connect(self.fullscreen_hint.hide)
        self.setCentralWidget(view)
        self.resize(1440, 960)
        if geometry := settings.value("geometry"):
            self.restoreGeometry(geometry)
        if not any(screen.availableGeometry().intersects(self.frameGeometry()) for screen in QApplication.screens()):
            self.move(QApplication.primaryScreen().availableGeometry().topLeft())
        view.setZoomFactor(settings.value("zoom", 1.0, type=float))
        self.file_menu = self.menuBar().addMenu("&File")
        self.file_menu.addAction("Open data folder", lambda: QDesktopServices.openUrl(QUrl.fromLocalFile(str(data))))
        self.exit_action = self.file_menu.addAction("Exit", self.close)
        self.view_menu = menu = self.menuBar().addMenu("&View")
        for title, key, app in [("Pano Pro", "Ctrl+1", "panopro"), ("Pano Overlays", "Ctrl+2", "pano-overlays")]:
            script = f"""document.querySelector('.app-switcher [data-app="{app}"]').click()"""
            action = menu.addAction(title, lambda checked=False, js=script: view.page().runJavaScript(js))
            action.setShortcut(key)
        self.pano_overlays_action = action
        menu.aboutToShow.connect(self.refresh_pano_overlays_action)
        # Ctrl+2 stays live while the menu is closed so it works again as soon
        # as the setting is back on; the page ignores it while it is off.
        menu.aboutToHide.connect(lambda: self.pano_overlays_action.setEnabled(True))
        menu.addAction("Reload", view.reload).setShortcut("F5")
        for name, key, amount in [("Zoom in", "Ctrl+=", .1), ("Zoom out", "Ctrl+-", -.1), ("Reset zoom", "Ctrl+0", 0)]:
            action = menu.addAction(name, lambda checked=False, delta=amount: self.zoom(delta))
            action.setShortcut(key)
        menu.addAction("Full screen", lambda: self.set_fullscreen(not self.isFullScreen())).setShortcut("F11")
        # Full screen hides the menu bar, and Qt ignores the shortcuts of actions whose
        # only widget is hidden. Owning them on the window too keeps F11 (and the other
        # View shortcuts) working there.
        self.addActions(menu.actions())
        self.help_menu = help_menu = self.menuBar().addMenu("&Help")
        help_menu.addAction("About PANO PRO", lambda: QMessageBox.about(
            self, "About PANO PRO", f"PANO PRO v{__version__}\nData: {data}\nLog: {log}"))
        help_menu.addAction("Open log folder", lambda: QDesktopServices.openUrl(QUrl.fromLocalFile(str(log.parent))))

    def refresh_pano_overlays_action(self):
        """Grey out View > Pano Overlays while System settings has it switched off."""
        def apply(off):
            # A late answer after the menu closed must not disable Ctrl+2.
            if self.view_menu.isVisible():
                self.pano_overlays_action.setEnabled(off is not True)
        self.view.page().runJavaScript(PANO_OVERLAYS_OFF_JS, 0, apply)

    def zoom(self, delta):
        value = max(.25, min(5, self.view.zoomFactor() + delta)) if delta else 1.0
        self.view.setZoomFactor(value)
        self.settings.setValue("zoom", value)

    def set_fullscreen(self, enabled):
        if enabled == self.isFullScreen():
            return
        if enabled:
            self.was_maximized = self.isMaximized()
            self.showFullScreen()
        elif self.was_maximized:
            self.showMaximized()
        else:
            self.showNormal()

    def handle_page_fullscreen_request(self, request):
        """The page entered or left HTML5 element fullscreen; the window follows."""
        request.accept()
        entering = request.toggleOn()
        if entering and not self.page_fullscreen:
            self.page_owns_fullscreen = not self.isFullScreen()
        self.page_fullscreen = entering
        if entering:
            self.set_fullscreen(True)
        elif self.page_owns_fullscreen:
            self.page_owns_fullscreen = False
            self.set_fullscreen(False)

    def changeEvent(self, event):
        super().changeEvent(event)
        if event.type() == QEvent.Type.WindowStateChange:
            self._sync_fullscreen()

    def _sync_fullscreen(self):
        """Match the menu bar, Esc, hint and page to the window, however its state changed."""
        full = self.isFullScreen()
        if full == self._fullscreen_ui:
            return
        self._fullscreen_ui = full
        self.menuBar().setVisible(not full)
        self.exit_fullscreen_action.setEnabled(full)
        if full:
            self._place_fullscreen_hint()
            self.fullscreen_hint.show()
            self.fullscreen_hint_timer.start()
            return
        self.fullscreen_hint_timer.stop()
        self.fullscreen_hint.hide()
        # Nothing is left for a late exit request from the page to undo (e.g. a new F11).
        self.page_owns_fullscreen = False
        if self.page_fullscreen:
            # Left by Esc, F11 or the menu: take the page out of element fullscreen too.
            # The page's follow-up exit request then finds the window already restored.
            self.page_fullscreen = False
            page = self.view.page()
            page.triggerAction(page.WebAction.ExitFullScreen)

    def _place_fullscreen_hint(self):
        hint = self.fullscreen_hint
        hint.adjustSize()
        hint.move((self.width() - hint.width()) // 2, 24)
        hint.raise_()

    def resizeEvent(self, event):
        super().resizeEvent(event)
        if not self.fullscreen_hint.isHidden():
            self._place_fullscreen_hint()

    def closeEvent(self, event):
        if self.isFullScreen():
            self.set_fullscreen(False)
        self.settings.setValue("geometry", self.saveGeometry())
        super().closeEvent(event)
