"""Independent P6 assessment register. Individual claims never enter the dashboard."""
from datetime import date, datetime
import json

SCHEMA = """CREATE TABLE IF NOT EXISTS eot_register (
 seq INTEGER PRIMARY KEY, project TEXT NOT NULL, payload TEXT NOT NULL)"""


def entries(db, pid):
    return [json.loads(r[0]) for r in db.execute(
        "SELECT payload FROM eot_register WHERE project=? ORDER BY seq", (pid,))]


def register(store, pid):
    with store.connect() as db:
        return entries(db, pid)


def closed(rows):
    return {r["event"] for r in rows if r["kind"]=="cut" and r["action"]!="續列"}


def day(value):
    return date.fromisoformat(value).isoformat()


def days(value):
    if type(value) is not int or value < 0:
        raise ValueError("天數需為非負整數")
    return value


def required(v, key):
    val = v.get(key)
    if not isinstance(val,str) or not val.strip():
        raise ValueError("缺少必要欄位 "+key)
    return val.strip()


def compute_dates(dates, source):
    if not isinstance(dates,dict) or not dates or not set(dates).issubset(source):
        raise ValueError("請以指定里程碑 ID 對應分析完成日")
    return {k:(date.fromisoformat(dates[k])-date.fromisoformat(base)).days
            if base and dates.get(k) else None for k,base in source.items()}


def record(service, v, actor):
    pid, kind = required(v,"project_id"), required(v,"kind")
    snap = service.project(pid, required(v,"month"), v.get("version"), contract="v2")
    base = {a["id"]:a.get("baseline_finish") for a in snap["activities"]}
    source = {m["id"]:base.get(m["id"]) for m in snap["milestones"]}
    data = service.extensions.list_cases(pid)
    valid = {e["id"]:e for e in data["events"]}
    with service.store.connect() as db:
        db.execute("BEGIN IMMEDIATE")
        rows = entries(db,pid)
        current = {e["id"]:e for e in (json.loads(row[0]) for row in db.execute("SELECT payload FROM extension_events")) if e["id"] in valid}
        if current!=valid:
            raise ValueError("事件已更新，請重新載入")
        open_ids = set(valid)-closed(rows)
        result = dict(kind=kind, recorded=datetime.now().isoformat(timespec="seconds"), ref=snap["selected_ref"])
        if kind in ("cut","evidence"):
            event = required(v,"event")
            if event not in open_ids:
                raise ValueError("事件已結案或不屬於工程")
            result.update(event=event, source=required(v,"source"), date=day(v.get("date")),
                          description=required(v,"description"), original=valid[event])
            if kind=="cut":
                action = required(v,"action")
                if action not in ("納入","放棄","續列"):
                    raise ValueError("請指定處置")
                if any(r["kind"]=="cut" and (r["date"]>result["date"] or
                       r["event"]==event and r["date"]==result["date"]) for r in rows):
                    raise ValueError("截止日期倒退或重複處置")
                result["action"]=action
            else:
                result.update(location=required(v,"location"),estimate=days(v["estimate"]) if v.get("estimate") is not None else None)
        elif kind in ("analysis","submit"):
            label = required(v,"label")
            if any(r["kind"]==kind and r["label"]==label for r in rows):
                raise ValueError("版次重複")
            if not isinstance(v.get("events"),list) or not v["events"] or not set(v["events"])<=set(valid):
                raise ValueError("請選擇同工程事件")
            if any(valid[k].get("workflow") == "註銷" for k in v["events"]):
                raise ValueError("註銷事件不可納入分析或送審")
            result.update(label=label, events=v["events"], originals=[valid[k] for k in v["events"]], date=day(v.get("date")),source=required(v,"source"))
            if kind=="analysis":
                if v.get("confirmed") is not True or v.get("baseline")!=snap["baseline_file"]:
                    raise ValueError("請確認整體分析與適用基準")
                effective = max(result["date"][:7],snap["month"],max(
                    p["month"] for p in service.snapshots.publications() if p["project_id"]==pid and p["is_effective"]))
                if any(r["kind"]=="analysis" and r["date"]>result["date"] for r in rows):
                    raise ValueError("分析日期早於現行版")
                result.update(effective=effective,baseline=snap["baseline_file"],baseline_id=snap.get("baseline_id"),reference=source,
                              dates=v.get("dates"),days=compute_dates(v.get("dates"),source))
            else:
                analysis = next((r for r in rows if r["kind"]=="analysis" and r["label"]==v.get("analysis")),None)
                if not analysis or analysis["date"]>result["date"] or not set(result["events"])<=set(analysis["events"]):
                    raise ValueError("分析引用、日期或事件不符")
                claims = v.get("claims")
                if not isinstance(claims,dict) or not claims or not set(claims)<=set(analysis["days"]):
                    raise ValueError("申請里程碑未對應")
                result.update(analysis=analysis["label"],claims={k:days(x) for k,x in claims.items()})
        elif kind=="approve":
            plan = next((r for r in rows if r["kind"]=="submit" and r["label"]==v.get("plan")),None)
            if not plan or day(v.get("date"))<plan["date"] or v.get("milestone") not in plan["claims"]:
                raise ValueError("送審版本、日期或里程碑不符")
            result.update(plan=plan["label"],date=day(v["date"]),source=required(v,"source"),
                          milestone=v["milestone"],days=days(v.get("days")))
        else:
            raise ValueError("未知登錄項目")
        result.update(id=f"{pid}-{len(rows)+1}", actor=actor["name"])
        service.extensions._audit(db,"eot_"+kind,result,actor)
        db.execute("INSERT INTO eot_register(project,payload) VALUES(?,?)",(pid,json.dumps(result,ensure_ascii=False)))
    return result


