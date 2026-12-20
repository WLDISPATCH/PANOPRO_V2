"""Whether the Pano Overlays section is offered in the top bar.

Stored in app_settings as ``pano_overlays.enabled``. A missing or unreadable
value means on, so installs keep the section until someone switches it off in
System settings.
"""

from __future__ import annotations

import sqlite3

from pano_namer.services.common import utc_now

_SETTING_ENABLED = "pano_overlays.enabled"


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
