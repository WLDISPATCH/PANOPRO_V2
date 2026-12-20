"""A failed export must leave every pano under the name it had before.

``apply_rename_plan`` moves each file to a hidden ``.pano_namer_tmp_*`` name
and then on to its target, so panos can swap names in one run. When any of
those renames fails (a pano open in a viewer is WinError 32 on Windows), the
files already moved must all go back to their original names before the error
is raised; none may be left under a hidden temporary name or a target name.
"""

from __future__ import annotations

import shutil
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from pano_namer.services.rename import RenamePlanItem, apply_rename_plan

LOCKED = PermissionError(
    32, "The process cannot access the file because it is being used by another process"
)


class ApplyRenamePlanRestoreTests(unittest.TestCase):
    def setUp(self) -> None:
        self.directory = Path(tempfile.mkdtemp(prefix="rename_restore_")).resolve()

    def tearDown(self) -> None:
        shutil.rmtree(self.directory, ignore_errors=True)

    def make_plans(self, targets: dict[str, str]) -> list[RenamePlanItem]:
        plans = []
        for photo_id, (source_name, target_name) in enumerate(targets.items(), start=1):
            source = self.directory / source_name
            if not source.exists():
                source.write_bytes(source_name.encode("utf-8"))
            plans.append(
                RenamePlanItem(
                    photo_id=photo_id,
                    source_path=source,
                    original_path=source,
                    target_path=self.directory / target_name,
                    final_name=target_name,
                )
            )
        return plans

    def contents(self) -> dict[str, bytes]:
        return {child.name: child.read_bytes() for child in self.directory.iterdir()}

    @staticmethod
    def fail_on_rename_call(*numbers: int):
        """Patch Path.rename so the given calls (1-based) fail like a locked file."""
        real_rename = Path.rename
        calls: list[tuple[Path, Path]] = []

        def rename(path: Path, target):
            calls.append((path, Path(target)))
            if len(calls) in numbers:
                raise LOCKED
            return real_rename(path, target)

        return patch.object(Path, "rename", rename)

    def three_panos(self) -> list[RenamePlanItem]:
        return self.make_plans(
            {
                "DJI_0000.JPG": "261101_NP_001.jpg",
                "DJI_0001.JPG": "261101_NP_002.jpg",
                "DJI_0002.JPG": "261101_NP_003.jpg",
            }
        )

    def test_failure_while_staging_puts_staged_files_back(self) -> None:
        plans = self.three_panos()
        before = self.contents()

        # Call 1 stages the first pano; call 2 (the second pano) fails.
        with self.fail_on_rename_call(2), self.assertRaises(PermissionError):
            apply_rename_plan(plans)

        self.assertEqual(self.contents(), before)

    def test_failure_while_placing_puts_every_file_back(self) -> None:
        plans = self.three_panos()
        before = self.contents()

        # Calls 1-3 stage all three; call 4 places the first; call 5 fails.
        with self.fail_on_rename_call(5), self.assertRaises(PermissionError):
            apply_rename_plan(plans)

        self.assertEqual(self.contents(), before)

    def test_failure_during_a_name_swap_restores_both_files(self) -> None:
        plans = self.make_plans(
            {"261101_NP_001.jpg": "261101_NP_002.jpg", "261101_NP_002.jpg": "261101_NP_001.jpg"}
        )
        before = self.contents()

        # Both staged, the first placed onto the second's name, then the
        # second fails to move onto the first's name.
        with self.fail_on_rename_call(4), self.assertRaises(PermissionError):
            apply_rename_plan(plans)

        self.assertEqual(self.contents(), before)

    def test_file_that_cannot_be_put_back_is_named_in_the_error(self) -> None:
        plans = self.three_panos()

        # Call 2 (staging the second pano) fails, and so does call 3, which
        # tries to put the first pano back.
        with self.fail_on_rename_call(2, 3), self.assertRaises(PermissionError) as failure:
            apply_rename_plan(plans)

        stranded = [name for name in self.contents() if name.startswith(".pano_namer_tmp_")]
        self.assertEqual(len(stranded), 1)
        notes = " ".join(getattr(failure.exception, "__notes__", []))
        self.assertIn("DJI_0000.JPG", notes)
        self.assertIn(stranded[0], notes)

    @unittest.skipUnless(sys.platform == "win32", "Windows refuses to rename an open file")
    def test_pano_open_in_another_program_leaves_all_names_unchanged(self) -> None:
        plans = self.three_panos()
        before = self.contents()

        # open() keeps the file without FILE_SHARE_DELETE, like a viewer.
        with open(self.directory / "DJI_0001.JPG", "rb"):
            with self.assertRaises(OSError):
                apply_rename_plan(plans)

        self.assertEqual(self.contents(), before)

    def test_successful_run_still_renames_every_file(self) -> None:
        plans = self.three_panos()

        results = apply_rename_plan(plans)

        self.assertEqual([result["status"] for result in results], ["renamed"] * 3)
        self.assertEqual(
            sorted(self.contents()),
            ["261101_NP_001.jpg", "261101_NP_002.jpg", "261101_NP_003.jpg"],
        )


if __name__ == "__main__":
    unittest.main()
