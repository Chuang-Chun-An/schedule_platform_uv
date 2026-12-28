from copy import deepcopy
from pathlib import Path
from tempfile import TemporaryDirectory
import csv
import io
import json
import threading
import unittest
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from schedule_platform.server import create_server
from schedule_platform.service import ScheduleService
from schedule_platform.store import SnapshotStore
from test_schedule_service import CATALOG, snapshot


def fixture(*args):
    result = snapshot(*args)
    result["baseline_file"] = "base.xlsx"
    return result


class FullPlatformHttpTests(unittest.TestCase):
    def setUp(self):
        self.folder = TemporaryDirectory()
        self.root = Path(self.folder.name)
        (self.root / "config").mkdir()
        (self.root / "config/extensions.json").write_text(json.dumps({"cases": [{"id": "EOT1", "project_id": "P1", "title": "測試申請", "document": "fixture.docx", "status": "documented", "claimed_milestones": [{"milestone_id": "MS.1", "claimed_days": 81, "approved_days": None}]}], "events": [{"id": "EV1", "case_id": "EOT1", "title": "測試事件", "start_date": "2026-11-01", "end_date": "2026-11-10", "claimed_days": 7, "approved_days": None}]}), encoding="utf-8")
        self.store = SnapshotStore(self.root, deepcopy(CATALOG), loader=fixture)
        self.store.seed()
        self.service = ScheduleService(self.store)
        self.server = create_server(self.service, self.root, 0)
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.url = f"http://127.0.0.1:{self.server.server_port}"

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join()
        self.folder.cleanup()

    def request(self, path, role="scheduler", body=None, raw=False):
        request = Request(self.url + path, data=json.dumps(body).encode() if body is not None else None, headers={"X-Demo-Role": role, "Content-Type": "application/json"})
        with urlopen(request) as response:
            return response.read() if raw else json.load(response)

    def test_construction_reports_scope_and_independent_copies(self):
        url = "/api/construction-reports"
        read = lambda role: self.request(url + "?project_id=P1", role)
        report = dict(title="施工組", day="2026-11-02", rows=[
            dict(level=0, name="站體"), dict(level=1, name="連續壁", pct=25, note="甲", end="2027-01-02")])
        create = dict(project_id="P1", action="create", report=report)
        for role in ("viewer", "site_b"):
            self.assertFalse(read(role)["editable"])
            with self.assertRaises(HTTPError) as error:
                self.request(url, role, create)
            self.assertEqual(error.exception.code, 403)
        self.assertTrue(read("scheduler")["editable"])
        ref = self.request(url, body=create)
        with self.assertRaises(HTTPError):
            self.request(url, body=create)
        report["day"] = "2026-11-18"
        new = self.request(url, body=create)
        report["rows"][1].update(pct=55, note="乙")
        update = create | new | {"action": "update"}
        current = self.request(url, "admin", update)
        with self.assertRaises(HTTPError):
            self.request(url, body=update)
        saved = read("viewer")["reports"]
        self.assertEqual([r["rows"][1]["pct"] for r in saved], [55, 25])
        self.assertEqual(saved[1]["id"], ref["id"])
        self.assertEqual(saved[0]["rows"][1]["bs"], "")
        self.assertNotIn("days", saved[0]["rows"][1])
        delete = dict(action="delete", project_id="P1", **current)
        for invalid in (delete | new, delete | {"project_id": "UNKNOWN"}):
            with self.assertRaises(HTTPError):
                self.request(url, body=invalid)
        self.request(url, body=delete)
        with self.assertRaises(HTTPError):
            self.request(url, body=update | current)
        self.assertEqual(read("admin")["reports"], saved[1:])

    def test_construction_reports_validate_user_edits(self):
        from schedule_platform.construction_reports import validate
        value = dict(title="工作", day="2026-01-01", rows=[dict(level=0)])
        for row in (dict(level=1), dict(level=0, pct=101), dict(level=0, pct=True),
                    dict(level=0, start="2026-11-12", end="2026-11-02"), dict(level=0, note=[])):
            with self.assertRaises(ValueError):
                validate(value | dict(rows=[row]))
        with self.assertRaises(ValueError):
            validate(value | dict(day="2026-02-30"))
        self.assertEqual(validate(value)["rows"][0]["pct"], "")

    def test_permissions_are_enforced_on_all_write_routes(self):
        before = self.store.publications()
        self.assertFalse(self.request("/api/context", "viewer")["permissions"]["publish"])
        for path in ("/api/publish", "/api/projects/update", "/api/extensions", "/api/extension-events", "/api/scenarios", "/api/submissions", "/api/submissions/status", "/api/backup", "/api/restore"):
            with self.subTest(path=path), self.assertRaises(HTTPError) as error:
                self.request(path, "viewer", {})
            self.assertEqual(error.exception.code, 403)
        with self.assertRaises(HTTPError) as error:
            self.request("/api/management", "scheduler")
        self.assertEqual(error.exception.code, 403)
        self.assertEqual(self.store.publications(), before)

    def test_v2_http_export_reports_and_unknown_contract_preserve_legacy(self):
        before = self.store.database.read_bytes()
        query = "project_id=P1&month=2026-11"
        legacy = self.request("/api/project?" + query)
        v2 = self.request("/api/project?" + query + "&contract=v2", "viewer")
        self.assertEqual(legacy["activities"][0]["month_change_days"], 13)
        self.assertEqual(v2["activities"][0]["display"]["monthly_change_days"], -13)
        for path in ("/api/project?", "/api/analysis?", "/api/overview?", "/api/reports?", "/api/export?", "/api/report?id=overview&"):
            with self.subTest(path=path), self.assertRaises(HTTPError) as error:
                self.request(path + query + "&contract=unknown")
            self.assertEqual(error.exception.code, 400)
        links = self.request("/api/reports?" + query + "&contract=v2")["reports"]
        self.assertTrue(all("contract=v2" in link["url"] for link in links))
        exported = list(csv.DictReader(io.StringIO(self.request("/api/export?" + query + "&contract=v2", raw=True).decode("utf-8-sig"))))
        self.assertEqual(exported[0]["schedule_variance_days"], "-454")
        self.assertEqual(exported[0]["monthly_change_days"], "-13")
        self.assertEqual(exported[0]["total_float"], "-454")
        self.assertEqual(json.loads(exported[0]["selected_ref"])["version"], 1)
        for kind, key, value in (("overview", "基準差_日曆天", "-454"), ("comparison", "完成日差_日曆天", "-13")):
            report = self.request(f"/api/report?id={kind}&format=csv&{query}&contract=v2", raw=True).decode("utf-8-sig")
            rows = list(csv.DictReader(io.StringIO(report)))
            self.assertEqual(rows[0][key], value)
            self.assertEqual(rows[0]["顯示契約"], "v2-negative-delay")
            self.assertEqual(json.loads(rows[0]["比較版本引用"])["month"], "2026-10")
        empty = self.request("/api/report?id=comparison&format=csv&project_id=P1&month=2026-10&contract=v2", raw=True).decode("utf-8-sig")
        row = list(csv.DictReader(io.StringIO(empty)))[0]
        self.assertEqual(row["紀錄狀態"], "無符合資料")
        self.assertEqual(row["顯示契約"], "v2-negative-delay")
        self.assertEqual(row["完成日差_日曆天"], "")
        html = self.request("/api/report?id=overview&format=html&" + query + "&contract=v2", raw=True).decode("utf-8")
        self.assertIn("本次 P1／2026-11 v1", html)
        self.assertIn("比較 P1／2026-10 v1", html)
        self.assertNotIn("<th>所選版本引用</th>", html)
        self.assertIn("<td>-454</td>", html)
        self.assertEqual(self.store.database.read_bytes(), before)

    def test_snapshot_context_is_read_only_for_all_roles_and_rejects_invalid_refs(self):
        before = self.store.database.read_bytes()
        for role in ('viewer', 'scheduler', 'admin'):
            context = self.request('/api/snapshot-context?project_id=P1&month=2026-11&version=1', role)
            self.assertEqual(context['selected_ref'], {'project_id': 'P1', 'month': '2026-11', 'version': 1})
            self.assertNotIn('activities', context)
            self.assertIsNone(context['data_date'])
            self.assertIn('permissions', self.request('/api/context', role))
        for query in ('project_id=UNKNOWN', 'project_id=P1&month=2026-12',
                      'project_id=P1&version=99', 'project_id=P1&version=bad', 'project_id=P1&version=0'):
            with self.subTest(query=query), self.assertRaises(HTTPError) as error:
                self.request('/api/snapshot-context?' + query)
            self.assertEqual(error.exception.code, 400)
        self.assertEqual(self.store.database.read_bytes(), before)

    def test_portfolio_http_keeps_legacy_rows_refs_and_read_only_permissions(self):
        before = self.store.database.read_bytes()
        self.assertNotIn('portfolio', self.request('/api/overview?month=2026-11'))
        for role in ('viewer', 'scheduler', 'admin'):
            d = self.request('/api/overview?month=2026-11&contract=v2', role)
            row = d['portfolio']['rows'][0]
            self.assertEqual(row['status'], 'attention')
            self.assertEqual(row['next_milestone']['display']['schedule_variance_days'], -454)
            self.assertEqual(d['portfolio']['summary']['worsening_projects'], 1)
            self.assertEqual(row['selected_ref'], {'project_id': 'P1', 'month': '2026-11', 'version': 1})
            history = d['projects'][0]['milestones'][0]['history']
            self.assertEqual(len(history), 2)
            self.assertIsNone(history[0]['display']['monthly_change_days'])
            self.assertEqual(history[1]['display']['monthly_change_days'], -13)
            self.assertNotIn('activities', d['projects'][0])
            self.assertIsNone(row['data_date'])
        self.assertEqual(self.store.database.read_bytes(), before)

    def test_extension_report_keeps_document_and_latest_event_approval_separate(self):
        url = "/api/report?id=extensions&project_id=P1&month=2026-11&contract=v2&format="
        def rows():
            data = self.request(url + "csv", raw=True).decode("utf-8-sig")
            return list(csv.DictReader(io.StringIO(data)))

        self.assertTrue(all(row["人工核定_天"] == "" for row in rows()))
        event = self.request("/api/extensions?project_id=P1")["events"][0]
        for days in (0, 5):
            event = self.request("/api/extension-events", body={
                "id": "EV1", "revision": event["revision"], "workflow": "已核定",
                "approval": {"days": days, "date": "2026-11-11", "source_ref": "=函文<一>"}})
            milestone, current = rows()
            self.assertEqual(milestone["人工核定_天"], "")
            self.assertEqual(current["核定_天"], "")
            self.assertEqual(current["文件申請_天"], "7")
            self.assertEqual(current["事件處理狀態"], "已核定")
            self.assertEqual(current["人工核定_天"], str(days))
            self.assertEqual(current["人工核定日期"], "2026-11-11")
            self.assertEqual(current["人工核定來源"], "'=函文<一>")
            html = self.request(url + "html", raw=True).decode()
            self.assertIn(f"<td>已核定</td><td>{days}</td><td>2026-11-11</td><td>=函文&lt;一&gt;</td>", html)
            self.assertNotIn("未提供核定資料", html)

    def test_publication_preview_cannot_be_reused_or_applied_to_changed_data(self):
        path = "/api/publish-preview?project_id=P1&month=2026-11"
        preview = self.request(path)
        self.assertEqual((preview["effective_version"], preview["next_version"]), (1, 2))
        self.assertEqual((preview["current_project"], preview["milestone_count"]), ("P1", 1))
        body = dict(project_id="P1", month="2026-11", confirmation=preview["confirmation"])
        before = self.store.logs()
        for invalid in (dict(confirmation=None), dict(month="2026-10")):
            with self.assertRaises(HTTPError) as error:
                self.request("/api/publish", body=body | invalid)
            self.assertEqual(error.exception.code, 400)
        self.store.loader = lambda *args: fixture(*args) | dict(source_file="changed.xlsx")
        with self.assertRaises(HTTPError):
            self.request("/api/publish", body=body)
        self.store.loader = fixture
        self.assertEqual(self.store.logs(), before)
        self.assertEqual(self.request("/api/publish", body=body)["version"], 2)
        with self.assertRaises(HTTPError) as error:
            self.request("/api/publish", body=body)
        self.assertEqual(error.exception.code, 400)
        self.assertEqual(len(self.store.logs()), len(before) + 1)
        self.assertEqual(self.request(path)["effective_version"], 2)

    def test_first_publication_preview_has_no_effective_version(self):
        with TemporaryDirectory() as folder:
            root = Path(folder)
            (root / "config").mkdir()
            (root / "config/extensions.json").write_text('{"cases":[],"events":[]}', encoding="utf8")
            store = SnapshotStore(root, deepcopy(CATALOG), loader=fixture)
            preview = ScheduleService(store).publish_preview("P1", "2026-11")
            self.assertIsNone(preview["effective_version"])
            self.assertEqual(preview["next_version"], 1)
            self.assertEqual(store.logs(), [])
            self.assertEqual(store.publish("P1", "2026-11", confirmation=preview["confirmation"])["version"], 1)

    def test_preview_publish_versions_and_history_keep_source_metadata(self):
        before = self.store.publications()
        preview = self.request("/api/publish-preview?project_id=P1&month=2026-11")
        self.assertEqual(preview["activity_count"], 1)
        self.assertIsNone(preview["data_date"])
        self.assertEqual(self.store.publications(), before)
        self.request("/api/projects/update", "admin", {"project_id": "P1", "name": "顯示工程", "current_project": "CURRENT-NEW", "responsible": "時程組"})
        result = self.request("/api/publish", "admin", {"project_id": "P1", "month": "2026-11", "note": "HTTP驗證"})
        self.assertEqual(result["version"], 2)
        self.assertEqual(result["current_project"], "CURRENT-NEW")
        self.assertIsNone(result["data_date"])
        self.assertEqual(result["published_role"], "admin")
        old = self.request("/api/project?id=P1&month=2026-11&version=1")
        self.assertEqual(old["current_project"], "P1")
        self.assertFalse(old["is_effective"])
        self.assertEqual(old["registry"]["name"], "顯示工程")
        versions = self.request("/api/versions?project_id=P1&month=2026-11")["versions"]
        self.assertEqual(sum(v["is_effective"] for v in versions), 1)
        self.assertTrue(all(v["baseline_file"] == "base.xlsx" for v in versions))
        history = self.request("/api/activity-history?project_id=P1&activity_id=MS.1")["history"]
        self.assertEqual([(v["month"], v["version"]) for v in history], [("2026-10", 1), ("2026-11", 1), ("2026-11", 2)])
        analysis = self.request("/api/analysis?project_id=P1&month=2026-11&version=1&previous_month=2026-10&previous_version=1")
        self.assertEqual(analysis["comparison"]["activities"][0]["finish_change_days"], 13)
        self.assertEqual(analysis["milestones"][0]["variance_days"], 454)
        audit = self.request("/api/management", "admin")["audit"]
        self.assertIn("Republish", [a["action"] for a in audit])
        self.assertEqual(next(a for a in audit if a["action"] == "Republish")["role"], "admin")

    def test_extension_scenario_reports_and_backup_work_end_to_end(self):
        baseline = self.store.get("P1", "2026-11")
        data = self.request("/api/extensions?project_id=P1")
        self.assertEqual(len(data["cases"]), 1)
        changed_case = self.request("/api/extensions", body={"id": "EOT1", "revision": data["cases"][0]["revision"], "notes": "HTTP案件修改"})
        self.assertEqual(changed_case["notes"], "HTTP案件修改")
        self.assertEqual(changed_case["title"], "測試申請")
        changed_event = self.request("/api/extension-events", body={"id": "EV1", "revision": data["events"][0]["revision"], "notes": "HTTP事件修改"})
        self.assertEqual(changed_event["start_date"], "2026-11-01")
        with self.assertRaises(HTTPError) as stale:
            self.request("/api/extension-events", body={"id": "EV1", "revision": data["events"][0]["revision"], "notes": "舊版不可覆蓋"})
        self.assertEqual(stale.exception.code, 400)
        scenario = self.request("/api/scenarios", body={"case_id": "EOT1", "name": "手動假設17天", "month": "2026-11", "milestone_id": "MS.1", "event_ids": ["EV1"], "assumed_days": 17, "anchor": "baseline"})
        self.assertEqual(scenario["union_days"], 10)
        self.assertEqual(scenario["projection_date"], "2030-03-28")
        self.assertIsNone(scenario["approved_days"])
        self.assertEqual(self.store.get("P1", "2026-11"), baseline)
        links = self.request("/api/reports?project_id=P1&month=2026-11")["reports"]
        self.assertEqual(len(links), 8)
        for link in links:
            result = self.request(link["url"], raw=True)
            self.assertTrue(result)
            if link["format"] == "html":
                self.assertIn(b"window.print()", result)
        csv_data = self.request("/api/report?id=extensions&project_id=P1&month=2026-11&format=csv", raw=True).decode("utf-8-sig")
        rows = list(csv.DictReader(io.StringIO(csv_data)))
        self.assertTrue(all(row["核定_天"] == "" for row in rows))
        self.assertTrue(all("fixed.xlsx" in row["來源與限制"] and "base.xlsx" in row["來源與限制"] for row in rows))
        backup = self.request("/api/backup", "admin", {})
        restored = self.request("/api/restore", "admin", {"backup_id": backup["id"]})
        self.assertEqual(restored["integrity"], "ok")
        self.assertEqual(restored["table_counts"]["extension_scenarios"], 1)
        self.assertEqual(self.store.get("P1", "2026-11"), baseline)
        self.assertNotEqual(Path(restored["restored_path"]), self.store.database)

    def test_inactive_projects_are_hidden_but_history_stays_readable(self):
        self.request("/api/projects/update", "admin", {"project_id": "P1", "active": False})
        self.assertEqual(self.request("/api/overview?month=2026-11")["projects"], [])
        self.assertEqual(self.request("/api/project?id=P1&month=2026-10", "viewer")["version"], 1)
        exported = self.request("/api/report?id=overview&project_id=P1&month=2026-11&format=csv", raw=True).decode("utf-8-sig")
        records = list(csv.DictReader(io.StringIO(exported)))
        self.assertEqual(records[0]["月間差_日曆天"], "13")
        with self.assertRaises(HTTPError) as error:
            self.request("/api/publish", body={"project_id": "P1", "month": "2026-11"})
        self.assertEqual(error.exception.code, 400)


if __name__ == "__main__":
    unittest.main()
