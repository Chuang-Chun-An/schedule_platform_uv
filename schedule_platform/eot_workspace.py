"""A6 project events, frozen milestone impacts and sequential EOT decisions."""
from __future__ import annotations

import base64
from copy import deepcopy
import hashlib
import json
from uuid import uuid4

from .data import project_config
from .extensions import _actor, _date, _days, _now, _text
from .submissions import required_date


def _values(values, count, required=False):
    if not isinstance(values, list) or len(values) != count:
        raise ValueError("里程碑清單已改變，請重新載入")
    return [_days(v, "天數", nullable=not required) for v in values]


def _file(db, pid, data):
    if not data:
        return None
    if not isinstance(data, dict):
        raise ValueError("附件資料有誤")
    key = data.get("id")
    if key:
        row = db.execute("SELECT name FROM eot_files WHERE id=? AND project_id=?", (key, pid)).fetchone()
        if not row:
            raise ValueError("附件不屬於本工程")
        return {"id": key, "name": row[0]}
    name = _text(data.get("name"), "附件名稱", required=True, limit=255)
    body = base64.b64decode(data.get("data", ""), validate=True)
    if not body:
        raise ValueError("附件不可空白")
    key = uuid4().hex
    db.execute("INSERT INTO eot_files VALUES(?,?,?,?)", (key, pid, name, body))
    return {"id": key, "name": name}


def _letters(db, pid, rows):
    if not isinstance(rows, list) or len(rows) > 300:
        raise ValueError("公文格式不符")
    result = []
    for row in rows:
        if not isinstance(row, list) or len(row) != 6:
            raise ValueError("公文欄位不完整")
        result.append([_date(row[0], "公文日期") or "", _text(row[1], "文號"),
                       _text(row[2], "主旨", required=True), _text(row[3], "發文單位"),
                       _text(row[4], "受文單位"), _file(db, pid, row[5])])
    return result


def _read_event(row, milestones, book, rule):
    saved = row.get("analysis", {})
    estimates = {v["tag"]: v["days"] for v in row.get("evaluations", [])}
    impacts = {} if book.get("case") or rule.get("cumulative") else book.get("impacts", {})
    values = [saved.get("days", {}).get(m["id"], estimates.get(
        m.get("tag"), impacts.get(m["id"], {}).get("days"))) for m in milestones]
    status = 2 if any(x is not None for x in values) else 0
    if row.get("workflow") == "粗估":
        status = 1
    return dict(id=row["id"], revision=row["revision"], name=row["title"],
                start=row.get("start_date"), end=row.get("end_date"),
                reason=row.get("reason", "\n".join(book.get("why", [])) or row.get("excerpt", "")),
                desc=row.get("schedule_analysis", "\n".join(book.get("analysis", []))),
                note=row.get("notes", ""), letters=row.get("mail", []),
                originals=book.get("letters", []) + row.get("letters", []),
                source=row.get("source_ref", ""), at=saved.get("at"), vals=values,
                guidance=" ".join(filter(None, [rule.get("note"), rule.get("hint")])),
                status=saved.get("status", status), withdrawn=row.get("workflow") == "註銷")


def _snapshot(event, basis, dates, at):
    if event["withdrawn"]:
        raise ValueError("已註銷事件不可新增至案件")
    return dict(id=event["id"], name=event["name"], revision=event["revision"],
                at=at, basis=basis, before=dates[:], vals=event["vals"][:])


def _base(store, db, pid, ids):
    latest = db.execute("SELECT max(month) FROM publications WHERE project_id=? AND is_effective=1",
                        (pid,)).fetchone()[0]
    if not latest:
        return [None] * len(ids)
    snap = store.get(pid, latest)
    if snap.get("baseline_id"):
        from .baseline_store import read as read_baseline
        original = read_baseline(db, pid, snap["baseline_id"])
        dates = {a["id"]: a.get("finish") or a.get("start") for a in original["activities"]}
    else:
        # Earlier publications store the independent comparison endpoints inline.
        dates = {a["id"]: a.get("baseline_finish") or a.get("baseline_start")
                 for a in snap["activities"] if a.get("has_baseline")}
    return [dates.get(k) for k in ids]


