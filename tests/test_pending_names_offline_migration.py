"""The 3.0.1 pending-name migration must not touch files or the network.

Migration ``20261220_0017_per_area_pending_names`` runs while the app starts,
before the local server listens. Pending panos can sit on SMB shares that are
offline or on SD cards that were removed; resolving or listing one of those
folders can take ~20 s per host, long enough for the desktop window to give up
on the server. So the migration plans from the database alone, and a project
that cannot be planned keeps its old names without blocking startup.
"""

from __future__ import annotations

import os
import tempfile
import unittest
from contextlib import ExitStack
from pathlib import Path
from unittest.mock import patch

from pano_namer.database import Database
from pano_namer.services.rename import plan_renames
from pano_namer.services.reservations import reserve_filenames_for_photos

MIGRATION = "20261220_0017_per_area_pending_names"
# Documentation-only addresses (RFC 5737): never reachable.
OFFLINE_SHARE_A = r"\\192.0.2.10\panos\2026-11-09"
OFFLINE_SHARE_B = r"\\203.0.113.7\drone\DCIM"

PENDING_ROWS_SQL = """
    SELECT photos.*, areas.name AS area_name
    FROM photos
    LEFT JOIN areas ON photos.matched_area_id = areas.id
    WHERE photos.project_id = 1 AND photos.applied = 0
"""


def forbid_file_access(*photo_roots: str):
    """Make filesystem calls the planner could make raise, and record them.

    ``Path`` methods are refused outright. ``os`` functions are refused for
    paths under ``photo_roots`` and pass through otherwise, so logging a
    traceback (which stats Python source files) still works.
    """
    calls: list[str] = []
    roots = [os.path.normcase(root) for root in photo_roots]

    def forbidden(name: str, real, always: bool):
        def call(*args, **kwargs):
            touched = os.path.normcase(str(args[0])) if args else ""
            if always or any(touched.startswith(root) for root in roots):
                calls.append(f"{name}({args[0] if args else ''})")
                raise AssertionError(f"pending-name migration touched the filesystem: {calls[-1]}")
            return real(*args, **kwargs)

        return call

    stack = ExitStack()
    for name in ("resolve", "absolute", "exists", "is_dir", "is_file", "iterdir", "stat", "lstat"):
        stack.enter_context(
            patch.object(Path, name, forbidden(f"Path.{name}", getattr(Path, name), True))
        )
    for module, prefix, names in (
        (os, "os", ("listdir", "scandir", "stat", "lstat")),
        (os.path, "os.path", ("exists", "isdir", "isfile", "realpath", "abspath")),
    ):
        for name in names:
            stack.enter_context(
                patch.object(
                    module, name, forbidden(f"{prefix}.{name}", getattr(module, name), False)
                )
            )
    return stack, calls


class OfflinePendingNameMigrationTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp_dir = tempfile.TemporaryDirectory()
        self.root = Path(self.temp_dir.name)
        self.db = Database(self.root / "app.db")
        self.db.initialize()
        with self.db.connect() as conn:
            conn.execute(
                """
                INSERT INTO projects (id, name, storage_root, crs, created_at, updated_at)
                VALUES (1, 'Offline shares', ?, 'EPSG:26912', 'now', 'now')
                """,
                (str(self.root),),
            )
            for area_id, name in ((1, "NP"), (2, "RMS")):
                conn.execute(
                    """
                    INSERT INTO areas (id, project_id, name, dxf_original_path, dxf_managed_path,
                        display_color, source_crs, footprint_wkt, footprint_bbox_json, active,
                        created_at, updated_at)
                    VALUES (?, 1, ?, '', '', '#3366cc', 'EPSG:26912', 'POLYGON EMPTY', '[]', 1,
                        'now', 'now')
                    """,
                    (area_id, name),
                )
            conn.commit()

    def tearDown(self) -> None:
        self.temp_dir.cleanup()

    def add_photo(self, path: str, capture_ts: str, area_id: int, name: str | None,
                  applied: int = 0) -> int:
        with self.db.connect() as conn:
            cursor = conn.execute(
                """
                INSERT INTO photos (project_id, batch_id, original_path, capture_ts,
                    matched_area_id, match_mode, proposed_filename, applied, created_at, updated_at)
                VALUES (1, 'batch', ?, ?, ?, 'manual', ?, ?, 'now', 'now')
                """,
                (path, capture_ts, area_id, name, applied),
            )
            conn.commit()
            return int(cursor.lastrowid)

    def stored_names(self) -> dict[int, str | None]:
        with self.db.connect() as conn:
            return {
                row["id"]: row["proposed_filename"]
                for row in conn.execute("SELECT id, proposed_filename FROM photos")
            }

    def rerun_migration(self) -> None:
        with self.db.connect() as conn:
            conn.execute("DELETE FROM schema_migrations WHERE version = ?", (MIGRATION,))
            conn.commit()
        self.db.initialize()

    def test_migration_never_touches_the_filesystem(self) -> None:
        # Already exported: NP 001 and 002 on 2026-11-09 (counter at 3).
        with self.db.connect() as conn:
            conn.execute(
                """
                INSERT INTO rename_sequence_counters (project_id, capture_date, area_slug,
                    next_sequence_number, created_at, updated_at)
                VALUES (1, '2026-11-09', 'NP', 3, 'now', 'now')
                """
            )
            conn.commit()
        self.add_photo(rf"{OFFLINE_SHARE_A}\261109_NP_001.jpg", "2026-11-09T08:00:00", 1,
                       "261109_NP_001.jpg", applied=1)
        # An applied pano holding a name past the counter must be skipped.
        self.add_photo(rf"{OFFLINE_SHARE_B}\261109_NP_004.jpg", "2026-11-09T08:30:00", 1,
                       "261109_NP_004.jpg", applied=1)
        # Pending panos with the day-wide names a 3.0.0 build stored.
        first = self.add_photo(rf"{OFFLINE_SHARE_A}\DJI_0001.JPG", "2026-11-09T10:00:00", 1,
                               "261109_NP_005.jpg")
        rms = self.add_photo(rf"{OFFLINE_SHARE_B}\DJI_0002.JPG", "2026-11-09T10:01:00", 2,
                             "261109_RMS_006.jpg")
        second = self.add_photo(rf"{OFFLINE_SHARE_B}\DJI_0003.JPG", "2026-11-09T10:02:00", 1,
                                "261109_NP_007.jpg")
        # A pending pano whose file already carries the next free name: export
        # treats that file as occupied for the other panos in its folder.
        pre_named = self.add_photo(rf"{OFFLINE_SHARE_A}\261109_NP_003.jpg",
                                   "2026-11-09T11:00:00", 1, "261109_NP_008.jpg")
        # A pano the desktop has reserved but not renamed yet keeps that name.
        reserved = self.add_photo(rf"{OFFLINE_SHARE_A}\DJI_0009.JPG", "2026-11-09T09:00:00", 1,
                                  "261109_NP_009.jpg")
        with self.db.connect() as conn:
            conn.execute(
                """
                INSERT INTO filename_reservations (project_id, photo_id, capture_date, area_slug,
                    sequence_number, final_filename, target_path, reservation_status,
                    reserved_at, updated_at)
                VALUES (1, ?, '2026-11-09', 'NP', 2, '261109_NP_002.jpg', ?, 'reserved', 'now', 'now')
                """,
                (reserved, rf"{OFFLINE_SHARE_A}\261109_NP_002.jpg"),
            )
            conn.execute("DELETE FROM schema_migrations WHERE version = ?", (MIGRATION,))
            conn.commit()

        stack, calls = forbid_file_access(OFFLINE_SHARE_A, OFFLINE_SHARE_B, str(self.root))
        with stack:
            self.db.initialize()

        self.assertEqual(calls, [])
        names = self.stored_names()
        self.assertEqual(names[reserved], "261109_NP_002.jpg")
        self.assertEqual(names[first], "261109_NP_005.jpg")
        self.assertEqual(names[rms], "261109_RMS_001.jpg")
        self.assertEqual(names[second], "261109_NP_006.jpg")
        self.assertEqual(names[pre_named], "261109_NP_007.jpg")
        with self.db.connect() as conn:
            applied = conn.execute(
                "SELECT COUNT(*) FROM schema_migrations WHERE version = ?", (MIGRATION,)
            ).fetchone()[0]
        self.assertEqual(applied, 1)

    def test_offline_plan_matches_export_when_the_files_are_there(self) -> None:
        folder = self.root / "photos"
        folder.mkdir()
        for name in ("DJI_0001.JPG", "DJI_0002.JPG", "DJI_0003.JPG", "261109_NP_001.jpg"):
            (folder / name).write_bytes(name.encode("utf-8"))
        self.add_photo(str(folder / "DJI_0001.JPG"), "2026-11-09T10:00:00", 1, None)
        self.add_photo(str(folder / "DJI_0002.JPG"), "2026-11-09T10:01:00", 2, None)
        self.add_photo(str(folder / "DJI_0003.JPG"), "2026-11-09T10:02:00", 1, None)
        self.add_photo(str(folder / "261109_NP_001.jpg"), "2026-11-09T10:03:00", 1, None)

        with self.db.connect() as conn:
            rows = [dict(row) for row in conn.execute(PENDING_ROWS_SQL)]
            stack, calls = forbid_file_access(str(self.root))
            with stack:
                offline = {
                    plan.photo_id: plan.final_name
                    for plan in plan_renames(rows, conn, 1, check_disk=False)
                }
            self.assertEqual(calls, [])
            conn.execute("BEGIN IMMEDIATE")
            exported = {
                plan.photo_id: plan.final_name
                for plan in reserve_filenames_for_photos(conn, 1, rows)
            }
            conn.rollback()

        self.assertEqual(offline, exported)

    def test_project_that_cannot_be_planned_keeps_names_and_others_still_update(self) -> None:
        with self.db.connect() as conn:
            conn.execute(
                "INSERT INTO projects (id, name, storage_root, crs, created_at, updated_at) "
                "VALUES (2, 'Broken', ?, 'EPSG:26912', 'now', 'now')",
                (str(self.root),),
            )
            conn.execute(
                """
                INSERT INTO photos (project_id, batch_id, original_path, capture_ts,
                    matched_area_id, match_mode, proposed_filename, applied, created_at, updated_at)
                VALUES (2, 'batch', ?, 'not a date', 1, 'manual', 'KEEP.jpg', 0, 'now', 'now'),
                       (2, 'batch', ?, '2026-11-09T10:00:00', 1, 'manual', 'ALSO_KEEP.jpg', 0,
                        'now', 'now')
                """,
                (rf"{OFFLINE_SHARE_A}\broken.JPG", rf"{OFFLINE_SHARE_A}\fine.JPG"),
            )
            conn.commit()
        good = self.add_photo(rf"{OFFLINE_SHARE_B}\DJI_0001.JPG", "2026-11-09T10:00:00", 2,
                              "261109_RMS_009.jpg")

        stack, calls = forbid_file_access(OFFLINE_SHARE_A, OFFLINE_SHARE_B, str(self.root))
        with stack, self.assertLogs("pano_namer", level="WARNING"):
            self.rerun_migration()

        self.assertEqual(calls, [])
        names = self.stored_names()
        self.assertEqual(names[good], "261109_RMS_001.jpg")
        self.assertIn("KEEP.jpg", names.values())
        self.assertIn("ALSO_KEEP.jpg", names.values())


if __name__ == "__main__":
    unittest.main()
