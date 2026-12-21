"""Shared rules for numbering panos as YYMMDD_AREA_###.

Export (``reservations.reserve_filenames_for_photos``) and the pre-export
preview (``rename.plan_renames``, stored in ``photos.proposed_filename``) both
number pending panos per (capture date, area) and skip names the project has
already used. Both read those rules from here so the name a pano shows before
export is the name export gives it whenever the shared registry has nothing
newer. Everything in this module only reads the database.
"""

from __future__ import annotations

import sqlite3
from collections.abc import Callable
from datetime import datetime
from pathlib import Path

from pano_namer.services.common import slugify_filename_stem

ACTIVE_RESERVATION_STATUSES = {"reserved", "applied"}


def canonical_capture_date(capture_ts: str) -> str:
    """Return the canonical YYYY-MM-DD sequence scope date for a capture timestamp."""
    return datetime.fromisoformat(capture_ts).date().isoformat()


def area_slug(area_name: str) -> str:
    """Return the stable filename-safe area slug used for reservation namespaces."""
    return slugify_filename_stem(area_name)


def sequence_filename(
    capture_ts: str, area_name: str, sequence_number: int, extension: str
) -> str:
    """Build a final filename using the current YYMMDD_AREA_001.ext naming style."""
    stamp = datetime.fromisoformat(capture_ts).strftime("%y%m%d")
    return f"{stamp}_{area_slug(area_name)}_{sequence_number:03d}{extension.lower()}"


def read_sequence_counter(
    conn: sqlite3.Connection, project_id: int, capture_date: str, scoped_area_slug: str
) -> sqlite3.Row | None:
    """Return the project's stored counter row for one (date, area) scope, if any."""
    return conn.execute(
        """
        SELECT id, next_sequence_number
        FROM rename_sequence_counters
        WHERE project_id = ? AND capture_date = ? AND area_slug = ?
        """,
        (project_id, capture_date, scoped_area_slug),
    ).fetchone()


def stored_next_sequence(
    conn: sqlite3.Connection, project_id: int, capture_date: str, scoped_area_slug: str
) -> int:
    """Return the number export would try first for a scope (1 when never exported)."""
    counter = read_sequence_counter(conn, project_id, capture_date, scoped_area_slug)
    return int(counter["next_sequence_number"]) if counter is not None else 1


def pending_reservations_by_photo(
    conn: sqlite3.Connection, project_id: int
) -> dict[int, sqlite3.Row]:
    """Map each pending photo that already holds an active reservation to it.

    Export skips these photos (their name is already allocated), so the
    preview shows the reserved name instead of numbering them again.
    """
    placeholders = ",".join("?" for _ in ACTIVE_RESERVATION_STATUSES)
    rows = conn.execute(
        f"""
        SELECT id, photo_id, final_filename, target_path
        FROM filename_reservations
        WHERE project_id = ?
          AND reservation_status IN ({placeholders})
          AND photo_id IN (SELECT id FROM photos WHERE project_id = ? AND applied = 0)
        ORDER BY id
        """,
        [project_id, *sorted(ACTIVE_RESERVATION_STATUSES), project_id],
    ).fetchall()
    return {int(row["photo_id"]): row for row in rows}


class UsedNames:
    """Names a project has already used, as export checks them.

    A name is used when any filename reservation of the project (whatever its
    status) has that final filename or target path, or an applied photo of the
    project carries it. Loaded once inside the caller's transaction; the
    allocator adds each name it reserves so later photos in the same call skip
    it.
    """

    def __init__(self, conn: sqlite3.Connection, project_id: int) -> None:
        self._filenames: set[str] = set()
        self._target_paths: set[str] = set()
        for final_filename, target_path in conn.execute(
            "SELECT final_filename, target_path FROM filename_reservations WHERE project_id = ?",
            (project_id,),
        ):
            self.add(final_filename, target_path)
        for (proposed_filename,) in conn.execute(
            """
            SELECT proposed_filename
            FROM photos
            WHERE project_id = ? AND applied = 1 AND proposed_filename IS NOT NULL
            """,
            (project_id,),
        ):
            self._filenames.add(proposed_filename)

    def add(self, final_filename: str, target_path: Path | str) -> None:
        self._filenames.add(final_filename)
        self._target_paths.add(str(target_path))

    def contains(self, final_filename: str, target_path: Path) -> bool:
        return final_filename in self._filenames or str(target_path) in self._target_paths


def first_free_sequence(
    used_names: UsedNames | None,
    capture_ts: str,
    area_name: str,
    source_path: Path,
    start: int,
    target_blocked: Callable[[str, Path], bool],
) -> tuple[int, str, Path]:
    """Return ``(sequence, filename, target_path)`` for the first free number from ``start``.

    A number is free when ``used_names`` (if given) does not hold the name and
    ``target_blocked(filename, target_path)`` is false; the caller decides what
    counts as an occupied file on disk.
    """
    sequence = start
    while True:
        final_filename = sequence_filename(
            capture_ts, area_name, sequence, source_path.suffix
        )
        target_path = source_path.with_name(final_filename)
        if not target_blocked(final_filename, target_path) and not (
            used_names is not None and used_names.contains(final_filename, target_path)
        ):
            return sequence, final_filename, target_path
        sequence += 1
