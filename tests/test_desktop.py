from __future__ import annotations

import errno
import socket
from pathlib import Path

import pytest

from pano_namer import desktop
from pano_namer.desktop import (
    _load_last_picker_dir,
    _save_last_picker_dir,
    _selection_directory,
    bind_desktop_socket,
    configure_webengine,
    mark_render_clean_exit,
    resolve_render_mode,
)
from pano_namer.desktop_downloads import download_filename


def test_save_and_load_last_picker_dir(tmp_path):
    state_file = tmp_path / "desktop-state.json"
    folder = tmp_path / "photos"
    folder.mkdir()

    _save_last_picker_dir(folder, state_file)

    assert _load_last_picker_dir(state_file) == folder


def test_load_last_picker_dir_ignores_missing_or_invalid_state(tmp_path):
    state_file = tmp_path / "desktop-state.json"
    state_file.write_text("{not json}", encoding="utf-8")

    assert _load_last_picker_dir(state_file) is None


def test_selection_directory_uses_first_selected_file_parent(tmp_path):
    folder = tmp_path / "import"
    folder.mkdir()
    file_path = folder / "image.jpg"
    file_path.write_text("x", encoding="utf-8")

    assert _selection_directory([str(file_path)]) == folder
    assert _selection_directory([str(folder)]) == folder
    assert _selection_directory([]) is None


@pytest.mark.parametrize(("suggested", "taken", "expected"), [
    ("survey.jpg", (), "survey.jpg"),
    ("survey.jpg", ("survey.jpg", "survey (1).jpg"), "survey (2).jpg"),
    ("survey.settings.json", ("survey.settings.json",), "survey.settings (1).json"),
    ("survey", ("survey",), "survey (1)"),
    (r"..\folder\survey.jpg", (), "survey.jpg"),
    ("", (), "download"),
])
def test_download_filename(suggested, taken, expected):
    assert download_filename(suggested, taken.__contains__) == expected


def test_desktop_port_survives_relaunch(tmp_path):
    first, temporary = bind_desktop_socket(tmp_path)
    with first:
        address = first.getsockname()
        assert not temporary
        assert 20000 <= address[1] <= 39999
        assert (tmp_path / "port").read_text() == str(address[1])
    second, temporary = bind_desktop_socket(tmp_path)
    with second:
        assert not temporary
        assert second.getsockname() == address


@pytest.mark.parametrize("contents", [b"broken", b"0", b"65536", b"\\xff"])
def test_corrupt_desktop_port_replaced(tmp_path, contents):
    port_file = tmp_path / "port"
    port_file.write_bytes(contents)
    sock, temporary = bind_desktop_socket(tmp_path)
    with sock:
        port = sock.getsockname()[1]
        assert not temporary and 20000 <= port <= 39999
        assert port_file.read_text() == str(port)


def test_busy_desktop_port_keeps_saved_origin(tmp_path):
    port_file = tmp_path / "port"
    with socket.socket() as busy:
        busy.bind(("127.0.0.1", 0))
        busy.listen()
        saved = str(busy.getsockname()[1])
        port_file.write_text(saved)
        sock, temporary = bind_desktop_socket(tmp_path)
        with sock:
            assert temporary and 20000 <= sock.getsockname()[1] <= 39999
            assert port_file.read_text() == saved


def test_reserved_desktop_port_replaced(tmp_path, monkeypatch):
    original_bind = desktop._bind_loopback
    port_file = tmp_path / "port"
    port_file.write_text("54324")

    def simulate_reservation(port):
        if port == 54324:
            raise PermissionError(errno.EACCES, "Port is reserved")
        return original_bind(port)

    monkeypatch.setattr(desktop, "_bind_loopback", simulate_reservation)
    sock, temporary = bind_desktop_socket(tmp_path)
    with sock:
        port = sock.getsockname()[1]
        assert not temporary and 20000 <= port <= 39999
        assert port_file.read_text() == str(port)


def test_desktop_ports_exhausted_after_twenty_attempts(tmp_path, monkeypatch):
    attempts = []

    def unavailable(port):
        attempts.append(port)
        raise PermissionError(errno.EACCES, "Port is reserved")

    monkeypatch.setattr(desktop, "_bind_loopback", unavailable)
    with pytest.raises(OSError, match="20 desktop ports"):
        bind_desktop_socket(tmp_path)
    assert len(set(attempts)) == len(attempts) == 20
    assert not (tmp_path / "port").exists()


