from copy import deepcopy
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
import json
import threading
import unittest
from urllib.error import HTTPError
from urllib.request import urlopen

from schedule_platform.service import ScheduleService
from schedule_platform.server import create_server
from schedule_platform.store import SnapshotStore
from test_schedule_service import CATALOG, snapshot


class ProjectOverviewTests(unittest.TestCase):
    def setUp(self):
        self.folder = TemporaryDirectory()
        self.root = Path(self.folder.name)
        self.catalog = deepcopy(CATALOG)
        self.store = SnapshotStore(self.root, self.catalog, loader=snapshot)
        self.store.seed()
        self.service = ScheduleService(self.store)

    def tearDown(self):
        self.folder.cleanup()

    def test_cards_table_history_share_pinned_reference_without_portfolio(self):
        with patch.object(self.service, "overview", side_effect=AssertionError("A1 must not supply A2")):
            d = self.service.project_overview("P1", "2026-11")
        m = d["milestones"][0]
        self.assertEqual(d["next_milestone"], m)
        self.assertEqual(m["display"]["schedule_variance_days"], -454)
        self.assertEqual(m["display"]["monthly_change_days"], -13)
        self.assertEqual(m["total_float"], -454)
        self.assertEqual(m["history"][-1]["source_ref"], d["selected_ref"])
        self.assertEqual(m["history"][-1]["display"], m["display"])
        self.assertIsNone(m["history"][0]["display"]["monthly_change_days"])
        self.assertTrue(m["drilldown"]["available"])
        self.assertEqual(m["drilldown"]["tag"], "MS01")
        self.assertNotIn("activities", d)
        self.assertEqual(d["workfaces"]["items"], [])
        self.assertFalse(d["workfaces"]["available"])

    def test_null_data_date_is_not_source_date_countdown(self):
        d = self.service.project_overview("P1", "2026-10")
        self.assertIsNone(d["countdown"]["days"])
        self.assertIsNone(d["countdown"]["reference_date"])
        self.assertIsNotNone(d["countdown"]["source_reference_days"])
        self.assertEqual(len(d["milestones"][0]["history"]), 1)
        original = self.store.loader
        def verified(*args):
            value = original(*args)
            value["data_date"] = "2026-10-15"
            return value
        self.store.loader = verified
        self.store.publish("P1", "2026-10", data_date="2026-10-15")
        d = self.service.project_overview("P1", "2026-10")
        from datetime import date
        expected = (date(2031, 5, 26) - date(2026, 10, 15)).days
        self.assertEqual(d["countdown"]["days"], expected)
        self.assertNotEqual(d["countdown"]["days"], d["countdown"]["source_reference_days"])

    def test_historical_v1_ends_at_v1_while_effective_v2_is_separate(self):
        def revised(*args):
            value = snapshot(*args)
            value["activities"][0]["finish"] = "2035-01-01"
            return value
        self.store.loader = revised
        self.store.publish("P1", "2026-11")
        d = self.service.project_overview("P1", "2026-11", 1)
        self.assertFalse(d["is_effective"])
        self.assertEqual(d["effective_ref"]["version"], 2)
        self.assertEqual(d["selected_ref"]["version"], 1)
        m = d["milestones"][0]
        self.assertEqual(m["display"]["current_date"], "2031-06-08")
        self.assertEqual(m["history"][-1]["source_ref"]["version"], 1)
        self.assertEqual(m["history"][-1]["display"]["current_date"], "2031-06-08")

    def test_all_configured_milestones_missing_tag_and_no_next(self):
        self.catalog["projects"][0]["milestones"].extend([
            {"id": "ABSENT", "label": "缺少活動", "tag": "MS1A"},
            {"id": "NO-TAG", "label": "缺少標籤", "tag": "MS1B"}])
        def completed(*args):
            value = snapshot(*args)
            value["activities"][0]["status"] = "Completed"
            a = deepcopy(value["activities"][0])
            a.update(id="NO-TAG", milestone_tags=["MS1A"])
            value["activities"].append(a)
            return value
        self.store.loader = completed
        self.store.publish("P1", "2026-11")
        d = self.service.project_overview("P1", "2026-11")
        self.assertEqual(len(d["milestones"]), 3)
        self.assertFalse(d["milestones"][1]["available"])
        self.assertFalse(d["milestones"][2]["drilldown"]["available"])
        self.assertIsNone(d["next_milestone"])
        self.assertIsNone(d["countdown"]["days"])
        self.assertIsNone(d["countdown"]["source_reference_days"])

    def test_http_selected_version_and_invalid_reference(self):
        server = create_server(self.service, self.root, 0)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            base = f"http://127.0.0.1:{server.server_port}/api/project-overview?project_id=P1&month=2026-11&version="
            with urlopen(base + "1") as response:
                self.assertEqual(json.load(response)["selected_ref"]["version"], 1)
            for version in ("0", "99", "oops"):
                with self.assertRaises(HTTPError) as failure:
                    urlopen(base + version)
                self.assertEqual(failure.exception.code, 400)
        finally:
            server.shutdown()
            server.server_close()
            thread.join()
