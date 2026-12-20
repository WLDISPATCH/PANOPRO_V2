from __future__ import annotations

import os
import sqlite3
from collections import defaultdict
from dataclasses import dataclass
from pathlib import Path
from uuid import uuid4

from pano_namer.services.common import utc_now
from pano_namer.services.name_sequences import (
    UsedNames,
    area_slug,
    canonical_capture_date,
    first_free_sequence,
    pending_reservations_by_photo,
    sequence_filename,
    stored_next_sequence,
)


@dataclass(slots=True)
class RenamePlanItem:
    photo_id: int
    source_path: Path
    original_path: Path
    target_path: Path
    final_name: str
    reservation_id: int | None = None


def preview_renames(
    photo_rows: list[dict],
    conn: sqlite3.Connection | None = None,
    project_id: int | None = None,
) -> dict[str, list[dict] | dict[str, int]]:
    plans = plan_renames(photo_rows, conn, project_id)
    plan_lookup = {plan.photo_id: plan for plan in plans}
    preview_rows: list[dict] = []
    planned_count = 0
    skipped_count = 0

    for row in sorted(
        photo_rows,
        key=lambda item: (
            item.get("capture_ts") or "",
            item.get("original_path") or "",
        ),
    ):
        plan = plan_lookup.get(row.get("id"))
        if plan:
            planned_count += 1
            preview_rows.append(
                {
                    "photo_id": plan.photo_id,
                    "capture_ts": row.get("capture_ts"),
                    "area_name": row.get("area_name"),
                    "original_path": str(plan.original_path),
                    "target_path": str(plan.target_path),
                    "final_name": plan.final_name,
                    "status": "planned",
                }
            )
            continue

        skipped_count += 1
        if row.get("error"):
            reason = row["error"]
        elif not row.get("capture_ts"):
            reason = "Missing capture timestamp."
        elif not row.get("area_name"):
            reason = "Area is not assigned."
        else:
            reason = "Photo is not eligible for rename."
        preview_rows.append(
            {
                "photo_id": row.get("id"),
                "capture_ts": row.get("capture_ts"),
                "area_name": row.get("area_name"),
                "original_path": row.get("original_path"),
                "target_path": None,
                "final_name": None,
                "status": "skipped",
                "detail": reason,
            }
        )

    return {
        "summary": {"planned": planned_count, "skipped": skipped_count},
        "results": preview_rows,
    }


def build_filename(capture_ts: str, area_name: str, sequence: int, extension: str) -> str:
    return sequence_filename(capture_ts, area_name, sequence, extension)


def plan_renames(
    photo_rows: list[dict],
    conn: sqlite3.Connection | None = None,
    project_id: int | None = None,
) -> list[RenamePlanItem]:
    """Plan the names pending panos will get on export, without reserving any.

    Panos are numbered per (capture date, area), like the export allocator in
    ``reservations.reserve_filenames_for_photos``. Given a connection and
    project, each group continues from the project's stored counter, skips
    names the project already reserved or applied, and photos that already
    hold an active reservation show that name. Without them each group starts
    at 001. Either way a name is skipped when another file already has it in
    the folder (even another pending pano's file, as export does) or an
    earlier pano in this batch was given it. Nothing is written to the
    database.
    """
    use_db = conn is not None and project_id is not None
    reserved_by_photo = pending_reservations_by_photo(conn, project_id) if use_db else {}
    used_names = UsedNames(conn, project_id) if use_db else None

    plans: list[RenamePlanItem] = []
    groups: dict[tuple[str, str], list[dict]] = defaultdict(list)
    for row in photo_rows:
        if row.get("error") or not row.get("capture_ts") or not row.get("area_name"):
            continue
        reservation = reserved_by_photo.get(row.get("id"))
        if reservation is not None:
            source_path = Path(row["original_path"]).resolve()
            plans.append(
                RenamePlanItem(
                    photo_id=row["id"],
                    source_path=source_path,
                    original_path=source_path,
                    target_path=Path(reservation["target_path"]),
                    final_name=reservation["final_filename"],
                )
            )
            continue
        groups[(canonical_capture_date(row["capture_ts"]), area_slug(row["area_name"]))].append(row)

    # Each folder is listed once. Names are compared with os.path.normcase so
    # the check is case-insensitive on Windows, like export's Path.exists().
    existing_by_dir: dict[Path, set[str]] = defaultdict(set)
    source_dirs = {
        Path(row["original_path"]).resolve().parent
        for row in photo_rows
        if row.get("original_path")
    }
    for parent in source_dirs:
        if parent.exists():
            existing_by_dir[parent] = {os.path.normcase(child.name) for child in parent.iterdir()}
    planned_targets = {plan.target_path for plan in plans}

    for capture_date, scoped_area_slug in sorted(groups):
        rows = groups[(capture_date, scoped_area_slug)]
        rows.sort(key=lambda item: (item["capture_ts"], item["original_path"], item.get("id") or 0))
        sequence = (
            stored_next_sequence(conn, project_id, capture_date, scoped_area_slug) if use_db else 1
        )
        for row in rows:
            source_path = Path(row["original_path"]).resolve()
            existing_names = existing_by_dir[source_path.parent]

            def target_blocked(
                candidate: str,
                target_path: Path,
                source_path: Path = source_path,
                existing_names: set[str] = existing_names,
            ) -> bool:
                # Same rule as export: any file other than this pano's own
                # blocks the name, including another pending pano's file.
                if target_path == source_path:
                    return False
                if target_path in planned_targets:
                    return True
                return os.path.normcase(candidate) in existing_names

            sequence, candidate, target_path = first_free_sequence(
                used_names,
                row["capture_ts"],
                row["area_name"],
                source_path,
                sequence,
                target_blocked,
            )
            planned_targets.add(target_path)
            plans.append(
                RenamePlanItem(
                    photo_id=row["id"],
                    source_path=source_path,
                    original_path=source_path,
                    target_path=target_path,
                    final_name=candidate,
                )
            )
            sequence += 1
    return plans


