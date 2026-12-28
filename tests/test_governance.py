from copy import deepcopy
from pathlib import Path
from tempfile import TemporaryDirectory
import json
import hashlib
import sqlite3
import unittest
import zlib

from schedule_platform.governance import GovernanceStore, demo_actor, permissions, require_permission
from schedule_platform.analytics import quality
from schedule_platform.data import SourceDataError
from schedule_platform.store import SnapshotStore


CATALOG = {"projects": [{"id": "P1", "name": "工程一", "baseline_file": "base.xlsx", "snapshots": [{"month": "2026-11", "file": "nov.xlsx"}], "milestones": []}]}


def snapshot(root, catalog, project_id, month):
    return {"id": project_id, "name": "工程一", "month": month, "source_file": "nov.xlsx", "source_date": "2026-11-30", "baseline_file": "base.xlsx",
            "activities": [{"id": "A1", "baseline_start": "2026-01-01", "baseline_finish": "2026-01-31", "has_baseline": True,
                            "start": "2026-02-01", "finish": "2026-02-28", "total_float": 0, "percent": 0}]}


class DemoPermissionTests(unittest.TestCase):
    def test_default_role_and_server_side_permissions_are_explicit(self):
        self.assertEqual(demo_actor()["role"], "scheduler")
        self.assertEqual(permissions(demo_actor("viewer")), {"publish": False, "workfaces": False, "manage": False, "edit_extensions": False, "backup": False})
        self.assertTrue(permissions(demo_actor("scheduler"))["publish"])
        self.assertFalse(permissions(demo_actor("scheduler"))["manage"])
        self.assertTrue(all(permissions(demo_actor("admin")).values()))
        for operation in ("publish", "manage", "edit_extensions", "backup"):
            with self.assertRaises(PermissionError):
                require_permission(demo_actor("viewer"), operation)
        with self.assertRaises(ValueError):
            demo_actor("superuser")


