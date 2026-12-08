from __future__ import annotations

import json
import shutil
import unittest
import zipfile
from pathlib import Path
from uuid import uuid4

import ezdxf
import shapefile
from fastapi.testclient import TestClient

from pano_namer.config import AppConfig
from pano_namer.main import create_app
from pano_namer.schemas import (
    GisFeatureVisibilityUpdate,
    GisLayerCreate,
    GisLayerUpdate,
    ProjectCreate,
)
from pano_namer.services import gis_layers
from pano_namer.services.gis_layers import GisImportError, parse_gis_file


TEST_TMP_ROOT = Path(".test_tmp")

WGS84_PRJ = (
    'GEOGCS["GCS_WGS_1984",DATUM["D_WGS_1984",SPHEROID["WGS_1984",6378137.0,298.257223563]],'
    'PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]]'
)

KML_SAMPLE = """<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <name>Site</name>
    <Folder>
      <name>Utilities</name>
      <Placemark>
        <name>Gas line</name>
        <ExtendedData><Data name="owner"><value>ATCO</value></Data></ExtendedData>
        <LineString><coordinates>-111.0,57.0,0 -110.999,57.0005,0</coordinates></LineString>
      </Placemark>
      <Folder>
        <name>Valves</name>
        <Placemark>
          <name>Valve 1</name>
          <Point><coordinates>-111.0005,57.0002,0</coordinates></Point>
        </Placemark>
      </Folder>
    </Folder>
    <Placemark>
      <name>Lot 7</name>
      <Polygon><outerBoundaryIs><LinearRing><coordinates>
        -111.0,57.0 -110.999,57.0 -110.999,57.001 -111.0,57.001 -111.0,57.0
      </coordinates></LinearRing></outerBoundaryIs></Polygon>
    </Placemark>
    <Placemark>
      <name>Combo</name>
      <MultiGeometry>
        <Point><coordinates>-111.0,57.0</coordinates></Point>
        <LineString><coordinates>-111.0,57.0 -111.001,57.001</coordinates></LineString>
      </MultiGeometry>
    </Placemark>
    <Placemark><name>No geometry</name></Placemark>
  </Document>
</kml>
"""


