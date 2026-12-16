import asyncio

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
