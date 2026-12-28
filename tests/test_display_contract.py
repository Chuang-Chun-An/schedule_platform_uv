from copy import deepcopy
from pathlib import Path
from tempfile import TemporaryDirectory
import hashlib
import unittest

from schedule_platform.display import activity_projection, contract_id, date_delta, V2
from schedule_platform.service import ScheduleService
from schedule_platform.store import SnapshotStore
from test_schedule_service import CATALOG, snapshot


class DateProjectionTests(unittest.TestCase):
    def test_delay_improvement_zero_and_calendar_boundaries(self):
        self.assertEqual(date_delta("2025-03-03", "2026-12-27"), -664)
        self.assertEqual(date_delta("2026-11-27", "2026-12-27"), -30)
        self.assertEqual(date_delta("2026-12-27", "2026-11-27"), 30)
        self.assertEqual(date_delta("2024-02-29", "2024-03-01"), -1)
        self.assertEqual(date_delta("2026-11-01", "2026-11-01"), 0)
        self.assertIsNone(date_delta(None, "2026-11-01"))
        for invalid in ("20261101", "2026-11-01T00:00:00Z", "2026-02-30"):
            with self.assertRaises(ValueError):
                date_delta(invalid, "2026-11-01")

    def test_like_endpoints_missing_values_and_source_float(self):
        activity = {"has_baseline": True, "start": "2026-11-01", "baseline_start": "2026-10-01",
                    "baseline_finish": "2027-12-31", "total_float": -261}
        original = deepcopy(activity)
        value = activity_projection(activity, {"start": "2026-10-31"})
        self.assertEqual(value["comparison_endpoint"], "start")
        self.assertEqual(value["schedule_variance_days"], -31)
        self.assertEqual(value["monthly_change_days"], -1)
        self.assertEqual(value["total_float"], -261)
        self.assertEqual(activity, original)
        value = activity_projection(activity | {"finish": "2026-12-01", "baseline_finish": None})
        self.assertEqual(value["comparison_endpoint"], "finish")
        self.assertIsNone(value["schedule_variance_days"])
        self.assertEqual(value["variance_reason"], "missing-comparable-date")
        self.assertEqual(activity_projection(activity | {"has_baseline": False})["variance_reason"], "no-baseline")
        self.assertIsNone(activity_projection({})["monthly_change_days"])

    def test_actual_finish_and_contract_validation(self):
        value = activity_projection({"has_baseline": True, "finish": "2026-12-20", "actual_finish": "2026-12-01", "baseline_finish": "2026-12-02"})
        self.assertEqual(value["current_date"], "2026-12-01")
        self.assertEqual(value["schedule_variance_days"], 1)
        self.assertEqual(contract_id("v2"), V2)
        self.assertEqual(contract_id(None), "legacy-positive-delay")
        with self.assertRaises(ValueError):
            contract_id("v3")


class VersionedReadTests(unittest.TestCase):
    def setUp(self):
        self.folder = TemporaryDirectory()
        self.root = Path(self.folder.name)
        self.store = SnapshotStore(self.root, deepcopy(CATALOG), loader=snapshot)
        self.store.seed()
        self.service = ScheduleService(self.store)

    def tearDown(self):
        self.folder.cleanup()

    def test_legacy_and_v2_are_explicit_and_do_not_write_payload(self):
        before = hashlib.sha256(self.store.database.read_bytes()).hexdigest()
        legacy = self.service.project("P1", "2026-11")
        v2 = self.service.project("P1", "2026-11", contract="v2")
        a = v2["activities"][0]
        self.assertEqual(a["month_change_days"], 13)
        self.assertEqual(a["display"]["monthly_change_days"], -13)
        self.assertEqual(a["display"]["schedule_variance_days"], -454)
        self.assertEqual(a["total_float"], -454)
        self.assertNotIn("display", legacy["activities"][0])
        self.assertEqual(v2["contract_id"], V2)
        self.assertEqual(v2["previous_ref"], {"project_id": "P1", "month": "2026-10", "version": 1})
        self.assertEqual(v2["formal_source"], {"connected": False, "status": "未接通"})
        self.assertIsNone(v2["data_date"])
        self.assertEqual(hashlib.sha256(self.store.database.read_bytes()).hexdigest(), before)

    def test_overview_and_custom_analysis_share_endpoint_projection(self):
        project = self.service.project("P1", "2026-11", contract="v2")
        overview = self.service.overview("2026-11", contract="v2")["projects"][0]
        analysis = self.service.analysis("P1", "2026-11", contract="v2")
        for row in (overview["milestones"][0], analysis["milestones"][0]):
            self.assertEqual(row["display"], project["activities"][0]["display"])
        self.assertEqual(analysis["comparison"]["activities"][0]["display"]["finish_change_days"], -13)
        reverse = self.service.analysis("P1", "2026-10", previous_month="2026-11", contract="v2")
        self.assertEqual(reverse["milestones"][0]["display"]["monthly_change_days"], 13)
        self.assertEqual(reverse["previous_ref"]["month"], "2026-11")
        self.assertIsNone(self.service.project("P1", "2026-10", contract="v2")["activities"][0]["display"]["monthly_change_days"])

    def test_previous_republish_updates_read_ref_without_overwriting_saved_read(self):
        old = self.service.project("P1", "2026-11", contract="v2")
        def changed(*args):
            result = snapshot(*args)
            result["activities"][0]["finish"] = "2031-06-01"
            return result
        self.store.loader = changed
        self.store.publish("P1", "2026-10")
        new = self.service.project("P1", "2026-11", contract="v2")
        self.assertEqual(old["previous_ref"]["version"], 1)
        self.assertEqual(old["activities"][0]["display"]["monthly_change_days"], -13)
        self.assertEqual(new["previous_ref"]["version"], 2)
        self.assertEqual(new["activities"][0]["display"]["monthly_change_days"], -7)
        self.store.publish("P1", "2026-11")
        historical = self.service.project("P1", "2026-11", 1, "v2")
        self.assertEqual(historical["selected_ref"]["version"], 1)
        self.assertEqual(historical["effective_ref"]["version"], 2)
        with self.assertRaises(ValueError):
            self.service.project("P1", "2026-11", 99, "v2")


if __name__ == "__main__":
    unittest.main()
