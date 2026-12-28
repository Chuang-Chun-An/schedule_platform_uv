"""Independent network adoption, frozen publications and cross-project reporting."""
import base64
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch

from schedule_platform import eot_workspace, monthly, site
from schedule_platform.governance import demo_actor
from schedule_platform.service import ScheduleService
from schedule_platform.store import SnapshotStore
from schedule_platform.views import snapshot_csv

ACTOR = demo_actor("scheduler")
XML = (Path(__file__).parent / "fixtures/building_calendar.xml").read_text("utf8")


def xer(finish, month="2026-09", project="C1.0", extra=False):
    """Small CP950 XER input with two distinct milestones and an optional new task."""
    lines = []

    def table(name, fields, rows):
        lines.extend(["%T\t" + name, "%F\t" + fields.replace(" ", "\t")])
        lines.extend("%R\t" + "\t".join(row) for row in rows)

    table("PROJECT", "proj_id proj_short_name last_recalc_date", [["5", project, month+"-25"]])
    table("PROJWBS", "wbs_id parent_wbs_id proj_node_flag wbs_short_name wbs_name",
          [["1", "", "Y", "ROOT", project], ["2", "1", "N", "A", "土建"], ["3", "2", "N", "B", "結構"]])
    table("CALENDAR", "clndr_id day_hr_cnt", [["1", "8"]])
    rows = [
        ["1", "M1", "進場", "2029-01-01"], ["2", "M2", "點交", finish],
    ]
    if extra:
        rows.append(["3", "NEW", "另增", "2029-08-01"])
    table("TASK", "task_id task_code task_name early_end_date proj_id wbs_id clndr_id task_type "
          "status_code target_drtn_hr_cnt remain_drtn_hr_cnt total_float_hr_cnt act_start_date "
          "act_end_date restart_date reend_date early_start_date",
          [r + ["5", "3", "1", "TT_FinMile", "TK_NotStart", "0", "0", "0", "", "", "", "", ""] for r in rows])
    table("TASKPRED", "pred_task_id task_id pred_type lag_hr_cnt", [["1", "2", "PR_FS", "0"]])
    return base64.b64encode(("\r\n".join(lines)+"\r\n").encode("cp950")).decode()


