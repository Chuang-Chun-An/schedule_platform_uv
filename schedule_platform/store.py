"""Transactional, append-only monthly snapshots for the local demonstration."""
from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
from contextlib import contextmanager
from pathlib import Path
import hashlib
import json
import sqlite3
import zlib

from .data import SourceDataError, build_snapshot, project_config, source_config
from .analytics import quality
from . import baseline_store


def preview_key(snapshot: dict, current_project: str, version: int) -> str:
    """Bind the preview to the exact normalized source, mapping and next version."""
    data = json.dumps([snapshot, current_project, version], sort_keys=True, allow_nan=False)
    return hashlib.sha256(data.encode()).hexdigest()


def next_version(db: sqlite3.Connection, project_id: str, month: str) -> int:
    return db.execute("SELECT COALESCE(MAX(version),0)+1 FROM publications WHERE project_id=? AND month=?",
                      (project_id, month)).fetchone()[0]


class SnapshotStore:
    def __init__(self, root: Path, catalog: dict, database: Path | None = None, loader=build_snapshot):
        self.root, self.catalog, self.loader = root, dict(catalog, projects=list(catalog["projects"])), loader
        self._baseline_files = {}
        self.database = database or root / "data/demo.sqlite3"
        self.database.parent.mkdir(parents=True, exist_ok=True)
        with self.connect() as db:
            db.executescript("""
                CREATE TABLE IF NOT EXISTS publications (
                    id INTEGER PRIMARY KEY, project_id TEXT NOT NULL, month TEXT NOT NULL,
                    version INTEGER NOT NULL, is_effective INTEGER NOT NULL,
                    published_at TEXT NOT NULL, activity_count INTEGER NOT NULL,
                    source_file TEXT NOT NULL, payload BLOB NOT NULL,
                    UNIQUE(project_id, month, version)
                );
                CREATE UNIQUE INDEX IF NOT EXISTS one_effective_month
                    ON publications(project_id, month) WHERE is_effective=1;
                CREATE TABLE IF NOT EXISTS project_focus (
                    project_id TEXT NOT NULL, path TEXT NOT NULL, PRIMARY KEY(project_id,path)
                );
                CREATE TABLE IF NOT EXISTS publication_logs (
                    id INTEGER PRIMARY KEY, action TEXT NOT NULL, project_id TEXT NOT NULL,
                    month TEXT NOT NULL, version INTEGER NOT NULL, created_at TEXT NOT NULL
                );
            """)
            db.executescript(baseline_store.SCHEMA)
            from .notebooks import SCHEMA as notebook_schema
            db.executescript(notebook_schema)
            from .construction_reports import SCHEMA as reports_schema
            db.executescript(reports_schema)
            # Keep original compressed payloads intact when opening a PoC database.
            for table in ("publications", "publication_logs"):
                columns = {row["name"] for row in db.execute(f"PRAGMA table_info({table})")}
                for name in ("published_by", "publish_note", "current_project", "data_date", "published_role"):
                    if name not in columns:
                        db.execute(f"ALTER TABLE {table} ADD COLUMN {name} TEXT")

    @contextmanager
    def connect(self):
        db = sqlite3.connect(self.database, timeout=30)
        db.row_factory = sqlite3.Row
        try:
            with db:
                yield db
        finally:
            db.close()

    def seed(self):
        for project in self.catalog["projects"]:
            for source in project["snapshots"]:
                if source.get("uploaded"):
                    continue
                with self.connect() as db:
                    exists = db.execute("SELECT 1 FROM publications WHERE project_id=? AND month=? AND is_effective=1", (project["id"], source["month"])).fetchone()
                if not exists:
                    print(f"載入 {project['id']} / {source['month']} …", flush=True)
                    self.publish(project["id"], source["month"])

    def publish(self, project_id: str, month: str, *, operator: str = "本機時程人員", note: str = "", current_project: str | None = None, data_date: str | None = None, role: str | None = None, confirmation: str | None = None) -> dict:
        project = project_config(self.catalog, project_id)
        source_config(project, month)
        for value, label, maximum in ((operator, "發布者", 120), (note, "發布備註", 2000)):
            if not isinstance(value, str) or len(value) > maximum:
                raise ValueError(f"{label}格式或長度不正確")
        if not operator.strip():
            raise ValueError("發布者不可空白")
        current_project = project_id if current_project is None else current_project
        if not isinstance(current_project, str) or not current_project.strip() or len(current_project) > 200:
            raise ValueError("Current 來源代碼不可空白且最多 200 字")
        if data_date is not None:
            if not isinstance(data_date, str):
                raise ValueError("Data Date 必須為 YYYY-MM-DD 或 null")
            try:
                parsed_date = date.fromisoformat(data_date)
            except ValueError as exc:
                raise ValueError("Data Date 必須為 YYYY-MM-DD 或 null") from exc
            if parsed_date.isoformat() != data_date or data_date[:7] != month:
                raise ValueError("Data Date 必須屬於發布月份")
        if role is not None and role not in {"viewer", "scheduler", "admin"}:
            raise ValueError("發布角色不正確")
        metadata = {"published_by": operator.strip(), "publish_note": note.strip(), "current_project": current_project.strip(), "data_date": data_date, "published_role": role}
        # Read/validate everything before changing the current effective version.
        snapshot = self.loader(self.root, self.catalog, project_id, month)
        if snapshot.get("source_kind") in ("xer", "p6") or snapshot.get("xer_project"):
            metadata["data_date"] = snapshot["data_date"]
        if quality(snapshot)["summary"]["errors"]:
            raise SourceDataError("來源品質檢查有錯誤，無法發布")
        with self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            version = next_version(db, project_id, month)
            if confirmation is not None:
                if db.execute("SELECT 1 FROM site_revisions WHERE project_id=?", (project_id,)).fetchone():
                    raise ValueError("此工程請使用月度上傳預覽")
                mapping = db.execute("SELECT current_project,active FROM managed_projects WHERE project_id=?",
                                     (project_id,)).fetchone()
                if (not mapping or not mapping["active"] or mapping["current_project"] != current_project
                        or confirmation != preview_key(snapshot, current_project, version)):
                    raise ValueError("正式版本或來源已變動，請重新檢查後再發布")
            return self.commit_snapshot(db, snapshot, metadata, version)[0]

    @staticmethod
    def commit_snapshot(db, snapshot: dict, metadata: dict, version: int):
        """Caller owns the transaction, authorization and version check."""
        project_id, month = snapshot["id"], snapshot["month"]
        saved = snapshot.copy()
        base = saved.pop("baseline_data", None)
        payload = zlib.compress(json.dumps(saved, ensure_ascii=False, allow_nan=False).encode("utf-8"))
        timestamp = datetime.now(timezone(timedelta(hours=8))).isoformat(timespec="seconds")
        count = len(snapshot["activities"])
        db.execute("UPDATE publications SET is_effective=0 WHERE project_id=? AND month=? AND is_effective=1", (project_id, month))
        values = tuple(metadata[k] for k in ("published_by","publish_note","current_project","data_date","published_role"))
        inserted = db.execute("INSERT INTO publications(project_id,month,version,is_effective,published_at,activity_count,source_file,payload,published_by,publish_note,current_project,data_date,published_role) VALUES(?,?,?,1,?,?,?,?,?,?,?,?,?)", (project_id, month, version, timestamp, count, snapshot["source_file"], payload, *values))
        if base is not None:
            baseline_store.save(db, inserted.lastrowid, project_id, snapshot["baseline_id"], base)
        db.execute("INSERT INTO publication_logs(action,project_id,month,version,created_at,published_by,publish_note,current_project,data_date,published_role) VALUES(?,?,?,?,?,?,?,?,?,?)", ("Publish" if version == 1 else "Republish", project_id, month, version, timestamp, *values))
        return {"ok": True, "version": version, "activity_count": count, "published_at": timestamp, **metadata}, inserted.lastrowid

    def get(self, project_id: str, month: str, version: int | None = None) -> dict:
        project_config(self.catalog, project_id)
        predicate = "is_effective=1" if version is None else "version=?"
        params = (project_id, month) if version is None else (project_id, month, version)
        with self.connect() as db:
            row = db.execute(f"SELECT p.*,b.digest FROM publications p LEFT JOIN publication_baselines b ON p.id=b.publication WHERE project_id=? AND month=? AND {predicate}", params).fetchone()
        if row is None:
            raise ValueError(f"找不到已發布資料：{project_id} / {month}")
        result = json.loads(zlib.decompress(row["payload"]))
        if row["digest"]:
            result["baseline_id"] = row["digest"]
        result.update(version=row["version"], published_at=row["published_at"], is_effective=bool(row["is_effective"]))
        result.update({key: row[key] for key in ("published_by", "publish_note", "current_project", "data_date", "published_role")})
        return result

    def baseline(self, project_id: str, key: str) -> dict:
        with self.connect() as db:
            return baseline_store.read(db, project_id, key)

    def version_state(self, project_id: str, month: str) -> tuple[int, int | None]:
        with self.connect() as db:
            db.execute("BEGIN")
            version = next_version(db, project_id, month)
            active = db.execute("SELECT version FROM publications WHERE project_id=? AND month=? AND is_effective=1",
                                (project_id, month)).fetchone()
        return version, active[0] if active else None

    def publications(self) -> list[dict]:
        with self.connect() as db:
            rows = [dict(row) for row in db.execute("SELECT id,project_id,month,version,is_effective,published_at,activity_count,source_file,published_by,publish_note,current_project,data_date,published_role,(SELECT digest FROM publication_baselines WHERE publication=id) AS baseline_id FROM publications ORDER BY published_at DESC,id DESC")]
            # Payloads are immutable. Month menus only need their baseline file names.
            for row in rows:
                key = (row["id"], row["published_at"], row["project_id"], row["version"])
                if key not in self._baseline_files:
                    payload = db.execute("SELECT payload FROM publications WHERE id=?", (row["id"],)).fetchone()[0]
                    self._baseline_files[key] = json.loads(zlib.decompress(payload)).get("baseline_file")
                row["baseline_file"] = self._baseline_files[key]
        return rows

    def logs(self) -> list[dict]:
        with self.connect() as db:
            return [dict(row) for row in db.execute("SELECT * FROM publication_logs ORDER BY id DESC")]