def refresh_proposed_filenames(conn: sqlite3.Connection, project_id: int) -> int:
    """Store the planned export name of each pending pano in ``proposed_filename``.

    This is the name the table, map labels, project tree and viewer show.
    Pending panos that ``plan_renames`` does not plan (an error, no capture
    time or no area) get NULL. Only rows whose name changes are written, and
    only ``proposed_filename`` and ``updated_at``. It never calls Supabase.
    Returns the number of photos updated.
    """
    rows = [
        dict(row)
        for row in conn.execute(
            """
            SELECT photos.*, areas.name AS area_name
            FROM photos
            LEFT JOIN areas ON photos.matched_area_id = areas.id
            WHERE photos.project_id = ? AND photos.applied = 0
            """,
            (project_id,),
        ).fetchall()
    ]
    planned = {plan.photo_id: plan.final_name for plan in plan_renames(rows, conn, project_id)}
    now = utc_now()
    updated = 0
    for row in rows:
        name = planned.get(row["id"])
        if row["proposed_filename"] == name:
            continue
        conn.execute(
            "UPDATE photos SET proposed_filename = ?, updated_at = ? WHERE id = ?",
            (name, now, row["id"]),
        )
        updated += 1
    return updated


def apply_rename_plan(plans: list[RenamePlanItem]) -> list[dict]:
    staged: list[tuple[int, Path, Path, Path]] = []
    results: list[dict] = []

    for plan in plans:
        if not plan.source_path.exists():
            results.append(
                {
                    "photo_id": plan.photo_id,
                    "source_path": str(plan.original_path),
                    "target_path": str(plan.target_path),
                    "status": "missing_source",
                }
            )
            continue
        if plan.source_path == plan.target_path:
            results.append(
                {
                    "photo_id": plan.photo_id,
                    "source_path": str(plan.original_path),
                    "target_path": str(plan.target_path),
                    "status": "unchanged",
                }
            )
            continue
        temp_path = plan.source_path.with_name(f".pano_namer_tmp_{uuid4().hex}{plan.source_path.suffix}")
        plan.source_path.rename(temp_path)
        staged.append((plan.photo_id, temp_path, plan.target_path, plan.original_path))

    try:
        for photo_id, temp_path, target_path, original_path in staged:
            temp_path.rename(target_path)
            results.append(
                {
                    "photo_id": photo_id,
                    "source_path": str(original_path),
                    "target_path": str(target_path),
                    "status": "renamed",
                }
            )
    except Exception:
        for _, temp_path, _, original_path in reversed(staged):
            if temp_path.exists():
                temp_path.rename(original_path)
        raise

    return results


def rollback_rename_results(results: list[dict]) -> list[dict]:
    rollback_results: list[dict] = []
    for result in results:
        photo_id = result.get("photo_id")
        source_path = Path(result["source_path"])
        target_path = Path(result["target_path"])
        status = result.get("status")

        if status == "renamed":
            if not target_path.exists():
                rollback_results.append(
                    {
                        "photo_id": photo_id,
                        "source_path": str(source_path),
                        "target_path": str(target_path),
                        "status": "missing_target",
                    }
                )
                continue
            if source_path.exists():
                rollback_results.append(
                    {
                        "photo_id": photo_id,
                        "source_path": str(source_path),
                        "target_path": str(target_path),
                        "status": "blocked_target_exists",
                    }
                )
                continue
            try:
                target_path.rename(source_path)
            except Exception as exc:
                rollback_results.append(
                    {
                        "photo_id": photo_id,
                        "source_path": str(source_path),
                        "target_path": str(target_path),
                        "status": "rollback_error",
                        "detail": str(exc),
                    }
                )
                continue
            rollback_results.append(
                {
                    "photo_id": photo_id,
                    "source_path": str(source_path),
                    "target_path": str(target_path),
                    "status": "rolled_back",
                }
            )
            continue

        if status == "unchanged":
            rollback_results.append(
                {
                    "photo_id": photo_id,
                    "source_path": str(source_path),
                    "target_path": str(target_path),
                    "status": "restored_pending",
                }
            )
            continue

        rollback_results.append(
            {
                "photo_id": photo_id,
                "source_path": str(source_path),
                "target_path": str(target_path),
                "status": "not_applicable",
            }
        )

    return rollback_results
