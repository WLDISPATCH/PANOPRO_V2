"""GIS layer routes: import, list, restyle, toggle, and delete vector layers.

GIS layers belong to a project (template) and feed the Pano Overlay tab: the
map shows them, and their visible features are what gets drawn onto panos.
Deleting a layer is a soft delete (active = 0), matching overlays and areas.
"""

from __future__ import annotations

import sqlite3
from pathlib import Path
from typing import Any
from uuid import uuid4

from fastapi import FastAPI, HTTPException, Request
from starlette.concurrency import run_in_threadpool

from pano_namer.area_colors import normalize_area_color
from pano_namer.database import Database
from pano_namer.schemas import (
    GisFeatureVisibilityUpdate,
    GisLayerCreate,
    GisLayerResponse,
    GisLayerUpdate,
)
from pano_namer.services import gis_layers
from pano_namer.services.common import dumps_json, ensure_path, loads_json, utc_now
from pano_namer.services.storage import StorageService

from .projects import fetch_project


def _safe_upload_name(filename: str | None) -> str:
    name = Path((filename or "upload").replace("\\", "/")).name
    return name or "upload"


def _row_to_feature(row: sqlite3.Row) -> dict[str, Any]:
    return {
        "id": row["id"],
        "position": row["position"],
        "group": row["group_name"],
        "name": row["name"],
        "kind": row["kind"],
        "visible": bool(row["visible"]),
        "geometry": loads_json(row["geometry_json"], {}),
    }


def _row_to_layer(row: sqlite3.Row, features: list[dict[str, Any]]) -> dict[str, Any]:
    return {
        "id": row["id"],
        "project_id": row["project_id"],
        "name": row["name"],
        "source_format": row["source_format"],
        "original_path": row["original_path"],
        "source_crs": row["source_crs"],
        "crs_assumed": bool(row["crs_assumed"]),
        "display_color": row["display_color"],
        "visible": bool(row["visible"]),
        "bbox": loads_json(row["bbox_json"], None),
        "feature_count": len(features),
        "skipped_count": row["skipped_count"],
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
        "features": features,
    }


def _fetch_layer(conn: sqlite3.Connection, project_id: int, layer_id: int) -> sqlite3.Row:
    row = conn.execute(
        "SELECT * FROM gis_layers WHERE id = ? AND project_id = ? AND active = 1",
        (layer_id, project_id),
    ).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="GIS layer not found")
    return row


def _layer_payload(conn: sqlite3.Connection, row: sqlite3.Row) -> dict[str, Any]:
    features = conn.execute(
        "SELECT * FROM gis_features WHERE layer_id = ? ORDER BY position",
        (row["id"],),
    ).fetchall()
    return _row_to_layer(row, [_row_to_feature(feature) for feature in features])


def _next_layer_color(conn: sqlite3.Connection, project_id: int) -> str:
    used = {
        (row["display_color"] or "").lower()
        for row in conn.execute(
            "SELECT display_color FROM gis_layers WHERE project_id = ? AND active = 1",
            (project_id,),
        ).fetchall()
    }
    for color in gis_layers.GIS_LAYER_PALETTE:
        if color not in used:
            return color
    return gis_layers.GIS_LAYER_PALETTE[len(used) % len(gis_layers.GIS_LAYER_PALETTE)]


