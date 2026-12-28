"""Local demonstration roles, managed projects, audit and isolated recovery.

Demo roles are deliberately switchable; they are not corporate authentication.
All platform tables share the snapshot database, including extension workspaces.
"""
from __future__ import annotations

from copy import deepcopy
from contextlib import closing
from datetime import datetime, timedelta, timezone
from pathlib import Path
import hashlib
import json
import re
import sqlite3
import uuid
import zlib

from .data import project_config
from .store import SnapshotStore
from . import settings


ROLES = [
    {"id": "viewer", "label": "展示查詢者"},
    {"id": "scheduler", "label": "展示時程管理"},
    {"id": "site_b", "label": "展示工程所乙"},
    {"id": "admin", "label": "展示平台管理"},
]


def demo_actor(role: str | None = None) -> dict:
    role = "scheduler" if role is None else role
    for item in ROLES:
        if role == item["id"]:
            return {"role": role, "name": item["label"]}
    raise ValueError("未知展示身份，請選擇 viewer、scheduler 或 admin")


def _actor(actor: dict | None) -> dict:
    if actor is None:
        return demo_actor()
    if not isinstance(actor, dict):
        raise ValueError("操作身份格式不正確")
    result = demo_actor(actor.get("role"))
    name = actor.get("name", result["name"])
    if not isinstance(name, str) or not name.strip() or len(name) > 120:
        raise ValueError("操作人名稱不可空白且最多 120 字")
    return {"role": result["role"], "name": name.strip()}


def permissions(actor: dict | None = None) -> dict:
    role = _actor(actor)["role"]
    return {"publish": role in ("scheduler", "site_b", "admin"), "manage": role == "admin",
            "workfaces": role in ("scheduler", "admin"),
            "edit_extensions": role in ("scheduler", "admin"), "backup": role == "admin"}


def require_permission(actor: dict | None, permission: str) -> None:
    if not permissions(actor).get(permission, False):
        raise PermissionError("目前展示身份沒有此操作權限")


def _now() -> str:
    return datetime.now(timezone(timedelta(hours=8))).isoformat(timespec="seconds")


def _text(value, label: str, maximum: int, *, required: bool = False) -> str:
    if not isinstance(value, str) or len(value) > maximum or (required and not value.strip()):
        raise ValueError(f"{label}格式或長度不正確")
    return value.strip()


def _sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for part in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(part)
    return digest.hexdigest()


