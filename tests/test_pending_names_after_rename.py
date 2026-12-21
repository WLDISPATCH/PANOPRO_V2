"""Pending panos show the names export will give them after every rename step.

The names stored in ``photos.proposed_filename`` are what the table, map
labels, project tree and viewer show. Each step that changes the project's
counters, reservations or applied names (a rename run on some panos, a rename
run that failed, desktop reservations and their reported results) must
renumber the panos still pending in the same transaction; otherwise the table
keeps names that export will not use, sometimes the very name a pano was just
renamed to.
"""

from __future__ import annotations

import shutil
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from uuid import uuid4

from fastapi import HTTPException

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


class PendingNamesAfterRenameTests(unittest.TestCase):
    def setUp(self) -> None:
        self.base_dir = Path(tempfile.mkdtemp(prefix=f"pending_names_{uuid4().hex[:8]}_"))
        self.photos_dir = self.base_dir / "photos"
        self.photos_dir.mkdir()
        self.app = app_main.create_app(AppConfig.load(self.base_dir))
        self.project_id = self.route("/api/projects", "POST")(ProjectCreate(name="Template"))["id"]
        create_area = self.route("/api/projects/{project_id}/areas", "POST")
        self.np_area = create_area(self.project_id, AreaCreate(name="NP"))
        self.rms_area = create_area(self.project_id, AreaCreate(name="RMS"))

    def tearDown(self) -> None:
        shutil.rmtree(self.base_dir, ignore_errors=True)

    def route(self, path: str, method: str):
        for route in self.app.routes:
            if getattr(route, "path", None) == path and method in getattr(route, "methods", set()):
                return route.endpoint
        raise AssertionError(f"Route not found: {method} {path}")

    def import_panos(self, layout: list[tuple[str, str, dict]]) -> dict[str, int]:
        """Import ``(file name, capture time, area)`` panos; return their ids by file name."""
        metadata = {}
        for name, capture_ts, _area in layout:
            path = self.photos_dir / name
            path.write_bytes(name.encode("utf-8"))
            metadata[str(path)] = {"capture_ts": capture_ts, "gps_lat": 57.0, "gps_lon": -111.0}
        with patch(
            "pano_namer.main.read_photo_metadata",
            side_effect=lambda path: metadata[str(path)],
        ):
            imported = self.route("/api/projects/{project_id}/photos/import", "POST")(
                self.project_id, PhotoImportRequest(paths=list(metadata))
            )["imported"]
        update_photo = self.route("/api/projects/{project_id}/photos/{photo_id}", "PUT")
        area_by_path = {str(self.photos_dir / name): area for name, _ts, area in layout}
        for photo in imported:
            update_photo(
                self.project_id,
                photo["id"],
                PhotoUpdateRequest(matched_area_id=area_by_path[photo["original_path"]]["id"]),
            )
        return {Path(photo["original_path"]).name: photo["id"] for photo in imported}

    def photos(self) -> list[dict]:
        return self.route("/api/projects/{project_id}/photos", "GET")(self.project_id)

    def pending_names(self) -> dict[int, str | None]:
        return {photo["id"]: photo["proposed_filename"] for photo in self.photos() if not photo["applied"]}

    def applied_names(self) -> dict[int, str | None]:
        return {photo["id"]: photo["proposed_filename"] for photo in self.photos() if photo["applied"]}

    def run_rename(self, photo_ids: list[int] | None = None) -> dict:
        return self.route("/api/projects/{project_id}/rename-runs", "POST")(
            self.project_id, RenameRunCreate(photo_ids=photo_ids)
        )

    def three_np_panos(self) -> dict[str, int]:
        return self.import_panos(
            [
                ("DJI_0000.JPG", "2026-11-09T10:00:00", self.np_area),
                ("DJI_0001.JPG", "2026-11-09T10:01:00", self.np_area),
                ("DJI_0002.JPG", "2026-11-09T10:02:00", self.np_area),
            ]
        )

    def test_rename_run_on_some_panos_renumbers_the_rest(self) -> None:
        ids = self.import_panos(
            [
                ("p1.JPG", "2026-11-09T10:00:00", self.np_area),
                ("p2.JPG", "2026-11-09T10:01:00", self.np_area),
                ("p3.JPG", "2026-11-09T10:02:00", self.rms_area),
                ("p4.JPG", "2026-11-09T10:03:00", self.np_area),
            ]
        )

        self.run_rename([ids["p4.JPG"]])

        self.assertEqual(self.applied_names(), {ids["p4.JPG"]: "261109_NP_001.jpg"})
        shown = self.pending_names()
        self.assertEqual(
            shown,
            {
                ids["p1.JPG"]: "261109_NP_002.jpg",
                ids["p2.JPG"]: "261109_NP_003.jpg",
                ids["p3.JPG"]: "261109_RMS_001.jpg",
            },
        )
        self.run_rename()
        final = self.applied_names()
        self.assertEqual({photo_id: final[photo_id] for photo_id in shown}, shown)

    def test_failed_rename_run_shows_the_names_the_retry_uses(self) -> None:
        self.three_np_panos()

        with patch(
            "pano_namer.main.apply_rename_plan", side_effect=PermissionError(32, "in use")
        ), self.assertRaises(HTTPException) as failure:
            self.run_rename()
        self.assertEqual(failure.exception.status_code, 500)

        # The failed run burned 001-003 and advanced the counter, so the
        # retry allocates 004-006; the table must already say so.
        shown = self.pending_names()
        self.assertEqual(
            sorted(shown.values()),
            ["261109_NP_004.jpg", "261109_NP_005.jpg", "261109_NP_006.jpg"],
        )
        self.run_rename()
        self.assertEqual(self.applied_names(), shown)

    def test_failed_rename_run_names_a_file_it_could_not_put_back(self) -> None:
        self.three_np_panos()
        real_rename = Path.rename
        calls: list[Path] = []

        def rename(path: Path, target):
            calls.append(path)
            # Staging the second pano fails, then putting the first back fails.
            if len(calls) in (2, 3):
                raise PermissionError(32, "in use")
            return real_rename(path, target)

        with patch.object(Path, "rename", rename), self.assertRaises(HTTPException) as failure:
            self.run_rename()

        self.assertIn("Could not restore DJI_0000.JPG", failure.exception.detail)

    @unittest.skipUnless(sys.platform == "win32", "Windows refuses to rename an open file")
    def test_export_with_a_pano_open_elsewhere_keeps_files_and_names_consistent(self) -> None:
        ids = self.three_np_panos()
        files_before = sorted(child.name for child in self.photos_dir.iterdir())

        with open(self.photos_dir / "DJI_0001.JPG", "rb"):
            with self.assertRaises(HTTPException):
                self.run_rename()

        self.assertEqual(sorted(child.name for child in self.photos_dir.iterdir()), files_before)
        shown = self.pending_names()
        self.assertEqual(set(shown), set(ids.values()))
        summary = self.run_rename()["summary"]
        self.assertEqual(summary["renamed"], 3)
        self.assertEqual(self.applied_names(), shown)

    def test_desktop_reservations_show_reserved_and_following_names(self) -> None:
        ids = self.three_np_panos()
        middle = ids["DJI_0001.JPG"]

        commit = self.route("/api/projects/{project_id}/rename-reservations/commit", "POST")
        reserved = commit(
            self.project_id, RenameReservationsCommitRequest(photo_ids=[middle])
        )["reservations"]

        self.assertEqual([item["final_name"] for item in reserved], ["261109_NP_001.jpg"])
        self.assertEqual(
            self.pending_names(),
            {
                ids["DJI_0000.JPG"]: "261109_NP_002.jpg",
                middle: "261109_NP_001.jpg",
                ids["DJI_0002.JPG"]: "261109_NP_003.jpg",
            },
        )

    def test_reported_desktop_failure_drops_the_dead_reserved_name(self) -> None:
        ids = self.three_np_panos()
        first = ids["DJI_0000.JPG"]
        commit = self.route("/api/projects/{project_id}/rename-reservations/commit", "POST")
        report = self.route("/api/projects/{project_id}/rename-reservations/report-results", "POST")
        reservation = commit(
            self.project_id, RenameReservationsCommitRequest(photo_ids=[first])
        )["reservations"][0]
        self.assertEqual(self.pending_names()[first], "261109_NP_001.jpg")

        report(
            self.project_id,
            RenameReservationReportRequest(
                results=[
                    RenameReservationResult(
                        photo_id=first,
                        reservation_id=reservation["reservation_id"],
                        status="failed",
                        error="File is open in another program.",
                    )
                ]
            ),
        )

        # The pano now has an error, so export skips it and it shows no name;
        # the others keep the names a new reservation would give them.
        shown = self.pending_names()
        self.assertIsNone(shown[first])
        retried = commit(self.project_id, RenameReservationsCommitRequest())["reservations"]
        self.assertEqual(
            {item["photo_id"]: item["final_name"] for item in retried},
            {photo_id: name for photo_id, name in shown.items() if photo_id != first},
        )


if __name__ == "__main__":
    unittest.main()
