import asyncio
import re
import json
import sqlite3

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


def test_shell_contains_application_tabs(make_app):
    status, _, page = asyncio.run(asgi_request(make_app(), "GET", "/"))
    assert status == 200
    assert b'<header class="app-switcher">' in page
    for app in (b"panopro", b"pano-overlays"):
        assert b'data-app="' + app + b'"' in page
        assert b'aria-controls="app-' + app + b'"' in page
        assert b'id="app-' + app + b'"' in page
    assert b'<script type="module" src="/static/app-switcher.js?' in page


def test_shell_starts_on_pano_pro(make_app):
    status, _, page = asyncio.run(asgi_request(make_app(), "GET", "/"))
    assert status == 200
    assert re.search(rb'data-app="panopro"\s+aria-controls="app-panopro"\s+aria-selected="true"', page)
    assert re.search(rb'<div id="app-pano-overlays"[^>]*\shidden>', page)


def test_switcher_always_opens_pano_pro_and_forgets_last_section(make_app):
    status, _, script = asyncio.run(asgi_request(make_app(), "GET", "/static/app-switcher.js"))
    assert status == 200
    assert b"selectApp(tabs.find(tab => tab.dataset.app === 'panopro') ?? tabs[0]);" in script
    # The old last-section key is only ever cleared, never read back or written.
    assert b"localStorage.removeItem('panopro.activeApp');" in script
    assert script.count(b"panopro.activeApp") == 1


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
    _, _, page = asyncio.run(asgi_request(make_app(), "GET", "/"))
    assert b'id="pano-overlays-enabled" class="po-switch" type="checkbox" role="switch" checked' in page
    assert b"<span>Show Pano Overlays</span>" in page
    assert b"Turn off if you only use Pano Pro." in page
    assert b'id="pano-overlays-setting-status"' in page
    setting_script = page.index(b'<script type="module" src="/static/pano-overlays-setting.js"></script>')
    assert setting_script > page.index(b'src="/static/app-switcher.js?')


def test_pano_overlays_setting_assets_agree(make_app):
    app = make_app()
    script = asyncio.run(asgi_request(app, "GET", "/static/pano-overlays-setting.js"))
    switcher = asyncio.run(asgi_request(app, "GET", "/static/app-switcher.js"))
    styles = asyncio.run(asgi_request(app, "GET", "/static/app-switcher.css"))
    assert script[0] == switcher[0] == styles[0] == 200
    assert SETTING_PATH.encode() in script[2]
    for body in (script[2], switcher[2], styles[2]):
        assert b"pano-overlays-off" in body
    assert b"pano-overlays-pending" in script[2] and b"pano-overlays-pending" in styles[2]
    assert b"--app-switcher-height: 0px;" in styles[2]


def shell_root(app):
    status, headers, page = asyncio.run(asgi_request(app, "GET", "/"))
    assert status == 200
    assert headers["cache-control"] == ["no-store, max-age=0"]
    return page[page.index(b"<html"):page.index(b">", page.index(b"<html")) + 1]


def test_shell_is_served_with_the_saved_choice_already_applied(make_app):
    # The desktop splash closes at loadFinished, so the bar must be right in
    # the first paint rather than collapse after the page script asks the API.
    app = make_app()
    assert shell_root(app) == b'<html lang="en">'
    put_setting(app, False)
    assert shell_root(app) == b'<html lang="en" class="pano-overlays-off">'
    assert shell_root(make_app()) == b'<html lang="en" class="pano-overlays-off">'
    put_setting(app, True)
    assert shell_root(app) == b'<html lang="en">'


def test_shell_stays_pending_when_the_setting_cannot_be_read(make_app, monkeypatch):
    app = make_app()

    def unreadable(conn):
        raise sqlite3.OperationalError("database is locked")

    monkeypatch.setattr(pano_overlays_setting, "load_enabled", unreadable)
    assert shell_root(app) == b'<html lang="en" class="pano-overlays-pending">'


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
