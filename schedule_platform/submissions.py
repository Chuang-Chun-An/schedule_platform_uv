"""Immutable copies of submitted impacts and their source event revisions."""
from __future__ import annotations

import json
from uuid import uuid4

from .extensions import _actor, _date, _days, _identifier, _now, _text

TABLES = {"eot_revisions","eot_submissions","eot_status"}
SCHEMA = """
CREATE TABLE IF NOT EXISTS eot_revisions(
 event_id TEXT REFERENCES extension_events(id), revision INTEGER NOT NULL,
 case_id TEXT NOT NULL REFERENCES extension_cases(id), payload TEXT NOT NULL,
 PRIMARY KEY(event_id,revision));
CREATE TABLE IF NOT EXISTS eot_submissions(
 seq INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, case_id TEXT NOT NULL REFERENCES extension_cases(id),
 business_version TEXT NOT NULL, payload TEXT NOT NULL, UNIQUE(case_id,business_version));
CREATE TABLE IF NOT EXISTS eot_status(
 seq INTEGER PRIMARY KEY, submission_id TEXT NOT NULL REFERENCES eot_submissions(id),
 payload TEXT NOT NULL);
"""


def migrate(store) -> None:
    with store.connect() as db:
        db.executescript(SCHEMA)
        db.execute("""INSERT OR IGNORE INTO eot_revisions
            SELECT id,json_extract(payload,'$.revision'),case_id,payload FROM extension_events WHERE case_id<>''""")


def required_date(value, label: str) -> str:
    result = _date(value,label)
    if not result:
        raise ValueError(f"請填寫{label}")
    return result


def approval(v: dict, status: str) -> dict | None:
    if status != "已核定":
        if v.get("approval"):
            raise ValueError("僅核定狀態可填寫核定依據")
        return None
    a = v.get("approval")
    if not isinstance(a,dict):
        raise ValueError("請提供核定日期、來源與天數")
    return dict(date=required_date(a.get("date"),"核定日期"),
                source_ref=_text(a.get("source_ref",""),"核定來源",required=True),
                days=_days(a.get("days"),"核定天數",nullable=False))


def event_analysis(v: dict, result: dict, previous: dict | None) -> None:
    status = v.get("workflow")
    if status not in (None,"粗估","網圖已計算","註銷","列管","評估中","已評估待提送","提送中","已核定","撤回"):
        raise ValueError("事件處理狀態不正確")
    rows = v.get("evaluations",[])
    if not isinstance(rows,list):
        raise ValueError("評估需按里程碑分列")
    old = {r["tag"]:r for r in (previous or {}).get("evaluations",[])}
    evaluations = {}
    for row in rows:
        if not isinstance(row,dict):
            raise ValueError("里程碑評估格式不正確")
        tag = row.get("tag")
        if tag not in result["milestone_tags"] or tag in evaluations:
            raise ValueError("評估里程碑重複或不屬於本事件")
        data = dict(tag=tag,days=_days(row.get("days"),"P6 評估天數"),
                    analyst=_text(row.get("analyst",""),"分析人",required=True,limit=120),
                    analysis_date=required_date(row.get("analysis_date"),"分析日期"),
                    source_ref=_text(row.get("source_ref",""),"評估來源",required=True,limit=2000))
        prior = old.get(tag,{})
        revision = prior.get("revision",0)
        if prior != data | {"revision":revision}:
            revision = (previous or {}).get("revision",0)+1
        evaluations[tag] = data | {"revision":revision}
    result.update(workflow=status, approval=approval(v,status), evaluations=list(evaluations.values()))


def read_submissions(db, ids: set[str]) -> list[dict]:
    items = []
    for seq,case_id,payload in db.execute("SELECT seq,case_id,payload FROM eot_submissions ORDER BY seq DESC"):
        if case_id not in ids:
            continue
        item = json.loads(payload)
        history = [json.loads(r[0]) for r in db.execute(
            "SELECT payload FROM eot_status WHERE submission_id=? ORDER BY seq", (item["id"],))]
        items.append(item | {"sequence":seq,"history":history})
    return items


