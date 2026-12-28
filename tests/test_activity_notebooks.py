import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace

from schedule_platform import notebooks as nb
from schedule_platform.governance import demo_actor
from schedule_platform.store import SnapshotStore
from test_governance import CATALOG, snapshot


class NotebookTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.store = SnapshotStore(Path(tmp.name), CATALOG, loader=snapshot)
        self.store.seed()
        self.service = SimpleNamespace(store=self.store)
        self.snap = self.store.get("P1", "2026-11")
        self.key = dict(project_id="P1", month="2026-11", version=self.snap["version"],
                        activity=self.snap["activities"][0]["id"], topic="進度檢討")

    def test_p6_mapping_table_and_unreadable_text(self):
        raw = ("%T\tTASK\n%F\tproj_id\ttask_id\ttask_code\n%R\t3\t7\tMS.1\n"
               "%T\tMEMOTYPE\n%F\tmemo_type_id\tmemo_type\n%R\t1\t進度\n"
               "%T\tTASKMEMO\n%F\tproj_id\ttask_id\tmemo_type_id\ttask_memo\n"
               '%R\t3\t7\t1\t<TABLE><TR><TD colspan=""2"" onclick=""x"">施工</TD></TR></TABLE>\n'
               "%R\t4\t7\t1\t另一標\n").encode("cp950")
        rows = nb.extract(raw+b"%R\t3\t7\t1\t\x90\n")["MS.1"]
        self.assertEqual(len(rows),2)
        self.assertEqual(rows[0]["topic"],"進度")
        self.assertEqual(rows[0]["html"],'<table><tr><td colspan="2">施工</td></tr></table>')
        self.assertTrue(rows[1]["damaged"])

    def test_viewer_and_scheduler_shared_revisions(self):
        ref = self.key
        admin, viewer = demo_actor("scheduler"), demo_actor("viewer")
        nb.save(self.service,ref|dict(action="create"),viewer)
        with self.assertRaises(ValueError):
            nb.save(self.service,ref|dict(action="create"),admin)
        save = ref | dict(action="save",rev=0,body='<script>bad</script><p onclick="bad">OK</p><img src="a">')
        self.assertEqual(nb.save(self.service,save,admin)["body"],"<p>OK</p>")
        with self.assertRaisesRegex(ValueError,"其他人"):
            nb.save(self.service,save,viewer)
        update = nb.save(self.service,save|dict(rev=1,body="二"),viewer)
        self.assertEqual(update["rev"],2)
        self.assertEqual(nb.bundle(self.store,self.snap,ref["activity"])["team"],[update])
        self.assertEqual(nb.bundle(self.store,self.snap|dict(month="2026-10"))["team"],[update])
        self.assertEqual(nb.bundle(self.store,self.snap|dict(id="P2"))["topics"],[])
        self.assertEqual(nb.bundle(self.store,self.snap|dict(activities=[dict(id="B")]),"B")["team"],[])
        with self.assertRaises(ValueError):
            nb.save(self.service,save|dict(activity="unknown"),admin)
        self.assertEqual(self.snap,self.store.get("P1","2026-11"))

    def test_unverified_legacy_sources_fail_closed(self):
        self.assertEqual(nb.original(self.store,self.snap|dict(source_file="unknown.xer"))[0],{})
        data = {"A":[{"html":"source","topic":"t"}]}
        self.assertEqual(nb.original(self.store,self.snap|dict(p6_notebooks=data))[0],data)
