"""Parse GIS overlay files into features in the project CRS.

A GIS layer is a user-supplied vector file (KML/KMZ, shapefile, GeoJSON or
DXF) whose lines, shapes, points and labels are shown on the Pano Overlay map
and, later, drawn onto 360 panos. Every format is normalised to the same
model: a flat list of features, each a GeoJSON geometry in FIXED_CRS plus an
optional name (the label), an optional group (KML folder, CAD layer, or
shapefile name inside a zip) so pieces of a file can be toggled together, and
the source attributes.

Coordinates are reprojected here, once, at import; Z values are dropped.
"""

from __future__ import annotations

import io
import json
import math
import re
import xml.etree.ElementTree as ET
import zipfile
from dataclasses import dataclass, field
from datetime import date, datetime
from pathlib import Path
from typing import Any, Iterable, Iterator

from pano_namer.config import FIXED_CRS

from .dxf import (
    DXF_CLOSE_TOLERANCE,
    EPSG_PATTERNS,
    MAX_BLOCK_DEPTH,
    _parse_kml_coordinate_string,
    _points_close,
    _read_dxf_document,
    read_dxf_crs,
)

# Extensions accepted for import. A bare .shp is only importable from a path
# (its .dbf/.shx/.prj siblings are read alongside); uploads must be zipped.
SUPPORTED_SUFFIXES = {".kml", ".kmz", ".shp", ".zip", ".geojson", ".json", ".dxf"}
UPLOAD_SUFFIXES = SUPPORTED_SUFFIXES - {".shp"}
SHAPEFILE_SIDECARS = (".shp", ".shx", ".dbf", ".prj", ".cpg")

# A layer this large is almost certainly a whole CAD sheet (hatch patterns,
# dimension text); refuse it rather than freeze the map.
MAX_FEATURES = 25_000
# Zip members larger than this are refused (zip-bomb guard).
MAX_ZIP_MEMBER_BYTES = 512 * 1024 * 1024
# Curve flattening tolerance for DXF arcs/circles/splines, in drawing units.
DXF_FLATTEN_DISTANCE = 0.05
MAX_LABEL_LENGTH = 120

# Bright colours that stay readable over aerial imagery.
GIS_LAYER_PALETTE = (
    "#ffd400",
    "#00e5ff",
    "#ff3df2",
    "#ff7a00",
    "#7cff3d",
    "#ff2d2d",
    "#ffffff",
    "#3d8bff",
)

# Attribute keys tried, in order, for a feature's label.
NAME_KEYS = ("name", "label", "title", "text", "descriptio", "description", "type", "layer")
GROUP_KEYS = ("layer",)

KIND_BY_GEOMETRY = {
    "Point": "point",
    "MultiPoint": "point",
    "LineString": "line",
    "MultiLineString": "line",
    "Polygon": "polygon",
    "MultiPolygon": "polygon",
}


class GisImportError(ValueError):
    """The file could not be turned into a GIS layer; message is user-facing."""


@dataclass
class GisFeature:
    kind: str  # point | line | polygon | text
    geometry: dict[str, Any]  # GeoJSON geometry
    name: str | None = None
    group: str | None = None
    properties: dict[str, Any] = field(default_factory=dict)


@dataclass
class ParsedGisLayer:
    source_format: str
    source_crs: str
    crs_assumed: bool
    features: list[GisFeature]
    bbox: list[float]
    skipped: int = 0


# ---------------------------------------------------------------------------
# Public entry points
# ---------------------------------------------------------------------------


def source_format_for(path: Path) -> str:
    suffix = path.suffix.lower()
    if suffix not in SUPPORTED_SUFFIXES:
        raise GisImportError(
            "GIS layers must be KML, KMZ, a zipped shapefile, GeoJSON, or DXF."
        )
    if suffix in {".shp", ".zip"}:
        return "shp"
    if suffix == ".json":
        return "geojson"
    return suffix.lstrip(".")