def _read(service, db, pid):
    store = service.store
    config = project_config(store.catalog, pid)
    from .site import registry
    info = registry(db,store,pid)
    manual = info["mode"]=="milestone"
    milestones = info["milestones"] if manual or info.get("switch") else config["milestones"]
    rules = config.get("presentation", {}).get("events", {})
    ids = [m["id"] for m in milestones]
    base = [m["approved"] for m in milestones] if manual else _base(store, db, pid, ids)
    initial = db.execute("SELECT * FROM eot_opening WHERE project_id=?",(pid,)).fetchone()
    initial = dict(initial) if initial else None
    from .eot_documents import read_books
    books = read_books(store.root)
    cases = {r[0]: json.loads(r[1]) for r in db.execute(
        "SELECT id,payload FROM extension_cases WHERE project_id=? ORDER BY rowid", (pid,))}
    events = {}
    for key, raw in db.execute("SELECT id,payload FROM extension_events ORDER BY rowid"):
        event = json.loads(raw)
        if event["case_id"] in cases or (not event["case_id"] and event.get("project_id") == pid):
            events[key] = event
    events = dict(sorted(events.items(), key=lambda item: books.get(item[0], {}).get("order", 100)))
    if info.get("mapping") and not manual:
        # Preserve the original event. Project only explicitly linked columns on read.
        events=deepcopy(events)
        for event in events.values():
            analysis=event.get("analysis",{})
            if analysis and analysis.get("mode")!="network":
                event["before_upgrade"]=deepcopy(analysis)
                old=analysis.get("days",{})
                analysis["days"]={new:old.get(k) for k,new in info["mapping"].items() if new}
    projected = {k: _read_event(r, milestones, books.get(k, {}), rules.get(k, {})) for k, r in events.items()}
    basis, dates = "獨立 0 版網圖", base
    result, archived = [], []
    for index, (key, row) in enumerate(cases.items(), 1):
        if "workspace" in row:
            case = row["workspace"]
            if case.get("synced") and (not manual or case["ids"] != ids):
                archived.append(case)
                continue
            if case["ids"] != ids:
                raise ValueError("里程碑設定已改變，請先核對既有展延案件")
        else:
            # Existing document links have no business submission date.
            items = [_snapshot(projected[k], basis, dates, "原始文件")
                     for k, e in events.items() if e["case_id"] == key and not books.get(k, {}).get("case")
                     and not projected[k]["withdrawn"]]
            case = dict(ids=ids, base=dates, basis=basis, vals=[None]*len(ids), items=items,
                        history=[], at=None, desc="")
        case.update(id=key, title=row["title"], cut=row["cutoff_date"], note=row["notes"])
        result.append(case)
        if case.get("net"):
            dates = case["net"]["dates"]
            basis = f'EOT{(initial or {}).get("revision",0)+len(archived)+index} 核定修正網圖 · {case["net"]["label"]}'
    token = [ids, base, initial, info.get("final"), info.get("mapping"), manual, [(r["id"], r["revision"]) for r in [*events.values(), *cases.values()]]]
    model = dict(project=pid, milestones=milestones, base=base, events=list(projected.values()),
                 cases=result, token=hashlib.sha256(json.dumps(token).encode()).hexdigest())
    model["legacy"]=[]
    for (raw,) in db.execute("SELECT payload FROM civil_sources WHERE project_id=? ORDER BY month DESC",(pid,)):
        from .site import unpack
        for origin in unpack(raw)["rows"]:
            if origin["sheet"].startswith("2. "):
                model["legacy"].append(origin)
    model.update(manual=manual,opening=initial,archived=archived,final=info.get("final"),
                 totals=statistics(result,archived,initial,info.get("final")))
    return model, events, cases


