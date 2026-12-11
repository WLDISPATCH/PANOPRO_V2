"""Copy legacy desktop data before the server opens the destination database."""
import os
from pathlib import Path
import shutil
import sqlite3
import tempfile
from contextlib import closing


def _rebase_paths(database: Path, source: Path, destination: Path) -> None:
    with sqlite3.connect(database) as db:
        tables = db.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").fetchall()
        for (name,) in tables:
            table = '"' + name.replace('"', '""') + '"'
            for _, column, *_ in db.execute(f"PRAGMA table_info({table})"):
                field = '"' + column.replace('"', '""') + '"'
                query = f"SELECT DISTINCT {field} FROM {table} WHERE typeof({field})='text' AND instr(lower({field}), '.pano_namer_data') > 0"
                for (value,) in db.execute(query).fetchall():
                    path = Path(value)
                    if not path.is_absolute() or ".." in path.parts:
                        continue
                    if path.is_relative_to(source):
                        relative = path.relative_to(source)
                    else:
                        # Some older checkout paths survive a previous workspace copy.
                        parts = [part.lower() for part in path.parts]
                        if ".pano_namer_data" not in parts or path.exists():
                            continue
                        relative = Path(*path.parts[parts.index(".pano_namer_data") + 1:])
                        if not (source / relative).exists():
                            continue
                    db.execute(f"UPDATE {table} SET {field}=? WHERE {field}=?", (str(destination / relative), value))
    db.close()


def migrate_data(destination: Path, legacy_roots: list[Path]) -> bool:
    database = "pano_namer.db"
    destination = destination.resolve()
    if (destination / database).exists():
        return False
    for root in legacy_roots:
        source = (root / ".pano_namer_data").resolve()
        if not (source / database).is_file():
            continue
        if destination.is_relative_to(source):
            raise ValueError("Desktop data destination is inside the legacy folder")
        destination.parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=destination.parent) as staging:
            copy = Path(staging) / "data"
            def skip_database(folder, entries):
                return {database, database + "-shm", database + "-wal", database + "-journal"} if Path(folder) == source else set()

            shutil.copytree(source, copy, ignore=skip_database)
            # SQLite's backup API includes committed WAL pages in one consistent snapshot.
            with closing(sqlite3.connect((source / database).as_uri() + "?mode=ro", uri=True)) as original:
                with closing(sqlite3.connect(copy / database)) as snapshot:
                    original.backup(snapshot)
                    snapshot.execute("PRAGMA journal_mode=DELETE")
            _rebase_paths(copy / database, source, destination)
            (copy / "migrated_from.txt").write_text(str(source), encoding="utf-8")
            if not destination.exists():
                copy.rename(destination)
            else:
                # Publish the DB last, after its referenced files are in place.
                for entry in copy.rglob("*"):
                    target = destination / entry.relative_to(copy)
                    if entry.is_dir():
                        target.mkdir(exist_ok=True)
                    elif entry != copy / database and not target.exists():
                        os.link(entry, target)
                os.link(copy / database, destination / database)
        return True
    return False