def parse_gis_file(path: Path) -> ParsedGisLayer:
    """Read a GIS file and return its features reprojected to FIXED_CRS."""
    fmt = source_format_for(path)
    if fmt == "kml":
        raw, skipped = _read_kml_bytes(path.read_bytes())
        return _finalize("kml", raw, "EPSG:4326", False, skipped)
    if fmt == "kmz":
        raw, skipped = _read_kml_bytes(_kml_from_kmz(path))
        return _finalize("kmz", raw, "EPSG:4326", False, skipped)
    if fmt == "geojson":
        raw, crs, skipped = _read_geojson(path)
        return _finalize("geojson", raw, crs, False, skipped)
    if fmt == "shp":
        bundles = _shapefile_bundles(path)
        return _parse_shapefiles(bundles)
    return _parse_dxf(path)


def shapefile_sidecars(shp_path: Path) -> list[Path]:
    """The .shp plus whichever sidecar files sit next to it (any case)."""
    wanted = {suffix for suffix in SHAPEFILE_SIDECARS}
    found = [
        candidate
        for candidate in shp_path.parent.iterdir()
        if candidate.is_file()
        and candidate.stem.lower() == shp_path.stem.lower()
        and candidate.suffix.lower() in wanted
    ]
    return sorted(found, key=lambda item: SHAPEFILE_SIDECARS.index(item.suffix.lower()))


def bundle_shapefile(shp_path: Path, dest_zip: Path) -> Path:
    """Zip a .shp with its sidecars so the managed copy is self-contained."""
    members = shapefile_sidecars(shp_path)
    if not any(member.suffix.lower() == ".dbf" for member in members):
        raise GisImportError(
            f"{shp_path.name} is missing its .dbf file. Keep the .shp, .shx, .dbf "
            "and .prj files together in one folder (or zip them)."
        )
    dest_zip.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(dest_zip, "w", compression=zipfile.ZIP_DEFLATED) as archive:
        for member in members:
            archive.write(member, member.name)
    return dest_zip


def label_for_properties(properties: dict[str, Any]) -> str | None:
    lowered = {str(key).lower(): value for key, value in properties.items()}
    for key in NAME_KEYS:
        value = lowered.get(key)
        text = _clean_label(value)
        if text:
            return text
    return None


# ---------------------------------------------------------------------------
# Normalisation shared by every format
# ---------------------------------------------------------------------------


def _clean_label(value: Any) -> str | None:
    if value is None or isinstance(value, (bytes, bytearray)):
        return None
    text = " ".join(str(value).split())
    if not text:
        return None
    return text[:MAX_LABEL_LENGTH]


def _json_safe(value: Any) -> Any:
    if value is None or isinstance(value, (bool, int, str)):
        return value
    if isinstance(value, float):
        return value if math.isfinite(value) else None
    if isinstance(value, (date, datetime)):
        return value.isoformat()
    if isinstance(value, (bytes, bytearray)):
        return None
    if isinstance(value, dict):
        return {str(key): _json_safe(item) for key, item in value.items()}
    if isinstance(value, (list, tuple)):
        return [_json_safe(item) for item in value]
    return str(value)


def _split_geometry(geometry: dict[str, Any] | None) -> Iterator[dict[str, Any]]:
    """Yield simple geometries, flattening GeometryCollections."""
    if not geometry:
        return
    if geometry.get("type") == "GeometryCollection":
        for part in geometry.get("geometries") or []:
            yield from _split_geometry(part)
        return
    if geometry.get("type") in KIND_BY_GEOMETRY:
        yield geometry


def _looks_geographic(features: list[GisFeature]) -> bool:
    for feature in features:
        for x, y in _iter_xy(feature.geometry):
            if abs(x) > 180 or abs(y) > 90:
                return False
    return True


