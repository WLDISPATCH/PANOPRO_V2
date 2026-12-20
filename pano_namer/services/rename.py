from __future__ import annotations

import logging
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

logger = logging.getLogger(__name__)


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
    *,
    check_disk: bool = True,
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
    database. Only the panos it plans have their paths resolved and their
    folders listed; panos it skips are never touched on disk.

    With ``check_disk=False`` the plan comes from the database alone: no path
    is resolved and no folder is listed, so panos on an offline share or a
    removed SD card cannot stall it. The files of the panos in
    ``photo_rows`` are then the only files known to be in their folders.
    """
    use_db = conn is not None and project_id is not None
    reserved_by_photo = pending_reservations_by_photo(conn, project_id) if use_db else {}
    used_names = UsedNames(conn, project_id) if use_db else None

    sources: dict[str, Path] = {}

    def source_of(row: dict) -> Path:
        original_path = row["original_path"]
        if original_path not in sources:
            path = Path(original_path)
            sources[original_path] = path.resolve() if check_disk else path
        return sources[original_path]

    plans: list[RenamePlanItem] = []
    groups: dict[tuple[str, str], list[dict]] = defaultdict(list)
    for row in photo_rows:
        if row.get("error") or not row.get("capture_ts") or not row.get("area_name"):
            continue
        reservation = reserved_by_photo.get(row.get("id"))
        if reservation is not None:
            source_path = source_of(row)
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

    # Names are compared with os.path.normcase so the check is
    # case-insensitive on Windows, like export's Path.exists().
    existing_by_dir: dict[Path, set[str]] = defaultdict(set)
    if check_disk:
        # Only the folders of panos numbered below are looked up, so only
        # those are listed, each once. Panos export skips (an error, no
        # capture time or no area) are never resolved, so one on an offline
        # share cannot stall every refresh; a skipped pano's file in a listed
        # folder still blocks its name.
        numbered_dirs = {
            source_of(row).parent
            for rows in groups.values()
            for row in rows
            if row.get("original_path")
        }
        for parent in numbered_dirs:
            if parent.exists():
                existing_by_dir[parent] = {
                    os.path.normcase(child.name) for child in parent.iterdir()
                }
    else:
        for row in photo_rows:
            if row.get("original_path"):
                source = source_of(row)
                existing_by_dir[source.parent].add(os.path.normcase(source.name))
    planned_targets = {plan.target_path for plan in plans}

    for capture_date, scoped_area_slug in sorted(groups):
        rows = groups[(capture_date, scoped_area_slug)]
        rows.sort(key=lambda item: (item["capture_ts"], item["original_path"], item.get("id") or 0))
        sequence = (
            stored_next_sequence(conn, project_id, capture_date, scoped_area_slug) if use_db else 1
        )
        for row in rows:
            source_path = source_of(row)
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


def refresh_proposed_filenames(
    conn: sqlite3.Connection, project_id: int, *, check_disk: bool = True
) -> int:
    """Store the planned export name of each pending pano in ``proposed_filename``.

    This is the name the table, map labels, project tree and viewer show.
    Pending panos that ``plan_renames`` does not plan (an error, no capture
    time or no area) get NULL. Only rows whose name changes are written, and
    only ``proposed_filename`` and ``updated_at``. It never calls Supabase.
    ``check_disk`` is passed to ``plan_renames``. Returns the number of
    photos updated.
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
    planned = {
        plan.photo_id: plan.final_name
        for plan in plan_renames(rows, conn, project_id, check_disk=check_disk)
    }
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


def refresh_proposed_filenames_or_log(
    conn: sqlite3.Connection, project_id: int, *, check_disk: bool = True
) -> bool:
    """Run ``refresh_proposed_filenames`` without letting it fail the caller.

    For callers whose own work must be committed whatever happens to these
    display-only names: the startup migration, and rename steps that have
    already renamed files or burned names. The refresh runs in a savepoint
    inside the caller's transaction (one is opened if none is), so a failure
    undoes only its own writes and is logged; the old names stay until the
    next refresh. The caller commits. Returns whether the refresh succeeded.
    """
    if not conn.in_transaction:
        conn.execute("BEGIN")
    conn.execute("SAVEPOINT refresh_proposed_filenames")
    try:
        refresh_proposed_filenames(conn, project_id, check_disk=check_disk)
    except Exception:
        conn.execute("ROLLBACK TO SAVEPOINT refresh_proposed_filenames")
        conn.execute("RELEASE SAVEPOINT refresh_proposed_filenames")
        logger.warning(
            "Could not refresh pending pano names for project %s", project_id, exc_info=True
        )
        return False
    conn.execute("RELEASE SAVEPOINT refresh_proposed_filenames")
    return True


def apply_rename_plan(plans: list[RenamePlanItem]) -> list[dict]:
    """Rename every planned file, or leave every file as it was.

    Each file is first moved to a hidden temporary name and then to its
    target, so panos can trade names within one run. If any rename fails
    (for example a pano open in a viewer), every file already moved is put
    back under its original name and the error is raised again.
    """
    staged: list[tuple[RenamePlanItem, Path]] = []
    placed = 0  # how many of ``staged`` are already at their target
    results: list[dict] = []

    try:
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
            temp_path = plan.source_path.with_name(
                f".pano_namer_tmp_{uuid4().hex}{plan.source_path.suffix}"
            )
            plan.source_path.rename(temp_path)
            staged.append((plan, temp_path))

        for plan, temp_path in staged:
            temp_path.rename(plan.target_path)
            placed += 1
            results.append(
                {
                    "photo_id": plan.photo_id,
                    "source_path": str(plan.original_path),
                    "target_path": str(plan.target_path),
                    "status": "renamed",
                }
            )
    except BaseException as error:
        _restore_staged_files(staged, placed, error)
        raise

    return results


def _restore_staged_files(
    staged: list[tuple[RenamePlanItem, Path]], placed: int, error: BaseException
) -> None:
    """Put every file ``apply_rename_plan`` moved back under its original name.

    Files already at their target go back to their temporary name first, so
    a target that is another pano's original name (a swap) is free again
    before that pano is moved back onto it. Nothing is overwritten; a file
    that cannot be moved back is named in a note on ``error``.
    """
    at_temp = [True] * len(staged)
    for index in reversed(range(placed)):
        plan, temp_path = staged[index]
        try:
            plan.target_path.rename(temp_path)
        except OSError as restore_error:
            at_temp[index] = False
            error.add_note(
                f"Could not restore {plan.source_path.name}; it is still named "
                f"{plan.target_path.name}: {restore_error}"
            )
    for index in reversed(range(len(staged))):
        plan, temp_path = staged[index]
        if not at_temp[index]:
            continue
        try:
            if plan.source_path.exists():
                raise FileExistsError(f"{plan.source_path.name} already exists")
            temp_path.rename(plan.source_path)
        except OSError as restore_error:
            error.add_note(
                f"Could not restore {plan.source_path.name}; it is still named "
                f"{temp_path.name}: {restore_error}"
            )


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
