from copy import deepcopy
import unittest

from schedule_platform.analytics import analyze, compare_snapshots, next_milestone, quality
from schedule_platform.reports import csv_bytes


def activity(identity="MS.1", **changes):
    return {"id": identity, "name": identity, "start": None, "finish": "2031-06-08", "actual_start": None, "actual_finish": None,
            "baseline_start": None, "baseline_finish": "2030-03-11", "status": "Not Started", "percent": 0, "total_float": -454,
            "wbs": "01.02", "crew": "A班", "has_baseline": True, "milestone_tags": ["MS01"], **changes}


def snapshot(activities, **changes):
    return {"id": "P1", "month": "2026-11", "version": 1, "source_date": "2026-11-30", "milestones": [{"id": "MS.1", "label": "交付", "tag": "MS01"}], "activities": activities, **changes}


class AnalysisTests(unittest.TestCase):
    def test_compare_keeps_missing_values_and_detects_added_removed_and_same_ids(self):
        before = snapshot([activity(finish="2031-05-26", total_float=None), activity("OLD")], month="2026-10")
        after = snapshot([activity(), activity("NEW", has_baseline=False, baseline_finish=None)])
        result = compare_snapshots(before, after)
        self.assertEqual(result["summary"], {"comparable": True, "added": 1, "removed": 1, "changed": 1, "unchanged": 0})
        change = next(a for a in result["activities"] if a["id"] == "MS.1")
        self.assertEqual(change["finish_change_days"], 13)
        self.assertIsNone(change["float_change"])
        self.assertEqual(change["percent_change"], 0)
        with self.assertRaises(ValueError):
            compare_snapshots(before, after | {"id": "P2"})
        self.assertFalse(compare_snapshots(None, after)["summary"]["comparable"])

    def test_next_milestone_uses_unfinished_valid_date_at_or_after_source(self):
        data = snapshot([activity(status="Completed"), activity("MS.2", finish="2026-11-30"), activity("MS.3", finish=None)])
        data["milestones"] += [{"id": "MS.2", "label": "邊界", "tag": "MS02"}, {"id": "MS.3", "label": "未知", "tag": "MS03"}]
        self.assertEqual(next_milestone(data)["id"], "MS.2")
        data["activities"][1]["finish"] = "2026-11-29"
        self.assertIsNone(next_milestone(data))

    def test_risk_boundaries_average_and_full_wbs_counts(self):
        items = [activity("A", total_float=-1, percent=0), activity("B", total_float=0, percent=100), activity("C", total_float=30, percent=None), activity("D", total_float=31, percent=None), activity("E", total_float=None, percent=None)]
        result = analyze(snapshot(items))
        self.assertEqual(result["summary"]["average_percent"], 50)
        self.assertEqual(result["summary"]["negative_float"], 1)
        self.assertEqual(result["summary"]["near_critical"], 2)
        self.assertEqual(result["wbs"], [{"path": "01", "count": 5}, {"path": "01.02", "count": 5}])
        self.assertEqual(result["crew_counts"], {"A班": 5})
        self.assertEqual([a["id"] for a in result["risks"]], ["A", "B", "C"])

    def test_quality_distinguishes_normal_additions_and_reversed_dates(self):
        data = snapshot([activity("NEW", has_baseline=False, baseline_finish=None), activity("BAD", start="2026-12-01", finish="2026-11-30")])
        original = deepcopy(data)
        result = quality(data)
        self.assertEqual(result["summary"]["errors"], 1)
        self.assertEqual(next(i for i in result["issues"] if i["code"] == "added_activity")["severity"], "info")
        self.assertEqual(data, original)

    def test_csv_preserves_zero_unknown_numeric_negative_and_text_safety(self):
        result = csv_bytes([("a", "A"), ("b", "B"), ("c", "C")], [{"a": " =SUM(1,2)", "b": -5, "c": None}, {"a": "safe", "b": 0, "c": "@cmd"}]).decode("utf-8-sig")
        self.assertIn("' =SUM", result)
        self.assertIn(",-5,", result)
        self.assertIn("safe,0,'@cmd", result)


if __name__ == "__main__":
    unittest.main()