def statistics(cases, archived, initial, final):
    total = initial["days"] if initial else None
    applied = future = None
    for c in archived+cases:
        idx = c["ids"].index(c.get("final") or final) if (c.get("final") or final) in c["ids"] else None
        if idx is None:
            continue
        if c.get("approval"):
            total = (total or 0)+c["approval"]["vals"][idx]
        elif c["history"] and c["history"][-1].get("result")!="退回修正":
            applied=c["history"][-1]["vals"][idx]
        elif c.get("at"):
            future=c["vals"][idx]
    return dict(approved=total,applied=applied,future=future)


def sync_dates(db, store, pid, c, v, user):
    from . import site
    from .milestone_month import days
    from .settings import save_settings
    site.authorize(db,pid,user)
    state=site.state(db,store,pid)
    sel=state["selection"]
    dates=v.get("dates")
    if not isinstance(dates,list) or len(dates)!=len(c["ids"]) or c["base"]!=[p["approved"] for p in sel["milestones"]]:
        raise ValueError("核定日不完整或依據已變更")
    changes={}
    for key,before,after,n in zip(c["ids"],c["base"],dates,c["approval"]["vals"]):
        if days(required_date(after,"核定日"),before)!=n:
            raise ValueError(key+" 核定日與天數不符")
        changes[key]=after
    for group in ("milestones","points"):
        for p in sel[group]:
            if p["id"] in changes:
                p["approved"]=changes[p["id"]]
    state["points"]=sel["points"]
    save_settings(db,pid,sel)
    c["approved_dates"]=dates
    c["synced"]=site.append(db,state)


def read(service, pid):
    with service.store.connect() as db:
        db.execute("BEGIN")
        return _read(service, db, pid)[0]


def _store_row(service, db, table, row, user, action):
    row.update(updated_at=_now(), updated_by=user["name"], revision=row.get("revision", 0)+1)
    row.setdefault("created_at", row["updated_at"])
    raw = service._json(row)
    owner = row["project_id"] if table == "extension_cases" else row["case_id"]
    db.execute(f"INSERT INTO {table} VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload",
               (row["id"], owner, raw))
    if table == "extension_events" and owner:
        db.execute("INSERT INTO eot_revisions VALUES(?,?,?,?)", (row["id"], row["revision"], owner, raw))
    service._audit(db, "a6_"+action, row, user)


def _save_event(service, db, model, events, v, user):
    pid = model["project"]
    row = events[v["id"]] if v.get("id") else dict(id="EV-"+uuid4().hex, case_id="", status="draft")
    row.update(project_id=pid, title=_text(v["name"], "事件名稱", required=True, limit=300),
               start_date=_date(v.get("start"), "影響起日"), end_date=_date(v.get("end"), "影響迄日"),
               reason=_text(v.get("reason", ""), "案由", limit=30000),
               notes=_text(v.get("note", ""), "備註"),
               schedule_analysis=_text(v.get("desc", ""), "時程分析", limit=30000),
               mail=_letters(db, pid, v.get("letters", [])))
    if row["start_date"] and row["end_date"] and row["start_date"] > row["end_date"]:
        raise ValueError("影響日期順序錯誤")
    status = v.get("status", 0)
    if type(status) is not int or status not in range(3):
        raise ValueError("分析狀態錯誤")
    ids = [m["id"] for m in model["milestones"]]
    values = _values(v.get("vals", [None]*len(ids)), len(ids))
    old_analysis=row.get("analysis",{})
    if old_analysis.get("mode")=="milestone" and not model["manual"]:
        row.setdefault("before_upgrade",old_analysis)
    row["analysis"] = dict(mode="milestone" if model["manual"] else "network",status=status, at=_date(v.get("at"), "分析日期"), days=dict(zip(ids, values)))
    _store_row(service, db, "extension_events", row, user, "event")
    return row["id"]


