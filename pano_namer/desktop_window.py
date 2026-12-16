from pathlib import Path

from PySide6.QtCore import QUrl
from PySide6.QtGui import QDesktopServices
from PySide6.QtWidgets import QApplication, QMainWindow, QMessageBox

from pano_namer import __version__


class DesktopWindow(QMainWindow):
    def __init__(self, view, settings, data: Path, log: Path):
        super().__init__()
        self.view = view
        self.settings = settings
        self.was_maximized = False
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
        menu.addAction("Reload", view.reload).setShortcut("F5")
        for name, key, amount in [("Zoom in", "Ctrl+=", .1), ("Zoom out", "Ctrl+-", -.1), ("Reset zoom", "Ctrl+0", 0)]:
            action = menu.addAction(name, lambda checked=False, delta=amount: self.zoom(delta))
            action.setShortcut(key)
        menu.addAction("Full screen", lambda: self.set_fullscreen(not self.isFullScreen())).setShortcut("F11")
        self.help_menu = help_menu = self.menuBar().addMenu("&Help")
        help_menu.addAction("About PANO PRO", lambda: QMessageBox.about(
            self, "About PANO PRO", f"PANO PRO v{__version__}\nData: {data}\nLog: {log}"))
        help_menu.addAction("Open log folder", lambda: QDesktopServices.openUrl(QUrl.fromLocalFile(str(log.parent))))

    def zoom(self, delta):
        value = max(.25, min(5, self.view.zoomFactor() + delta)) if delta else 1.0
        self.view.setZoomFactor(value)
        self.settings.setValue("zoom", value)

    def set_fullscreen(self, enabled):
        if enabled == self.isFullScreen():
            return
        self.menuBar().setVisible(not enabled)
        if enabled:
            self.was_maximized = self.isMaximized()
            self.showFullScreen()
        elif self.was_maximized:
            self.showMaximized()
        else:
            self.showNormal()

    def closeEvent(self, event):
        if self.isFullScreen():
            self.set_fullscreen(False)
        self.settings.setValue("geometry", self.saveGeometry())
        super().closeEvent(event)
