from copy import deepcopy
from pathlib import Path
from tempfile import TemporaryDirectory
import json
import sqlite3
import threading
import unittest
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from schedule_platform.data import SourceDataError
from schedule_platform.service import ScheduleService, day_difference, default_window, overlaps
from schedule_platform.server import create_server
from schedule_platform.store import SnapshotStore


CATALOG = {"projects": [{"id": "P1", "name": "工程一", "baseline_file": "base.xlsx", "snapshots": [{"month": "2026-10", "file": "oct.xlsx"}, {"month": "2026-11", "file": "nov.xlsx"}], "milestones": [{"id": "MS.1", "label": "交付", "tag": "MS01"}]}]}


def snapshot(root, catalog, project_id, month):
    return {"id": project_id, "name": "工程一", "month": month, "source_date": month + "-30", "source_file": "fixed.xlsx", "baseline_count": 1,
            "milestones": CATALOG["projects"][0]["milestones"], "activities": [{"id": "MS.1", "name": "交付", "status": "Not Started", "wbs": "01", "start": None,
            "finish": "2031-05-26" if month == "2026-10" else "2031-06-08", "actual_start": None, "actual_finish": None,
            "baseline_start": None, "baseline_finish": "2030-03-11", "has_baseline": True, "is_milestone": True,
            "total_float": -441 if month == "2026-10" else -454, "percent": 0, "crew": "", "milestone_tags": ["MS01"]}]}


class StoreTests(unittest.TestCase):
    def setUp(self):
        self.folder = TemporaryDirectory()
        self.root = Path(self.folder.name)
        self.store = SnapshotStore(self.root, deepcopy(CATALOG), loader=snapshot)
        self.store.publish("P1", "2026-10")
        self.store.publish("P1", "2026-11")

    def tearDown(self):
        self.folder.cleanup()

    def test_republication_keeps_old_payload_and_other_month(self):
        before = self.store.get("P1", "2026-10")
        result = self.store.publish("P1", "2026-11")
        self.assertEqual(result["version"], 2)
        versions = [r for r in self.store.publications() if r["month"] == "2026-11"]
        self.assertEqual(sum(r["is_effective"] for r in versions), 1)
        self.assertFalse(self.store.get("P1", "2026-11", 1)["is_effective"])
        self.assertEqual(self.store.get("P1", "2026-10"), before)

    def test_failed_source_and_failed_transaction_preserve_effective_version(self):
        self.store.loader = lambda *args: (_ for _ in ()).throw(SourceDataError("bad source"))
        with self.assertRaises(SourceDataError):
            self.store.publish("P1", "2026-11")
        self.assertEqual(self.store.get("P1", "2026-11")["version"], 1)
        self.store.loader = snapshot
        with self.store.connect() as db:
            db.execute("CREATE TRIGGER fail_insert BEFORE INSERT ON publications BEGIN SELECT RAISE(ABORT,'test failure'); END")
        with self.assertRaises(sqlite3.IntegrityError):
            self.store.publish("P1", "2026-11")
        self.assertEqual(self.store.get("P1", "2026-11")["version"], 1)
        self.assertEqual(len(self.store.logs()), 2)

    def test_reopening_preserves_snapshot_when_source_changes(self):
        def modified(*args):
            data = snapshot(*args)
            data["activities"][0]["finish"] = "2040-01-01"
            return data
        reopened = SnapshotStore(self.root, CATALOG, loader=modified)
        reopened.seed()
        self.assertEqual(reopened.get("P1", "2026-11")["activities"][0]["finish"], "2031-06-08")
        reopened.publish("P1", "2026-11")
        self.assertEqual(reopened.get("P1", "2026-11", 1)["activities"][0]["finish"], "2031-06-08")

    def test_overview_has_true_baseline_and_first_month_is_not_zero_change(self):
        service = ScheduleService(self.store)
        oct_milestone = service.overview("2026-10")["projects"][0]["milestones"][0]
        nov_milestone = service.overview("2026-11")["projects"][0]["milestones"][0]
        self.assertEqual(oct_milestone["variance_days"], 441)
        self.assertIsNone(oct_milestone["month_change_days"])
        self.assertEqual(nov_milestone["variance_days"], 454)
        self.assertEqual(nov_milestone["month_change_days"], 13)
        self.assertEqual(len(nov_milestone["history"]), 2)
        self.assertEqual(nov_milestone["total_float"], -454)

    def test_api_reads_and_rejects_invalid_source_or_origin(self):
        server = create_server(ScheduleService(self.store), self.root, 0)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        base = f"http://127.0.0.1:{server.server_port}"
        try:
            with urlopen(base + "/api/overview") as response:
                self.assertEqual(json.load(response)["projects"][0]["activity_count"], 1)
            with urlopen(base + "/api/export?project_id=P1&month=2026-11") as response:
                self.assertIn("2030-03-11", response.read().decode("utf-8-sig"))
            for data, origin, expected in [({"project_id": "UNKNOWN", "month": "2026-11"}, None, 400), ({"project_id": "P1", "month": "2026-11"}, "https://unrelated.example", 403)]:
                request = Request(base + "/api/publish", data=json.dumps(data).encode(), headers={"Content-Type": "application/json", **({"Origin": origin} if origin else {})})
                with self.assertRaises(HTTPError) as failure:
                    urlopen(request)
                self.assertEqual(failure.exception.code, expected)
        finally:
            server.shutdown()
            server.server_close()
            thread.join()


class DateTests(unittest.TestCase):
    def test_overlap_includes_boundaries_and_point_milestones(self):
        self.assertTrue(overlaps({"start": "2026-10-01", "finish": "2026-11-01"}, "2026-11-01", "2027-01-31"))
        self.assertTrue(overlaps({"start": None, "finish": "2027-01-31"}, "2026-11-01", "2027-01-31"))
        self.assertFalse(overlaps({"start": None, "finish": "2027-02-01"}, "2026-11-01", "2027-01-31"))
        self.assertFalse(overlaps({"start": None, "finish": None}, "2026-11-01", "2027-01-31"))

    def test_three_month_window_handles_year_and_leap_boundary(self):
        self.assertEqual(default_window("2026-11"), {"start": "2026-11-01", "end": "2027-01-31"})
        self.assertEqual(default_window("2023-12")["end"], "2024-02-29")
        self.assertEqual(day_difference("2026-11-01", "2026-11-01"), 0)
        self.assertIsNone(day_difference(None, "2026-11-01"))


if __name__ == "__main__":
    unittest.main()
