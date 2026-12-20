"""Pending pano numbers shown before export must match what export allocates.

The preview (``plan_renames``, stored in ``photos.proposed_filename``) used to
number every pano on a day in one run, so areas sharing a day continued each
other's numbers (NP_001, NP_002, RMS_003, ...). Export numbers per
(capture date, area) and continues from the project's stored counters.
"""

from __future__ import annotations

import shutil
import sqlite3
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from uuid import uuid4

from pano_namer import main as app_main
from pano_namer.api.routes import areas as area_routes
from pano_namer.config import AppConfig
from pano_namer.database import Database
from pano_namer.schemas import (
    AreaCreate,
    PhotoImportRequest,
    PhotoUpdateRequest,
    ProjectCreate,
    RenameRunCreate,
)
from pano_namer.services.rename import plan_renames, preview_renames
from pano_namer.services.reservations import reserve_filenames_for_photos

AREAS = {1: "NP", 2: "RMS", 3: "OPTA", 4: "SPTA"}
NP, RMS, OPTA, SPTA = 1, 2, 3, 4


class PreviewNumberingTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp_dir = tempfile.TemporaryDirectory()
        self.root = Path(self.temp_dir.name)
        self.db = Database(self.root / "app.db")
        self.db.initialize()
        with self.db.connect() as conn:
            conn.execute(
                """
                INSERT INTO projects (id, name, storage_root, crs, created_at, updated_at)
                VALUES (1, 'Preview Numbering', ?, 'EPSG:26912', 'now', 'now')
                """,
                (str(self.root),),
            )
            for area_id, name in AREAS.items():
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

    def create_photo(self, name: str, capture_ts: str, area_id: int) -> int:
        path = self.root / name
        path.write_bytes(b"photo")
        with self.db.connect() as conn:
            cursor = conn.execute(
                """
                INSERT INTO photos (
                    project_id, batch_id, original_path, capture_ts, matched_area_id,
                    match_mode, applied, created_at, updated_at
                )
                VALUES (1, 'batch', ?, ?, ?, 'manual', 0, 'now', 'now')
                """,
                (str(path), capture_ts, area_id),
            )
            conn.commit()
            return int(cursor.lastrowid)

    @staticmethod
    def pending_rows(conn: sqlite3.Connection) -> list[dict]:
        return [
            dict(row)
            for row in conn.execute(
                """
                SELECT photos.*, areas.name AS area_name
                FROM photos
                LEFT JOIN areas ON photos.matched_area_id = areas.id
                WHERE photos.project_id = 1 AND photos.applied = 0
                """
            ).fetchall()
        ]

    def preview(self) -> dict[int, str]:
        with self.db.connect() as conn:
            plans = plan_renames(self.pending_rows(conn), conn, 1)
        return {plan.photo_id: plan.final_name for plan in plans}

    def export(self, photo_ids: list[int] | None = None) -> dict[int, str]:
        """Allocate like the rename route, then mark the panos applied."""
        with self.db.connect() as conn:
            conn.execute("BEGIN IMMEDIATE")
            rows = self.pending_rows(conn)
            if photo_ids is not None:
                rows = [row for row in rows if row["id"] in photo_ids]
            plans = reserve_filenames_for_photos(conn, 1, rows)
            for plan in plans:
                conn.execute(
                    "UPDATE photos SET applied = 1, proposed_filename = ? WHERE id = ?",
                    (plan.final_name, plan.photo_id),
                )
            conn.commit()
        return {plan.photo_id: plan.final_name for plan in plans}

    def test_interleaved_areas_on_same_day_number_independently(self) -> None:
        first = self.create_photo("DJI_0001.JPG", "2026-11-09T10:00:00", NP)
        second = self.create_photo("DJI_0002.JPG", "2026-11-09T10:01:00", NP)
        rms = self.create_photo("DJI_0003.JPG", "2026-11-09T10:02:00", RMS)
        third = self.create_photo("DJI_0004.JPG", "2026-11-09T10:03:00", NP)

        self.assertEqual(
            self.preview(),
            {
                first: "261109_NP_001.jpg",
                second: "261109_NP_002.jpg",
                rms: "261109_RMS_001.jpg",
                third: "261109_NP_003.jpg",
            },
        )

    def test_second_area_and_another_day_start_at_001(self) -> None:
        opta = [
            self.create_photo(f"OPTA_{index}.JPG", f"2026-11-06T09:0{index}:00", OPTA)
            for index in range(3)
        ]
        spta = [
            self.create_photo(f"SPTA_{index}.JPG", f"2026-11-06T11:0{index}:00", SPTA)
            for index in range(2)
        ]
        next_day = self.create_photo("OPTA_next.JPG", "2026-11-09T09:00:00", OPTA)

        names = self.preview()

        self.assertEqual(
            [names[photo_id] for photo_id in opta],
            ["261106_OPTA_001.jpg", "261106_OPTA_002.jpg", "261106_OPTA_003.jpg"],
        )
        self.assertEqual(
            [names[photo_id] for photo_id in spta],
            ["261106_SPTA_001.jpg", "261106_SPTA_002.jpg"],
        )
        self.assertEqual(names[next_day], "261109_OPTA_001.jpg")

    def test_preview_continues_from_counter_after_export(self) -> None:
        for index in range(3):
            self.create_photo(f"old_{index}.JPG", f"2026-11-09T08:0{index}:00", NP)
        self.export()
        with self.db.connect() as conn:
            counter = conn.execute(
                """
                SELECT next_sequence_number FROM rename_sequence_counters
                WHERE project_id = 1 AND capture_date = '2026-11-09' AND area_slug = 'NP'
                """
            ).fetchone()
        self.assertEqual(counter["next_sequence_number"], 4)

        # New panos for the same day are imported into a different folder.
        later_dir = self.root / "later"
        later_dir.mkdir()
        new_np = [
            self.create_photo(f"later/new_{index}.JPG", f"2026-11-09T15:0{index}:00", NP)
            for index in range(2)
        ]
        new_rms = self.create_photo("later/rms.JPG", "2026-11-09T15:05:00", RMS)

        names = self.preview()

        self.assertEqual(
            [names[photo_id] for photo_id in new_np],
            ["261109_NP_004.jpg", "261109_NP_005.jpg"],
        )
        self.assertEqual(names[new_rms], "261109_RMS_001.jpg")

    def test_preview_names_equal_export_allocation(self) -> None:
        # An earlier export already used part of one scope.
        self.create_photo("early.JPG", "2026-11-06T07:00:00", OPTA)
        self.export()
        # A file already sitting in the folder blocks a name for both paths.
        (self.root / "261109_RMS_001.jpg").write_bytes(b"someone else")

        self.create_photo("a.JPG", "2026-11-09T10:00:00", NP)
        self.create_photo("b.JPG", "2026-11-09T10:01:00", NP)
        self.create_photo("c.JPG", "2026-11-09T10:02:00", RMS)
        self.create_photo("d.JPG", "2026-11-09T10:03:00", NP)
        self.create_photo("e.JPG", "2026-11-09T10:04:00", RMS)
        self.create_photo("f.JPG", "2026-11-06T09:00:00", OPTA)
        self.create_photo("g.JPG", "2026-11-06T09:01:00", SPTA)
        self.create_photo("h.JPG", "2026-11-06T08:59:00", OPTA)

        with self.db.connect() as conn:
            changes_before = conn.total_changes
            preview_names = {
                plan.photo_id: plan.final_name
                for plan in plan_renames(self.pending_rows(conn), conn, 1)
            }
            self.assertEqual(conn.total_changes, changes_before, "preview must not write")
            self.assertFalse(conn.in_transaction)
            reservation_count = conn.execute(
                "SELECT COUNT(*) AS count FROM filename_reservations"
            ).fetchone()["count"]
        self.assertEqual(reservation_count, 1)

        export_names = self.export()

        self.assertEqual(preview_names, export_names)
        self.assertEqual(
            sorted(export_names.values()),
            [
                "261106_OPTA_002.jpg",
                "261106_OPTA_003.jpg",
                "261106_SPTA_001.jpg",
                "261109_NP_001.jpg",
                "261109_NP_002.jpg",
                "261109_NP_003.jpg",
                "261109_RMS_002.jpg",
                "261109_RMS_003.jpg",
            ],
        )

    def test_photo_holding_a_reservation_keeps_its_reserved_name(self) -> None:
        first = self.create_photo("a.JPG", "2026-11-09T10:00:00", NP)
        second = self.create_photo("b.JPG", "2026-11-09T10:01:00", NP)
        # Desktop-assisted rename reserves a name, then renames later.
        with self.db.connect() as conn:
            conn.execute("BEGIN IMMEDIATE")
            rows = [row for row in self.pending_rows(conn) if row["id"] == first]
            reserve_filenames_for_photos(conn, 1, rows)
            conn.commit()

        self.assertEqual(
            self.preview(),
            {first: "261109_NP_001.jpg", second: "261109_NP_002.jpg"},
        )
        self.assertEqual(self.export(), {second: "261109_NP_002.jpg"})

    def test_preview_without_connection_still_groups_by_area(self) -> None:
        self.create_photo("a.JPG", "2026-11-09T10:00:00", NP)
        self.create_photo("b.JPG", "2026-11-09T10:01:00", RMS)
        self.create_photo("c.JPG", "2026-11-09T10:02:00", NP)
        with self.db.connect() as conn:
            rows = self.pending_rows(conn)
        names = sorted(plan.final_name for plan in plan_renames(rows))
        self.assertEqual(
            names, ["261109_NP_001.jpg", "261109_NP_002.jpg", "261109_RMS_001.jpg"]
        )

    def test_preview_renames_uses_project_counters(self) -> None:
        self.create_photo("a.JPG", "2026-11-09T10:00:00", NP)
        self.export()
        later = self.create_photo("b.JPG", "2026-11-09T11:00:00", NP)
        with self.db.connect() as conn:
            preview = preview_renames(self.pending_rows(conn), conn, 1)
        planned = [row for row in preview["results"] if row["status"] == "planned"]
        self.assertEqual(
            [(row["photo_id"], row["final_name"]) for row in planned],
            [(later, "261109_NP_002.jpg")],
        )

    def test_rematch_stores_per_area_names(self) -> None:
        for refresh in (
            app_main.refresh_pending_photo_matches,
            area_routes.refresh_pending_photo_matches,
        ):
            with self.subTest(refresh=refresh.__module__):
                with self.db.connect() as conn:
                    conn.execute("DELETE FROM photos")
                    conn.commit()
                ids = [
                    self.create_photo(f"{refresh.__module__}_{index}.JPG", ts, area_id)
                    for index, (ts, area_id) in enumerate(
                        [
                            ("2026-11-09T10:00:00", NP),
                            ("2026-11-09T10:01:00", NP),
                            ("2026-11-09T10:02:00", RMS),
                            ("2026-11-09T10:03:00", NP),
                        ]
                    )
                ]
                with self.db.connect() as conn:
                    refresh(conn, 1)
                    conn.commit()
                    stored = {
                        row["id"]: row["proposed_filename"]
                        for row in conn.execute("SELECT id, proposed_filename FROM photos")
                    }
                self.assertEqual(
                    [stored[photo_id] for photo_id in ids],
                    [
                        "261109_NP_001.jpg",
                        "261109_NP_002.jpg",
                        "261109_RMS_001.jpg",
                        "261109_NP_003.jpg",
                    ],
                )


