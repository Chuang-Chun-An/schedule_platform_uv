from copy import deepcopy
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from schedule_platform.display import activity_projection
from schedule_platform.portfolio import aggregate, six_month_window
from schedule_platform.service import ScheduleService
from schedule_platform.store import SnapshotStore
from test_schedule_service import CATALOG, snapshot


def milestone(identity="MS.1", **changes):
    a = {"id": identity, "name": identity, "status": "Not Started", "start": None,
         "finish": "2027-01-01", "baseline_finish": "2027-01-01", "has_baseline": True, "total_float": 0, **changes}
    return a | {"display": activity_projection(a, changes.get("previous"))}


def project(identity="P1", milestones=None, **changes):
    return {"id": identity, "name": identity, "source_date": "2026-11-30", "milestones": milestones or [],
            "selected_ref": {"project_id": identity, "month": "2026-11", "version": 1}, **changes}


class PortfolioPolicyTests(unittest.TestCase):
    def test_six_calendar_months_clamp_month_end_and_include_both_boundaries(self):
        self.assertEqual(six_month_window("2026-08-31"), {"start": "2026-08-31", "end": "2027-02-28"})
        self.assertEqual(six_month_window("2023-08-31")["end"], "2024-02-29")
        self.assertEqual(six_month_window("2026-11-30")["end"], "2027-05-30")
        self.assertIsNone(six_month_window(None)["end"])
        ms = [milestone(str(i), finish=d) for i, d in enumerate(["2026-11-29", "2026-11-30", "2027-05-30", "2027-05-31"])]
        value = aggregate([project(milestones=ms + [milestone("done", status="Completed")])])
        self.assertEqual([r["milestone_id"] for r in value["recent"]], ["1", "2"])
        self.assertEqual(value["summary"]["recent_projects"], 1)

    def test_delay_positive_float_and_negative_float_are_independent_known_reasons(self):
        delayed = project("D", [milestone(finish="2027-01-02", total_float=10)])
        negative = project("F", [milestone(total_float=-1)])
        unknown = project("U", [milestone(finish=None, total_float=None)])
        normal = project("N", [milestone()])
        value = aggregate([delayed, negative, unknown, normal])
        self.assertEqual([r["status"] for r in value["rows"]], ["attention", "attention", "pending", "normal"])
        self.assertEqual(value["rows"][0]["reasons"][0]["field"], "schedule_variance_days")
        self.assertEqual(value["rows"][1]["reasons"][0]["field"], "total_float")
        self.assertEqual(value["summary"]["attention_projects"], 2)
        self.assertEqual(value["summary"]["pending_projects"], 1)

    def test_deduplicate_projects_and_milestones_not_signals_or_first_month_nulls(self):
        ms = [milestone(str(i), previous={"finish": "2026-12-31"}) for i in range(3)]
        p = project(milestones=ms[:2] + [ms[0], ms[2]], source_date="2026-08-31")
        # Two dates lie in the recent window; the third is after its endpoint.
        p["milestones"][-1] = milestone("2", finish="2027-03-01", previous={"finish": "2026-12-31"})
        value = aggregate([p, p])
        self.assertEqual(value["summary"]["recent_milestones"], 2)
        self.assertEqual(value["summary"]["recent_projects"], 1)
        self.assertEqual(value["summary"]["worsening_projects"], 1)
        first = aggregate([project(milestones=[milestone()])])
        self.assertEqual(first["summary"]["worsening_projects"], 0)
        self.assertEqual(first["summary"]["monthly_unknown_projects"], 1)

    def test_missing_milestones_and_source_are_pending_without_hiding_known_alerts(self):
        for p in [project(), project(milestones=[milestone()], missing_milestones=["ABSENT"]),
                  project(milestones=[milestone()], source_date=None)]:
            self.assertEqual(aggregate([p])["rows"][0]["status"], "pending")
        p = project(milestones=[milestone(total_float=-1), milestone("U", total_float=None)])
        before = deepcopy(p)
        row = aggregate([p])["rows"][0]
        self.assertEqual(row["status"], "attention")
        self.assertTrue(row["unknowns"])
        self.assertEqual(p, before)


class PortfolioReadTests(unittest.TestCase):
    def setUp(self):
        self.folder = TemporaryDirectory()
        self.store = SnapshotStore(Path(self.folder.name), deepcopy(CATALOG), loader=snapshot)
        self.store.seed()
        self.service = ScheduleService(self.store)

    def tearDown(self):
        self.folder.cleanup()

    def test_two_real_months_refs_null_first_and_legacy_response_preserved(self):
        before = self.store.database.read_bytes()
        legacy = self.service.overview("2026-11")
        self.assertNotIn("portfolio", legacy)
        for month, count in [("2026-10", 1), ("2026-11", 2)]:
            d = self.service.overview(month, "v2")
            self.assertEqual(len(d["portfolio"]["rows"]), 1)
            history = d["projects"][0]["milestones"][0]["history"]
            self.assertEqual(len(history), count)
            self.assertIsNone(history[0]["display"]["monthly_change_days"])
            self.assertEqual(history[-1]["source_ref"]["month"], month)
            if count == 2:
                self.assertEqual(history[1]["display"]["monthly_change_days"], -13)
                self.assertEqual(history[1]["display"]["schedule_variance_days"], -454)
            self.assertIsNone(d["portfolio"]["rows"][0]["data_date"])
            self.assertEqual(d["projects"][0]["milestones"][0]["variance_days"], 441 if count == 1 else 454)
        self.assertEqual(self.store.database.read_bytes(), before)

    def test_no_next_retains_project_and_effective_history_ref_changes_only_on_new_read(self):
        old = self.service.overview("2026-11", "v2")
        self.store.publish("P1", "2026-10")
        self.assertEqual(self.service.overview("2026-11", "v2")["projects"][0]["milestones"][0]["history"][0]["source_ref"]["version"], 2)
        self.assertEqual(old["projects"][0]["milestones"][0]["history"][0]["source_ref"]["version"], 1)
        def done(*args):
            value = snapshot(*args)
            value["activities"][0]["status"] = "Completed"
            return value
        self.store.loader = done
        self.store.publish("P1", "2026-11")
        row = self.service.overview("2026-11", "v2")["portfolio"]["rows"][0]
        self.assertEqual(row["project_id"], "P1")
        self.assertIsNone(row["next_milestone"])
