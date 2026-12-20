import asyncio
import json
import re
import sqlite3
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlsplit

import pytest

from pano_namer.config import AppConfig
from pano_namer.main import STATIC_DIR, create_app
from pano_namer.services import pano_overlays_setting
from tests.test_auth_gate import asgi_request


@pytest.fixture
def make_app(tmp_path, monkeypatch):
    def build(*, auth_enabled=False):
        monkeypatch.setenv("PANOPRO_AUTH_ENABLED", str(auth_enabled).lower())
        monkeypatch.setenv("PANOPRO_AUTH_USERNAME", "owner")
        monkeypatch.setenv("PANOPRO_AUTH_PASSWORD", "secret-password")
        monkeypatch.setenv("PANOPRO_AUTH_SECRET", "test-signing-secret")
        return create_app(AppConfig.load(tmp_path))

    return build


# The shell is checked as parsed HTML and CSS, so attribute order and
# formatting do not matter. What the scripts do with it is covered by the
# node tests (tests/pano-overlays-setting.test.cjs).
VOID_ELEMENTS = {
    "area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr",
}


class Element:
    def __init__(self, tag, attrs, parent):
        self.tag = tag
        # Attributes without a value (checked, hidden) map to None.
        self.attrs = dict(attrs)
        self.parent = parent
        self.children = []

    @property
    def classes(self):
        return set((self.attrs.get("class") or "").split())

    def descendants(self):
        for child in self.children:
            if isinstance(child, Element):
                yield child
                yield from child.descendants()

    def closest(self, tag):
        node = self
        while node is not None and node.tag != tag:
            node = node.parent
        return node

    def text(self):
        parts = [child if isinstance(child, str) else child.text() for child in self.children]
        return " ".join(" ".join(parts).split())


class Shell(HTMLParser):
    def __init__(self, page):
        super().__init__(convert_charrefs=True)
        self.root = self.current = Element("#document", {}, None)
        self.feed(page.decode("utf-8"))
        self.close()

    def handle_starttag(self, tag, attrs):
        element = Element(tag, attrs, self.current)
        self.current.children.append(element)
        if tag not in VOID_ELEMENTS:
            self.current = element

    def handle_startendtag(self, tag, attrs):
        self.current.children.append(Element(tag, attrs, self.current))

    def handle_endtag(self, tag):
        node = self.current
        while node is not self.root and node.tag != tag:
            node = node.parent
        if node is not self.root:
            self.current = node.parent

    def handle_data(self, data):
        self.current.children.append(data)

    def find_all(self, tag=None, **attrs):
        return [
            element for element in self.root.descendants()
            if (tag is None or element.tag == tag)
            and all(element.attrs.get(name.replace("_", "-")) == value for name, value in attrs.items())
        ]

    def by_id(self, element_id):
        [element] = self.find_all(id=element_id)
        return element

    def module_scripts(self):
        """Paths of the module scripts, in page order."""
        return [urlsplit(script.attrs["src"]).path for script in self.find_all("script", type="module")]


def served_shell(app):
    status, _, page = asyncio.run(asgi_request(app, "GET", "/"))
    assert status == 200
    return Shell(page)


def css_declarations(css, selector):
    """The declarations that apply to selector, later rules winning, whatever the formatting."""
    def normal(text):
        text = re.sub(r"""\[\s*([\w-]+)\s*=\s*["']?([^"'\]]*?)["']?\s*\]""", r'[\1="\2"]', text)
        return " ".join(text.split())

    css = re.sub(r"/\*.*?\*/", "", css, flags=re.S)
    found = {}
    for selectors, body in re.findall(r"([^{}]+)\{([^{}]*)\}", css):
        if normal(selector) not in (normal(part) for part in selectors.split(",")):
            continue
        for declaration in body.split(";"):
            if ":" in declaration:
                name, value = declaration.split(":", 1)
                found[name.strip()] = " ".join(value.replace("!important", "").split())
    return found


def is_zero_length(value):
    return re.fullmatch(r"[+-]?(0+(\.0*)?|\.0+)([a-z]+|%)?", value or "") is not None


def test_shell_contains_application_tabs(make_app):
    shell = served_shell(make_app())
    [header] = [element for element in shell.find_all("header") if "app-switcher" in element.classes]
    [tablist] = [element for element in header.descendants() if element.attrs.get("role") == "tablist"]
    tabs = [element for element in tablist.descendants() if element.attrs.get("role") == "tab"]
    assert [tab.attrs.get("data-app") for tab in tabs] == ["panopro", "pano-overlays"]
    for tab in tabs:
        panel = shell.by_id(tab.attrs["aria-controls"])
        assert panel.attrs["id"] == "app-" + tab.attrs["data-app"]
        assert panel.attrs.get("role") == "tabpanel"
        assert panel.attrs.get("aria-labelledby") == tab.attrs["id"]
    [switcher] = [
        script for script in shell.find_all("script", type="module")
        if urlsplit(script.attrs["src"]).path == "/static/app-switcher.js"
    ]
    # Versioned, so an upgrade does not run a cached copy.
    assert urlsplit(switcher.attrs["src"]).query