class GovernanceTests(unittest.TestCase):
    def setUp(self):
        self.folder = TemporaryDirectory()
        self.root = Path(self.folder.name)
        self.store = SnapshotStore(self.root, deepcopy(CATALOG), loader=snapshot)
        self.store.publish("P1", "2026-11")
        self.governance = GovernanceStore(self.store)
        self.admin = demo_actor("admin")

    def tearDown(self):
        self.folder.cleanup()

    def test_registry_update_does_not_rewrite_history_or_catalog(self):
        old = self.store.get("P1", "2026-11")
        result = self.governance.update_project("P1", {"name": "新名稱", "responsible": "測試負責人", "current_project": "NewCurrent", "active": False, "note": "來源調整"}, self.admin)
        self.assertFalse(result["active"])
        self.assertEqual(result["current_project"], "NewCurrent")
        self.assertEqual(self.store.get("P1", "2026-11"), old)
        self.assertEqual(self.store.catalog["projects"][0]["name"], "工程一")
        reopened = GovernanceStore(SnapshotStore(self.root, deepcopy(CATALOG), loader=snapshot))
        self.assertEqual(reopened.projects()[0]["name"], "新名稱")
        log = reopened.audit_logs()[0]
        self.assertEqual(log["role"], "admin")
        self.assertEqual(log["operator"], self.admin["name"])
        self.assertEqual(log["detail"]["note"], "來源調整")

    def test_invalid_inputs_and_roles_do_not_change_registry(self):
        before = self.governance.projects()
        for values in ({"name": " "}, {"current_project": ""}, {"active": "false"}, {"responsible": 7}):
            with self.subTest(values=values), self.assertRaises(ValueError):
                self.governance.update_project("P1", values, self.admin)
        for role in ("viewer", "scheduler"):
            with self.subTest(role=role), self.assertRaises(PermissionError):
                self.governance.update_project("P1", {"name": "不應保存"}, demo_actor(role))
        with self.assertRaises(ValueError):
            self.governance.update_project("UNKNOWN", {"name": "未知"}, self.admin)
        self.assertEqual(self.governance.projects(), before)
        self.assertEqual(self.governance.audit_logs(), [])

    def test_registry_and_audit_are_one_transaction(self):
        with self.store.connect() as db:
            db.execute("CREATE TRIGGER fail_audit BEFORE INSERT ON audit_logs BEGIN SELECT RAISE(ABORT,'test failure'); END")
        with self.assertRaises(sqlite3.IntegrityError):
            self.governance.update_project("P1", {"name": "不應保存"}, self.admin)
        self.assertEqual(self.governance.projects()[0]["name"], "工程一")

    def test_backup_and_isolated_restore_include_all_business_tables(self):
        with self.store.connect() as db:
            db.execute("CREATE TABLE extension_cases(id TEXT PRIMARY KEY, title TEXT)")
            db.execute("INSERT INTO extension_cases VALUES('case1','未核定申請')")
        self.governance.update_project("P1", {"responsible": "工程負責人"}, self.admin)
        backup = self.governance.create_backup(self.admin)
        self.assertEqual(backup["integrity"], "ok")
        self.assertEqual(backup["table_counts"]["extension_cases"], 1)
        self.assertEqual(len(backup["sha256"]), 64)
        self.assertEqual(self.governance.backups()[0]["id"], backup["id"])
        self.store.publish("P1", "2026-11", operator="後續發布者", note="備份後新增")
        with self.store.connect() as db:
            db.execute("INSERT INTO extension_cases VALUES('case2','後續案件')")
        effective = self.store.get("P1", "2026-11")
        result = self.governance.restore_backup(backup["id"], self.admin)
        self.assertEqual(result["publication_count"], 1)
        self.assertEqual(result["validated_publications"], 1)
        self.assertEqual(result["table_counts"]["extension_cases"], 1)
        self.assertEqual(self.store.get("P1", "2026-11"), effective)
        restored = Path(result["restored_path"])
        self.assertEqual(restored.parent, (self.root / "data/restored").resolve())
        self.assertNotEqual(restored, self.store.database)
        db = sqlite3.connect(restored)
        try:
            self.assertEqual(db.execute("SELECT responsible FROM managed_projects").fetchone()[0], "工程負責人")
            self.assertEqual(db.execute("SELECT title FROM extension_cases").fetchone()[0], "未核定申請")
        finally:
            db.close()
        self.assertEqual(self.governance.audit_logs()[0]["detail"]["mode"], "isolated")

    def test_corrupt_backup_is_rejected_without_changing_current_data(self):
        backup = self.governance.create_backup(self.admin)
        path = self.root / "data/backups" / backup["name"]
        path.write_bytes(path.read_bytes() + b"corrupted")
        before = self.store.get("P1", "2026-11")
        with self.assertRaisesRegex(ValueError, "SHA256"):
            self.governance.restore_backup(backup["id"], self.admin)
        self.assertEqual(self.store.get("P1", "2026-11"), before)
        self.assertFalse((self.root / "data/restored").exists())
        self.assertEqual(self.governance.audit_logs()[0]["detail"]["result"], "failed")

    def test_backup_permissions_and_ids_prevent_arbitrary_paths(self):
        for role in ("viewer", "scheduler"):
            with self.subTest(role=role), self.assertRaises(PermissionError):
                self.governance.create_backup(demo_actor(role))
        with self.assertRaises(ValueError):
            self.governance.restore_backup("../demo.sqlite3", self.admin)
        with self.assertRaises(ValueError):
            self.governance.restore_backup("a" * 32, self.admin)
        self.assertEqual(self.governance.backups(), [])

    def test_backup_rejects_unreadable_or_mismatched_snapshot_payload(self):
        original = snapshot(self.root, CATALOG, "P1", "2026-11")
        changed_id, changed_month, changed_count, bad_activities = (deepcopy(original) for _ in range(4))
        changed_id["id"] = "OTHER"
        changed_month["month"] = "2026-10"
        changed_count["activities"] = []
        bad_activities["activities"] = [{"name": "missing id"}]
        payloads = [b"not compressed JSON", *(zlib.compress(json.dumps(value).encode()) for value in (changed_id, changed_month, changed_count, bad_activities))]
        for content in payloads:
            with self.subTest(content=content[:10]):
                with self.store.connect() as db:
                    db.execute("UPDATE publications SET payload=?", (content,))
                with self.assertRaisesRegex(ValueError, "快照"):
                    self.governance.create_backup(self.admin)
                self.assertEqual(self.governance.backups(), [])
                self.assertEqual(list((self.root / "data/backups").glob("*.sqlite3")), [])

    def test_restore_rejects_invalid_snapshot_even_when_file_hash_matches(self):
        backup = self.governance.create_backup(self.admin)
        path = self.root / "data/backups" / backup["name"]
        db = sqlite3.connect(path)
        try:
            db.execute("UPDATE publications SET payload=?", (b"invalid compressed JSON",))
            db.commit()
        finally:
            db.close()
        with self.store.connect() as db:
            db.execute("UPDATE platform_backups SET size=?,sha256=? WHERE id=?", (path.stat().st_size, hashlib.sha256(path.read_bytes()).hexdigest(), backup["id"]))
        before = self.store.get("P1", "2026-11")
        with self.assertRaisesRegex(ValueError, "快照"):
            self.governance.restore_backup(backup["id"], self.admin)
        self.assertEqual(self.store.get("P1", "2026-11"), before)
        self.assertFalse((self.root / "data/restored").exists())
        self.assertEqual(self.governance.audit_logs()[0]["detail"]["result"], "failed")

    def test_publish_validates_actual_loaded_snapshot_after_preview(self):
        calls = 0

        def changing_source(*args):
            nonlocal calls
            calls += 1
            value = snapshot(*args)
            if calls > 1:
                value["activities"][0]["finish"] = "2020-01-01"
            return value

        self.store.loader = changing_source
        preview = changing_source(self.root, self.store.catalog, "P1", "2026-11")
        self.assertEqual(quality(preview)["summary"]["errors"], 0)
        with self.assertRaises(SourceDataError):
            self.store.publish("P1", "2026-11")
        self.assertEqual(calls, 2)
        self.assertEqual(self.store.get("P1", "2026-11")["version"], 1)
        self.assertEqual(len(self.store.logs()), 1)


