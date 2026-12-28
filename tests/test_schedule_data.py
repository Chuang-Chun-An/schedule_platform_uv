import unittest
from datetime import datetime
from pathlib import Path
from tempfile import TemporaryDirectory

from openpyxl import Workbook

from schedule_platform.data import SourceDataError, as_date, as_number, normalize_activities, read_excel, tags


class ScheduleDataTests(unittest.TestCase):
    def test_independent_zero_version_overrides_unreliable_embedded_baseline(self):
        baseline = [{"task_code": "MS.1", "start_date": None, "end_date": "2030-03-11 17:00:00"}]
        current = [{"task_code": "MS.1", "task_name": "交付", "status_code": "Not Started",
                    "start_date": None, "end_date": "2031-05-26 17:00:00",
                    "base_end_date": "2031-05-26 17:00:00", "total_float_hr_cnt": "-441"}]
        result = normalize_activities(current, baseline, [{"id": "MS.1"}])[0]
        self.assertEqual(result["baseline_finish"], "2030-03-11")
        self.assertEqual(result["finish"], "2031-05-26")
        self.assertIsNone(result["start"])
        self.assertEqual(result["total_float"], -441)
        self.assertTrue(result["is_milestone"])

    def test_added_activity_has_no_fabricated_baseline(self):
        current = [{"task_code": "NEW", "start_date": "2026-11-01", "base_start_date": "2020-01-01"}]
        result = normalize_activities(current, [], [])[0]
        self.assertFalse(result["has_baseline"])
        self.assertIsNone(result["baseline_start"])
        self.assertIsNone(result["total_float"])

    def test_units_percent_and_exact_multivalue_tags(self):
        self.assertEqual(as_number("100%"), 100)
        self.assertEqual(as_number("8"), 8)
        self.assertEqual(as_number("0"), 0)
        self.assertIsNone(as_number(None))
        self.assertEqual(tags("MS1A, MS01，MS1A"), ["MS1A", "MS01"])
        self.assertNotIn("MS1", tags("MS1A,MS01"))
        self.assertEqual(as_date(datetime(2026, 11, 30, 17)), "2026-11-30")
        with self.assertRaises(SourceDataError):
            as_date("not-a-date")
        with self.assertRaises(SourceDataError):
            as_number("nan")

    def test_explicit_milestone_list_does_not_classify_every_zero_duration(self):
        result = normalize_activities([{"task_code": "ZERO", "target_drtn_hr_cnt": "0"}], [], [{"id": "MS.1"}])[0]
        self.assertFalse(result["is_milestone"])

    def test_duplicate_activity_ids_are_rejected_before_publication(self):
        with TemporaryDirectory() as directory:
            path = Path(directory) / "duplicate.xlsx"
            book = Workbook()
            sheet = book.active
            sheet.title = "TASK"
            sheet.append(["task_code", "task_name", "status_code", "wbs_path", "start_date", "end_date"])
            sheet.append(["Activity ID", "Name", "Status", "WBS", "Start", "Finish"])
            sheet.append(["A1", "A", "Not Started", "01", "2026-11-01", "2026-11-03"])
            sheet.append(["A1", "B", "Not Started", "01", "2026-11-01", "2026-11-03"])
            book.save(path)
            book.close()
            with self.assertRaisesRegex(SourceDataError, "A1"):
                read_excel(path)


if __name__ == "__main__":
    unittest.main()