def _case_action(db, pid, c, action, v, events, user):
    n = len(c["ids"])
    history = c["history"]
    last = history[-1] if history else {}
    editable = not last or last.get("result") == "退回修正"
    def required(k):
        return _text(v.get(k), k, required=True, limit=300)

    def after(k, previous):
        value = required_date(v.get(k), "日期")
        if previous and value < previous:
            raise ValueError("日期早於上一筆紀錄")
        return value

    if action == "reply" and last and not last.get("result"):
        if v.get("result") not in ("已核定", "退回修正"):
            raise ValueError("審查結果錯誤")
        last.update(result=v["result"], reply=after("reply", last["at"]), replyRef=required("replyRef"),
                    opinion=_text(v.get("opinion", ""), "審查意見"), reviewed_by=user["name"])
    elif action == "approve" and last.get("result") == "已核定" and not c.get("approval"):
        c["approval"] = dict(at=after("at", last["at"]), ref=required("ref"),
                             vals=_values(v["vals"], n, True), file=_file(db, pid, v.get("file")))
    elif action == "net" and not c.get("manual") and c.get("approval") and not c.get("net"):
        if not isinstance(v.get("dates"), list) or len(v["dates"]) != n:
            raise ValueError("修正網圖里程碑不完整")
        c["net"] = dict(label=required("label"), at=after("at", c["approval"]["at"]), ref=required("ref"),
                        dates=[required_date(x, "核定完成日") for x in v["dates"]],
                        file=_file(db, pid, v.get("file")), letter=_file(db, pid, v.get("letter")))
    elif not editable:
        raise ValueError("已送審的內容不可覆寫")
    elif action == "case":
        c.update(title=required("name"), cut=required_date(v["cut"], "檢討截止日"),
                 note=_text(v.get("note", ""), "案件說明"))
    elif action in ("choose", "refresh"):
        old = {s["id"]: s for s in c["items"]}
        keys = v["events"] if action == "choose" else list(old)
        if not isinstance(keys, list) or len(keys) != len(set(keys)) or not set(keys) <= events.keys():
            raise ValueError("請選擇同工程事件且勿重複")
        if action == "refresh":
            if v["event"] not in old:
                raise ValueError("找不到該事件快照")
            del old[v["event"]]
        c["items"] = [old.get(k) or _snapshot(events[k], c["basis"], c["base"], _now()) for k in keys]
    elif action == "analysis":
        c.update(at=required_date(v["at"], "分析日期"), desc=_text(v.get("desc", ""), "分析說明", limit=30000),
                 vals=_values(v["vals"], n))
    elif action == "send":
        label = required("label")
        if (not c.get("manual") and not c["items"]) or not c["at"] or all(x is None for x in c["vals"]):
            raise ValueError("請先選擇事件並登錄整體分析")
        if any(r["label"] == label for r in history):
            raise ValueError("送審版次重複")
        history.append(dict(label=label, at=after("at", max(c["at"], last.get("reply", ""))),
                            ref=required("ref"), file=_file(db, pid, v.get("file")),
                            memo=_text(v.get("memo", ""), "備註"), operator=user["name"],
                            items=deepcopy(c["items"]), vals=c["vals"][:], base=c["base"][:],
                            analysisDate=c["at"], desc=c["desc"]))
    else:
        raise ValueError("不適用的案件操作")


