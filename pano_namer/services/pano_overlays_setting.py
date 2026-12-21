"""Whether the Pano Overlays section is offered in the top bar.

Stored in app_settings as ``pano_overlays.enabled``. A missing or unreadable
value means on, so installs keep the section until someone switches it off in
System settings.
"""

from __future__ import annotations

import sqlite3

from pano_namer.services.common import utc_now

_SETTING_ENABLED = "pano_overlays.enabled"
# index.html ships with this on <html>: the top bar keeps its space but hides
# its tabs until the saved choice is known (static/pano-overlays-setting.js).
_PENDING_ATTR = ' class="pano-overlays-pending"'


def load_enabled(conn: sqlite3.Connection) -> bool:
    row = conn.execute(
        "SELECT value FROM app_settings WHERE key = ?", (_SETTING_ENABLED,)
    ).fetchone()
    if row is None:
        return True
    return (row["value"] or "").strip().lower() != "false"


def save_enabled(conn: sqlite3.Connection, enabled: bool) -> None:
    conn.execute(
        """
        INSERT INTO app_settings (key, value, updated_at)
        VALUES (?, ?, ?)
        ON CONFLICT(key) DO UPDATE SET
            value = excluded.value,
            updated_at = excluded.updated_at
        """,
        (_SETTING_ENABLED, "true" if enabled else "false", utc_now()),
    )


def apply_to_shell(html: str, enabled: bool) -> str:
    """Put the saved choice on the shell's <html> before the page first paints.

    Off swaps pano-overlays-pending for pano-overlays-off, so the top bar is
    never drawn and Pano Pro has the full height from the start; on drops the
    pending class, so the tabs show at once. The page script still reads the
    setting and corrects anything that changed in between.
    """
    known = "" if enabled else ' class="pano-overlays-off"'
    return html.replace(_PENDING_ATTR, known, 1)
