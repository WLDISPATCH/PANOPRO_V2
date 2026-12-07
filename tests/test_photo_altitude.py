from __future__ import annotations

import shutil
import sqlite3
import unittest
from fractions import Fraction
from pathlib import Path
from uuid import uuid4

from PIL import Image
from PIL.TiffImagePlugin import IFDRational

from pano_namer.config import AppConfig
from pano_namer.database import Database
from pano_namer.main import create_app
from pano_namer.schemas import PhotoImportRequest, ProjectCreate
from pano_namer.services.photos import read_photo_metadata

TEST_TMP_ROOT = Path(".test_tmp")
GPS_IFD = 0x8825


def _rational(value: float) -> IFDRational:
    fraction = Fraction(value).limit_denominator(1000)
    return IFDRational(fraction.numerator, fraction.denominator)


def write_jpeg(
    path: Path,
    *,
    altitude: float | None = None,
    below_sea_level: bool = False,
    dji_absolute_altitude: str | None = None,
) -> Path:
    image = Image.new("RGB", (64, 32), (40, 90, 140))
    exif = Image.Exif()
    exif[0x9003] = "2026:03:14 12:00:00"  # DateTimeOriginal (read via EXIF IFD)
    exif[0x0132] = "2026:03:14 12:00:00"  # DateTime
    gps = {
        1: "N",
        2: (_rational(57), _rational(0), _rational(0)),
        3: "W",
        4: (_rational(111), _rational(0), _rational(0)),
    }
    if altitude is not None:
        gps[5] = b"\x01" if below_sea_level else b"\x00"
        gps[6] = _rational(altitude)
    exif[GPS_IFD] = gps
    save_kwargs = {"format": "JPEG", "exif": exif}
    if dji_absolute_altitude is not None:
        save_kwargs["xmp"] = (
            '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF '
            'xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">'
            '<rdf:Description xmlns:drone-dji="http://www.dji.com/drone-dji/1.0/" '
            f'drone-dji:AbsoluteAltitude="{dji_absolute_altitude}" '
            'drone-dji:RelativeAltitude="+80.10"/>'
            "</rdf:RDF></x:xmpmeta>"
        ).encode("utf-8")
    image.save(path, **save_kwargs)
    return path


class PhotoAltitudeMetadataTests(unittest.TestCase):
    def setUp(self) -> None:
        TEST_TMP_ROOT.mkdir(exist_ok=True)
        self.dir = (TEST_TMP_ROOT / f"alt_{uuid4().hex}").resolve()
        self.dir.mkdir(parents=True)

    def tearDown(self) -> None:
        shutil.rmtree(self.dir, ignore_errors=True)

    def test_reads_exif_gps_altitude(self) -> None:
        path = write_jpeg(self.dir / "exif.jpg", altitude=1520.5)
        meta = read_photo_metadata(path)
        self.assertAlmostEqual(meta["gps_alt_asl"], 1520.5, places=2)

    def test_exif_altitude_below_sea_level_is_negative(self) -> None:
        path = write_jpeg(self.dir / "below.jpg", altitude=12.0, below_sea_level=True)
        meta = read_photo_metadata(path)
        self.assertAlmostEqual(meta["gps_alt_asl"], -12.0, places=2)

    def test_dji_absolute_altitude_wins_over_exif(self) -> None:
        path = write_jpeg(
            self.dir / "dji.jpg", altitude=1500.0, dji_absolute_altitude="+1534.23"
        )
        meta = read_photo_metadata(path)
        self.assertAlmostEqual(meta["gps_alt_asl"], 1534.23, places=2)

    def test_missing_altitude_is_none(self) -> None:
        path = write_jpeg(self.dir / "none.jpg")
        meta = read_photo_metadata(path)
        self.assertIsNone(meta["gps_alt_asl"])
        self.assertIsNotNone(meta["gps_lat"])


class PhotoAltitudeStorageTests(unittest.TestCase):
    def setUp(self) -> None:
        TEST_TMP_ROOT.mkdir(exist_ok=True)
        self.base_dir = (TEST_TMP_ROOT / f"alt_api_{uuid4().hex}").resolve()
        self.base_dir.mkdir(parents=True)

    def tearDown(self) -> None:
        shutil.rmtree(self.base_dir, ignore_errors=True)

    def _route(self, app, path: str, method: str):
        for route in app.routes:
            if getattr(route, "path", None) == path and method in getattr(route, "methods", set()):
                return route.endpoint
        raise AssertionError(f"Route not found: {method} {path}")

    def test_import_stores_and_returns_altitude(self) -> None:
        config = AppConfig.load(self.base_dir)
        app = create_app(config)
        project = self._route(app, "/api/projects", "POST")(ProjectCreate(name="Alt"))
        photo = write_jpeg(self.base_dir / "pano.jpg", dji_absolute_altitude="+1534.23")

        result = self._route(app, "/api/projects/{project_id}/photos/import", "POST")(
            project["id"], PhotoImportRequest(paths=[str(photo)])
        )

        imported = result["imported"][0]
        self.assertAlmostEqual(imported["gps_alt_asl"], 1534.23, places=2)
        with sqlite3.connect(config.db_path) as conn:
            stored = conn.execute(
                "SELECT gps_alt_asl FROM photos WHERE id = ?", (imported["id"],)
            ).fetchone()[0]
        self.assertAlmostEqual(stored, 1534.23, places=2)

    def test_migration_adds_column_to_existing_database(self) -> None:
        # Simulate a database from before this column existed.
        db_path = self.base_dir / "old.db"
        Database(db_path).initialize()
        with sqlite3.connect(db_path) as conn:
            conn.execute("ALTER TABLE photos DROP COLUMN gps_alt_asl")
            conn.execute(
                "DELETE FROM schema_migrations WHERE version = '20261205_0016_photo_altitude_asl'"
            )
        Database(db_path).initialize()
        with sqlite3.connect(db_path) as conn:
            columns = {row[1] for row in conn.execute("PRAGMA table_info(photos)")}
        self.assertIn("gps_alt_asl", columns)


if __name__ == "__main__":
    unittest.main()