def _iter_xy(geometry: dict[str, Any]) -> Iterator[tuple[float, float]]:
    depth = {
        "Point": 0,
        "MultiPoint": 1,
        "LineString": 1,
        "MultiLineString": 2,
        "Polygon": 2,
        "MultiPolygon": 3,
    }[geometry["type"]]

    def walk(node: Any, level: int) -> Iterator[tuple[float, float]]:
        if level == 0:
            yield float(node[0]), float(node[1])
            return
        for child in node:
            yield from walk(child, level - 1)

    yield from walk(geometry["coordinates"], depth)


def _make_transformer(source_crs: Any):
    from pyproj import CRS, Transformer

    source = source_crs if isinstance(source_crs, CRS) else CRS.from_user_input(source_crs)
    target = CRS.from_user_input(FIXED_CRS)
    if source == target:
        return None
    return Transformer.from_crs(source, target, always_xy=True)


def _transform_positions(positions: list, transformer) -> list[list[float]]:
    points = [(float(position[0]), float(position[1])) for position in positions]
    if transformer is not None and points:
        xs, ys = transformer.transform([p[0] for p in points], [p[1] for p in points])
        points = list(zip(xs, ys))
    return [
        [round(x, 4), round(y, 4)]
        for x, y in points
        if math.isfinite(x) and math.isfinite(y)
    ]


def _dedupe_consecutive(points: list[list[float]]) -> list[list[float]]:
    result: list[list[float]] = []
    for point in points:
        if not result or result[-1] != point:
            result.append(point)
    return result


def _clean_ring(points: list[list[float]]) -> list[list[float]] | None:
    ring = _dedupe_consecutive(points)
    if len(ring) >= 2 and ring[0] == ring[-1]:
        ring = ring[:-1]
    if len(ring) < 3:
        return None
    return ring + [ring[0]]


def _clean_line(points: list[list[float]]) -> list[list[float]] | None:
    line = _dedupe_consecutive(points)
    return line if len(line) >= 2 else None


def _reproject(geometry: dict[str, Any], transformer) -> dict[str, Any] | None:
    kind = geometry["type"]
    coords = geometry.get("coordinates")
    if coords is None:
        return None
    try:
        if kind == "Point":
            points = _transform_positions([coords], transformer)
            return {"type": "Point", "coordinates": points[0]} if points else None
        if kind == "MultiPoint":
            points = _transform_positions(coords, transformer)
            return {"type": "MultiPoint", "coordinates": points} if points else None
        if kind == "LineString":
            line = _clean_line(_transform_positions(coords, transformer))
            return {"type": "LineString", "coordinates": line} if line else None
        if kind == "MultiLineString":
            lines = [_clean_line(_transform_positions(part, transformer)) for part in coords]
            lines = [line for line in lines if line]
            return {"type": "MultiLineString", "coordinates": lines} if lines else None
        if kind == "Polygon":
            polygon = _reproject_polygon(coords, transformer)
            return {"type": "Polygon", "coordinates": polygon} if polygon else None
        if kind == "MultiPolygon":
            polygons = [_reproject_polygon(part, transformer) for part in coords]
            polygons = [polygon for polygon in polygons if polygon]
            return {"type": "MultiPolygon", "coordinates": polygons} if polygons else None
    except (TypeError, ValueError, IndexError):
        return None
    return None


def _reproject_polygon(rings: list, transformer) -> list | None:
    cleaned = [_clean_ring(_transform_positions(ring, transformer)) for ring in rings]
    if not cleaned or cleaned[0] is None:
        return None
    return [cleaned[0]] + [ring for ring in cleaned[1:] if ring]


def _bbox(features: list[GisFeature]) -> list[float]:
    xs: list[float] = []
    ys: list[float] = []
    for feature in features:
        for x, y in _iter_xy(feature.geometry):
            xs.append(x)
            ys.append(y)
    return [min(xs), min(ys), max(xs), max(ys)]