@pytest.fixture()
def render_state(tmp_path):
    return tmp_path / "render.json"


def _reset_env(monkeypatch):
    monkeypatch.delenv("PANOPRO_FORCE_GPU", raising=False)
    monkeypatch.delenv("PANOPRO_DISABLE_GPU", raising=False)
    monkeypatch.delenv("PANOPRO_RENDER_MODE", raising=False)


def test_render_mode_defaults_to_gpu_safe_and_clears_on_clean_exit(render_state, monkeypatch):
    _reset_env(monkeypatch)
    # gpu_safe is the default now: hardware WebGL, but GPU compositing off so the
    # crashing "Scanout" present path never runs. No machine crashes first.
    assert resolve_render_mode(render_state) == "gpu_safe"
    mark_render_clean_exit(render_state)
    assert resolve_render_mode(render_state) == "gpu_safe"


def _crash_launch(state_file, ts):
    # A launch that then crashes: resolve runs, but no clean-exit is recorded.
    return resolve_render_mode(state_file, now_iso=ts)


def _clean_launch(state_file, ts):
    mode = resolve_render_mode(state_file, now_iso=ts)
    mark_render_clean_exit(state_file)
    return mode


def test_render_mode_tolerates_occasional_crashes(render_state, monkeypatch):
    _reset_env(monkeypatch)
    # Two crashes over time (below the 3-in-30-days threshold) stay on gpu_safe.
    _crash_launch(render_state, "2026-07-01T00:00:00+00:00")
    assert _clean_launch(render_state, "2026-07-05T00:00:00+00:00") == "gpu_safe"
    _crash_launch(render_state, "2026-07-05T01:00:00+00:00")
    assert _clean_launch(render_state, "2026-07-10T00:00:00+00:00") == "gpu_safe"


def test_render_mode_falls_back_to_software_after_gpu_safe_keeps_crashing(render_state, monkeypatch):
    # Regression for the FH-UAV-II field pattern: crash, relaunch, use it fine,
    # close cleanly, crash again. The rolling window still trips even with clean
    # runs between. gpu_safe is the default, so the only step-down is to software.
    _reset_env(monkeypatch)
    _crash_launch(render_state, "2026-07-11T13:21:50+00:00")   # crash 1
    assert _clean_launch(render_state, "2026-07-11T13:25:34+00:00") == "gpu_safe"
    _crash_launch(render_state, "2026-07-13T14:36:48+00:00")   # crash 2
    assert _clean_launch(render_state, "2026-07-13T15:05:13+00:00") == "gpu_safe"
    _crash_launch(render_state, "2026-07-15T05:33:36+00:00")   # crash 3
    # The launch after the 3rd crash drops to software and stays there.
    assert resolve_render_mode(render_state, now_iso="2026-07-15T06:00:00+00:00") == "software"
    assert resolve_render_mode(render_state, now_iso="2026-07-15T07:00:00+00:00") == "software"


def test_render_mode_prunes_crashes_outside_window(render_state, monkeypatch):
    _reset_env(monkeypatch)
    # Two crashes long ago should age out and not stack with a fresh one.
    _crash_launch(render_state, "2026-01-01T00:00:00+00:00")
    _clean_launch(render_state, "2026-01-02T00:00:00+00:00")
    _crash_launch(render_state, "2026-01-02T01:00:00+00:00")
    _clean_launch(render_state, "2026-01-03T00:00:00+00:00")
    # Months later a single crash must not trip the fallback.
    _crash_launch(render_state, "2026-07-01T00:00:00+00:00")
    assert resolve_render_mode(render_state, now_iso="2026-07-01T01:00:00+00:00") == "gpu_safe"


def test_render_mode_reads_legacy_state_without_error(render_state, monkeypatch):
    _reset_env(monkeypatch)
    # Machines updating from 2.7.8 have the old int-counter format.
    render_state.write_text('{"running": true, "crashes": 1}', encoding="utf-8")
    assert resolve_render_mode(render_state, now_iso="2026-07-15T00:00:00+00:00") == "gpu_safe"


