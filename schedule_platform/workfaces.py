"""Manual workface definitions and immutable observations on saved schedules."""
from __future__ import annotations

import json
from .display import date_delta
from .governance import GovernanceStore, _actor, _now, _text, require_permission

from .data import project_config

TABLES = {"workfaces", "wf_definitions", "wf_anchors", "wf_points"}
SCHEMA = """
CREATE TABLE IF NOT EXISTS workfaces(
 id INTEGER PRIMARY KEY, project_id TEXT NOT NULL REFERENCES managed_projects(project_id),
 start_month TEXT NOT NULL, UNIQUE(id,project_id));
CREATE TABLE IF NOT EXISTS wf_definitions(
 id INTEGER PRIMARY KEY, face INTEGER NOT NULL, project_id TEXT NOT NULL,
 revision INTEGER NOT NULL, effective TEXT NOT NULL, name TEXT NOT NULL,
 members TEXT NOT NULL, completion TEXT, month TEXT NOT NULL, version INTEGER NOT NULL,
 UNIQUE(face,revision), UNIQUE(id,face,project_id),
 FOREIGN KEY(face,project_id) REFERENCES workfaces(id,project_id),
 FOREIGN KEY(project_id,month,version) REFERENCES publications(project_id,month,version));
CREATE TABLE IF NOT EXISTS wf_anchors(
 face INTEGER PRIMARY KEY, project_id TEXT NOT NULL, definition_ref INTEGER NOT NULL,
 month TEXT NOT NULL, version INTEGER NOT NULL, completion TEXT NOT NULL, forecast TEXT,
 milestone TEXT NOT NULL, baseline TEXT, current TEXT, inherited INTEGER, reason TEXT,
 operator TEXT NOT NULL, created_at TEXT NOT NULL,
 FOREIGN KEY(definition_ref,face,project_id) REFERENCES wf_definitions(id,face,project_id),
 FOREIGN KEY(project_id,month,version) REFERENCES publications(project_id,month,version));
CREATE TABLE IF NOT EXISTS wf_points(
 id INTEGER PRIMARY KEY, face INTEGER NOT NULL REFERENCES wf_anchors(face),
 project_id TEXT NOT NULL, definition_ref INTEGER NOT NULL, month TEXT NOT NULL, version INTEGER NOT NULL,
 completion TEXT NOT NULL, forecast TEXT, increment INTEGER, trend INTEGER, reason TEXT,
 previous_ref INTEGER, supersedes INTEGER, operator TEXT NOT NULL, created_at TEXT NOT NULL,
 UNIQUE(id,face), UNIQUE(id,face,month),
 FOREIGN KEY(previous_ref,face) REFERENCES wf_points(id,face),
 FOREIGN KEY(supersedes,face,month) REFERENCES wf_points(id,face,month),
 FOREIGN KEY(definition_ref,face,project_id) REFERENCES wf_definitions(id,face,project_id),
 FOREIGN KEY(project_id,month,version) REFERENCES publications(project_id,month,version));
"""


def effective(definitions: list[dict], month: str) -> dict | None:
    return max((d for d in definitions if d["effective"] <= month),
               key=lambda d: (d["effective"], d["revision"]), default=None)


def missing_start(item: dict) -> str | None:
    start = item["start_month"]
    return start if effective(item["definitions"], start) is None else None


def faces(db, project: str) -> list[dict]:
    result = []
    for row in db.execute("SELECT * FROM workfaces WHERE project_id=?", (project,)):
        defs = [dict(d) | {"members": json.loads(d["members"])} for d in db.execute(
            "SELECT * FROM wf_definitions WHERE face=? ORDER BY revision", (row["id"],))]
        result.append(dict(row) | {"definitions": defs, "revision": len(defs)})
    return result


def check_intervals(items: list[dict]) -> None:
    # Membership can change only on a revision boundary.
    for month in sorted({d["effective"] for f in items for d in f["definitions"]}):
        used = set()
        for f in items:
            d = effective(f["definitions"], month)
            if not d:
                continue
            overlap = used.intersection(d["members"])
            if overlap:
                raise ValueError(f"{month} 工作面成員衝突：" + "、".join(sorted(overlap)))
            used.update(d["members"])