def _crs_label(source_crs: Any) -> str:
    from pyproj import CRS

    crs = source_crs if isinstance(source_crs, CRS) else CRS.from_user_input(source_crs)
    epsg = crs.to_epsg()
    return f"EPSG:{epsg}" if epsg else crs.name


def _finalize(
    source_format: str,
    raw_features: list[GisFeature],
    source_crs: Any,
    crs_assumed: bool,
    skipped: int,
) -> ParsedGisLayer:
    if not raw_features:
        raise GisImportError("The file did not contain any lines, shapes, points or labels.")
    if len(raw_features) > MAX_FEATURES:
        raise GisImportError(
            f"The file has {len(raw_features):,} features; the limit is {MAX_FEATURES:,}. "
            "Export only the layers you need and try again."
        )
    try:
        transformer = _make_transformer(source_crs)
        crs_label = _crs_label(source_crs)
    except Exception as exc:  # pyproj raises several CRS error types
        raise GisImportError(f"Unsupported coordinate system in the file: {exc}") from exc

    features: list[GisFeature] = []
    for raw in raw_features:
        geometry = _reproject(raw.geometry, transformer)
        if geometry is None:
            skipped += 1
            continue
        features.append(
            GisFeature(
                kind=raw.kind,
                geometry=geometry,
                name=_clean_label(raw.name),
                group=_clean_label(raw.group),
                properties=_json_safe(raw.properties) or {},
            )
        )
    if not features:
        raise GisImportError(
            "None of the file's features had usable coordinates after conversion "
            f"from {crs_label}."
        )
    return ParsedGisLayer(
        source_format=source_format,
        source_crs=crs_label,
        crs_assumed=crs_assumed,
        features=features,
        bbox=_bbox(features),
        skipped=skipped,
    )


def _features_from_geometry(
    geometry: dict[str, Any] | None,
    *,
    name: str | None,
    group: str | None,
    properties: dict[str, Any],
) -> list[GisFeature]:
    return [
        GisFeature(
            kind=KIND_BY_GEOMETRY[part["type"]],
            geometry=part,
            name=name,
            group=group,
            properties=properties,
        )
        for part in _split_geometry(geometry)
    ]


def _assumed_crs_for(features: list[GisFeature]) -> str:
    """No CRS in the file: lon/lat-looking numbers are WGS84, else the project CRS."""
    return "EPSG:4326" if _looks_geographic(features) else FIXED_CRS


def _epsg_from_text(text: str | None) -> str | None:
    if not text:
        return None
    if "CRS84" in text.upper():
        return "EPSG:4326"
    for pattern in EPSG_PATTERNS:
        match = pattern.search(text)
        if match:
            return f"EPSG:{match.group(1)}"
    return None


# ---------------------------------------------------------------------------
# KML / KMZ
# ---------------------------------------------------------------------------


def _local(tag: str) -> str:
    return tag.rsplit("}", 1)[-1]


def _kml_from_kmz(path: Path) -> bytes:
    try:
        with zipfile.ZipFile(path) as archive:
            kml_members = [
                info
                for info in archive.infolist()
                if info.filename.lower().endswith(".kml") and not info.is_dir()
            ]
            if not kml_members:
                raise GisImportError("The KMZ file does not contain a .kml document.")
            # doc.kml is the KMZ convention; otherwise the shallowest .kml.
            kml_members.sort(
                key=lambda info: (
                    Path(info.filename).name.lower() != "doc.kml",
                    info.filename.count("/"),
                )
            )
            member = kml_members[0]
            if member.file_size > MAX_ZIP_MEMBER_BYTES:
                raise GisImportError("The KML inside the KMZ is too large to import.")
            return archive.read(member)
    except zipfile.BadZipFile as exc:
        raise GisImportError("The KMZ file is not a valid zip archive.") from exc


def _kml_ring(element: ET.Element | None) -> list[tuple[float, float]]:
    if element is None:
        return []
    coordinates = element.find(".//{*}coordinates")
    if coordinates is None or not coordinates.text:
        return []
    return _parse_kml_coordinate_string(coordinates.text)