def _inspect_database(path: Path) -> dict:
    db = sqlite3.connect(path.as_uri() + "?mode=ro", uri=True)
    try:
        integrity = db.execute("PRAGMA integrity_check").fetchone()[0]
        if integrity != "ok":
            raise ValueError("備份資料庫完整性檢查未通過")
        tables = [row[0] for row in db.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")]
        if not {"publications", "publication_logs", "managed_projects", "audit_logs"}.issubset(tables):
            raise ValueError("備份缺少必要的平台資料表")
        counts = {name: db.execute('SELECT COUNT(*) FROM "' + name.replace('"', '""') + '"').fetchone()[0] for name in tables}
        for identity, project_id, month, count, source_file, payload in db.execute("SELECT id,project_id,month,activity_count,source_file,payload FROM publications"):
            try:
                snapshot = json.loads(zlib.decompress(payload))
            except (ValueError, TypeError, zlib.error) as exc:
                raise ValueError(f"備份的快照 {identity} 無法解壓或讀取 JSON") from exc
            if (not isinstance(snapshot, dict) or snapshot.get("id") != project_id or snapshot.get("month") != month
                    or snapshot.get("source_file") != source_file or not isinstance(snapshot.get("activities"), list)
                    or len(snapshot["activities"]) != count):
                raise ValueError(f"備份的快照 {identity} 結構或工程／月份／筆數不符")
            activities = snapshot["activities"]
            if any(not isinstance(activity, dict) or not isinstance(activity.get("id"), str) or not activity["id"].strip() for activity in activities):
                raise ValueError(f"備份的快照 {identity} 活動結構不正確")
            if len({activity["id"] for activity in activities}) != len(activities):
                raise ValueError(f"備份的快照 {identity} 活動 ID 重複")
        from .baseline_store import validate_backup
        validate_backup(db, tables)
        from .workfaces import TABLES, validate_workfaces
        if TABLES.intersection(tables) and not TABLES.issubset(tables):
            raise ValueError("備份缺少工作面資料表")
        broken = db.execute("PRAGMA foreign_key_check").fetchone()
        if broken:
            raise ValueError(f"備份引用損壞：{broken[0]} → {broken[2]}")
        if TABLES.issubset(tables):
            db.row_factory = sqlite3.Row
            validate_workfaces(db)
        from .submissions import validate_submissions
        try:
            has_eot = validate_submissions(db,tables)
            if has_eot:
                from .eot_workspace import validate_workspace
                validate_workspace(db, tables)
            if "eot_register" in tables:
                from .periods import validate_register
                validate_register(db)
        except (KeyError, TypeError, json.JSONDecodeError) as exc:
            raise ValueError("備份送審資料格式損壞") from exc
        return {"submission_schema":has_eot, "workface_schema": TABLES.issubset(tables), "integrity": integrity, "publication_count": counts["publications"], "validated_publications": counts["publications"], "table_counts": counts}
    except sqlite3.DatabaseError as exc:
        raise ValueError("備份不是可讀取的平台 SQLite 資料庫") from exc
    finally:
        db.close()


class GovernanceStore:
    def __init__(self, store: SnapshotStore):
        self.store = store
        self.backup_dir = (store.root / "data/backups").resolve()
        self.restore_dir = (store.root / "data/restored").resolve()
        with self.store.connect() as db:
            from .site import SCHEMA, refresh
            db.executescript(settings.SCHEMA + SCHEMA)
            from .inquiry import SCHEMA as notes_schema
            db.execute(notes_schema)
            from .periods import SCHEMA as period_schema
            db.execute(period_schema)
            db.executescript("""
                CREATE TABLE IF NOT EXISTS managed_projects (
                    project_id TEXT PRIMARY KEY, name TEXT NOT NULL, responsible TEXT NOT NULL,
                    current_project TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1,
                    updated_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS audit_logs (
                    id INTEGER PRIMARY KEY, action TEXT NOT NULL, project_id TEXT,
                    role TEXT NOT NULL, operator TEXT NOT NULL, created_at TEXT NOT NULL,
                    detail TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS platform_backups (
                    id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL,
                    size INTEGER NOT NULL, sha256 TEXT NOT NULL
                );
            """)
            for project in store.catalog["projects"]:
                db.execute("INSERT OR IGNORE INTO managed_projects VALUES(?,?,?,?,?,?)",
                           (project["id"], project["name"], project.get("responsible", ""),
                            project.get("current_project", project["id"]), int(project.get("active", True)), _now()))

        refresh(store)

    def projects(self) -> list[dict]:
        with self.store.connect() as db:
            rows = {row["project_id"]: dict(row) for row in db.execute("SELECT * FROM managed_projects")}
            selections = {k: json.loads(v) for k,v in db.execute("SELECT project_id,settings FROM schedule_settings")}
        projects = []
        for source in self.store.catalog["projects"]:
            row = rows[source["id"]]
            projects.append(deepcopy(source) | deepcopy(selections.get(source["id"], settings.source_settings(source))) | {key: row[key] for key in ("name", "responsible", "current_project", "updated_at")} | {"active": bool(row["active"])})
        return projects

    @staticmethod
    def _record(db, action: str, project_id: str | None, actor: dict, detail: dict) -> None:
        db.execute("INSERT INTO audit_logs(action,project_id,role,operator,created_at,detail) VALUES(?,?,?,?,?,?)",
                   (action, project_id, actor["role"], actor["name"], _now(), json.dumps(detail, ensure_ascii=False, allow_nan=False)))

    def record(self, action: str, project_id: str | None, actor: dict | None, detail: dict) -> None:
        identity = _actor(actor)
        action = _text(action, "操作名稱", 100, required=True)
        if project_id is not None:
            project_config(self.store.catalog, project_id)
        if not isinstance(detail, dict):
            raise ValueError("操作紀錄內容格式不正確")
        with self.store.connect() as db:
            self._record(db, action, project_id, identity, detail)

    def audit_logs(self) -> list[dict]:
        with self.store.connect() as db:
            rows = [dict(row) for row in db.execute("SELECT * FROM audit_logs ORDER BY id DESC")]
        for row in rows:
            row["detail"] = json.loads(row["detail"])
        return rows

    def update_project(self, project_id: str, values: dict, actor: dict | None) -> dict:
        require_permission(actor, "manage")
        identity = _actor(actor)
        project_config(self.store.catalog, project_id)
        if not isinstance(values, dict):
            raise ValueError("納管設定必須為物件")
        note = _text(values.get("note", ""), "備註", 2000)
        with self.store.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            if db.execute("SELECT 1 FROM site_revisions WHERE project_id=?", (project_id,)).fetchone():
                raise ValueError("請從工程設定的網圖設定更新")
            before = dict(db.execute("SELECT * FROM managed_projects WHERE project_id=?", (project_id,)).fetchone())
            name = _text(values.get("name", before["name"]), "工程名稱", 200, required=True)
            responsible = _text(values.get("responsible", before["responsible"]), "負責人", 120)
            current = _text(values.get("current_project", before["current_project"]), "Current 來源", 200, required=True)
            active = values.get("active", bool(before["active"]))
            if not isinstance(active, bool):
                raise ValueError("啟用狀態必須為 true 或 false")
            after = {"name": name, "responsible": responsible, "current_project": current, "active": active}
            if "selection" in values:
                selection = values["selection"]
                if not isinstance(selection, dict) or selection.get("mode") != "external":
                    raise ValueError("外部來源工程不可直接轉為平台工作網圖")
                source = project_config(self.store.catalog, project_id)
                previous = db.execute("SELECT settings FROM schedule_settings WHERE project_id=?", (project_id,)).fetchone()
                old = json.loads(previous[0]) if previous else settings.source_settings(source)
                latest = db.execute("SELECT payload FROM publications WHERE project_id=? AND is_effective=1 ORDER BY month DESC LIMIT 1", (project_id,)).fetchone()
                if not latest:
                    raise ValueError("工程缺少可用工項")
                choices = {a["id"]: a.get("name") for a in json.loads(zlib.decompress(latest[0]))["activities"]}
                selected = settings.validate_selection(selection, choices, source["milestones"] + old["milestones"])
                before["selection"], after["selection"] = old, selected
                settings.save_settings(db, project_id, selected)
            db.execute("UPDATE managed_projects SET name=?,responsible=?,current_project=?,active=?,updated_at=? WHERE project_id=?",
                       (name, responsible, current, int(active), _now(), project_id))
            self._record(db, "UpdateProject", project_id, identity, {"before": before, "after": after, "note": note})
        return next(project for project in self.projects() if project["id"] == project_id)

    def backups(self) -> list[dict]:
        with self.store.connect() as db:
            return [dict(row) for row in db.execute("SELECT id,name,created_at,size,sha256 FROM platform_backups ORDER BY created_at DESC,rowid DESC")]

    def create_backup(self, actor: dict | None) -> dict:
        require_permission(actor, "backup")
        identity = _actor(actor)
        self.backup_dir.mkdir(parents=True, exist_ok=True)
        backup_id = uuid.uuid4().hex
        name = f"platform-{backup_id}.sqlite3"
        path = self.backup_dir / name
        try:
            with self.store.connect() as source:
                target = sqlite3.connect(path)
                try:
                    source.backup(target)
                finally:
                    target.close()
            check = _inspect_database(path)
            result = {"id": backup_id, "name": name, "created_at": _now(), "size": path.stat().st_size, "sha256": _sha256(path)}
            with self.store.connect() as db:
                db.execute("INSERT INTO platform_backups VALUES(?,?,?,?,?)", tuple(result.values()))
                self._record(db, "CreateBackup", None, identity, result | check | {"result": "ok"})
            return result | {"ok": True, **check}
        except Exception:
            if path.exists():
                path.unlink()
            raise

    def restore_backup(self, backup_id: str, actor: dict | None) -> dict:
        require_permission(actor, "backup")
        identity = _actor(actor)
        if not isinstance(backup_id, str) or not re.fullmatch(r"[a-f0-9]{32}", backup_id):
            raise ValueError("備份識別不正確")
        with self.store.connect() as db:
            row = db.execute("SELECT * FROM platform_backups WHERE id=?", (backup_id,)).fetchone()
        if row is None:
            raise ValueError("找不到指定備份")
        backup = dict(row)
        source_path = (self.backup_dir / backup["name"]).resolve()
        restored_path = None
        try:
            if source_path.parent != self.backup_dir or not source_path.is_file():
                raise ValueError("備份檔案不存在或路徑不正確")
            if source_path.stat().st_size != backup["size"] or _sha256(source_path) != backup["sha256"]:
                raise ValueError("備份檔案大小或 SHA256 不符，已停止復原")
            check = _inspect_database(source_path)
            self.restore_dir.mkdir(parents=True, exist_ok=True)
            restored_path = self.restore_dir / f"restored-{backup_id}-{uuid.uuid4().hex}.sqlite3"
            with closing(sqlite3.connect(source_path.as_uri() + "?mode=ro", uri=True)) as source, closing(sqlite3.connect(restored_path)) as target:
                source.backup(target)
            restored_check = _inspect_database(restored_path)
            if restored_check["table_counts"] != check["table_counts"]:
                raise ValueError("隔離資料庫筆數不符")
            result = {"ok": True, "backup_id": backup_id, "restored_path": str(restored_path), **restored_check}
            self.record("RestoreBackup", None, identity, result | {"result": "ok", "mode": "isolated"})
            return result
        except Exception as exc:
            if restored_path is not None and restored_path.exists():
                restored_path.unlink()
            self.record("RestoreBackup", None, identity, {"backup_id": backup_id, "result": "failed", "error": str(exc), "mode": "isolated"})
            raise