class GisParsingTests(unittest.TestCase):
    def setUp(self) -> None:
        TEST_TMP_ROOT.mkdir(exist_ok=True)
        self.dir = (TEST_TMP_ROOT / f"gis_{uuid4().hex}").resolve()
        self.dir.mkdir(parents=True)

    def tearDown(self) -> None:
        shutil.rmtree(self.dir, ignore_errors=True)

    def write(self, name: str, text: str) -> Path:
        path = self.dir / name
        path.write_text(text, encoding="utf-8")
        return path

    def write_shapefile(self, stem: str, *, prj: bool = True, folder: Path | None = None) -> Path:
        folder = folder or self.dir
        with shapefile.Writer(str(folder / stem), shapeType=shapefile.POLYLINE) as writer:
            writer.field("NAME", "C")
            writer.field("DEPTH", "N", decimal=2)
            writer.line([[[-111.0, 57.0], [-110.999, 57.0005]]])
            writer.record("Water main", 1.5)
            writer.line([[[-111.0, 57.001], [-110.999, 57.001]]])
            writer.record("", 2.0)
        if prj:
            (folder / f"{stem}.prj").write_text(WGS84_PRJ, encoding="ascii")
        return folder / f"{stem}.shp"

    def zip_files(self, name: str, files: list[Path], arc_prefix: str = "") -> Path:
        path = self.dir / name
        with zipfile.ZipFile(path, "w") as archive:
            for file in files:
                archive.write(file, f"{arc_prefix}{file.name}")
        return path

    # ---- KML / KMZ ----

    def test_kml_features_keep_names_folders_and_project_to_utm(self) -> None:
        layer = parse_gis_file(self.write("site.kml", KML_SAMPLE))
        self.assertEqual(layer.source_format, "kml")
        self.assertEqual(layer.source_crs, "EPSG:4326")
        self.assertEqual(layer.skipped, 1)  # placemark without geometry
        by_name = {}
        for feature in layer.features:
            by_name.setdefault(feature.name, []).append(feature)

        gas = by_name["Gas line"][0]
        self.assertEqual(gas.kind, "line")
        self.assertEqual(gas.group, "Utilities")
        self.assertEqual(gas.properties["owner"], "ATCO")
        x, y = gas.geometry["coordinates"][0]
        self.assertAlmostEqual(x, 500000.0, delta=1.0)  # -111 is UTM 12N's central meridian
        self.assertGreater(y, 6_000_000)

        self.assertEqual(by_name["Valve 1"][0].group, "Utilities / Valves")
        self.assertEqual(by_name["Valve 1"][0].kind, "point")
        lot = by_name["Lot 7"][0]
        self.assertEqual(lot.kind, "polygon")
        self.assertIsNone(lot.group)
        ring = lot.geometry["coordinates"][0]
        self.assertEqual(ring[0], ring[-1])
        # MultiGeometry splits into one feature per part, sharing the name.
        self.assertEqual(sorted(f.kind for f in by_name["Combo"]), ["line", "point"])
        self.assertEqual(len(layer.bbox), 4)

    def test_kmz_reads_doc_kml(self) -> None:
        path = self.dir / "site.kmz"
        with zipfile.ZipFile(path, "w") as archive:
            archive.writestr("files/other.kml", "<kml/>")
            archive.writestr("doc.kml", KML_SAMPLE)
        layer = parse_gis_file(path)
        self.assertEqual(layer.source_format, "kmz")
        self.assertIn("Gas line", {feature.name for feature in layer.features})

    def test_kml_with_entity_declarations_is_refused(self) -> None:
        path = self.write(
            "evil.kml",
            '<?xml version="1.0"?><!DOCTYPE kml [<!ENTITY a "aaaa">]><kml>&a;</kml>',
        )
        with self.assertRaises(GisImportError):
            parse_gis_file(path)

    # ---- GeoJSON ----

    def test_geojson_wgs84_with_name_and_layer_properties(self) -> None:
        data = {
            "type": "FeatureCollection",
            "features": [
                {
                    "type": "Feature",
                    "properties": {"Name": "Fence", "Layer": "Boundary"},
                    "geometry": {"type": "LineString", "coordinates": [[-111.0, 57.0], [-111.0, 57.001]]},
                },
                {
                    "type": "Feature",
                    "properties": {"OBJECTID": 4},
                    "geometry": {"type": "Point", "coordinates": [-111.0, 57.0]},
                },
                {"type": "Feature", "properties": {}, "geometry": None},
            ],
        }
        layer = parse_gis_file(self.write("site.geojson", json.dumps(data)))
        self.assertEqual(layer.source_crs, "EPSG:4326")
        self.assertFalse(layer.crs_assumed)
        fence, point = layer.features
        self.assertEqual((fence.name, fence.group, fence.kind), ("Fence", "Boundary", "line"))
        self.assertIsNone(point.name)
        self.assertEqual(layer.skipped, 1)

    def test_geojson_named_crs_is_honoured(self) -> None:
        data = {
            "type": "FeatureCollection",
            "crs": {"type": "name", "properties": {"name": "urn:ogc:def:crs:EPSG::26912"}},
            "features": [
                {
                    "type": "Feature",
                    "properties": {"label": "Pad"},
                    "geometry": {"type": "Point", "coordinates": [512345.6, 6301234.5, 700]},
                }
            ],
        }
        layer = parse_gis_file(self.write("site.json", json.dumps(data)))
        self.assertEqual(layer.source_format, "geojson")
        self.assertEqual(layer.source_crs, "EPSG:26912")
        self.assertEqual(layer.features[0].geometry["coordinates"], [512345.6, 6301234.5])

    def test_geojson_projected_without_crs_falls_back_to_project_crs(self) -> None:
        data = {"type": "Point", "coordinates": [512345.6, 6301234.5]}
        layer = parse_gis_file(self.write("bare.geojson", json.dumps(data)))
        self.assertEqual(layer.source_crs, "EPSG:26912")
        self.assertEqual(layer.features[0].geometry["coordinates"], [512345.6, 6301234.5])

    # ---- Shapefile ----

    def test_zipped_shapefile_with_prj(self) -> None:
        shp = self.write_shapefile("mains")
        stem = shp.with_suffix("")
        archive = self.zip_files(
            "mains.zip",
            [shp, stem.with_suffix(".shx"), stem.with_suffix(".dbf"), stem.with_suffix(".prj")],
            arc_prefix="export/",
        )
        layer = parse_gis_file(archive)
        self.assertEqual(layer.source_format, "shp")
        self.assertEqual(layer.source_crs, "EPSG:4326")
        self.assertFalse(layer.crs_assumed)
        self.assertEqual([f.name for f in layer.features], ["Water main", None])
        self.assertEqual(layer.features[0].properties["DEPTH"], 1.5)
        self.assertIsNone(layer.features[0].group)  # single shapefile: no grouping
        self.assertAlmostEqual(layer.features[0].geometry["coordinates"][0][0], 500000.0, delta=1.0)

    def test_zip_with_two_shapefiles_groups_by_file(self) -> None:
        first = self.write_shapefile("gas")
        second = self.write_shapefile("water")
        files = []
        for shp in (first, second):
            stem = shp.with_suffix("")
            files += [shp, stem.with_suffix(".shx"), stem.with_suffix(".dbf"), stem.with_suffix(".prj")]
        layer = parse_gis_file(self.zip_files("utilities.zip", files))
        self.assertEqual({f.group for f in layer.features}, {"gas", "water"})
        self.assertEqual(len(layer.features), 4)

    def test_shapefile_without_prj_is_flagged_as_assumed(self) -> None:
        shp = self.write_shapefile("noprj", prj=False)
        layer = parse_gis_file(shp)  # path import reads the sidecars next to it
        self.assertTrue(layer.crs_assumed)
        self.assertEqual(layer.source_crs, "EPSG:4326")  # lon/lat-looking numbers

    def test_zip_shapefile_missing_dbf_is_an_error(self) -> None:
        shp = self.write_shapefile("broken")
        archive = self.zip_files("broken.zip", [shp, shp.with_suffix(".shx")])
        with self.assertRaisesRegex(GisImportError, r"\.dbf"):
            parse_gis_file(archive)

    def test_bundle_shapefile_collects_sidecars(self) -> None:
        shp = self.write_shapefile("bundle")
        bundled = gis_layers.bundle_shapefile(shp, self.dir / "managed" / "bundle.zip")
        with zipfile.ZipFile(bundled) as archive:
            self.assertEqual(
                sorted(archive.namelist()),
                ["bundle.dbf", "bundle.prj", "bundle.shp", "bundle.shx"],
            )
        self.assertEqual(len(parse_gis_file(bundled).features), 2)

    # ---- DXF ----

    def test_dxf_entities_layers_text_and_block_inheritance(self) -> None:
        doc = ezdxf.new()
        doc.header.custom_vars.append("CRS", "EPSG:26912")
        msp = doc.modelspace()
        msp.add_line((500000, 6300000), (500010, 6300000), dxfattribs={"layer": "FENCE"})
        msp.add_lwpolyline(
            [(500000, 6300000), (500020, 6300000), (500020, 6300020)],
            close=True,
            dxfattribs={"layer": "LOTS"},
        )
        msp.add_circle((500050, 6300050), 5, dxfattribs={"layer": "TANKS"})
        msp.add_text("Lot 7", dxfattribs={"layer": "LABELS", "insert": (500005, 6300005)})
        block = doc.blocks.new("MARKER")
        block.add_line((0, 0), (1, 1))  # layer "0": takes the INSERT's layer
        msp.add_blockref("MARKER", (500100, 6300100), dxfattribs={"layer": "MARKERS"})
        path = self.dir / "site.dxf"
        doc.saveas(path)

        layer = parse_gis_file(path)
        self.assertEqual(layer.source_crs, "EPSG:26912")
        self.assertFalse(layer.crs_assumed)
        kinds = {(f.group, f.kind) for f in layer.features}
        self.assertIn(("FENCE", "line"), kinds)
        self.assertIn(("LOTS", "polygon"), kinds)
        self.assertIn(("TANKS", "polygon"), kinds)
        self.assertIn(("MARKERS", "line"), kinds)
        text = next(f for f in layer.features if f.kind == "text")
        self.assertEqual((text.name, text.group), ("Lot 7", "LABELS"))
        fence = next(f for f in layer.features if f.group == "FENCE")
        self.assertEqual(fence.geometry["coordinates"], [[500000.0, 6300000.0], [500010.0, 6300000.0]])

    def test_dxf_without_crs_assumes_project_crs(self) -> None:
        doc = ezdxf.new()
        doc.modelspace().add_line((500000, 6300000), (500010, 6300000))
        path = self.dir / "plain.dxf"
        doc.saveas(path)
        layer = parse_gis_file(path)
        self.assertTrue(layer.crs_assumed)
        self.assertEqual(layer.source_crs, "EPSG:26912")

    # ---- Errors ----

    def test_unsupported_suffix_and_empty_files(self) -> None:
        with self.assertRaises(GisImportError):
            parse_gis_file(self.write("notes.txt", "hello"))
        with self.assertRaisesRegex(GisImportError, "did not contain"):
            parse_gis_file(self.write("empty.geojson", '{"type":"FeatureCollection","features":[]}'))

    def test_shapefile_encoding_handles_bare_code_pages(self) -> None:
        bundle = gis_layers._ShapefileBundle("x", {".cpg": b"1252"})
        self.assertEqual(gis_layers._shapefile_encoding(bundle), "cp1252")
        bundle = gis_layers._ShapefileBundle("x", {".cpg": b"NOT-A-CODEC"})
        self.assertEqual(gis_layers._shapefile_encoding(bundle), "utf-8")


