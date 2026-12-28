import tempfile
import unittest
from pathlib import Path
from schedule_platform.settings import validate_selection, import_network, buildings, project_xml
from schedule_platform.governance import GovernanceStore, demo_actor
from schedule_platform.store import SnapshotStore
from test_governance import CATALOG, snapshot

XML = """<Project><Calendars><Calendar><UID>4</UID></Calendar></Calendars><Tasks>
<Task><UID>1</UID><Name>基礎</Name><WBS>1.1</WBS><Start>2026-03-02</Start><Finish>2026-03-03</Finish></Task>
<Task><UID>2</UID><Name>點交</Name><WBS>1.2</WBS><PredecessorLink><PredecessorUID>1</PredecessorUID>
<Type>1</Type><LinkLag>0</LinkLag></PredecessorLink></Task></Tasks></Project>"""


class Registry(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.store = SnapshotStore(Path(tmp.name), CATALOG, loader=snapshot)
        self.gov = GovernanceStore(self.store)
        self.payload = dict(project_id="B1", name="建築", department="建築", mode="platform",
                            depth=2, selected=["2"], final="2", baseline_xml=XML, working_xml=XML)

    def test_progress(self):
        from schedule_platform.progress import save, editor
        import_network(self.store,self.payload)
        v=dict(project_id="B1",cutoff="2026-03-15",revision=0,changes={
            "1":dict(actual_start="2026-03-02",actual_finish="",remaining=8,expected="")})
        save(self.store,v)
        self.assertEqual(editor(self.store,"B1")["rows"][0]["values"]["remaining"],8)
        with self.assertRaises(ValueError):
            save(self.store,v)
        with self.assertRaises(ValueError):
            save(self.store,v|dict(revision=1,changes={"1":{"WBS":"2"}}))

    def test_import_once(self):
        self.assertEqual(import_network(self.store,self.payload)["count"],2)
        with self.assertRaises(ValueError):
            import_network(self.store,self.payload)
        self.assertEqual(buildings(self.store)[0]["milestones"][0]["label"], "點交")
        self.assertEqual(project_xml(XML)["tasks"]["2"]["links"][0]["Type"], "1")
        with self.store.connect() as db:
            self.assertEqual(db.execute("SELECT baseline_xml FROM building_networks").fetchone()[0],XML)

    def test_invalid(self):
        for patch in [dict(depth=0),dict(final="3"),dict(contract_start="2026-02-30"),dict(baseline_xml="mpp")]:
            with self.assertRaises(ValueError):
                import_network(self.store,self.payload|patch)
        self.assertFalse(buildings(self.store))

    def test_pinned_result_dates_and_notes(self):
        from schedule_platform.inquiry import workbook,save_note
        from schedule_platform.service import ScheduleService
        from openpyxl import load_workbook
        from io import BytesIO
        self.store.seed()
        s=ScheduleService(self.store)
        snap=s.project("P1","2026-11",contract="v2")
        a=snap["activities"][0]
        ref=snap["selected_ref"]
        save_note(s,ref|dict(activity=a["id"],note="=15"))
        self.store.publish("P1","2026-11")
        self.assertEqual(s.project("P1","2026-11",contract="v2")["notes"][a["id"]],"=15")
        data=dict(ref=ref,ids=[a["id"]],notes=["=15"],loaded_version=1)
        plain = load_workbook(BytesIO(workbook(s, dict(groups=[data], includeMemo=False))))
        self.assertFalse(any("備忘" in str(cell.value) or "備註" in str(cell.value) for cell in plain.active[1]))
        self.assertNotIn("=15", [cell.value for cell in plain.active[2]])
        personal = load_workbook(BytesIO(workbook(s, dict(groups=[data], includeMemo=True, fields=["finish","start"]))))
        titles = [cell.value for cell in personal.active[1]]
        self.assertLess(titles.index("Current Finish"),titles.index("Current Start"))
        self.assertEqual(personal.active[2][titles.index("個人備忘")].value, "=15")
        wb=load_workbook(BytesIO(workbook(s,dict(groups=[data]))))
        sheet=wb.active
        row={c.value:v for c,v in zip(sheet[1],sheet[2])}
        self.assertEqual(row["目前備註（非快照）"].data_type,"s")
        self.assertEqual(row["發布版"].value,1)
        self.assertEqual(wb.worksheets[1]["J3"].value,2)
        if a.get("start"):
            self.assertTrue(row["Current Start"].is_date)
        empty=load_workbook(BytesIO(workbook(s,dict(groups=[data|dict(ids=[])]))))
        self.assertEqual(empty.active.max_row,1)
        summary = [["工程"] + ["欄位"] * 15, ["=15"] + [None] * 15]
        chart = load_workbook(BytesIO(workbook(s, dict(groups=[data], summary=summary))))
        self.assertEqual(chart.sheetnames, ["工序彙整", "作業明細"])
        self.assertEqual(chart.active["A2"].data_type, "s")
        self.assertEqual(chart["作業明細"]["D2"].value, a["id"])
        with self.assertRaises(ValueError):
            workbook(s, dict(groups=[data], summary=[["錯誤欄數"]]))

    def test_external(self):
        self.store.seed()
        old=self.store.get("P1","2026-11")
        values=dict(department="土木",mode="external",depth=1,selected=["A1"],final="A1")
        self.gov.update_project("P1",dict(selection=values),demo_actor("admin"))
        self.assertEqual(self.gov.projects()[0]["final"],"A1")
        self.assertEqual(self.store.get("P1","2026-11"),old)

class FinalNode(unittest.TestCase):
    def test_other_milestone_does_not_trigger(self):
        from test_portfolio import project,milestone
        from schedule_platform.portfolio import project_row
        a=milestone('a',total_float=-20)
        b=milestone('b',total_float=2)
        r=project_row(project(milestones=[a,b],final_id='b'))
        self.assertEqual(r['final_milestone']['id'],'b')
        self.assertEqual(r['status'],'pending')
        self.assertFalse(r['reasons'])
        self.assertIsNone(project_row(project(milestones=[a],final_id='b'))['final_milestone'])

class TreeChecks(unittest.TestCase):
    def test_scope_and_missing_dates(self):
        from schedule_platform.wbs_overview import groups,bounds,compare
        a = dict(id="X", wbs="A.1", start="2026-10-01",finish="2026-10-03")
        g = groups([a, a|dict(id="Y",wbs="A.2",finish=None),a|dict(id="Z",summary=True)])
        self.assertEqual(set(g["A"]), {"X","Y"})
        self.assertEqual(bounds(g["A"]), ("2026-10-01",None))
        self.assertEqual(compare("2026-10-01",bounds(g["A.1"])[1]),-2)

class AssessmentChecks(unittest.TestCase):
    def test_independent_and_pinned(self):
        from schedule_platform.periods import assessment, compute_dates
        base={"MS.6":"2025-01-01","missing":None}
        result=compute_dates({"MS.6":"2026-02-05"},base)
        self.assertEqual(result,{"MS.6":400,"missing":None})
        record=dict(kind="analysis",effective="2026-10",label="B",date="2026-10-03",source="test",
                    baseline="0",reference=base,days=result)
        def value(month,baseline):
            return assessment([record],month,baseline,"MS.6",-450,base["MS.6"])["net"]
        self.assertEqual(value("2026-11","0"),-50)
        self.assertIsNone(value("2026-09","0"))
        self.assertIsNone(value("2026-11","1"))

class Calculation(unittest.TestCase):
    def test_recalculate(self):
        from schedule_platform.reschedule import forward
        xml=(Path(__file__).parent/"fixtures/building_calendar.xml").read_text("utf8")
        empty=dict(actual_start="",actual_finish="",expected="",remaining="")
        changes={k:empty.copy() for k in "1234"}
        changes["1"]["remaining"]=16
        changes["3"].update(actual_start="2026-01-12",actual_finish="2026-01-12")
        draft=dict(cutoff="2026-03-12",changes=changes)
        results={r["uid"]:r for r in forward(xml,draft)}
        self.assertEqual(results["1"]["finish"],"2026-03-16")
        self.assertEqual(results["2"]["start"],"2026-03-17")
        self.assertEqual(results["3"]["finish"],"2026-01-12")
        for kind,expected in [(0,"2026-03-16"),(2,"2026-03-13"),(3,"2026-03-13")]:
            rows=forward(xml.replace("<Type>1",f"<Type>{kind}"),draft)
            self.assertEqual(next(x for x in rows if x["uid"]=="2")["finish"],expected)
        for lag,expected in [(4800,"2026-03-18"),(-4800,"2026-03-16")]:
            rows=forward(xml.replace("<LinkLag>0",f"<LinkLag>{lag}"),draft)
            self.assertEqual(next(x for x in rows if x["uid"]=="2")["start"],expected)
        for bad in ["2","999"]:
            with self.assertRaises(ValueError):
                forward(xml.replace("<PredecessorUID>1","<PredecessorUID>"+bad),draft)
        changes["1"]["expected"]="2026-03-17"
        with self.assertRaises(ValueError):
            forward(xml,draft)
