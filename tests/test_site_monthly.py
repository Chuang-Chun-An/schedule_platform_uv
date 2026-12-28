import base64
import tempfile
import unittest
from pathlib import Path

from schedule_platform.service import ScheduleService
from schedule_platform.store import SnapshotStore
from schedule_platform.governance import demo_actor
from schedule_platform import site

XML = (Path(__file__).parent/"fixtures/building_calendar.xml").read_text("utf8")
ACTOR = demo_actor("scheduler")


class SiteTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.app = ScheduleService(SnapshotStore(self.root,dict(projects=[])))
        self.v = dict(project_id="P1", action="create", name="測試工程", file="原始.xml",
                      content=XML, mode="platform", selected=["2"], final="2", depth=2, department="建築")

    def configure(self, actor=ACTOR, **kwargs):
        v = self.v | kwargs
        check = site.setup(self.app,v,actor)
        return site.setup(self.app,v|dict(confirmation=check["confirmation"]),actor)

    def test_ownership(self):
        for patch in [dict(mode="excel"),dict(depth=0),dict(final="9"),dict(content="<bad>")]:
            with self.assertRaises(ValueError):
                self.configure(**patch)
        self.configure()
        self.configure(demo_actor("site_b"),project_id="P2")
        self.assertEqual([p["id"] for p in site.list_sites(self.app,ACTOR)],["P1"])
        for role in ("viewer","site_b"):
            with self.assertRaises(PermissionError):
                self.configure(demo_actor(role),action="baseline")
        self.assertEqual(self.app.governance.projects(),[])

    def test_retained(self):
        from schedule_platform.project_trial import activities
        source = XML.replace("<UID>4","<Milestone>1</Milestone><PredecessorLink><PredecessorUID>2</PredecessorUID><Type>1</Type></PredecessorLink><UID>4").replace("2026-06-10","2026-01-01")
        empty=dict(actual_start="",actual_finish="",original=2,remaining=2)
        changes={"1":dict(empty,remaining=3),"2":dict(empty,actual_start="2026-03-04"),
                 "3":dict(empty,actual_start="2026-01-12",actual_finish="2026-01-12",remaining=0),
                 "4":dict(empty,remaining=0,original=0)}
        a,b,c,d=activities(source,changes,"2026-03-13")
        self.assertEqual((a["finish"],b["start"],b["remaining_start"],b["finish"],d["finish"]),
                         ("2026-03-18","2026-03-04","2026-03-19","2026-03-20","2026-03-20"))
        for old,new in [("<PredecessorUID>1","<PredecessorUID>2"),("<PredecessorUID>1","<PredecessorUID>99"),
                        ("<CalendarUID>1","<CalendarUID>2"),("<LinkLag>0","<LinkLag>1"),
                        ("<Type>1","<Type>9"),("<UID>2","<ConstraintType>3</ConstraintType><UID>2")]:
            with self.assertRaises(ValueError):
                activities(source.replace(old,new),changes,"2026-03-13")

    def payload(self,month):
        from schedule_platform.monthly import template
        v=dict(project_id="P1",month=month,file="update.xlsx")
        return v|dict(content=base64.b64encode(template(self.app,v,ACTOR)).decode())

    def publish(self,v):
        from schedule_platform.monthly import submit
        check=submit(self.app,v,ACTOR)
        return submit(self.app,v|dict(confirmation=check["confirmation"]),ACTOR)

    def test_months(self):
        from schedule_platform.monthly import submit
        self.configure()
        v=self.payload("2026-03")
        check=submit(self.app,v,ACTOR)
        self.assertFalse(self.app.store.publications())
        self.publish(v)
        with self.assertRaises(ValueError):
            submit(self.app,v|dict(confirmation=check["confirmation"]),ACTOR)
        self.assertEqual(len(self.app.store.publications()),1)
        a=self.app.project("P1","2026-03",contract="v2")
        self.configure(action="baseline", content=XML.replace("2026-03-02","2026-03-03"))
        self.publish(self.payload("2026-04"))
        b=self.app.project("P1","2026-04",contract="v2")
        self.assertNotEqual(a["baseline_id"],b["baseline_id"])
        self.publish(self.payload("2026-03"))
        self.assertEqual(self.app.store.get("P1","2026-03")["baseline_id"],a["baseline_id"])
        self.assertEqual(self.app.store.get("P1","2026-04")["version"],1)
        self.app=ScheduleService(SnapshotStore(self.root,dict(projects=[])))
        self.assertEqual(self.app.overview(contract="v2")["projects"][0]["month"],"2026-04")
        self.assertTrue(self.app.project_overview("P1","2026-04",None)["milestones"])
        from schedule_platform.views import snapshot_csv
        self.assertIn(a["baseline_id"].encode(),snapshot_csv(self.app.project("P1","2026-03",1,"v2"),"v2"))
        self.assertIn(b"2026-03",snapshot_csv(self.app.project("P1","2026-03",1,"v2"),"v2"))
        gov=self.app.governance
        admin=demo_actor("admin")
        backup=gov.create_backup(admin)
        gov.restore_backup(backup["id"],admin)

    def test_order_and_progress_carry_forward(self):
        from openpyxl import load_workbook
        from io import BytesIO
        from schedule_platform.monthly import submit
        self.configure(content=XML.replace("PT8H","PT80H"))
        v=self.payload("2026-03")
        def book():
            return load_workbook(BytesIO(base64.b64decode(v["content"])))
        def update(wb):
            out=BytesIO()
            wb.save(out)
            v["content"]=base64.b64encode(out.getvalue()).decode()
        wb=book()
        wb.active["J4"]=12
        wb.active.move_range("A4:K4",rows=4)
        wb.active.delete_rows(4)
        update(wb)
        self.publish(v)
        v=self.payload("2026-04")
        wb=book()
        self.assertEqual(wb.active["J4"].value,12)
        wb.active["H4"]="2026-04-01"
        wb.active["K4"]=5
        update(wb)
        self.publish(v)
        v=self.payload("2026-05")
        wb=book()
        self.assertEqual([wb.active[c].value for c in ("H4","J4","K4")],["2026-04-01",12,5])
        wb.active.delete_rows(4)
        update(wb)
        with self.assertRaisesRegex(ValueError,"缺漏"):
            submit(self.app,v,ACTOR)

    def test_invalidated_sheet_and_failed_upload(self):
        from schedule_platform.monthly import submit
        self.configure()
        v=self.payload("2026-03")
        with self.assertRaises(PermissionError):
            submit(self.app,v,demo_actor("site_b"))
        for bad in [dict(file="wrong.xml"),dict(content="bad"),dict(month="2026-04")]:
            with self.assertRaises(ValueError):
                submit(self.app,v|bad,ACTOR)
        check=submit(self.app,v,ACTOR)
        self.configure(action="baseline",content=XML.replace("2026-03-02","2026-03-03"))
        with self.assertRaises(ValueError):
            submit(self.app,v|dict(confirmation=check["confirmation"]),ACTOR)
        self.assertFalse(self.app.store.publications())

    def test_web_editor_disabled(self):
        from schedule_platform.server import create_server
        from urllib.request import Request,urlopen
        from urllib.error import HTTPError
        from threading import Thread
        server=create_server(self.app,self.root,0)
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        Thread(target=server.serve_forever,daemon=True).start()
        for route in ("save","compute","import"):
            with self.assertRaises(HTTPError) as err:
                urlopen(Request(f"http://127.0.0.1:{server.server_port}/api/buildings/{route}",data=b"{}",headers={"X-Demo-Role":"admin"}))
            self.assertEqual(err.exception.code,400)
        self.assertFalse(self.app.store.publications())

    def test_rollback(self):
        import sqlite3
        self.configure()
        v=self.payload("2026-03")
        with self.app.store.connect() as db:
            db.execute("CREATE TRIGGER fail BEFORE INSERT ON site_inputs BEGIN SELECT RAISE(ABORT,'failure'); END")
        with self.assertRaises(sqlite3.IntegrityError):
            self.publish(v)
        self.assertFalse(self.app.store.publications())

    def test_sheet(self):
        from schedule_platform.month_sheet import workbook,parse
        from openpyxl import load_workbook
        from io import BytesIO
        self.configure()
        with self.app.store.connect() as db:
            data=site.state(db,self.app.store,"P1")
        key=("2026-03","2026-03-12","key")
        raw=workbook(data,key)
        with self.assertRaises(ValueError):
            parse(raw,data|dict(pid="P2"),key)
        with self.assertRaises(ValueError):
            parse(raw,data,(*key[:2],"stale"))
        def change(cells):
            wb=load_workbook(BytesIO(raw))
            for k,v in cells.items():
                wb.active[k]=v
            out=BytesIO()
            wb.save(out)
            return parse(out.getvalue(),data,key)
        for wrong in [dict(A4="2"),dict(A4="9"),dict(F4="2030-01-01"),dict(H4="2026-03-01"),
                      dict(H4="2026-04-01",K4=1),dict(K4=-1),dict(I4="2026-03-08"),dict(I6="")]:
            with self.assertRaises(ValueError):
                change(wrong)
        self.assertEqual(change(dict(J4=12))["1"]["remaining"],12)
        self.assertEqual(change(dict(H4=key[1],K4=5))["1"]["remaining"],5)
        self.assertEqual(change(dict(H4=key[1],I4=key[1]))["1"]["remaining"],0)
        self.assertEqual(change({})["3"]["actual_finish"],"2026-01-12")

    def test_revisions(self):
        self.configure()
        with self.assertRaisesRegex(ValueError,"對應"):
            self.configure(action="revise",content=XML.replace("測試 3","移除"))
        rev = XML.replace("<UID>4","<UID>5")
        report = site.setup(self.app,self.v|dict(action="revise",content=rev),ACTOR)
        self.assertEqual(report["changes"]["unmatched"],["5"])
        self.configure(action="revise",content=rev)
        with self.app.store.connect() as db:
            state=site.state(db,self.app.store,"P1")
            self.assertEqual(state["baseline"],XML)
            self.assertEqual(state["xml"],rev)