def write(service, payload, actor):
    user = _actor(actor)
    pid, action, v = payload["project_id"], payload["action"], payload["data"]
    if not isinstance(v, dict):
        raise ValueError("展延資料錯誤")
    with service.store.connect() as db:
        db.execute("BEGIN IMMEDIATE")
        model, events, rows = _read(service, db, pid)
        if model["token"] != payload.get("token"):
            raise ValueError("資料已更新，請重新載入後再編輯")
        cases = model["cases"]
        if action=="opening":
            from . import site
            site.authorize(db,pid,user)
            if cases or model["opening"] or model["archived"]:
                raise ValueError("僅能在首案前登錄一次歷史累計")
            if any(type(v.get(k))!=int or v[k]<0 for k in ("revision","days")):
                raise ValueError("請輸入非負整數版次與天數")
            final = next((p for p in model["milestones"] if p["id"]==model["final"]),{})
            approved=required_date(v.get("approved"),"核定日")
            if model["manual"] and approved!=final.get("approved"):
                raise ValueError("請核對最終點核定日")
            db.execute("INSERT INTO eot_opening VALUES(?,?,?,?,?)",(pid,v["revision"],v["days"],
                       required_date(v["original"],"原合約日") if v.get("original") else None,approved))
            site.GovernanceStore._record(db,"EOT.opening",pid,user,{"revision":v["revision"]})
            return {"id":pid}
        if action == "event":
            # Preserve legacy sources before their first event edit.
            for c in cases:
                row = rows[c["id"]]
                if "workspace" not in row and any(s["id"] == v.get("id") for s in c["items"]):
                    row["workspace"] = c
                    _store_row(service, db, "extension_cases", row, user, "adopt")
            return {"id": _save_event(service, db, model, events, v, user)}
        if action == "case" and not payload.get("case"):
            if any(not (c.get("net") or c.get("synced")) for c in cases):
                raise ValueError("前次修正網圖尚未核定")
            net = cases[-1].get("net") if cases else None
            ids = [m["id"] for m in model["milestones"]]
            c = dict(id="EOT-"+uuid4().hex, ids=ids, history=[], items=[], vals=[None]*len(ids),
                     base=net["dates"] if net else model["base"], at=None, desc="",
                     basis=f'EOT{(model["opening"] or {}).get("revision",0)+len(model["archived"])+len(cases)} 核定修正網圖 · {net["label"]}' if net else "獨立 0 版網圖")
            c.update(manual=model["manual"],final=model["final"])
            if model["manual"]:
                c["basis"]="核定里程碑清單"
            row = service._case_values(dict(id=c["id"], title=v["name"], project_id=pid))
        else:
            row = rows[payload["case"]]
            c = next(item for item in cases if item["id"] == row["id"])
        _case_action(db, pid, c, action, v, {e["id"]: e for e in model["events"]}, user)
        if action=="approve" and c.get("manual"):
            sync_dates(db,service.store,pid,c,v,user)
        row.update(workspace=c, title=c["title"], cutoff_date=c["cut"], notes=c["note"])
        _store_row(service, db, "extension_cases", row, user, action)
        return {"id": row["id"]}


def validate_workspace(db, tables):
    owners = {}
    for key, pid, raw in db.execute("SELECT id,project_id,payload FROM extension_cases"):
        owners[key] = pid
    files = {key: (pid, name) for key, pid, name in db.execute(
        "SELECT id,project_id,name FROM eot_files WHERE length(body)>0")} if "eot_files" in tables else {}

    def verify_file(pid, f):
        if f and files.get(f["id"]) != (pid, f["name"]):
            raise ValueError("備份附件引用損壞")

    sources = {}
    for key, case, raw in db.execute("SELECT * FROM extension_events"):
        row = json.loads(raw)
        pid = owners[case] if case else row["project_id"]
        sources[key] = (pid, row["revision"])
        for letter in row.get("mail", []):
            verify_file(pid, letter[5])
    for key, pid, raw in db.execute("SELECT id,project_id,payload FROM extension_cases"):
        case = json.loads(raw).get("workspace")
        if not case:
            continue
        n = len(case["ids"])
        if case["id"] != key or len(set(case["ids"])) != n:
            raise ValueError("備份案件引用損壞")
        versions = set()
        for version in [case, *case["history"]]:
            if version is not case:
                if version["label"] in versions:
                    raise ValueError("送審版次重複")
                versions.add(version["label"])
            _values(version["vals"], n)
            verify_file(pid, version.get("file"))
            for item in version["items"]:
                owner, revision = sources[item["id"]]
                if owner != pid or item["revision"] > revision or len(item["before"]) != n:
                    raise ValueError("備份事件快照引用損壞")
                _values(item["vals"], n)
        if case.get("approval"):
            _values(case["approval"]["vals"], n, True)
            verify_file(pid, case["approval"].get("file"))
        if case.get("net"):
            if not case.get("approval") or len(case["net"]["dates"]) != n:
                raise ValueError("核定網圖資料不完整")
            for field in ("file", "letter"):
                verify_file(pid, case["net"].get(field))
