"""Refreshing pending names only touches the folders of panos export numbers.

Every rename run and desktop reservation step refreshes the names shown for
pending panos, checking their folders on disk. A pending
pano that export skips (no area, an error such as "Photo file not found at
saved path.", or no capture time) gets no name, so its path must not be
resolved and its folder must not be listed. Otherwise one such pano on an
offline SMB share or a removed SD card adds ~20 s to every one of those steps,
and the UI request times out even though the server finished.

The names themselves must not change: the folders of numbered panos are still
listed, so a skipped pano's file in one of them still blocks its name.
"""

from __future__ import annotations

import os
import shutil
import sqlite3
import tempfile
import unittest
from contextlib import ExitStack
from pathlib import Path
from unittest.mock import patch
from uuid import uuid4

from pano_namer import main as app_main
from pano_namer.config import AppConfig
from pano_namer.schemas import (
    AreaCreate,
    PhotoImportRequest,
    PhotoUpdateRequest,
    ProjectCreate,
    RenameReservationReportRequest,
    RenameReservationResult,
    RenameReservationsCommitRequest,
    RenameRunCreate,
)
from pano_namer.services.rename import plan_renames
from pano_namer.services.reservations import reserve_filenames_for_photos

# Documentation-only addresses (RFC 5737): never reachable.
OFFLINE_NO_AREA = r"\\203.0.113.5\panos"
OFFLINE_MISSING = r"\\192.0.2.7\drone"
OFFLINE_NO_TIME = r"\\198.51.100.9\sd"
OFFLINE_ROOTS = (OFFLINE_NO_AREA, OFFLINE_MISSING, OFFLINE_NO_TIME)


def forbid_offline_access(*roots: str):
    """Make filesystem calls on paths under ``roots`` raise, and record them.

    Calls on any other path (the test's local photo folder, Python's own
    files) pass through unchanged.
    """
    calls: list[str] = []
    normalized = [os.path.normcase(root) for root in roots]

    def guarded(name: str, real):
        def call(*args, **kwargs):
            touched = os.path.normcase(str(args[0])) if args else ""
            if any(touched.startswith(root) for root in normalized):
                calls.append(f"{name}({args[0]})")
                raise AssertionError(f"touched an offline pano's folder: {calls[-1]}")
            return real(*args, **kwargs)

        return call

    stack = ExitStack()
    for name in ("resolve", "absolute", "exists", "is_dir", "is_file", "iterdir", "stat", "lstat"):
        stack.enter_context(patch.object(Path, name, guarded(f"Path.{name}", getattr(Path, name))))
    for module, prefix, names in (
        (os, "os", ("listdir", "scandir", "stat", "lstat")),
        (os.path, "os.path", ("exists", "isdir", "isfile", "realpath", "abspath")),
    ):
        for name in names:
            stack.enter_context(
                patch.object(module, name, guarded(f"{prefix}.{name}", getattr(module, name)))
            )
    return stack, calls


