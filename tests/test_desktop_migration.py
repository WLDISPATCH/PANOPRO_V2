import sqlite3

from pano_namer.config import default_data_dir
from pano_namer.desktop_migration import migrate_data


def test_data_dir_override(tmp_path, monkeypatch):
    monkeypatch.setenv("PANOPRO_DATA_DIR", str(tmp_path))
    assert default_data_dir() == tmp_path


def test_copy_once_and_rebase_only_managed_paths(tmp_path):
    source = tmp_path / ".pano_namer_data"
    source.mkdir()
    destination = tmp_path / "installed"
    original = source / "preview.jpg"
    original.write_bytes(b"sample")
    with sqlite3.connect(source / "pano_namer.db") as db:
        db.execute("CREATE TABLE files(managed TEXT, external TEXT)")
        db.execute("INSERT INTO files VALUES (?, ?)", (str(original), str(tmp_path / "original.jpg")))
    db.close()
    assert migrate_data(destination, [tmp_path])
    assert (destination / "migrated_from.txt").read_text() == str(source)
    assert (destination / original.name).read_bytes() == original.read_bytes()
    assert not migrate_data(destination, [tmp_path])
    for folder in (source, destination):
        with sqlite3.connect(folder / "pano_namer.db") as db:
            assert db.execute("SELECT * FROM files").fetchone() == (str(folder / original.name), str(tmp_path / "original.jpg"))
        db.close()
