from unittest import TestCase
from unittest.mock import patch
from schedule_platform.sources import XerAdapter, monthly_xer_activity
from schedule_platform.analytics import quality
from schedule_platform.time_path import period


class RemainingOnly(TestCase):
    def setUp(self):
        self.act=dict(id="T", status="In Progress", task_type="TT_Task", actual_start="2026-06-10",
                      actual_finish=None, start="2026-06-10", finish="2026-05-20",
                      remaining_source="test.xer TASK.restart_date/reend_date",
                      remaining_start="2026-04-30",remaining_finish="2026-05-20",
                      percent=70, total_float=None,has_baseline=False)

    def test_window_and_source(self):
        projected=monthly_xer_activity(self.act)
        self.assertEqual(projected["source_actual_start"],self.act["actual_start"])
        self.assertIsNone(projected["actual_start"])
        self.assertEqual(period(projected,False),["2026-04-30","2026-05-20"])
        self.assertEqual(projected["percent"],70)
        self.assertEqual(projected["status"],"In Progress")
        self.assertEqual(quality(dict(activities=[projected]))["summary"]["errors"],0)
        self.assertEqual(quality(dict(activities=[self.act]))["summary"]["errors"],1)
        same=monthly_xer_activity(dict(self.act,remaining_start=self.act["remaining_finish"]))
        self.assertEqual(same["start"],same["finish"])

    def test_other_records_unchanged(self):
        for changes in [dict(remaining_start=None),dict(remaining_start="2026-06-01"),
                        dict(remaining_source=""),dict(status="Completed"),dict(task_type="TT_Mile"),
                        dict(actual_finish="2026-05-10"),dict(actual_start="2026-05-20"),
                        dict(actual_start="2026-04-01",start="2026-04-01")]:
            with self.subTest(changes=changes):
                row=dict(self.act,**changes)
                self.assertEqual(monthly_xer_activity(row),row)

    def test_baseline_untouched(self):
        with patch("schedule_platform.sources.load_xer",return_value=([],{},None,"P")), \
             patch("schedule_platform.sources.normalize_activities",return_value=[self.act]):
            reader=XerAdapter()
            self.assertEqual(reader.read("P","a",baseline=True).activities,[self.act])
            self.assertEqual(reader.read("P","b",baseline=False).activities[0]["start"],"2026-04-30")