def test_shell_starts_on_pano_pro(make_app):
    shell = served_shell(make_app())
    tabs = {tab.attrs["data-app"]: tab for tab in shell.find_all(role="tab")}
    assert tabs["panopro"].attrs.get("aria-selected") == "true"
    assert tabs["pano-overlays"].attrs.get("aria-selected") == "false"
    assert "hidden" not in shell.by_id("app-panopro").attrs
    assert "hidden" in shell.by_id("app-pano-overlays").attrs


@pytest.mark.parametrize("asset", [
    "app-switcher.js",
    "app-switcher.css",
    "pano-overlays/pano-overlay.js",
    "pano-overlays/pano-overlay.css",
])
def test_switcher_asset_is_served(make_app, asset):
    status, _, body = asyncio.run(asgi_request(make_app(), "GET", "/static/" + asset))
    assert status == 200
    if asset.endswith(".js"):
        assert b"mountPanoOverlay" in body


def test_pano_overlays_bundle_requires_login(make_app):
    path = "/static/pano-overlays/pano-overlay.js"
    status, headers, _ = asyncio.run(asgi_request(make_app(auth_enabled=True), "GET", path))
    assert status == 303
    assert headers["location"] == ["/login?next=%2Fstatic%2Fpano-overlays%2Fpano-overlay.js"]


SETTING_PATH = "/api/settings/pano-overlays"


def put_setting(app, enabled):
    return asyncio.run(asgi_request(
        app, "PUT", SETTING_PATH,
        body=json.dumps({"enabled": enabled}).encode(),
        headers={"content-type": "application/json"},
    ))


def get_setting(app):
    return asyncio.run(asgi_request(app, "GET", SETTING_PATH))


def test_pano_overlays_setting_defaults_on(make_app):
    status, _, body = get_setting(make_app())
    assert status == 200
    assert json.loads(body) == {"enabled": True}


def test_pano_overlays_setting_switches_off_and_back_on(make_app):
    app = make_app()
    status, _, body = put_setting(app, False)
    assert status == 200
    assert json.loads(body) == {"enabled": False}
    # A fresh app on the same data folder still sees it off.
    assert json.loads(get_setting(make_app())[2]) == {"enabled": False}

    status, _, body = put_setting(app, True)
    assert status == 200
    assert json.loads(body) == {"enabled": True}
    assert json.loads(get_setting(make_app())[2]) == {"enabled": True}


def test_pano_overlays_setting_rejects_a_missing_value(make_app):
    status, _, _ = asyncio.run(asgi_request(
        make_app(), "PUT", SETTING_PATH, body=b"{}",
        headers={"content-type": "application/json"},
    ))
    assert status == 422


@pytest.mark.parametrize("method", ["GET", "PUT"])
@pytest.mark.parametrize("path", [SETTING_PATH, "/api/settings/shared-naming"])
def test_settings_routes_require_login_alike(make_app, method, path):
    status, headers, _ = asyncio.run(asgi_request(
        make_app(auth_enabled=True), method, path,
        body=b'{"enabled": false}', headers={"content-type": "application/json"},
    ))
    assert status == 303
    assert headers["location"] == ["/login?next=" + path.replace("/", "%2F")]


def test_shell_contains_pano_overlays_setting(make_app):
    shell = served_shell(make_app())
    switch = shell.by_id("pano-overlays-enabled")
    assert switch.tag == "input"
    assert switch.attrs.get("type") == "checkbox"
    assert switch.attrs.get("role") == "switch"
    assert "po-switch" in switch.classes
    assert "checked" in switch.attrs
    assert "disabled" not in switch.attrs
    assert switch.closest("label").text() == "Show Pano Overlays"
    card = switch.closest("details")
    assert "Turn off if you only use Pano Pro." in card.text()

    # The status line is a live region: it stays on the page, empty until a
    # save fails, so screen readers announce the message when it appears.
    status = shell.by_id("pano-overlays-setting-status")
    assert status.closest("details") is card
    assert status.attrs.get("role") == "status"
    assert "hidden" not in status.attrs
    assert status.text() == ""

    scripts = shell.module_scripts()
    assert scripts.index("/static/pano-overlays-setting.js") > scripts.index("/static/app-switcher.js")


