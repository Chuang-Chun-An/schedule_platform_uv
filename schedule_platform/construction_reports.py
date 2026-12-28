"""Dated field reports. Rows are copies, never references to live P6 work."""
from datetime import date
import json
import sqlite3
from uuid import uuid4

from .data import project_config
from .site import authorize

SCHEMA = """
CREATE TABLE IF NOT EXISTS construction_reports (
    project_id TEXT NOT NULL, id TEXT NOT NULL, title TEXT NOT NULL, day TEXT NOT NULL,
    revision INTEGER NOT NULL, payload TEXT NOT NULL,
    PRIMARY KEY(project_id, id), UNIQUE(project_id, title, day)
);
"""
CONFLICT = "此報告已由其他人修改或刪除。編輯內容已保留，可另存新報告。"


def _date(value: str, optional: bool = True) -> str:
    if optional and value == "":
        return ""
    if not isinstance(value, str) or len(value) != 10:
        raise ValueError("日期請使用 YYYY-MM-DD")
    parsed = date.fromisoformat(value)
    if parsed.isoformat() != value or not 1800 <= parsed.year <= 2300:
        raise ValueError("日期超出範圍")
    return value


def _number(n, low: int, high: int) -> bool:
    return type(n) in (float, int) and low <= n <= high


def _row(value: dict, previous: int) -> dict:
    if not isinstance(value, dict):
        raise ValueError("工作列格式錯誤")
    level = value.get("level")
    if type(level) is not int or not 0 <= level <= previous + 1:
        raise ValueError("請依順序設定縮排層級")
    progress = value.get("pct", "")
    if progress != "" and not _number(progress, 0, 100):
        raise ValueError("進度須為 0 至 100")
    row = dict(level=level, pct=progress, fold=value.get("fold") is True)
    for key in ("name", "firm", "pre", "note", "basis"):
        text = value.get(key, "")
        if not isinstance(text, str) or len(text) > 32767:
            raise ValueError("工作欄位須為 32767 字以內的文字")
        row[key] = text
    for a, b in (("start", "end"), ("bs", "be")):
        row[a], row[b] = (_date(value.get(k, "")) for k in (a, b))
        if row[a] and row[b] and row[a] > row[b]:
            raise ValueError("完成日期不得早於開始日期")
    return row


def validate(value: dict) -> dict:
    if not isinstance(value, dict):
        raise ValueError("需要報告資料")
    title, rows = value.get("title"), value.get("rows")
    if not isinstance(title, str) or not title.strip() or len(title) > 100:
        raise ValueError("請輸入 100 字以內的報告名稱")
    if not isinstance(rows, list) or not rows:
        raise ValueError("至少需要一列工作")
    data = dict(title=title.strip(), day=_date(value.get("day"), False), rows=[])
    previous = -1
    for item in rows:
        row = _row(item, previous)
        previous = row["level"]
        data["rows"].append(row)
    period, offset = value.get("period", "6"), value.get("offset", 0)
    if period not in ("3", "6", "12", "all", "custom") or type(offset) is not int or abs(offset) > 3600:
        raise ValueError("時間窗設定錯誤")
    data.update(period=period, offset=offset, start="", end="")
    if period == "custom":
        data.update(start=_date(value.get("start"), False), end=_date(value.get("end"), False))
        if data["end"] < data["start"]:
            raise ValueError("請確認自訂時間範圍")
    widths = value.get("widths", [245, 110, 110, 78, 145, 180, 250, 110, 110, 70])
    split = value.get("split", 56)
    if (not isinstance(widths, list) or len(widths) != 10 or
            not all(_number(n, 65, 610) for n in widths) or not _number(split, 30, 81)):
        raise ValueError("欄寬設定錯誤")
    data.update(widths=widths, split=split, chart=value.get("chart") is not False,
                base=value.get("base") is not False)
    return data


def read(store, pid: str, actor: dict | None = None) -> dict:
    project_config(store.catalog, pid)
    with store.connect() as db:
        editable = False
        if actor:
            try:
                authorize(db, pid, actor)
                editable = True
            except PermissionError:
                pass
        reports = [dict(json.loads(payload), id=key, revision=rev)
                   for key, rev, payload in db.execute(
                       "SELECT id,revision,payload FROM construction_reports "
                       "WHERE project_id=? ORDER BY day DESC,title", (pid,))]
        milestone_only = any(json.loads(raw).get("workspace", {}).get("net")
                             for raw, in db.execute(
                                 "SELECT payload FROM extension_cases WHERE project_id=?", (pid,)))
    return dict(project=pid, reports=reports, editable=editable, milestoneOnly=milestone_only)


def write(service, request: dict, actor: dict) -> dict:
    pid, action = request.get("project_id"), request.get("action")
    project_config(service.catalog, pid)
    with service.store.connect() as db:
        db.execute("BEGIN IMMEDIATE")
        authorize(db, pid, actor)
        if action not in ("create", "update", "delete"):
            raise ValueError("未知的報告操作")
        key = uuid4().hex if action == "create" else request.get("id")
        revision = 0
        if action != "create":
            if not isinstance(key, str):
                raise ValueError("缺少報告識別碼")
            current = db.execute("SELECT revision FROM construction_reports WHERE project_id=? AND id=?",
                                 (pid, key)).fetchone()
            token = request.get("revision")
            if not current or type(token) is not int or token != current[0]:
                raise ValueError(CONFLICT)
            revision = token
        if action == "delete":
            db.execute("DELETE FROM construction_reports WHERE project_id=? AND id=?", (pid, key))
        else:
            data = validate(request.get("report"))
            payload = json.dumps(data, ensure_ascii=False, allow_nan=False)
            try:
                db.execute("""INSERT INTO construction_reports(project_id,id,title,day,revision,payload)
                              VALUES(?,?,?,?,?,?) ON CONFLICT(project_id,id) DO UPDATE SET
                              title=excluded.title,day=excluded.day,revision=excluded.revision,payload=excluded.payload""",
                           (pid, key, data["title"], data["day"], revision + 1, payload))
            except sqlite3.IntegrityError as exc:
                raise ValueError("同名報告在此日期已存在") from exc
        service.governance._record(db, "construction-" + action, pid, actor, {"id": key, "revision": revision + 1})
    return {"id": key, "revision": revision + 1}