def test_render_mode_migrates_old_full_gpu_tier_to_gpu_safe(render_state, monkeypatch):
    _reset_env(monkeypatch)
    # <=2.8.1 machines have tier "gpu" (the old default) stored. On upgrade they
    # must move to the gpu_safe default, not keep running the crashy full GPU.
    render_state.write_text('{"tier": "gpu", "crashes": []}', encoding="utf-8")
    assert resolve_render_mode(render_state, now_iso="2026-07-21T00:00:00+00:00") == "gpu_safe"


def test_clean_exit_preserves_crash_history(render_state, monkeypatch):
    _reset_env(monkeypatch)
    _crash_launch(render_state, "2026-07-01T00:00:00+00:00")
    _clean_launch(render_state, "2026-07-02T00:00:00+00:00")  # records crash 1
    import json

    state = json.loads(render_state.read_text())
    assert len(state.get("crashes", [])) == 1
    assert "running" not in state  # clean exit cleared only the sentinel


def test_render_mode_env_overrides(render_state, monkeypatch):
    render_state.write_text('{"tier": "software"}', encoding="utf-8")
    monkeypatch.delenv("PANOPRO_RENDER_MODE", raising=False)
    monkeypatch.setenv("PANOPRO_FORCE_GPU", "1")
    assert resolve_render_mode(render_state) == "gpu"  # force full GPU, opt-in
    monkeypatch.delenv("PANOPRO_FORCE_GPU")
    monkeypatch.setenv("PANOPRO_DISABLE_GPU", "1")
    assert resolve_render_mode(render_state) == "software"


def test_render_mode_pin_override_selects_tier(render_state, monkeypatch):
    render_state.write_text('{"tier": "software"}', encoding="utf-8")
    monkeypatch.delenv("PANOPRO_FORCE_GPU", raising=False)
    monkeypatch.delenv("PANOPRO_DISABLE_GPU", raising=False)
    monkeypatch.setenv("PANOPRO_RENDER_MODE", "gpu")
    assert resolve_render_mode(render_state) == "gpu"


@pytest.mark.parametrize(("state", "expected"), [
    ({"mode": "software", "crashes": [1, 2, 3]}, "gpu_safe"),
    ({"tier": "software"}, "gpu_safe"),
    ({"tier": "software", "manual": True}, "software"),
    ({"tier": "software", "since": "2026-07-01", "version": "2.10.0"}, "gpu_safe"),
    ({"tier": "software", "since": "2026-07-30", "version": "2.9.9"}, "gpu_safe"),
    ({"tier": "software", "since": "2026-07-30", "version": "2.10.0"}, "software"),
])
def test_software_retry(render_state, monkeypatch, state, expected):
    import json
    _reset_env(monkeypatch)
    monkeypatch.setattr("pano_namer.desktop.__version__", "2.10.0")
    render_state.write_text(json.dumps(state))
    assert resolve_render_mode(render_state, "2026-07-31T00:00:00") == expected
    if expected == "gpu_safe":
        assert json.loads(render_state.read_text())["crashes"] == []


@pytest.mark.parametrize("tier", ["gpu_safe", "software"])
def test_explicit_mode_before_legacy_migration(render_state, monkeypatch, tier):
    _reset_env(monkeypatch)
    monkeypatch.setenv("PANOPRO_RENDER_MODE", tier)
    render_state.write_text('{"mode": "software"}')
    assert resolve_render_mode(render_state, "2026-07-31T00:00:00") == tier


def test_configure_webengine_flags_per_mode(monkeypatch):
    monkeypatch.delenv("PANOPRO_CHROMIUM_FLAGS", raising=False)
    monkeypatch.delenv("QTWEBENGINE_CHROMIUM_FLAGS", raising=False)
    assert configure_webengine("gpu") == "--disable-gpu-sandbox --no-sandbox"
    monkeypatch.delenv("QTWEBENGINE_CHROMIUM_FLAGS", raising=False)
    gpu_safe = configure_webengine("gpu_safe")
    # gpu_safe keeps WebGL on the GPU but disables GPU compositing (CPU present)
    # to remove the crashing Scanout path.
    assert "--disable-gpu-compositing" in gpu_safe
    assert "--disable-direct-composition" in gpu_safe
    # Must NOT contain bare --disable-gpu (that would kill WebGL/the viewer).
    assert "--disable-gpu " not in f"{gpu_safe} " and not gpu_safe.endswith("--disable-gpu")
    monkeypatch.delenv("QTWEBENGINE_CHROMIUM_FLAGS", raising=False)
    assert "--disable-gpu " in f'{configure_webengine("software")} '