class GisLayerApiTests(unittest.TestCase):
    def setUp(self) -> None:
        TEST_TMP_ROOT.mkdir(exist_ok=True)
        self.base_dir = (TEST_TMP_ROOT / f"gisapi_{uuid4().hex}").resolve()
        self.base_dir.mkdir(parents=True)
        self.app = create_app(AppConfig.load(self.base_dir))
        project = self._route("/api/projects", "POST")(ProjectCreate(name="GIS Template"))
        self.project_id = project["id"]
        self.kml = self.base_dir / "site.kml"
        self.kml.write_text(KML_SAMPLE, encoding="utf-8")

    def tearDown(self) -> None:
        shutil.rmtree(self.base_dir, ignore_errors=True)

    def _route(self, path: str, method: str):
        for route in self.app.routes:
            if getattr(route, "path", None) == path and method in getattr(route, "methods", set()):
                return route.endpoint
        raise AssertionError(f"Route not found: {method} {path}")

    def test_import_list_restyle_toggle_and_delete(self) -> None:
        create = self._route("/api/projects/{project_id}/gis-layers", "POST")
        listing = self._route("/api/projects/{project_id}/gis-layers", "GET")
        update = self._route("/api/projects/{project_id}/gis-layers/{layer_id}", "PATCH")
        visibility = self._route(
            "/api/projects/{project_id}/gis-layers/{layer_id}/features/visibility", "PUT"
        )
        delete = self._route("/api/projects/{project_id}/gis-layers/{layer_id}", "DELETE")

        layer = create(self.project_id, GisLayerCreate(source_path=str(self.kml)))
        self.assertEqual(layer["name"], "site")
        self.assertEqual(layer["display_color"], gis_layers.GIS_LAYER_PALETTE[0])
        self.assertEqual(layer["feature_count"], 5)
        self.assertTrue(all(feature["visible"] for feature in layer["features"]))
        self.assertTrue(Path(listing(self.project_id)[0]["original_path"]).samefile(self.kml))

        second = create(self.project_id, GisLayerCreate(source_path=str(self.kml), name="Copy"))
        self.assertEqual(second["name"], "Copy")
        self.assertEqual(second["display_color"], gis_layers.GIS_LAYER_PALETTE[1])

        updated = update(
            self.project_id,
            layer["id"],
            GisLayerUpdate(name="Utilities", display_color="FF0000", visible=False),
        )
        self.assertEqual(
            (updated["name"], updated["display_color"], updated["visible"]),
            ("Utilities", "#ff0000", False),
        )

        first_feature = layer["features"][0]["id"]
        toggled = visibility(
            self.project_id,
            layer["id"],
            GisFeatureVisibilityUpdate(feature_ids=[first_feature], visible=False),
        )
        hidden = [f["id"] for f in toggled["features"] if not f["visible"]]
        self.assertEqual(hidden, [first_feature])
        all_off = visibility(
            self.project_id, layer["id"], GisFeatureVisibilityUpdate(feature_ids=None, visible=False)
        )
        self.assertFalse(any(f["visible"] for f in all_off["features"]))

        self.assertEqual(delete(self.project_id, layer["id"]), {"deleted": True})
        remaining = listing(self.project_id)
        self.assertEqual([item["id"] for item in remaining], [second["id"]])
        # Freed colour is reused by the next import.
        third = create(self.project_id, GisLayerCreate(source_path=str(self.kml)))
        self.assertEqual(third["display_color"], gis_layers.GIS_LAYER_PALETTE[0])

    def test_rejected_import_reports_and_leaves_no_copy(self) -> None:
        from fastapi import HTTPException

        create = self._route("/api/projects/{project_id}/gis-layers", "POST")
        bad = self.base_dir / "bad.geojson"
        bad.write_text('{"type":"FeatureCollection","features":[]}', encoding="utf-8")
        with self.assertRaises(HTTPException) as ctx:
            create(self.project_id, GisLayerCreate(source_path=str(bad)))
        self.assertEqual(ctx.exception.status_code, 400)
        gis_dir = AppConfig.load(self.base_dir).storage_dir / f"project_{self.project_id}" / "gis"
        leftovers = list(gis_dir.glob("*")) if gis_dir.exists() else []
        self.assertEqual(leftovers, [])

    def test_upload_accepts_kml_and_rejects_bare_shp(self) -> None:
        client = TestClient(self.app)
        url = f"/api/projects/{self.project_id}/gis-layers/upload"
        response = client.post(url, files={"file": ("site.kml", KML_SAMPLE.encode(), "application/xml")})
        if response.status_code in {301, 302, 303, 307, 308, 401, 403}:
            self.skipTest("upload route sits behind the auth gate in this configuration")
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json()["feature_count"], 5)
        rejected = client.post(url, files={"file": ("lines.shp", b"\x00" * 100, "application/octet-stream")})
        self.assertEqual(rejected.status_code, 400)
        self.assertIn("Zip", rejected.json()["detail"])

    def test_map_data_reports_smart_and_upload_status(self) -> None:
        payload = self._route("/api/projects/{project_id}/map-data", "GET")(self.project_id)
        self.assertEqual(payload["photos"], [])  # shape check below needs a photo
        from pano_namer.database import Database

        db = Database(AppConfig.load(self.base_dir).db_path)
        with db.connect() as conn:
            conn.execute(
                """
                INSERT INTO photos (project_id, batch_id, original_path, projected_x, projected_y,
                                    applied, smart_original_name, upload_status, created_at, updated_at)
                VALUES (?, 'b', 'C:/x/DJI_0001.JPG', 1, 2, 1, 'DJI_0001.JPG', 'archived', 'now', 'now')
                """,
                (self.project_id,),
            )
            conn.commit()
        photo = self._route("/api/projects/{project_id}/map-data", "GET")(self.project_id)["photos"][0]
        self.assertTrue(photo["is_smart"])
        self.assertEqual(photo["upload_status"], "archived")


if __name__ == "__main__":
    unittest.main()