def assessment(rows, month, baseline, milestone, raw, reference, baseline_id=None):
    analysis = next((r for r in reversed(rows) if r["kind"]=="analysis" and r["effective"]<=month),None)
    if not analysis:
        return dict(days=None,net=None,label="未提供",status="未提供")
    value = analysis["days"].get(milestone)
    same = analysis["baseline_id"] == baseline_id if analysis.get("baseline_id") else analysis["baseline"] == baseline
    applies = same and reference and analysis["reference"].get(milestone)==reference
    plan = next((r for r in reversed(rows) if r["kind"]=="submit" and r["analysis"]==analysis["label"]
                 and r["date"][:7]<=month and milestone in r["claims"]),None)
    approval = plan and next((r for r in reversed(rows) if r["kind"]=="approve" and r["plan"]==plan["label"]
                              and r["milestone"]==milestone and r["date"][:7]<=month),None)
    status = f"核定 {approval['days']} 天" if approval else "審查中" if plan else "尚未送審"
    if not applies:
        status+=" · 基準適用性待確認"
    return dict(days=value, net=value+raw if applies and raw is not None and value is not None else None,
                label=analysis["date"]+" "+analysis["label"],status=status,source=analysis["source"],
                baseline=analysis["baseline"],plan=plan,approval=approval)


def enrich(service, pid, milestones, baseline):
    rows = register(service.store,pid)
    events=service.extensions.list_cases(pid)["events"]
    done=closed(rows)
    active=[e for e in events if e["id"] not in done and e.get("workflow") != "註銷"]
    count = len(active)
    assessed=sum(bool(e.get("evaluations")) for e in active)
    for m in milestones:
        for pt in m["history"]:
            d=pt["display"]
            pt["eot"]=assessment(rows,pt["month"],pt.get("baseline_file",baseline),m["id"],
                                 d["schedule_variance_days"],d.get("reference_date"),pt.get("baseline_id"))
            pt["analysis"]=pt["eot"]["label"]
        if m["history"]:
            m["eot"]=m["history"][-1]["eot"] | {"counts":f"本期 {count} 件 · 待評估 {count-assessed} · 已評估 {assessed}"}


def validate_register(db):
    if not db.execute("SELECT 1 FROM eot_register LIMIT 1").fetchone():
        return
    events = {json.loads(r[0])["id"] for r in db.execute("SELECT payload FROM extension_events")}
    refs = {(p,m,v) for p,m,v in db.execute("SELECT project_id,month,version FROM publications")}
    analyses,plans={},{}
    for pid,payload in db.execute("SELECT project,payload FROM eot_register ORDER BY seq"):
        r=json.loads(payload)
        ref=r["ref"]
        if ref["project_id"]!=pid or (pid,ref["month"],ref["version"]) not in refs:
            raise ValueError("展延引用的時程版本不存在")
        ids=set(r["events"]) if "events" in r else {r["event"]} if "event" in r else set()
        if not ids<=events:
            raise ValueError("展延事件引用遺失")
        if r["kind"]=="analysis":
            if compute_dates(r["dates"],r["reference"])!=r["days"]:
                raise ValueError("整體分析天數不符")
            analyses[pid,r["label"]]=ids
        if r["kind"]=="submit":
            if not ids<=analyses[pid,r["analysis"]]:
                raise ValueError("送審分析引用不符")
            plans[pid,r["label"]]=r["claims"]
        if r["kind"]=="approve":
            if r["milestone"] not in plans[pid,r["plan"]]:
                raise ValueError("核定里程碑引用不符")
            days(r["days"])
            required(r,"source")
            day(r["date"])