class NetworkTests(TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.app = ScheduleService(SnapshotStore(Path(tmp.name), dict(projects=[])))
        self.civil = dict(project_id="C1", action="create", name="土木一", file="核定.xer",
                          content=xer("2030-01-01"), mode="external", selected=["M1","M2"],
                          final="M2", depth=1, department="土木")
        self.configure(self.civil)

    def configure(self, data):
        check = site.setup(self.app, data, ACTOR)
        return site.setup(self.app, dict(data, confirmation=check["confirmation"]), ACTOR)

    def upload(self, month, finish="2030-06-01", extra=True):
        return dict(project_id="C1", month=month, file="2U.xer",
                    content=xer(finish, month, "C1.2U", extra))

    def publish(self, data):
        check = monthly.submit(self.app, data, ACTOR)
        return monthly.submit(self.app, dict(data, confirmation=check["confirmation"]), ACTOR)

    def state(self):
        with self.app.store.connect() as db:
            return site.state(db, self.app.store, "C1")

    def record_approval(self):
        service = self.app.extensions
        case = None

        def save(action, **data):
            token = eot_workspace.read(service, "C1")["token"]
            return eot_workspace.write(service, dict(action=action, project_id="C1", case=case,
                                                     data=data, token=token), ACTOR)["id"]

        event = save("event", name="遷移", vals=[0, 105])
        case = save("case", name="第一期", cut="2026-10-01")
        save("choose", events=[event])
        save("analysis", vals=[0, 102], at="2026-10-02")
        save("send", label="第一次", ref="申一", at="2026-10-03")
        save("reply", result="已核定", reply="2026-10-04", replyRef="核一")
        save("approve", vals=[0, 100], ref="核一", at="2026-10-04")
        self.assertEqual(self.state()["baseline"], self.civil["content"])
        save("net", dates=["2029-01-01", "2030-04-15"], label="R1", ref="核圖", at="2026-10-05",
             file={"name":"附件.xer", "data":xer("2030-04-15")})
        self.assertEqual(self.state()["baseline"], self.civil["content"])
        return eot_workspace.read(service, "C1")["cases"][0]

    def check_month(self, month, date, variance):
        from schedule_platform.time_path import period
        row = self.app.overview(month, contract="v2")["portfolio"]["rows"][0]
        overview = self.app.project_overview("C1", month, 1)
        page = self.app.project("C1", month, 1, "v2")
        final, new = page["activities"][1:]
        for entry in (row["final_milestone"], overview["milestones"][1], final):
            self.assertEqual(entry["display"]["reference_date"], date)
            self.assertEqual(entry["display"]["schedule_variance_days"], variance)
        self.assertEqual(period(final, True), [date, date])
        self.assertIsNone(period(new, True))
        self.assertFalse(new["has_baseline"])
        self.assertIsNone(new["baseline_finish"])
        self.assertIsNone(new["display"]["schedule_variance_days"])
        csv = snapshot_csv(page, "v2").decode("utf-8-sig")
        self.assertIn(page["baseline_id"], csv)
        self.assertIn(date, csv)
        self.assertIn(f",{variance},", csv)
        self.assertNotIn("獨立0版", csv)
        self.assertEqual(overview["baseline_id"], page["baseline_id"])
        self.assertEqual(row["baseline_id"], page["baseline_id"])
        return page

    def test_approval_adoption_and_offline(self):
        from schedule_platform.offline import ExportService, _datasets
        with patch("schedule_platform.project_trial.activities", side_effect=AssertionError("P6 不重排")):
            self.publish(self.upload("2026-09"))
            case = self.record_approval()
            self.assertEqual(case["approval"]["vals"], [0, 100])
            self.publish(self.upload("2026-10"))
            candidate = dict(self.civil, action="baseline", content=xer("2030-04-15", project="C1.1"))
            self.configure(candidate)
            self.publish(self.upload("2026-11"))
            self.assertEqual(eot_workspace.read(self.app.extensions, "C1")["cases"][0], case)
            before = self.check_month("2026-10", "2030-01-01", -151)
            after = self.check_month("2026-11", "2030-04-15", -47)
            self.assertNotEqual(before["baseline_id"], after["baseline_id"])
            self.assertEqual(before["baseline_file"], after["baseline_file"])
            preview = dict(candidate, content=xer("2030-05-04", project="C1.2"))
            site.setup(self.app, preview, ACTOR)
            self.publish(self.upload("2026-12"))
            self.assertEqual(self.state()["baseline"], candidate["content"])
            self.check_month("2026-12", "2030-04-15", -47)
        records = dict(_datasets(ExportService(self.app.store), False, False, [], release={"test": True}))
        for page in (before, after):
            key = "C1-" + page["month"] + "-1"
            self.assertEqual(records["project-"+key]["activities"], page["activities"])
            self.assertEqual(records["project-overview-"+key]["baseline_id"], page["baseline_id"])

    def test_rejections_preserve_previous(self):
        self.publish(self.upload("2026-10"))
        old = self.state()
        before = self.app.store.get("C1", "2026-10")
        valid = dict(self.civil, action="baseline", content=xer("2030-04-15"))
        token = site.setup(self.app, valid, ACTOR)["confirmation"]
        for source in ["YmFk", xer("2030-04-15", project="C2.1"), xer(""), xer("2030-05-01")]:
            with self.assertRaises(ValueError):
                site.setup(self.app, dict(valid, content=source, confirmation=token), ACTOR)
        with self.assertRaises(ValueError):
            site.setup(self.app, dict(valid, content=xer("")), ACTOR)
        with self.assertRaises(PermissionError):
            site.setup(self.app, dict(valid, confirmation=token), demo_actor("viewer"))
        self.assertEqual(old, self.state())
        self.assertEqual(before, self.app.store.get("C1", "2026-10"))

    def test_depth_isolation_and_historical_republish(self):
        self.configure(dict(project_id="B1", name="建築一", action="create", mode="platform",
                            department="建築", file="工作.xml", content=XML, depth=2,
                            selected=["1", "2"], final="2"))
        for month in ["2026-10", "2026-11", "2026-12"]:
            self.publish(self.upload(month, extra=month!="2026-10"))
            data = dict(project_id="B1", month=month, file="月報.xlsx")
            content = base64.b64encode(monthly.template(self.app, data, ACTOR)).decode()
            if month=="2026-10":
                self.assertEqual([p["id"] for p in self.app.overview(contract="v2")["projects"]], ["C1"])
            self.publish(dict(data, content=content))
        a1 = self.app.overview(contract="v2")
        for row in a1["portfolio"]["rows"]:
            self.assertEqual(row["final_milestone"]["id"], row["final_id"])
        self.assertEqual(len(a1["portfolio"]["rows"]), 2)
        civil = self.app.project_overview("C1", "2026-12", None)
        building = self.app.project_overview("B1", "2026-12", None)
        self.assertEqual((civil["depth"], building["depth"]), (1, 2))
        self.assertEqual(civil["next_milestone"]["id"], "M1")
        self.assertEqual([m["id"] for m in civil["milestones"]], ["M1", "M2"])
        self.assertEqual([x["depth"] for x in civil["wbs"]], [1, 2])
        change = civil["wbs"][0]["history"][1]
        self.assertTrue(change["flags"])
        self.assertIsNone(change["display"]["monthly_change_days"])
        self.assertIsNone(change["display"]["schedule_variance_days"])
        old = self.state()
        later = [self.app.store.get("C1", m) for m in ("2026-11","2026-12")]
        self.publish(self.upload("2026-10", "2030-05-01", extra=False))
        self.assertEqual(self.state(), old)
        self.assertEqual(later, [self.app.store.get("C1", m) for m in ("2026-11","2026-12")])
        self.assertEqual(self.app.store.get("C1", "2026-10")["version"], 2)
        self.assertEqual(self.app.store.get("C1", "2026-10", 1)["activities"][1]["finish"], "2030-06-01")
        november = self.app.project_overview("C1", "2026-11", None)
        self.assertEqual(november["milestones"][1]["display"]["monthly_change_days"], -31)

    def test_xml_mismatch_and_invalid_dates_block_adoption(self):
        xml = XML.replace("<Project>", "<Project><GUID>abc</GUID>")
        data = dict(project_id="B1", name="建築一", action="create", mode="platform",
                    department="建築", file="原.xml", content=xml, depth=2, selected=["2"], final="2")
        self.configure(data)
        for invalid in [xml.replace("abc", "def"), xml.replace("2026-06-10", "2026-02-31")]:
            with self.assertRaises(ValueError):
                self.configure(dict(data, action="baseline", content=invalid))
        with self.app.store.connect() as db:
            self.assertEqual(site.state(db, self.app.store, "B1")["baseline"], xml)

    def test_previous_month_and_same_month_are_distinct(self):
        first = self.upload("2026-10", extra=False)
        preview = monthly.submit(self.app, first, ACTOR)
        self.assertIsNone(preview["prior_ref"])
        self.assertIsNone(preview["wbs_changes"][0]["change_days"])
        self.publish(first)
        self.publish(self.upload("2026-11", "2030-05-31", extra=False))
        update = self.upload("2026-11", "2030-06-02", extra=False)
        preview = monthly.submit(self.app, update, ACTOR)
        self.assertEqual(preview["prior_ref"], {"month":"2026-10", "version":1})
        self.assertEqual(preview["milestones"][1]["monthly_change_days"], -2)
        self.assertEqual(preview["milestones"][1]["prior_change_days"], -1)
        self.assertEqual([r["change_days"] for r in preview["wbs_changes"]], [-1,-1])
        changed = monthly.submit(self.app, self.upload("2026-11"), ACTOR)
        for wbs in changed["wbs_changes"]:
            self.assertEqual(wbs["reason"], "範圍異動")
            self.assertIsNone(wbs["change_days"])
        self.publish(self.upload("2026-10", "2030-05-28", extra=False))
        with self.assertRaisesRegex(ValueError, "已變更"):
            monthly.submit(self.app, dict(update, confirmation=preview["confirmation"]), ACTOR)
        self.assertEqual(self.app.store.get("C1","2026-11")["version"], 1)
        gap = monthly.submit(self.app, self.upload("2027-01"), ACTOR)
        self.assertIsNone(gap["prior_ref"])
        self.assertIsNone(gap["milestones"][1]["prior_change_days"])