def test_pano_overlays_setting_styles_hide_the_bar(make_app):
    app = make_app()
    script = asyncio.run(asgi_request(app, "GET", "/static/pano-overlays-setting.js"))
    styles = asyncio.run(asgi_request(app, "GET", "/static/app-switcher.css"))
    assert script[0] == styles[0] == 200
    # The script saves to the route tested above.
    assert SETTING_PATH.encode() in script[2]

    css = styles[2].decode("utf-8")
    # The bar is drawn at the height variable, and off sets it to zero so
    # Pano Pro gets the whole window.
    assert css_declarations(css, ".app-switcher").get("height") == "var(--app-switcher-height)"
    assert is_zero_length(css_declarations(css, "html.pano-overlays-off").get("--app-switcher-height"))
    assert css_declarations(css, "html.pano-overlays-off .app-switcher").get("display") == "none"
    # Until the choice is known the bar keeps its space but shows no tabs.
    pending = css_declarations(css, 'html.pano-overlays-pending .app-switcher [role="tablist"]')
    assert pending.get("visibility") == "hidden"


def test_css_declarations_ignore_formatting():
    css = """/* note */ html.pano-overlays-off,html.other{--app-switcher-height:0 !important}
        html.pano-overlays-pending   .app-switcher   [ role = tablist ] { visibility : hidden ; }"""
    assert is_zero_length(css_declarations(css, "html.pano-overlays-off").get("--app-switcher-height"))
    pending = css_declarations(css, 'html.pano-overlays-pending .app-switcher [role="tablist"]')
    assert pending == {"visibility": "hidden"}
    assert css_declarations(css, "html.pano-overlays-pending") == {}
    assert not is_zero_length("10px") and not is_zero_length(None)


def shell_classes(app):
    status, headers, page = asyncio.run(asgi_request(app, "GET", "/"))
    assert status == 200
    assert headers["cache-control"] == ["no-store, max-age=0"]
    [html] = Shell(page).find_all("html")
    assert html.attrs.get("lang") == "en"
    return html.classes


def test_shell_is_served_with_the_saved_choice_already_applied(make_app):
    # The desktop splash closes at loadFinished, so the bar must be right in
    # the first paint rather than collapse after the page script asks the API.
    app = make_app()
    assert shell_classes(app) == set()
    put_setting(app, False)
    assert shell_classes(app) == {"pano-overlays-off"}
    assert shell_classes(make_app()) == {"pano-overlays-off"}
    put_setting(app, True)
    assert shell_classes(app) == set()


def test_shell_stays_pending_when_the_setting_cannot_be_read(make_app, monkeypatch):
    app = make_app()

    def unreadable(conn):
        raise sqlite3.OperationalError("database is locked")

    monkeypatch.setattr(pano_overlays_setting, "load_enabled", unreadable)
    assert shell_classes(app) == {"pano-overlays-pending"}


def test_shell_file_starts_pending_and_the_route_keeps_everything_else():
    page = (STATIC_DIR / "index.html").read_text(encoding="utf-8")
    # The file on disk stays pending for anything that serves it as-is.
    assert page.count(' class="pano-overlays-pending"') == 1
    assert '<html lang="en" class="pano-overlays-pending">' in page
    off = pano_overlays_setting.apply_to_shell(page, False)
    on = pano_overlays_setting.apply_to_shell(page, True)
    assert off == page.replace(
        '<html lang="en" class="pano-overlays-pending">', '<html lang="en" class="pano-overlays-off">'
    )
    assert on == page.replace('<html lang="en" class="pano-overlays-pending">', '<html lang="en">')


README = Path(__file__).resolve().parents[1] / "README.md"


def readme_section(title):
    text = README.read_text(encoding="utf-8")
    start = text.index(f"\n## {title}\n")
    end = text.find("\n## ", start + 1)
    return " ".join(text[start:end if end != -1 else None].split())


def test_readme_explains_hiding_pano_overlays_with_the_labels_on_the_page(make_app):
    shell = served_shell(make_app())
    [system_tab] = shell.find_all(data_tab="system")
    switch_label = shell.by_id("pano-overlays-enabled").closest("label").text()
    section = readme_section("Pano Overlays section")
    assert f"**{system_tab.text()}** settings" in section
    assert f"**{switch_label}**" in section
    assert "the top bar disappears" in section
    assert "PANO PRO always opens on Pano Pro." in section


def test_readme_covers_desktop_full_screen_and_export_numbering():
    install = readme_section("Install")
    assert "**View → Full screen** (F11)" in install
    assert "Press Esc or F11 to leave full screen." in install
    features = readme_section("Features")
    assert "- Names shown before export match the exported names, numbered per capture date and area" in features