class PublicationMetadataTests(unittest.TestCase):
    def test_metadata_remains_per_version_and_unknown_data_date_is_null(self):
        with TemporaryDirectory() as folder:
            store = SnapshotStore(Path(folder), deepcopy(CATALOG), loader=snapshot)
            store.publish("P1", "2026-11", operator="首次發布", note="原始月份", current_project="OriginalCurrent")
            store.publish("P1", "2026-11", operator="修正版發布", note="來源修正", current_project="NewCurrent", role="admin")
            old, current = store.get("P1", "2026-11", 1), store.get("P1", "2026-11")
            self.assertEqual(old["published_by"], "首次發布")
            self.assertEqual(old["current_project"], "OriginalCurrent")
            self.assertEqual(current["publish_note"], "來源修正")
            self.assertEqual(current["current_project"], "NewCurrent")
            self.assertEqual(current["published_role"], "admin")
            self.assertIsNone(current["data_date"])
            self.assertEqual(current["baseline_file"], "base.xlsx")
            self.assertEqual(store.logs()[0]["published_by"], "修正版發布")
            self.assertIsNone(store.publications()[0]["data_date"])
            for values in ({"operator": " "}, {"data_date": "2026-10-31"}, {"data_date": "not-a-date"}, {"note": 1}, {"current_project": ""}):
                with self.subTest(values=values), self.assertRaises(ValueError):
                    store.publish("P1", "2026-11", **values)
            self.assertEqual(store.get("P1", "2026-11")["version"], 2)

    def test_legacy_database_migration_preserves_raw_payload(self):
        with TemporaryDirectory() as folder:
            root = Path(folder)
            path = root / "legacy.sqlite3"
            content = zlib.compress(json.dumps(snapshot(root, CATALOG, "P1", "2026-11")).encode())
            db = sqlite3.connect(path)
            try:
                db.executescript("CREATE TABLE publications(id INTEGER PRIMARY KEY,project_id TEXT,month TEXT,version INTEGER,is_effective INTEGER,published_at TEXT,activity_count INTEGER,source_file TEXT,payload BLOB,UNIQUE(project_id,month,version)); CREATE TABLE publication_logs(id INTEGER PRIMARY KEY,action TEXT,project_id TEXT,month TEXT,version INTEGER,created_at TEXT);")
                db.execute("INSERT INTO publications VALUES(1,'P1','2026-11',1,1,'old',1,'nov.xlsx',?)", (content,))
                db.execute("INSERT INTO publication_logs VALUES(1,'Publish','P1','2026-11',1,'old')")
                db.commit()
            finally:
                db.close()
            store = SnapshotStore(root, deepcopy(CATALOG), database=path, loader=snapshot)
            with store.connect() as upgraded:
                self.assertEqual(upgraded.execute("SELECT payload FROM publications").fetchone()[0], content)
            old = store.get("P1", "2026-11")
            self.assertIsNone(old["published_by"])
            self.assertIsNone(old["published_role"])
            self.assertIsNone(old["data_date"])
            self.assertEqual(store.logs()[0]["created_at"], "old")
            store.publish("P1", "2026-11", operator="遷移後發布")
            self.assertEqual(store.get("P1", "2026-11")["version"], 2)
            self.assertEqual(store.get("P1", "2026-11", 1)["source_file"], "nov.xlsx")


if __name__ == "__main__":
    unittest.main()