def _kml_geometry(element: ET.Element) -> dict[str, Any] | None:
    tag = _local(element.tag)
    if tag == "Point":
        points = _kml_ring(element)
        return {"type": "Point", "coordinates": list(points[0])} if points else None
    if tag == "LineString":
        points = _kml_ring(element)
        return {"type": "LineString", "coordinates": [list(p) for p in points]}
    if tag == "LinearRing":
        points = _kml_ring(element)
        return {"type": "Polygon", "coordinates": [[list(p) for p in points]]}
    if tag == "Polygon":
        outer = _kml_ring(element.find("{*}outerBoundaryIs"))
        inner = [
            _kml_ring(boundary) for boundary in element.findall("{*}innerBoundaryIs")
        ]
        rings = [outer] + [ring for ring in inner if ring]
        return {"type": "Polygon", "coordinates": [[list(p) for p in ring] for ring in rings]}
    if tag == "MultiGeometry":
        parts = [_kml_geometry(child) for child in element]
        return {"type": "GeometryCollection", "geometries": [part for part in parts if part]}
    return None


def _kml_properties(placemark: ET.Element) -> dict[str, Any]:
    properties: dict[str, Any] = {}
    for data in placemark.findall(".//{*}ExtendedData/{*}Data"):
        key = data.get("name")
        if key:
            properties[key] = (data.findtext("{*}value") or "").strip()
    for data in placemark.findall(".//{*}ExtendedData//{*}SimpleData"):
        key = data.get("name")
        if key:
            properties[key] = (data.text or "").strip()
    description = (placemark.findtext("{*}description") or "").strip()
    if description:
        properties.setdefault("description", description)
    return properties


def _read_kml_bytes(raw: bytes) -> tuple[list[GisFeature], int]:
    # KML never needs a DTD; refusing entity declarations shuts out
    # entity-expansion tricks without pulling in another XML library.
    if b"<!ENTITY" in raw[:65536].upper():
        raise GisImportError("The KML file declares XML entities, which are not supported.")
    try:
        root = ET.fromstring(raw)
    except ET.ParseError as exc:
        raise GisImportError(f"The KML file could not be read: {exc}") from exc

    features: list[GisFeature] = []
    skipped = 0

    def walk(element: ET.Element, folders: list[str]) -> None:
        nonlocal skipped
        for child in element:
            tag = _local(child.tag)
            if tag in {"Document", "Folder"}:
                folder_name = (child.findtext("{*}name") or "").strip()
                walk(child, folders + [folder_name] if tag == "Folder" and folder_name else folders)
            elif tag == "Placemark":
                geometry = None
                for candidate in child:
                    geometry = _kml_geometry(candidate)
                    if geometry is not None:
                        break
                parts = _features_from_geometry(
                    geometry,
                    name=(child.findtext("{*}name") or "").strip() or None,
                    group=" / ".join(folders) or None,
                    properties=_kml_properties(child),
                )
                if parts:
                    features.extend(parts)
                else:
                    skipped += 1

    walk(root, [])
    return features, skipped


# ---------------------------------------------------------------------------
# GeoJSON
# ---------------------------------------------------------------------------


