"""Documented extension claims and independent, persisted date scenarios.

Calendar interval counts are references only. Neither document claims nor a
scenario change an approved day count, a published schedule, or a P6 baseline.
"""
from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
from pathlib import Path
import json
import re
from uuid import uuid4

from .data import project_config
from .store import SnapshotStore


STATUSES = {"draft", "documented", "submitted", "reviewing", "withdrawn", "closed"}
CALCULATION_LABEL = "日期情境試算；區間聯集僅供參考，非CPM或核定展延"


def _now() -> str:
    return datetime.now(timezone(timedelta(hours=8))).isoformat(timespec="seconds")


def _text(value, label: str, *, required: bool = False, limit: int = 10000) -> str:
    if not isinstance(value, str):
        raise ValueError(f"{label}必須是文字")
    value = value.strip()
    if (required and not value) or len(value) > limit:
        raise ValueError(f"{label}不可空白或超過{limit}字")
    return value


def _identifier(value, label: str) -> str:
    if not isinstance(value, str) or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]{0,99}", value):
        raise ValueError(f"{label}格式不正確")
    return value


def _date(value, label: str) -> str | None:
    if value is None or value == "":
        return None
    if not isinstance(value, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
        raise ValueError(f"{label}必須是YYYY-MM-DD或空值")
    try:
        return date.fromisoformat(value).isoformat()
    except ValueError as exc:
        raise ValueError(f"{label}不是有效日期") from exc


def _days(value, label: str, *, nullable: bool = True) -> int | None:
    if value is None and nullable:
        return None
    if isinstance(value, bool) or not isinstance(value, int) or value < 0 or value > 365000:
        raise ValueError(f"{label}必須是0至365000的整數")
    return value


def _strings(value, label: str, *, limit: int = 1000) -> list[str]:
    if not isinstance(value, list) or len(value) > limit:
        raise ValueError(f"{label}必須是清單且不可超過{limit}項")
    return list(dict.fromkeys(_text(item, label, required=True, limit=1000) for item in value))


def _actor(actor: dict | None) -> dict:
    if actor is None:
        return {"role": "scheduler", "name": "本機時程人員"}
    if not isinstance(actor, dict):
        raise PermissionError("無效展示身份")
    role = actor.get("role")
    if role not in {"scheduler", "admin"}:
        raise PermissionError("此展示身份不可維護展延資料")
    return {"role": role, "name": _text(actor.get("name", role), "操作人", required=True, limit=100)}


def interval_summary(events: list[dict]) -> dict:
    """Count inclusive calendar intervals, keeping unknown intervals out."""
    intervals = []
    excluded = []
    for event in events:
        start = _date(event.get("start_date"), "事件開始日期")
        end = _date(event.get("end_date"), "事件結束日期")
        if not start or not end:
            excluded.append(event["id"])
            continue
        if end < start:
            raise ValueError("事件結束日期不得早於開始日期")
        intervals.append((date.fromisoformat(start).toordinal(), date.fromisoformat(end).toordinal()))
    raw = sum(end - start + 1 for start, end in intervals)
    merged: list[list[int]] = []
    for start, end in sorted(intervals):
        if merged and start <= merged[-1][1] + 1:
            merged[-1][1] = max(merged[-1][1], end)
        else:
            merged.append([start, end])
    union = sum(end - start + 1 for start, end in merged)
    return {
        "raw_interval_days": raw,
        "union_days": union,
        "overlap_days": raw - union,
        "intervals": [{"start_date": date.fromordinal(start).isoformat(), "end_date": date.fromordinal(end).isoformat()} for start, end in merged],
        "excluded_event_ids": excluded,
    }


class ExtensionService:
    def __init__(self, store: SnapshotStore):
        self.store = store
        with store.connect() as db:
            db.executescript("""
                CREATE TABLE IF NOT EXISTS extension_cases (
                    id TEXT PRIMARY KEY, project_id TEXT NOT NULL, payload TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS extension_events (
                    id TEXT PRIMARY KEY, case_id TEXT NOT NULL, payload TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS eot_files (
                    id TEXT PRIMARY KEY, project_id TEXT NOT NULL, name TEXT NOT NULL, body BLOB NOT NULL
                );
                CREATE TABLE IF NOT EXISTS extension_scenarios (
                    id TEXT PRIMARY KEY, case_id TEXT NOT NULL, project_id TEXT NOT NULL,
                    created_at TEXT NOT NULL, payload TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS extension_audit (
                    id INTEGER PRIMARY KEY, action TEXT NOT NULL, record_id TEXT NOT NULL,
                    actor TEXT NOT NULL, created_at TEXT NOT NULL, detail TEXT NOT NULL
                );
                CREATE INDEX IF NOT EXISTS extension_cases_project ON extension_cases(project_id);
                CREATE INDEX IF NOT EXISTS extension_events_case ON extension_events(case_id);
                CREATE INDEX IF NOT EXISTS extension_scenarios_project ON extension_scenarios(project_id);
            """)
        self._seed(store.root / "config/extensions.json")
        from .submissions import migrate
        migrate(store)

    @staticmethod
    def _json(value) -> str:
        return json.dumps(value, ensure_ascii=False, allow_nan=False)

    @staticmethod
    def _record(db, table: str, record_id: str) -> dict | None:
        row = db.execute(f"SELECT payload FROM {table} WHERE id=?", (record_id,)).fetchone()
        return json.loads(row[0]) if row else None

    def _case_values(self, payload: dict) -> dict:
        allowed = {"id", "project_id", "title", "document", "cutoff_date", "status", "claimed_milestones", "source_refs", "notes", "source_notes", "created_at", "updated_at", "updated_by", "revision"}
        result = {key: value for key, value in payload.items() if key in allowed}
        if payload.get("approved_days") is not None:
            raise ValueError("未提供核定依據，本介面不得填入核定天數")
        result["id"] = _identifier(result["id"], "案件ID")
        config = project_config(self.store.catalog, result.get("project_id"))
        result["title"] = _text(result.get("title", ""), "案件名稱", required=True, limit=300)
        result["document"] = _text(result.get("document", ""), "文件名稱", limit=1000)
        result["cutoff_date"] = _date(result.get("cutoff_date"), "檢討截止日")
        result["status"] = result.get("status", "draft")
        if result["status"] not in STATUSES:
            raise ValueError("無效案件狀態；文件主張不能設定為已核定")
        result["notes"] = _text(result.get("notes", ""), "備註")
        result["source_refs"] = _strings(result.get("source_refs", []), "案件來源")
        result["source_notes"] = _strings(result.get("source_notes", []), "來源待確認事項")
        claims = result.get("claimed_milestones", [])
        if not isinstance(claims, list) or len(claims) > 100:
            raise ValueError("里程碑主張必須是清單且不可超過100項")
        known = {milestone["id"]: milestone for milestone in config["milestones"]}
        validated = []
        seen = set()
        for claim in claims:
            if not isinstance(claim, dict):
                raise ValueError("里程碑主張格式不正確")
            milestone_id = claim.get("milestone_id")
            if milestone_id not in known or milestone_id in seen:
                raise ValueError("里程碑不存在於該工程或重複")
            if claim.get("approved_days") is not None:
                raise ValueError("未提供核定依據，本介面不得填入核定天數")
            seen.add(milestone_id)
            selected = known[milestone_id]
            if claim.get("tag", selected["tag"]) != selected["tag"]:
                raise ValueError("里程碑標籤與工程設定不一致")
            validated.append({"tag": selected["tag"], "milestone_id": milestone_id,
                              "claimed_days": _days(claim.get("claimed_days"), "申請天數"),
                              "approved_days": None, "source_ref": _text(claim.get("source_ref", ""), "主張來源", limit=2000)})
        result["claimed_milestones"] = validated
        return result

    def _event_values(self, payload: dict, case: dict) -> dict:
        allowed = {"id", "case_id", "title", "category", "start_date", "end_date", "resumed_at", "claimed_days", "approved_days", "status", "milestone_tags", "activity_ids", "source_ref", "excerpt", "notes", "created_at", "updated_at", "updated_by", "revision"}
        result = {key: value for key, value in payload.items() if key in allowed}
        result["id"] = _identifier(result["id"], "事件ID")
        result["case_id"] = case["id"]
        result["title"] = _text(result.get("title", ""), "事件名稱", required=True, limit=300)
        result["category"] = _text(result.get("category", "其他"), "事件類型", limit=100)
        result["start_date"] = _date(result.get("start_date"), "開始日期")
        result["end_date"] = _date(result.get("end_date"), "結束日期")
        result["resumed_at"] = _date(result.get("resumed_at"), "復工日期")
        if result["start_date"] and result["end_date"] and result["end_date"] < result["start_date"]:
            raise ValueError("事件結束日期不得早於開始日期")
        if result["resumed_at"] and result["end_date"] and result["resumed_at"] <= result["end_date"]:
            raise ValueError("復工日期須晚於最後受影響日")
        result["claimed_days"] = _days(result.get("claimed_days"), "申請天數")
        if result.get("approved_days") is not None:
            raise ValueError("未提供核定依據，本介面不得填入核定天數")
        result["approved_days"] = None
        result["status"] = result.get("status", "draft")
        if result["status"] not in STATUSES:
            raise ValueError("無效事件狀態；文件主張不能設定為已核定")
        result["milestone_tags"] = _strings(result.get("milestone_tags", []), "里程碑標籤", limit=100)
        known_tags = {milestone["tag"] for milestone in project_config(self.store.catalog, case["project_id"])["milestones"]}
        if set(result["milestone_tags"]) - known_tags:
            raise ValueError("里程碑標籤不存在於案件工程")
        result["activity_ids"] = _strings(result.get("activity_ids", []), "工項ID")
        result["source_ref"] = _text(result.get("source_ref", ""), "事件來源", limit=2000)
        for key, title in (("reason", "案由"), ("schedule_analysis", "時程分析")):
            if key in payload:
                result[key] = _text(payload[key], title, limit=12000)
        if "letters" in payload:
            items = payload["letters"]
            if not isinstance(items, list) or len(items) > 300:
                raise ValueError("往來公文格式不正確")
            result["letters"] = []
            for row in items:
                if not isinstance(row, list) or len(row) != 6:
                    raise ValueError("每筆公文須有收發日期、文號、主旨和說明六欄")
                record = [_text(v, "公文欄位", limit=4000) for v in row]
                if any(record):
                    result["letters"].append(record)
        result["excerpt"] = _text(result.get("excerpt", ""), "原文摘錄")
        result["notes"] = _text(result.get("notes", ""), "事件備註")
        return result

    def _seed(self, path: Path) -> None:
        if not path.is_file():
            return
        with path.open(encoding="utf-8") as stream:
            data = json.load(stream)
        cases = {item["id"]: self._case_values(item) for item in data.get("cases", [])}
        events = []
        for item in data.get("events", []):
            if item.get("case_id") not in cases:
                raise ValueError("種子事件沒有對應案件")
            events.append(self._event_values(item, cases[item["case_id"]]))
        from .eot_documents import check_existing, validate_plan
        validate_plan(self.store.root, data, cases, events, self.store.catalog)
        timestamp = _now()
        with self.store.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            if data.get("plan_sources"):
                check_existing(db, cases, events)
            for case in cases.values():
                case.update(created_at=timestamp, updated_at=timestamp, revision=1, updated_by="文件摘錄")
                db.execute("INSERT OR IGNORE INTO extension_cases(id,project_id,payload) VALUES(?,?,?)",
                           (case["id"], case["project_id"], self._json(case)))
            for event in events:
                event.update(created_at=timestamp, updated_at=timestamp, revision=1, updated_by="文件摘錄")
                db.execute("INSERT OR IGNORE INTO extension_events(id,case_id,payload) VALUES(?,?,?)",
                           (event["id"], event["case_id"], self._json(event)))

    def list_cases(self, project_id: str | None = None) -> dict:
        if project_id is not None:
            project_config(self.store.catalog, project_id)
        with self.store.connect() as db:
            from .submissions import read_submissions
            db.execute("BEGIN")
            query = "SELECT payload FROM extension_cases" + (" WHERE project_id=?" if project_id else "") + " ORDER BY id"
            cases = [json.loads(row[0]) for row in db.execute(query, (project_id,) if project_id else ())]
            ids = {item["id"] for item in cases}
            submissions = read_submissions(db, ids)
            events = [json.loads(row[0]) for row in db.execute("SELECT payload FROM extension_events ORDER BY id")]
            scenarios = [json.loads(row[0]) for row in db.execute("SELECT payload FROM extension_scenarios ORDER BY created_at DESC,rowid DESC")]
        return {"submissions": submissions, "cases": cases, "events": [event for event in events if event["case_id"] in ids
                or (not event["case_id"] and (not project_id or event.get("project_id")==project_id))],
                "scenarios": [scenario for scenario in scenarios if scenario["case_id"] in ids],
                "source_notes": [note for case in cases for note in case.get("source_notes", [])]}

    def get_case(self, case_id: str) -> dict:
        case_id = _identifier(case_id, "案件ID")
        with self.store.connect() as db:
            case = self._record(db, "extension_cases", case_id)
            if case is None:
                raise ValueError("找不到展延案件")
            events = [json.loads(row[0]) for row in db.execute("SELECT payload FROM extension_events WHERE case_id=? ORDER BY id", (case_id,))]
            scenarios = [json.loads(row[0]) for row in db.execute("SELECT payload FROM extension_scenarios WHERE case_id=? ORDER BY created_at DESC,rowid DESC", (case_id,))]
        return case | {"events": events, "scenarios": scenarios}

    def _audit(self, db, action: str, record: dict, actor: dict) -> None:
        db.execute("INSERT INTO extension_audit(action,record_id,actor,created_at,detail) VALUES(?,?,?,?,?)",
                   (action, record["id"], self._json(actor), _now(), self._json(record)))

    def save_case(self, payload: dict, actor: dict | None = None) -> dict:
        operator = _actor(actor)
        if not isinstance(payload, dict):
            raise ValueError("案件資料必須是物件")
        record_id = _identifier(payload.get("id") or f"CASE-{uuid4().hex[:16]}", "案件ID")
        with self.store.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            previous = self._record(db, "extension_cases", record_id)
            if previous and "workspace" in previous:
                raise ValueError("請從展延總覽編輯此案件")
            if previous and payload.get("project_id", previous["project_id"]) != previous["project_id"]:
                raise ValueError("已有案件不可改移至其他工程")
            if previous and "revision" in payload and payload["revision"] != previous["revision"]:
                raise ValueError("案件已被修改，請重新載入後再保存")
            result = self._case_values((previous or {}) | payload | {"id": record_id})
            timestamp = _now()
            result.update(created_at=previous["created_at"] if previous else timestamp, updated_at=timestamp,
                          updated_by=operator["name"], revision=(previous["revision"] if previous else 0) + 1)
            db.execute("INSERT INTO extension_cases(id,project_id,payload) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload",
                       (result["id"], result["project_id"], self._json(result)))
            self._audit(db, "update_case" if previous else "create_case", result, operator)
        return result

    def save_event(self, payload: dict, actor: dict | None = None) -> dict:
        operator = _actor(actor)
        if not isinstance(payload, dict):
            raise ValueError("事件資料必須是物件")
        record_id = _identifier(payload.get("id") or f"EVENT-{uuid4().hex[:16]}", "事件ID")
        with self.store.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            previous = self._record(db, "extension_events", record_id)
            if previous and "analysis" in previous:
                raise ValueError("請從事件列管編輯此事件")
            values = (previous or {}) | payload | {"id": record_id}
            case_id = _identifier(values.get("case_id"), "案件ID")
            if previous and case_id != previous["case_id"]:
                raise ValueError("已有事件不可改移至其他案件")
            case = self._record(db, "extension_cases", case_id)
            if case is None:
                raise ValueError("找不到事件對應案件")
            if previous and "revision" in payload and payload["revision"] != previous["revision"]:
                raise ValueError("事件已被修改，請重新載入後再保存")
            from .submissions import event_analysis
            if previous and any(k in payload for k in ("evaluations","workflow","approval")):
                if type(payload.get("revision")) is not int or payload["revision"] != previous["revision"]:
                    raise ValueError("請提供目前事件 revision")
            result = self._event_values(values, case)
            event_analysis(values,result,previous)
            timestamp = _now()
            result.update(created_at=previous["created_at"] if previous else timestamp, updated_at=timestamp,
                          updated_by=operator["name"], revision=(previous["revision"] if previous else 0) + 1)
            db.execute("INSERT INTO extension_events(id,case_id,payload) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload",
                       (result["id"], result["case_id"], self._json(result)))
            db.execute("INSERT INTO eot_revisions VALUES(?,?,?,?)",
                       (record_id,result["revision"],case_id,self._json(result)))
            self._audit(db, "update_event" if previous else "create_event", result, operator)
        return result

    def save_submission(self, payload: dict, actor: dict) -> dict:
        from .submissions import save_submission
        return save_submission(self,payload,actor)

    def save_status(self, payload: dict, actor: dict) -> dict:
        from .submissions import save_status
        return save_status(self,payload,actor)

    def create_scenario(self, payload: dict, actor: dict | None = None) -> dict:
        operator = _actor(actor)
        if not isinstance(payload, dict):
            raise ValueError("情境資料必須是物件")
        case_id = _identifier(payload.get("case_id"), "案件ID")
        name = _text(payload.get("name", ""), "情境名稱", required=True, limit=300)
        event_ids = _strings(payload.get("event_ids", []), "選取事件", limit=1000)
        assumed_days = _days(payload.get("assumed_days"), "假設採認天數", nullable=False)
        anchor = payload.get("anchor", "baseline")
        if anchor not in {"baseline", "current"}:
            raise ValueError("日期錨點須為baseline或current")
        month = payload.get("month")
        if not isinstance(month, str) or not re.fullmatch(r"\d{4}-\d{2}", month):
            raise ValueError("情境月份格式不正確")
        with self.store.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            case = self._record(db, "extension_cases", case_id)
            if case is None:
                raise ValueError("找不到展延案件")
            config = project_config(self.store.catalog, case["project_id"])
            milestone_id = payload.get("milestone_id")
            if milestone_id not in {item["id"] for item in config["milestones"]}:
                raise ValueError("里程碑不存在於案件工程")
            events = []
            for event_id in event_ids:
                event = self._record(db, "extension_events", event_id)
                if event is None or event["case_id"] != case_id:
                    raise ValueError("選取事件不存在或不屬於此案件")
                events.append(event)
            snapshot = self.store.get(case["project_id"], month)
            activity = next((item for item in snapshot["activities"] if item["id"] == milestone_id), {})
            baseline_date = _date(activity.get("baseline_finish") or activity.get("baseline_start"), "基準日期")
            current_date = _date(activity.get("actual_finish") or activity.get("finish") or activity.get("start"), "當期日期")
            published_at = snapshot.get("published_at")
            published_date = _date(published_at[:10], "發布日期") if isinstance(published_at, str) else None
            anchor_date = baseline_date if anchor == "baseline" else current_date
            try:
                projection_date = (date.fromisoformat(anchor_date) + timedelta(days=assumed_days)).isoformat() if anchor_date else None
            except OverflowError as exc:
                raise ValueError("假設天數使試算日期超出可保存範圍") from exc
            result = {
                "id": f"SCENARIO-{uuid4().hex[:16]}", "case_id": case_id, "project_id": case["project_id"],
                "name": name, "month": month, "milestone_id": milestone_id, "event_ids": event_ids,
                "assumed_days": assumed_days, "anchor": anchor, "anchor_date": anchor_date,
                "baseline_date": baseline_date, "current_date": current_date, "published_date": published_date,
                "projection_date": projection_date, "approved_days": None,
                "source_version": snapshot["version"], "source_file": snapshot.get("source_file"),
                "baseline_file": snapshot.get("baseline_file"), "published_at": published_at,
                "event_snapshots": events, "created_at": _now(), "created_by": operator["name"],
                "calculation_label": CALCULATION_LABEL,
            } | interval_summary(events)
            db.execute("INSERT INTO extension_scenarios(id,case_id,project_id,created_at,payload) VALUES(?,?,?,?,?)",
                       (result["id"], case_id, case["project_id"], result["created_at"], self._json(result)))
            self._audit(db, "create_scenario", result, operator)
        return result

    def audit_logs(self) -> list[dict]:
        with self.store.connect() as db:
            rows = db.execute("SELECT * FROM extension_audit ORDER BY id DESC").fetchall()
        return [dict(row) | {"actor": json.loads(row["actor"]), "detail": json.loads(row["detail"])} for row in rows]
