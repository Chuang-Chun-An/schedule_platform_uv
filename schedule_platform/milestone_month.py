"""Monthly manual milestones. Never construct scheduler activities."""
from calendar import monthrange
from datetime import date
from . import site
from .schedule_dates import prior_month
from .store import next_version, preview_key


def days(before, after):
    return (date.fromisoformat(before)-date.fromisoformat(after)).days if before and after else None


def publish(db, store, info, rev, month, cutoff, points, actor, source="逐標填報", **extra):
    pid = info["project_id"]
    snap = dict(id=pid,name=info["name"],month=month,activities=[],source_kind="milestone",
                milestones=points,source_file=source,source_date=cutoff,data_date=cutoff,
                baseline_file="核定里程碑",baseline_count=len(points),wbs_names={},
                final=info["final"],department=info["department"],**extra)
    meta = dict(published_by=actor["name"],published_role=actor["role"],publish_note=source,
                data_date=cutoff,current_project=info["current_project"])
    result, pub = store.commit_snapshot(db,snap,meta,next_version(db,pid,month))
    db.execute("INSERT INTO site_inputs VALUES(?,?,?)",(pub,rev,site.pack({"file":source})))
    return result


def update(service, v, actor):
    pid, month = v["project_id"], site.valid_month(v["month"])
    action = v["action"]
    store = service.store
    with store.connect() as db:
        db.execute("BEGIN IMMEDIATE" if action!="read" else "BEGIN")
        site.authorize(db,pid,actor)
        info = site.registry(db,store,pid)
        rev = site.state(db,store,pid,month=month)
        if rev.get("mode")=="milestone":
            info.update(rev["selection"])
        if not info["active"] or rev.get("mode")!="milestone":
            raise ValueError("僅限里程碑管理月份")
        row = db.execute("""SELECT p.id,p.month,p.payload,i.revision FROM publications p
            JOIN site_inputs i ON p.id=i.publication WHERE project_id=? AND month<=?
            AND is_effective=1 ORDER BY month DESC LIMIT 2""",(pid,month)).fetchall()
        current = row and row[0]["month"]==month
        prior = next((site.unpack(r["payload"]) for r in row if r["month"]==prior_month(month)),{})
        previous = {p["id"]:p["finish"] for p in prior.get("milestones",[])}
        last = site.unpack(row[0]["payload"]) if row else {}
        carried = {p["id"]:p for p in last.get("milestones",[])}
        points = last["milestones"] if current else rev["selection"]["milestones"]
        rows = []
        for p in points:
            old = carried.get(p["id"],{})
            rows.append(dict(id=p["id"],label=p["label"],approved=p["approved"],
                             finish=old.get("finish",""),done=old.get("done",False),
                             note=old.get("note",""),prior=previous.get(p["id"])))
        first = date.fromisoformat(month+"-01")
        cutoff = first.replace(day=monthrange(first.year,first.month)[1]).isoformat()
        draft = db.execute("SELECT payload FROM point_drafts WHERE project_id=? AND month=?",(pid,month)).fetchone()
        saved = site.unpack(draft[0]) if draft else {}
        basis = preview_key([month,site.state(db,store,pid)["revision"],rev["revision"],[r["id"] for r in row],rows],pid,1)
        token = preview_key([basis,saved],pid,1)
        if action=="read":
            valid = saved.get("basis")==basis
            return dict(rows=saved["rows"] if valid else rows, token=token,
                        cutoff=saved["cutoff"] if valid else last["data_date"] if current else cutoff,
                        stale=bool(saved and not valid))
        if v.get("token")!=token:
            raise ValueError("版本已變更，請重新讀取")
        incoming = v["rows"]
        if not isinstance(incoming,list) or len(incoming)!=len(rows):
            raise ValueError("管理清單已變更")
        cutoff = v["cutoff"]
        if date.fromisoformat(cutoff).isoformat()!=cutoff or cutoff[:7]!=month:
            raise ValueError("截止日需屬於指定月份")
        for p,x in zip(rows,incoming):
            if any(p[k]!=x.get(k) for k in ("id","approved","label","prior")):
                raise ValueError(p["id"]+" 唯讀欄已變更")
            if type(x["done"])!=bool or not isinstance(x["note"],str):
                raise ValueError(p["id"]+" 狀態或備註無效")
            p.update(done=x["done"],note=x["note"],finish=x["finish"])
            if action=="draft":
                continue
            try:
                if date.fromisoformat(p["finish"]).isoformat()!=p["finish"] or (p["done"] and p["finish"]>cutoff):
                    raise ValueError()
            except (TypeError,ValueError):
                raise ValueError(p["id"]+" 請填日期，實際完成不得晚於截止日")
            p.update(variance=days(p["approved"],p["finish"]),change=days(p["prior"],p["finish"]))
        if action=="draft":
            data = dict(rows=rows,basis=basis,cutoff=cutoff)
            db.execute("INSERT OR REPLACE INTO point_drafts VALUES(?,?,?)",(pid,month,site.pack(data)))
            return {"token":preview_key([basis,data],pid,1)}
        confirmation = preview_key([token,cutoff,rows],pid,1)
        if action=="preview":
            return dict(confirmation=confirmation,rows=rows)
        if action!="publish" or v.get("confirmation")!=confirmation:
            raise ValueError("請重新檢核")
        if current:
            info.update(final=last["final"])
        result=publish(db,store,info,row[0]["revision"] if current else rev["revision"],month,cutoff,rows,actor)
        db.execute("DELETE FROM point_drafts WHERE project_id=? AND month=?",(pid,month))
    site.refresh(store)
    return result

def lookup(snapshot, registry=None):
    """Comparable endpoints for read models only. Never emitted as activities."""
    if snapshot.get("source_kind")!="milestone":
        return {a["id"]:a for a in snapshot["activities"]}
    mapping=(registry or {}).get("mapping") if (registry or {}).get("mode")!="milestone" else None
    result={}
    for p in snapshot["milestones"]:
        key=mapping.get(p["id"]) if mapping is not None else p["id"]
        if key:
            result[key]=dict(id=key,name=p["label"],finish=p["finish"],baseline_finish=p["approved"],
                baseline_start=None,has_baseline=True,actual_finish=p["finish"] if p["done"] else None,
                status="Completed" if p["done"] else "Not Started",total_float=None,note=p.get("note"))
    return result