def _read_geojson(path: Path) -> tuple[list[GisFeature], str, int]:
    try:
        data = json.loads(path.read_text(encoding="utf-8-sig"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise GisImportError(f"The GeoJSON file could not be read: {exc}") from exc
    if not isinstance(data, dict):
        raise GisImportError("The GeoJSON file does not contain a feature collection.")

    if data.get("type") == "FeatureCollection":
        items = data.get("features") or []
    elif data.get("type") == "Feature":
        items = [data]
    elif data.get("type") in KIND_BY_GEOMETRY or data.get("type") == "GeometryCollection":
        items = [{"type": "Feature", "geometry": data, "properties": {}}]
    else:
        raise GisImportError("The file is not GeoJSON (no FeatureCollection, Feature or geometry).")

    features: list[GisFeature] = []
    skipped = 0
    for item in items:
        if not isinstance(item, dict):
            skipped += 1
            continue
        properties = item.get("properties") or {}
        if not isinstance(properties, dict):
            properties = {}
        lowered = {str(key).lower(): value for key, value in properties.items()}
        group = next((_clean_label(lowered.get(key)) for key in GROUP_KEYS if lowered.get(key)), None)
        parts = _features_from_geometry(
            item.get("geometry"),
            name=label_for_properties(properties),
            group=group,
            properties=properties,
        )
        if parts:
            features.extend(parts)
        else:
            skipped += 1

    crs_member = data.get("crs") if isinstance(data.get("crs"), dict) else {}
    crs = _epsg_from_text(json.dumps(crs_member)) if crs_member else None
    if crs is None:
        # RFC 7946 GeoJSON is always WGS84; older exports in a projected CRS
        # without a crs member fall back to the project CRS.
        crs = _assumed_crs_for(features) if features else "EPSG:4326"
    return features, crs, skipped


# ---------------------------------------------------------------------------
# Shapefile
# ---------------------------------------------------------------------------


@dataclass
class _ShapefileBundle:
    name: str
    files: dict[str, bytes]  # suffix (".shp") -> bytes


def _shapefile_bundles(path: Path) -> list[_ShapefileBundle]:
    if path.suffix.lower() == ".shp":
        files = {member.suffix.lower(): member.read_bytes() for member in shapefile_sidecars(path)}
        return [_ShapefileBundle(path.stem, files)]

    try:
        archive = zipfile.ZipFile(path)
    except zipfile.BadZipFile as exc:
        raise GisImportError("The zip file is not a valid archive.") from exc
    with archive:
        members: dict[str, dict[str, zipfile.ZipInfo]] = {}
        for info in archive.infolist():
            name = info.filename
            if info.is_dir() or "__MACOSX" in name or Path(name).name.startswith("._"):
                continue
            suffix = Path(name).suffix.lower()
            if suffix not in SHAPEFILE_SIDECARS:
                continue
            stem_key = str(Path(name).with_suffix("")).lower()
            members.setdefault(stem_key, {})[suffix] = info
        bundles = []
        for stem_key, by_suffix in sorted(members.items()):
            if ".shp" not in by_suffix:
                continue
            files = {}
            for suffix, info in by_suffix.items():
                if info.file_size > MAX_ZIP_MEMBER_BYTES:
                    raise GisImportError(f"{info.filename} is too large to import.")
                files[suffix] = archive.read(info)
            bundles.append(_ShapefileBundle(Path(by_suffix[".shp"].filename).stem, files))
    if not bundles:
        raise GisImportError(
            "The zip does not contain a shapefile (.shp). Zip the .shp together with "
            "its .shx, .dbf and .prj files."
        )
    return bundles


def _shapefile_encoding(bundle: _ShapefileBundle) -> str:
    """The .cpg code page when Python knows it, else UTF-8."""
    import codecs

    cpg = bundle.files.get(".cpg")
    declared = cpg.decode("ascii", errors="ignore").strip() if cpg else ""
    if declared.isdigit():
        declared = f"cp{declared}"  # ESRI writes bare code pages, e.g. "1252"
    try:
        return codecs.lookup(declared).name if declared else "utf-8"
    except LookupError:
        return "utf-8"


def _shapefile_crs(bundle: _ShapefileBundle):
    prj = bundle.files.get(".prj")
    if not prj:
        return None
    from pyproj import CRS

    try:
        return CRS.from_wkt(prj.decode("utf-8", errors="ignore"))
    except Exception:
        return None


def _parse_shapefiles(bundles: list[_ShapefileBundle]) -> ParsedGisLayer:
    import shapefile

    skipped = 0
    crs_values: list[tuple[Any, list[GisFeature]]] = []
    assumed = False
    multiple = len(bundles) > 1
    for bundle in bundles:
        if ".dbf" not in bundle.files:
            raise GisImportError(
                f"{bundle.name}.shp is missing its .dbf file. Zip the .shp, .shx, "
                ".dbf and .prj files together."
            )
        encoding = _shapefile_encoding(bundle)
        try:
            reader = shapefile.Reader(
                shp=io.BytesIO(bundle.files[".shp"]),
                shx=io.BytesIO(bundle.files[".shx"]) if ".shx" in bundle.files else None,
                dbf=io.BytesIO(bundle.files[".dbf"]),
                encoding=encoding,
                encodingErrors="replace",
            )
        except Exception as exc:
            raise GisImportError(f"{bundle.name}.shp could not be read: {exc}") from exc

        bundle_features: list[GisFeature] = []
        with reader:
            for shape_record in reader.iterShapeRecords():
                try:
                    geometry = shape_record.shape.__geo_interface__
                except Exception:
                    skipped += 1
                    continue
                properties = shape_record.record.as_dict()
                parts = _features_from_geometry(
                    geometry,
                    name=label_for_properties(properties),
                    group=bundle.name if multiple else None,
                    properties=properties,
                )
                if parts:
                    bundle_features.extend(parts)
                else:
                    skipped += 1

        crs = _shapefile_crs(bundle)
        if crs is None:
            assumed = True
            crs = _assumed_crs_for(bundle_features) if bundle_features else FIXED_CRS
        crs_values.append((crs, bundle_features))

    if len(crs_values) == 1:
        crs, features = crs_values[0]
        return _finalize("shp", features, crs, assumed, skipped)

    # Several shapefiles in one zip may each carry their own .prj: reproject
    # each bundle separately, then merge.
    merged: list[GisFeature] = []
    labels: list[str] = []
    for crs, features in crs_values:
        if not features:
            continue
        part = _finalize("shp", features, crs, assumed, 0)
        merged.extend(part.features)
        skipped += part.skipped
        if part.source_crs not in labels:
            labels.append(part.source_crs)
    if not merged:
        raise GisImportError("The shapefiles did not contain any usable features.")
    return ParsedGisLayer(
        source_format="shp",
        source_crs=", ".join(labels),
        crs_assumed=assumed,
        features=merged,
        bbox=_bbox(merged),
        skipped=skipped,
    )


# ---------------------------------------------------------------------------
# DXF
# ---------------------------------------------------------------------------


def _iter_dxf_with_layer(entities: Iterable, parent_layer: str | None = None, depth: int = 0):
    """Yield (entity, CAD layer) with blocks exploded; layer-0 block content
    takes the layer of the INSERT that placed it, as CAD programs draw it."""
    for entity in entities:
        layer = entity.dxf.get("layer", "0") or "0"
        if parent_layer and layer == "0":
            layer = parent_layer
        if entity.dxftype() == "INSERT":
            for attrib in getattr(entity, "attribs", []) or []:
                yield attrib, layer
            if depth >= MAX_BLOCK_DEPTH:
                continue
            try:
                yield from _iter_dxf_with_layer(entity.virtual_entities(), layer, depth + 1)
            except Exception:
                continue
        else:
            yield entity, layer


def _dxf_path_points(entity) -> list[tuple[float, float]]:
    from ezdxf import path as dxf_path

    return [(vec.x, vec.y) for vec in dxf_path.make_path(entity).flattening(DXF_FLATTEN_DISTANCE)]


def _dxf_is_closed(entity, points: list[tuple[float, float]]) -> bool:
    kind = entity.dxftype()
    if kind == "CIRCLE":
        return True
    if kind == "LWPOLYLINE":
        closed = bool(entity.closed)
    elif kind == "POLYLINE":
        closed = bool(entity.is_closed)
    elif kind == "ELLIPSE":
        closed = abs((entity.dxf.end_param - entity.dxf.start_param) % (2 * math.pi)) < 1e-9
    elif kind == "SPLINE":
        closed = bool(entity.closed)
    else:
        closed = False
    if not closed and len(points) >= 4 and _points_close(points[0], points[-1], DXF_CLOSE_TOLERANCE):
        closed = True
    return closed


def _dxf_text(entity) -> tuple[str | None, tuple[float, float] | None]:
    kind = entity.dxftype()
    if kind == "MTEXT":
        text = entity.plain_text()
        insert = entity.dxf.insert
        return text, (insert.x, insert.y)
    text = entity.dxf.get("text", "")
    insert = entity.ocs().to_wcs(entity.dxf.insert)
    return text, (insert.x, insert.y)


def _dxf_features(entity, layer: str) -> list[GisFeature]:
    from ezdxf import path as dxf_path

    kind = entity.dxftype()
    if kind == "LINE":
        start, end = entity.dxf.start, entity.dxf.end
        geometry = {"type": "LineString", "coordinates": [[start.x, start.y], [end.x, end.y]]}
        return [GisFeature("line", geometry, group=layer)]
    if kind in {"LWPOLYLINE", "POLYLINE", "ARC", "CIRCLE", "ELLIPSE", "SPLINE"}:
        if kind == "POLYLINE" and (entity.is_polygon_mesh or entity.is_poly_face_mesh):
            return []
        points = _dxf_path_points(entity)
        if len(points) < 2:
            return []
        if _dxf_is_closed(entity, points):
            geometry = {"type": "Polygon", "coordinates": [[list(p) for p in points]]}
            return [GisFeature("polygon", geometry, group=layer)]
        geometry = {"type": "LineString", "coordinates": [list(p) for p in points]}
        return [GisFeature("line", geometry, group=layer)]
    if kind == "HATCH":
        features = []
        for boundary in dxf_path.from_hatch(entity):
            points = [(vec.x, vec.y) for vec in boundary.flattening(DXF_FLATTEN_DISTANCE)]
            if len(points) >= 3:
                geometry = {"type": "Polygon", "coordinates": [[list(p) for p in points]]}
                features.append(GisFeature("polygon", geometry, group=layer))
        return features
    if kind == "POINT":
        location = entity.dxf.location
        return [GisFeature("point", {"type": "Point", "coordinates": [location.x, location.y]}, group=layer)]
    if kind in {"TEXT", "MTEXT", "ATTRIB"}:
        text, position = _dxf_text(entity)
        text = _clean_label(text)
        if not text or position is None:
            return []
        geometry = {"type": "Point", "coordinates": [position[0], position[1]]}
        return [GisFeature("text", geometry, name=text, group=layer)]
    return []


def _parse_dxf(path: Path) -> ParsedGisLayer:
    try:
        doc = _read_dxf_document(path)
    except Exception as exc:
        raise GisImportError(f"The DXF file could not be read: {exc}") from exc
    try:
        crs = read_dxf_crs(path)
        assumed = False
    except ValueError:
        # Drawings exported for this org are in the project CRS; flag the
        # assumption so the layer list can say so.
        crs = FIXED_CRS
        assumed = True

    features: list[GisFeature] = []
    skipped = 0
    for entity, layer in _iter_dxf_with_layer(doc.modelspace()):
        try:
            parts = _dxf_features(entity, layer)
        except Exception:
            parts = []
        if parts:
            features.extend(parts)
        else:
            skipped += 1
        if len(features) > MAX_FEATURES:
            break
    return _finalize("dxf", features, crs, assumed, skipped)


def safe_layer_name(filename: str) -> str:
    stem = Path(filename).stem
    stem = re.sub(r"^[0-9a-f]{32}_", "", stem)  # managed-copy uuid prefix
    return stem.strip() or "GIS Layer"