def register_gis_layer_routes(app: FastAPI, db: Database, storage: StorageService) -> None:
    def gis_dir(project_id: int) -> Path:
        path = storage.project_dir(project_id) / "gis"
        path.mkdir(parents=True, exist_ok=True)
        return path

    def create_layer(
        project_id: int,
        managed_path: Path,
        original_path: str,
        name: str | None,
    ) -> dict[str, Any]:
        try:
            parsed = gis_layers.parse_gis_file(managed_path)
        except gis_layers.GisImportError as exc:
            managed_path.unlink(missing_ok=True)  # don't keep copies of rejected files
            raise HTTPException(status_code=400, detail=str(exc)) from exc

        layer_name = (name or "").strip() or gis_layers.safe_layer_name(original_path)
        now = utc_now()
        with db.connect() as conn:
            fetch_project(conn, project_id)
            cursor = conn.execute(
                """
                INSERT INTO gis_layers (
                    project_id, name, source_format, original_path, managed_path,
                    source_crs, crs_assumed, display_color, visible, bbox_json,
                    skipped_count, active, created_at, updated_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, 1, ?, ?)
                """,
                (
                    project_id,
                    layer_name,
                    parsed.source_format,
                    original_path,
                    str(managed_path),
                    parsed.source_crs,
                    1 if parsed.crs_assumed else 0,
                    _next_layer_color(conn, project_id),
                    dumps_json(parsed.bbox),
                    parsed.skipped,
                    now,
                    now,
                ),
            )
            layer_id = cursor.lastrowid
            conn.executemany(
                """
                INSERT INTO gis_features (
                    layer_id, position, group_name, name, kind,
                    geometry_json, properties_json, visible
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, 1)
                """,
                [
                    (
                        layer_id,
                        position,
                        feature.group,
                        feature.name,
                        feature.kind,
                        dumps_json(feature.geometry),
                        dumps_json(feature.properties) if feature.properties else None,
                    )
                    for position, feature in enumerate(parsed.features)
                ],
            )
            conn.commit()
            row = conn.execute("SELECT * FROM gis_layers WHERE id = ?", (layer_id,)).fetchone()
            return _layer_payload(conn, row)

    def import_from_path(project_id: int, payload: GisLayerCreate) -> dict[str, Any]:
        try:
            source_path = ensure_path(payload.source_path)
        except FileNotFoundError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        try:
            gis_layers.source_format_for(source_path)
            with db.connect() as conn:
                fetch_project(conn, project_id)
            if source_path.suffix.lower() == ".shp":
                # Keep the shapefile's sidecars with the managed copy.
                managed = gis_layers.bundle_shapefile(
                    source_path, gis_dir(project_id) / f"{uuid4().hex}_{source_path.stem}.zip"
                )
            else:
                managed = storage.copy_into_project(project_id, "gis", source_path)
        except gis_layers.GisImportError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        return create_layer(project_id, managed, str(source_path), payload.name)

    @app.get("/api/projects/{project_id}/gis-layers", response_model=list[GisLayerResponse])
    def list_gis_layers(project_id: int) -> list[dict[str, Any]]:
        with db.connect() as conn:
            fetch_project(conn, project_id)
            rows = conn.execute(
                """
                SELECT * FROM gis_layers
                WHERE project_id = ? AND active = 1
                ORDER BY created_at, id
                """,
                (project_id,),
            ).fetchall()
            return [_layer_payload(conn, row) for row in rows]

    @app.post("/api/projects/{project_id}/gis-layers", response_model=GisLayerResponse)
    def import_gis_layer(project_id: int, payload: GisLayerCreate) -> dict[str, Any]:
        return import_from_path(project_id, payload)

    @app.post("/api/projects/{project_id}/gis-layers/upload", response_model=GisLayerResponse)
    async def upload_gis_layer(project_id: int, request: Request) -> dict[str, Any]:
        async with request.form() as form:
            upload = form.get("file")
            filename = _safe_upload_name(getattr(upload, "filename", None))
            suffix = Path(filename).suffix.lower()
            if upload is None or suffix not in gis_layers.UPLOAD_SUFFIXES:
                detail = (
                    "Zip the shapefile's .shp, .shx, .dbf and .prj files together and upload the .zip."
                    if suffix == ".shp"
                    else "GIS layers must be KML, KMZ, a zipped shapefile, GeoJSON, or DXF."
                )
                raise HTTPException(status_code=400, detail=detail)
            with db.connect() as conn:
                fetch_project(conn, project_id)
            dest = gis_dir(project_id) / f"{uuid4().hex}_{filename}"
            with dest.open("wb") as output:
                while chunk := await upload.read(1024 * 1024):
                    output.write(chunk)
            name = form.get("name")
        return await run_in_threadpool(
            create_layer, project_id, dest, filename, name if isinstance(name, str) else None
        )

    @app.patch(
        "/api/projects/{project_id}/gis-layers/{layer_id}", response_model=GisLayerResponse
    )
    def update_gis_layer(project_id: int, layer_id: int, payload: GisLayerUpdate) -> dict[str, Any]:
        assignments: list[str] = []
        values: list[Any] = []
        if payload.name is not None:
            name = payload.name.strip()
            if not name:
                raise HTTPException(status_code=400, detail="Layer name is required.")
            assignments.append("name = ?")
            values.append(name)
        if payload.display_color is not None:
            color = normalize_area_color(payload.display_color)
            if color is None:
                raise HTTPException(status_code=400, detail="Color must be a hex value like #ffd400.")
            assignments.append("display_color = ?")
            values.append(color)
        if payload.visible is not None:
            assignments.append("visible = ?")
            values.append(1 if payload.visible else 0)
        with db.connect() as conn:
            fetch_project(conn, project_id)
            _fetch_layer(conn, project_id, layer_id)
            if assignments:
                assignments.append("updated_at = ?")
                values.append(utc_now())
                conn.execute(
                    f"UPDATE gis_layers SET {', '.join(assignments)} WHERE id = ?",
                    (*values, layer_id),
                )
                conn.commit()
            return _layer_payload(conn, _fetch_layer(conn, project_id, layer_id))

    @app.put(
        "/api/projects/{project_id}/gis-layers/{layer_id}/features/visibility",
        response_model=GisLayerResponse,
    )
    def set_gis_feature_visibility(
        project_id: int, layer_id: int, payload: GisFeatureVisibilityUpdate
    ) -> dict[str, Any]:
        flag = 1 if payload.visible else 0
        with db.connect() as conn:
            fetch_project(conn, project_id)
            _fetch_layer(conn, project_id, layer_id)
            if payload.feature_ids is None:
                conn.execute(
                    "UPDATE gis_features SET visible = ? WHERE layer_id = ?",
                    (flag, layer_id),
                )
            elif payload.feature_ids:
                conn.executemany(
                    "UPDATE gis_features SET visible = ? WHERE layer_id = ? AND id = ?",
                    [(flag, layer_id, feature_id) for feature_id in payload.feature_ids],
                )
            conn.execute(
                "UPDATE gis_layers SET updated_at = ? WHERE id = ?", (utc_now(), layer_id)
            )
            conn.commit()
            return _layer_payload(conn, _fetch_layer(conn, project_id, layer_id))

    @app.delete("/api/projects/{project_id}/gis-layers/{layer_id}")
    def delete_gis_layer(project_id: int, layer_id: int) -> dict[str, bool]:
        with db.connect() as conn:
            fetch_project(conn, project_id)
            _fetch_layer(conn, project_id, layer_id)
            conn.execute(
                "UPDATE gis_layers SET active = 0, updated_at = ? WHERE id = ?",
                (utc_now(), layer_id),
            )
            conn.commit()
        return {"deleted": True}