def source(store, values: dict) -> dict:
    if type(values.get("version")) is not int or values["version"] < 1:
        raise ValueError("請指定已保存的來源版次")
    return {a["id"]: a for a in store.get(values["project_id"], values["month"], values["version"])["activities"]}


class WorkfaceService:
    def __init__(self, store):
        self.store = store
        with store.connect() as db:
            db.executescript(SCHEMA)
            if "note" not in {r[1] for r in db.execute("PRAGMA table_info(wf_definitions)")}:
                db.execute("ALTER TABLE wf_definitions ADD COLUMN note TEXT NOT NULL DEFAULT ''")

    def define(self, v: dict, actor: dict, preview=False) -> dict:
        require_permission(actor, "workfaces")
        project = v["project_id"]
        activities = source(self.store, v)
        members, completion = v["members"], v.get("completion")
        name = _text(v["name"], "工作面名稱", 120, required=True)
        if not isinstance(members, list) or not members or not all(isinstance(i, str) for i in members):
            raise ValueError("請明確選擇工作面成員")
        missing = set(members) - activities.keys()
        if missing or len(set(members)) != len(members):
            raise ValueError("成員重複或來源缺少：" + "、".join(sorted(missing)))
        if completion is not None and completion not in members:
            raise ValueError("完工 Activity 必須是已選成員")
        start, when = v["start_month"], v["effective"]
        with self.store.connect() as db:
            db.execute("BEGIN" if preview else "BEGIN IMMEDIATE")
            months = sorted({r[0] for r in db.execute("SELECT month FROM publications WHERE project_id=?", (project,))})
            if start not in months or when not in months or when < start:
                raise ValueError(f"生效月 {when} 不得早於起始月 {start}，請選已發布月份")
            items = faces(db, project)
            face = v.get("face")
            if face is None:
                item = {"revision": 0, "definitions": [], "start_month": start}
                items.append(item)
            else:
                item = next((i for i in items if i["id"] == face), None)
                if not item or type(face) is not int or start != item["start_month"]:
                    raise ValueError("工作面或追蹤起始月不符")
            if type(v.get("revision")) is not int or v["revision"] != item["revision"]:
                raise ValueError(f"工作面 {face} revision 已過期，請重新載入")
            rev = item["revision"] + 1
            draft = {"revision": rev, "effective": when, "members": members}
            item["definitions"].append(draft)
            check_intervals(items)
            affected = [m for m in months if effective(item["definitions"], m) is draft]
            if preview:
                return {"affected": affected, "revision": rev, "missing_start": missing_start(item)}
            if face is None:
                face = db.execute("INSERT INTO workfaces(project_id,start_month) VALUES(?,?)", (project,start)).lastrowid
            ref = db.execute("""INSERT INTO wf_definitions
                (face,project_id,revision,effective,name,members,completion,month,version,note)
                VALUES(?,?,?,?,?,?,?,?,?,?)""", (face, project, rev, when, name, json.dumps(members),
                                               completion, v["month"], v["version"], _text(v.get("note",""),"說明",2000))).lastrowid
            result = {"face": face, "missing_start": missing_start(item), "definition_ref": ref, "revision": rev, "affected": affected}
            GovernanceStore._record(db, "DefineWorkface", project, _actor(actor), result)
            return result

    def read(self, project: str, month: str, version: int | None) -> dict:
        snapshot = self.store.get(project, month, version)
        with self.store.connect() as db:
            db.execute("BEGIN")
            items = faces(db, project)
            for item in items:
                face = item["id"]
                anchor = db.execute("SELECT * FROM wf_anchors WHERE face=?", (face,)).fetchone()
                history = [dict(p) for p in db.execute(
                    "SELECT * FROM wf_points WHERE face=? ORDER BY id", (face,))]
                # The last inserted observation per month is the current pointer.
                adopted = {p["month"]: p for p in history}
                item.update(missing_start=missing_start(item), anchor=dict(anchor) if anchor else None, history=history,
                            definition=effective(item["definitions"], month), point=adopted.get(month),
                            points=[adopted[m] for m in sorted(adopted) if m <= month])
        return {"items":items, "project_id":project, "month":month, "version":snapshot["version"],
                "activities":[{k:a.get(k) for k in ("id","name","wbs","finish","status")} for a in snapshot["activities"]]}

    def anchor(self, v: dict, actor: dict) -> dict:
        return self._freeze(v, actor, True)

    def adopt(self, v: dict, actor: dict) -> dict:
        return self._freeze(v, actor, False)

    def _freeze(self, v: dict, actor: dict, initial: bool) -> dict:
        require_permission(actor, "workfaces")
        identity = _actor(actor)
        project, month, face = v["project_id"], v["month"], v["face"]
        rows = source(self.store, v)
        with self.store.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            item = next((f for f in faces(db,project) if f["id"] == face), None)
            if not item or type(face) is not int or month < item["start_month"]:
                raise ValueError("工作面或追蹤月份不符")
            d = effective(item["definitions"], month)
            if not d or type(v["definition_ref"]) is not int or d["id"] != v["definition_ref"]:
                raise ValueError("請重新確認當月生效定義")
            completion = d["completion"]
            if not completion:
                raise ValueError("請先人工確認完工 Activity")
            forecast = rows.get(completion, {}).get("finish")
            missing = [] if forecast else [f"{completion} 缺少預測完成日"]
            base = dict(face=face, project_id=project, definition_ref=d["id"], month=month,
                        version=v["version"], completion=completion, forecast=forecast,
                        operator=identity["name"], created_at=_now())
            anchor = db.execute("SELECT * FROM wf_anchors WHERE face=?", (face,)).fetchone()
            if initial:
                if anchor or month != item["start_month"]:
                    raise ValueError("只能在起始月凍結一次")
                milestone = project_config(self.store.catalog, project).get("final") or "MS.6"
                ms = rows.get(milestone, {})
                bl, current = ms.get("baseline_finish"), ms.get("finish")
                if not bl:
                    missing.append(f"{milestone} 缺少獨立基準完成日")
                if not current:
                    missing.append(f"{milestone} 缺少當期完成日")
                base.update(milestone=milestone, baseline=bl, current=current, inherited=date_delta(bl,current))
                table = "wf_anchors"
            else:
                if not anchor:
                    raise ValueError("請先凍結起始值")
                previous = db.execute("""SELECT * FROM wf_points WHERE face=? AND month<?
                    ORDER BY month DESC,id DESC LIMIT 1""", (face,month)).fetchone()
                old = db.execute("SELECT id FROM wf_points WHERE face=? AND month=? ORDER BY id DESC LIMIT 1",
                                 (face,month)).fetchone()
                base.update(previous_ref=previous["id"] if previous else None, supersedes=old[0] if old else None,
                            increment=date_delta(anchor["forecast"],forecast),
                            trend=date_delta(previous["forecast"],forecast) if previous else None)
                table = "wf_points"
            base["reason"] = "、".join(missing) or None
            keys = ",".join(base)
            marks = ",".join("?" for _ in base)
            ref = db.execute(f"INSERT INTO {table} ({keys}) VALUES ({marks})",tuple(base.values())).lastrowid
            result = base | {"id":ref}
            GovernanceStore._record(db, "FreezeAnchor" if initial else "AdoptPoint", project, identity, result)
            return result


def validate_workfaces(db) -> None:
    for project, in db.execute("SELECT DISTINCT project_id FROM workfaces"):
        items = faces(db, project)
        check_intervals(items)
        for f in items:
            defs = {d["id"]:d for d in f["definitions"]}
            if not defs or any(not d["members"] or d["effective"] < f["start_month"] or
                               d["completion"] and d["completion"] not in d["members"] for d in defs.values()):
                raise ValueError("工作面定義引用損壞")
            current = {}
            for table in ("wf_anchors", "wf_points"):
                for row in db.execute(f"SELECT * FROM {table} WHERE face=? ORDER BY rowid", (f["id"],)):
                    month = row["month"]
                    d = defs[row["definition_ref"]]
                    if row["completion"] != d["completion"] or month < d["effective"]:
                        raise ValueError("工作面完工引用損壞")
                    if table == "wf_anchors":
                        if month != f["start_month"]:
                            raise ValueError("追蹤起始月不符")
                        continue
                    prior = max((m for m in current if m < month), default=None)
                    if row["previous_ref"] != current.get(prior) or row["supersedes"] != current.get(month):
                        raise ValueError("追蹤點前期或取代引用損壞")
                    current[month] = row["id"]
