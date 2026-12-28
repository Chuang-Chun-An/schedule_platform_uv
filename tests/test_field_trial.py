import tempfile
import unittest
from pathlib import Path
from tools.field_trial import (ACTOR, EXPECTED, PID, UPDATES, ScheduleService, SnapshotStore,
                               create, payload, publish, monthly, demo_actor, site, xml)


class TrialTests(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.app=ScheduleService(SnapshotStore(Path(tmp.name),dict(projects=[])))
        create(self.app)

    def test_months_and_lost_ack(self):
        for month in UPDATES:
            check=publish(self.app,payload(self.app,month))
            self.assertEqual([a["current_date"] for a in check["milestones"]],EXPECTED[month])
        oct_rows=self.app.store.get(PID,"2026-10")["activities"]
        early=next(r for r in oct_rows if r["id"]=="7")
        self.assertEqual((early["actual_start"],early["remaining_start"]),("2026-10-30","2026-11-09"))
        v=payload(self.app,month,UPDATES[month]|{14:("12-31",None,6)})
        check=monthly.submit(self.app,v,ACTOR)
        self.assertEqual((check["active_version"],check["version"]),(1,2))
        self.assertEqual(check["milestones"][-1]["monthly_change_days"],-2)
        request=dict(v,confirmation=check["confirmation"])
        self.assertFalse(monthly.receipt(self.app,request,ACTOR)["found"])
        monthly.submit(self.app,request,ACTOR)
        self.assertEqual(monthly.receipt(self.app,request,ACTOR)["version"],2)
        for role in ("viewer","site_b"):
            with self.assertRaises(PermissionError):
                monthly.receipt(self.app,request,demo_actor(role))
        with self.assertRaises(ValueError):
            monthly.submit(self.app,request,ACTOR)
        self.assertEqual(len(self.app.store.publications()),4)

    def test_october_reissue_after_december(self):
        for month in UPDATES:
            publish(self.app, payload(self.app, month))
        store = self.app.store
        def working():
            with store.connect() as db:
                return site.state(db, store, PID)
        old = working()
        later = [store.get(PID, m) for m in ("2026-11", "2026-12")]
        october = payload(self.app, "2026-10", UPDATES["2026-10"] | {5: ("10-30", None, 6)})
        december = payload(self.app, "2026-12")
        with self.assertRaises(ValueError):
            monthly.submit(self.app, dict(december, month="2026-10"), ACTOR)
        check = publish(self.app, october)
        self.assertEqual(check["milestones"][0]["current_date"], "2026-11-09")
        self.assertEqual(store.get(PID, "2026-10")["version"], 2)
        self.assertEqual(store.get(PID, "2026-10", 1)["activities"][5]["finish"], "2026-11-06")
        self.assertEqual(later, [store.get(PID, m) for m in ("2026-11", "2026-12")])
        self.assertEqual(working(), old)
        overview = self.app.project_overview(PID, "2026-11", None)
        point = overview["milestones"][0]
        self.assertEqual(point["history"][0]["source_ref"]["version"], 2)
        self.assertEqual(point["display"]["monthly_change_days"], 3)

    def test_gap(self):
        publish(self.app,payload(self.app,"2026-10"))
        combined=UPDATES["2026-11"]|UPDATES["2026-12"]
        publish(self.app,payload(self.app,"2026-12",combined))
        old=self.app.store.get(PID,"2026-12")
        with self.app.store.connect() as db:
            before=site.state(db,self.app.store,PID)
        v=payload(self.app,"2026-11")
        check=publish(self.app,v)
        self.assertEqual([r["month"] for r in check["gap_basis"]],["2026-10","2026-12"])
        self.assertEqual(self.app.store.get(PID,"2026-12"),old)
        with self.app.store.connect() as db:
            self.assertEqual(before,site.state(db,self.app.store,PID))
        with self.assertRaises(ValueError):
            payload(self.app,"2026-09",{})

    def test_gap_preview_expires_when_following_version_changes(self):
        publish(self.app,payload(self.app,"2026-10"))
        combined=UPDATES["2026-11"]|UPDATES["2026-12"]
        publish(self.app,payload(self.app,"2026-12",combined))
        missing=payload(self.app,"2026-11")
        preview=monthly.submit(self.app,missing,ACTOR)
        publish(self.app,payload(self.app,"2026-12",combined))
        with self.assertRaises(ValueError):
            monthly.submit(self.app,dict(missing,confirmation=preview["confirmation"]),ACTOR)
        self.assertFalse(monthly.receipt(self.app,dict(missing,confirmation=preview["confirmation"]),ACTOR)["found"])
        refreshed=publish(self.app,payload(self.app,"2026-11"))
        self.assertEqual(refreshed["gap_basis"][-1],dict(month="2026-12",version=2))

    def test_gap_after_baseline_change(self):
        publish(self.app,payload(self.app,"2026-10"))
        v=dict(project_id=PID,action="baseline",content=xml().replace("2027-01-05","2027-01-06"),
               file="new.xml",department="建築",depth=2,selected=["6","10","15"],final="15")
        check=site.setup(self.app,v,ACTOR)
        site.setup(self.app,dict(v,confirmation=check["confirmation"]),ACTOR)
        publish(self.app,payload(self.app,"2026-12",UPDATES["2026-11"]|UPDATES["2026-12"]))
        with self.assertRaisesRegex(ValueError,"基準"):
            payload(self.app,"2026-11")