class PreviewNumberingApiTests(unittest.TestCase):
    """End to end: the name a pano shows before export is the name it gets."""

    def setUp(self) -> None:
        self.base_dir = Path(tempfile.mkdtemp(prefix=f"preview_numbering_{uuid4().hex[:8]}_"))
        self.app = app_main.create_app(AppConfig.load(self.base_dir))
        self.project = self._route("/api/projects", "POST")(ProjectCreate(name="Template"))

    def tearDown(self) -> None:
        shutil.rmtree(self.base_dir, ignore_errors=True)

    def _route(self, path: str, method: str):
        for route in self.app.routes:
            if getattr(route, "path", None) == path and method in getattr(route, "methods", set()):
                return route.endpoint
        raise AssertionError(f"Route not found: {method} {path}")

    def test_listed_names_before_export_match_exported_names(self) -> None:
        project_id = self.project["id"]
        create_area = self._route("/api/projects/{project_id}/areas", "POST")
        update_photo = self._route("/api/projects/{project_id}/photos/{photo_id}", "PUT")
        list_photos = self._route("/api/projects/{project_id}/photos", "GET")
        import_photos = self._route("/api/projects/{project_id}/photos/import", "POST")
        run_rename = self._route("/api/projects/{project_id}/rename-runs", "POST")
        np_area = create_area(project_id, AreaCreate(name="NP"))
        rms_area = create_area(project_id, AreaCreate(name="RMS"))

        layout = [
            ("p1.JPG", "2026-11-09T10:00:00", np_area),
            ("p2.JPG", "2026-11-09T10:01:00", np_area),
            ("p3.JPG", "2026-11-09T10:02:00", rms_area),
            ("p4.JPG", "2026-11-09T10:03:00", np_area),
        ]
        metadata = {}
        for name, capture_ts, _area in layout:
            path = self.base_dir / name
            path.write_bytes(name.encode("utf-8"))
            metadata[str(path)] = {"capture_ts": capture_ts, "gps_lat": 57.0, "gps_lon": -111.0}
        with patch(
            "pano_namer.main.read_photo_metadata",
            side_effect=lambda path: metadata[str(path)],
        ):
            imported = import_photos(
                project_id, PhotoImportRequest(paths=list(metadata))
            )["imported"]
        area_by_path = {str(self.base_dir / name): area for name, _ts, area in layout}
        for photo in imported:
            update_photo(
                project_id,
                photo["id"],
                PhotoUpdateRequest(matched_area_id=area_by_path[photo["original_path"]]["id"]),
            )

        shown = {photo["id"]: photo["proposed_filename"] for photo in list_photos(project_id)}
        self.assertEqual(
            sorted(shown.values()),
            ["261109_NP_001.jpg", "261109_NP_002.jpg", "261109_NP_003.jpg", "261109_RMS_001.jpg"],
        )

        run_rename(project_id, RenameRunCreate())
        exported = {photo["id"]: photo["proposed_filename"] for photo in list_photos(project_id)}
        self.assertEqual(exported, shown)


if __name__ == "__main__":
    unittest.main()