class SkipUnnumberedPanosTests(unittest.TestCase):
    def setUp(self) -> None:
        self.base_dir = Path(tempfile.mkdtemp(prefix=f"unnumbered_{uuid4().hex[:8]}_"))
        self.photos_dir = self.base_dir / "photos"
        self.photos_dir.mkdir()
        self.app = app_main.create_app(AppConfig.load(self.base_dir))
        self.project_id = self.route("/api/projects", "POST")(ProjectCreate(name="Offline"))["id"]
        self.np_area = self.route("/api/projects/{project_id}/areas", "POST")(
            self.project_id, AreaCreate(name="NP")
        )

    def tearDown(self) -> None:
        shutil.rmtree(self.base_dir, ignore_errors=True)

    def route(self, path: str, method: str):
        for route in self.app.routes:
            if getattr(route, "path", None) == path and method in getattr(route, "methods", set()):
                return route.endpoint
        raise AssertionError(f"Route not found: {method} {path}")

    def connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(self.base_dir / "pano_namer.db")
        conn.row_factory = sqlite3.Row
        return conn

    def import_local_panos(self, names: list[str]) -> list[int]:
        metadata = {}
        for index, name in enumerate(names):
            path = self.photos_dir / name
            path.write_bytes(name.encode("utf-8"))
            metadata[str(path)] = {
                "capture_ts": f"2026-11-09T10:0{index}:00",
                "gps_lat": 57.0,
                "gps_lon": -111.0,
            }
        with patch(
            "pano_namer.main.read_photo_metadata",
            side_effect=lambda path: metadata[str(path)],
        ):
            imported = self.route("/api/projects/{project_id}/photos/import", "POST")(
                self.project_id, PhotoImportRequest(paths=list(metadata))
            )["imported"]
        update_photo = self.route("/api/projects/{project_id}/photos/{photo_id}", "PUT")
        for photo in imported:
            update_photo(
                self.project_id, photo["id"], PhotoUpdateRequest(matched_area_id=self.np_area["id"])
            )
        return sorted(photo["id"] for photo in imported)

    def add_skipped_offline_panos(self) -> list[int]:
        """Pending panos export skips, each on an unreachable share."""
        ids = []
        with self.connect() as conn:
            for path, capture_ts, area_id, error in (
                (rf"{OFFLINE_NO_AREA}\DJI_9.JPG", "2026-11-09T11:00:00", None, None),
                (
                    rf"{OFFLINE_MISSING}\DJI_8.JPG",
                    "2026-11-09T11:01:00",
                    self.np_area["id"],
                    "Photo file not found at saved path.",
                ),
                (rf"{OFFLINE_NO_TIME}\DJI_7.JPG", None, self.np_area["id"], None),
            ):
                cursor = conn.execute(
                    """
                    INSERT INTO photos (project_id, batch_id, original_path, capture_ts,
                        matched_area_id, match_mode, applied, error, proposed_filename,
                        created_at, updated_at)
                    VALUES (?, 'offline', ?, ?, ?, 'manual', 0, ?, 'STALE.jpg', 'now', 'now')
                    """,
                    (self.project_id, path, capture_ts, area_id, error),
                )
                ids.append(int(cursor.lastrowid))
            conn.commit()
        return ids

    def pending_rows(self, conn: sqlite3.Connection) -> list[dict]:
        return [
            dict(row)
            for row in conn.execute(
                """
                SELECT photos.*, areas.name AS area_name
                FROM photos
                LEFT JOIN areas ON photos.matched_area_id = areas.id
                WHERE photos.project_id = ? AND photos.applied = 0
                """,
                (self.project_id,),
            )
        ]

    def proposed_names(self) -> dict[int, str | None]:
        with self.connect() as conn:
            return {
                row["id"]: row["proposed_filename"]
                for row in conn.execute("SELECT id, proposed_filename FROM photos")
            }

    def test_disk_checking_plan_skips_folders_of_panos_export_skips(self) -> None:
        local = self.import_local_panos(["DJI_0001.JPG", "DJI_0002.JPG"])
        skipped = self.add_skipped_offline_panos()

        with self.connect() as conn:
            rows = self.pending_rows(conn)
            stack, calls = forbid_offline_access(*OFFLINE_ROOTS)
            with stack:
                plans = plan_renames(rows, conn, self.project_id)

        self.assertEqual(calls, [])
        names = {plan.photo_id: plan.final_name for plan in plans}
        self.assertEqual(
            names, {local[0]: "261109_NP_001.jpg", local[1]: "261109_NP_002.jpg"}
        )
        self.assertTrue(all(photo_id not in names for photo_id in skipped))

    def test_full_rename_run_does_not_touch_skipped_offline_panos(self) -> None:
        local = self.import_local_panos(["DJI_0001.JPG", "DJI_0002.JPG"])
        skipped = self.add_skipped_offline_panos()

        stack, calls = forbid_offline_access(*OFFLINE_ROOTS)
        with stack:
            run = self.route("/api/projects/{project_id}/rename-runs", "POST")(
                self.project_id, RenameRunCreate()
            )

        self.assertEqual(calls, [])
        self.assertEqual(run["summary"]["renamed"], 2)
        self.assertTrue((self.photos_dir / "261109_NP_001.jpg").exists())
        self.assertTrue((self.photos_dir / "261109_NP_002.jpg").exists())
        names = self.proposed_names()
        self.assertEqual(names[local[0]], "261109_NP_001.jpg")
        # The refresh ran: skipped panos lost their stale names.
        self.assertEqual([names[photo_id] for photo_id in skipped], [None, None, None])

    def test_partial_run_does_not_touch_skipped_offline_panos(self) -> None:
        local = self.import_local_panos(["DJI_0001.JPG", "DJI_0002.JPG"])
        skipped = self.add_skipped_offline_panos()

        stack, calls = forbid_offline_access(*OFFLINE_ROOTS)
        with stack:
            run = self.route("/api/projects/{project_id}/rename-runs", "POST")(
                self.project_id, RenameRunCreate(photo_ids=[local[1]])
            )

        self.assertEqual(calls, [])
        self.assertEqual(run["summary"]["renamed"], 1)
        names = self.proposed_names()
        self.assertEqual(names[local[1]], "261109_NP_001.jpg")
        self.assertEqual(names[local[0]], "261109_NP_002.jpg")
        self.assertEqual([names[photo_id] for photo_id in skipped], [None, None, None])

    def test_desktop_reservation_steps_do_not_touch_skipped_offline_panos(self) -> None:
        local = self.import_local_panos(["DJI_0001.JPG", "DJI_0002.JPG"])
        skipped = self.add_skipped_offline_panos()
        commit = self.route("/api/projects/{project_id}/rename-reservations/commit", "POST")
        report = self.route(
            "/api/projects/{project_id}/rename-reservations/report-results", "POST"
        )

        stack, calls = forbid_offline_access(*OFFLINE_ROOTS)
        with stack:
            reservation = commit(
                self.project_id, RenameReservationsCommitRequest(photo_ids=[local[1]])
            )["reservations"][0]
            self.assertEqual(self.proposed_names()[local[0]], "261109_NP_002.jpg")
            report(
                self.project_id,
                RenameReservationReportRequest(
                    results=[
                        RenameReservationResult(
                            photo_id=local[1],
                            reservation_id=reservation["reservation_id"],
                            status="failed",
                            error="File is open in another program.",
                        )
                    ]
                ),
            )

        self.assertEqual(calls, [])
        names = self.proposed_names()
        self.assertEqual(names[local[0]], "261109_NP_002.jpg")
        self.assertEqual([names[photo_id] for photo_id in skipped], [None, None, None])

    def test_skipped_pano_file_in_a_numbered_folder_still_blocks_its_name(self) -> None:
        # A pending pano with no area whose file already carries the first
        # NP name: export treats that name as taken, and so must the preview.
        local = self.import_local_panos(["DJI_0001.JPG", "DJI_0002.JPG"])
        blocker = self.photos_dir / "261109_NP_001.jpg"
        blocker.write_bytes(b"blocker")
        with self.connect() as conn:
            conn.execute(
                """
                INSERT INTO photos (project_id, batch_id, original_path, capture_ts,
                    matched_area_id, match_mode, applied, created_at, updated_at)
                VALUES (?, 'local', ?, '2026-11-09T09:00:00', NULL, 'manual', 0, 'now', 'now')
                """,
                (self.project_id, str(blocker)),
            )
            conn.commit()
            rows = self.pending_rows(conn)
            planned = {
                plan.photo_id: plan.final_name
                for plan in plan_renames(rows, conn, self.project_id)
            }
            conn.execute("BEGIN IMMEDIATE")
            exported = {
                plan.photo_id: plan.final_name
                for plan in reserve_filenames_for_photos(conn, self.project_id, rows)
            }
            conn.rollback()

        self.assertEqual(
            planned, {local[0]: "261109_NP_002.jpg", local[1]: "261109_NP_003.jpg"}
        )
        self.assertEqual(planned, exported)


if __name__ == "__main__":
    unittest.main()