def save_submission(service, v: dict, actor: dict) -> dict:
    user = _actor(actor)
    case_id = _identifier(v.get("case_id"),"案件")
    version = _identifier(v.get("business_version"),"送審版號").upper()
    source = _text(v.get("source_ref",""),"送審來源",required=True,limit=2000)
    submitted = required_date(v.get("submitted_date"),"送審日期")
    with service.store.connect() as db:
        db.execute("BEGIN IMMEDIATE")
        case = service._record(db,"extension_cases",case_id)
        if not case or type(v.get("case_revision")) is not int or case["revision"] != v["case_revision"]:
            raise ValueError("案件不存在或已更新，請重新載入")
        if db.execute("SELECT 1 FROM eot_submissions WHERE case_id=? AND business_version=?",
                      (case_id,version)).fetchone():
            raise ValueError("此案件已有相同送審版號，請另存新版")
        claims = service._case_values(case | {"claimed_milestones":v.get("claims")})["claimed_milestones"]
        if not claims:
            raise ValueError("請列出送審里程碑")
        events = []
        refs = v.get("event_revisions")
        if not isinstance(refs,dict) or not refs:
            raise ValueError("請選擇送審依據事件")
        for event_id,revision in refs.items():
            event = service._record(db,"extension_events",event_id)
            if not event or event["case_id"] != case_id or type(revision) is not int or event["revision"] != revision:
                raise ValueError(f"事件 {event_id} 已更動或不屬本案")
            if event.get("workflow") == "註銷":
                raise ValueError("註銷事件不可送審")
            events.append(event)
        item = dict(id="SUB-"+uuid4().hex,case_id=case_id,case_revision=case["revision"],
                    business_version=version,submitted_date=submitted,source_ref=source,
                    notes=_text(v.get("notes",""),"備註"),claims=claims,event_snapshots=events,
                    operator=user["name"],created_at=_now())
        db.execute("INSERT INTO eot_submissions(id,case_id,business_version,payload) VALUES(?,?,?,?)",
                   (item["id"],case_id,version,service._json(item)))
        service._audit(db,"submit",item,user)
        status = append_status(service,db,item,dict(status="提送中",source_ref=source),user)
        return item | {"history":[status]}


def append_status(service, db, item: dict, v: dict, user: dict) -> dict:
    status = v.get("status")
    if status not in ("提送中","審查中","退回補正","已核定","撤回"):
        raise ValueError("送審狀態不正確")
    entry = dict(id=item["id"],case_id=item["case_id"],status=status,
                 source_ref=_text(v.get("source_ref",""),"狀態來源",required=True,limit=2000),
                 notes=_text(v.get("notes",""),"備註"),approval=approval(v,status),
                 operator=user["name"],created_at=_now())
    db.execute("INSERT INTO eot_status(submission_id,payload) VALUES(?,?)",(item["id"],service._json(entry)))
    service._audit(db,"submission_status",entry,user)
    return entry


def save_status(service, v: dict, actor: dict) -> dict:
    user = _actor(actor)
    with service.store.connect() as db:
        db.execute("BEGIN IMMEDIATE")
        item = service._record(db,"eot_submissions",_identifier(v.get("id"),"送審紀錄"))
        if not item or item["case_id"] != v.get("case_id"):
            raise ValueError("案件與送審紀錄不符")
        return append_status(service,db,item,v,user)


def validate_submissions(db, tables: list[str]) -> bool:
    if not TABLES.intersection(tables):
        return False
    if not TABLES.issubset(tables):
        raise ValueError("備份缺少送審資料表")
    revisions = {}
    for event_id, revision, case_id, payload in db.execute("SELECT * FROM eot_revisions"):
        event = json.loads(payload)
        if (event["id"],event["revision"],event["case_id"]) != (event_id,revision,case_id):
            raise ValueError("事件 revision 引用損壞")
        revisions[event_id,revision] = event
    for event_id,case_id,payload in db.execute("SELECT * FROM extension_events"):
        event = json.loads(payload)
        if case_id == "" and event.get("case_id") == "" and event.get("project_id") and event["id"] == event_id:
            continue
        if event != revisions.get((event_id,event["revision"])) or event["case_id"] != case_id:
            raise ValueError("現行事件缺少正確 revision")
    for _,identity,case_id,version,payload in db.execute("SELECT * FROM eot_submissions"):
        item = json.loads(payload)
        if (item["id"],item["case_id"],item["business_version"]) != (identity,case_id,version):
            raise ValueError("送審案件或版號引用損壞")
        if not item["event_snapshots"] or not item["claims"]:
            raise ValueError("送審內容不完整")
        for event in item["event_snapshots"]:
            if event["case_id"] != case_id or revisions.get((event["id"],event["revision"])) != event:
                raise ValueError("送審來源事件 revision 損壞")
        history = list(db.execute("SELECT payload FROM eot_status WHERE submission_id=?", (identity,)))
        if not history:
            raise ValueError("送審狀態缺漏")
        for row in history:
            entry = json.loads(row[0])
            if entry["id"] != identity or entry["case_id"] != case_id:
                raise ValueError("送審狀態引用損壞")
            approval(entry,entry["status"])
    return True
