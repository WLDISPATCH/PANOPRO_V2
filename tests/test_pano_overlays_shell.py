import asyncio
import re

import pytest

from pano_namer.config import AppConfig
from pano_namer.main import create_app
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
