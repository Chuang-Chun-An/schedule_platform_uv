"""Unpublished edits for an imported building network."""
from datetime import date
import json
from .settings import project_xml

FIELDS = {"actual_start","actual_finish","remaining","expected"}


def network(db, pid):
    row = db.execute("SELECT name,baseline_xml,working_xml,draft,revision,calculation FROM building_networks WHERE project_id=?", (pid,)).fetchone()
    if not row:
        raise ValueError("僅限已匯入的建築工作網圖")
    return row


def editor(store, pid):
    with store.connect() as db:
        name,baseline,working,draft,revision,calculation = network(db,pid)
    base = project_xml(baseline)["tasks"]
    source = project_xml(working)
    values = json.loads(draft)
    rows = []
    for uid,t in source["tasks"].items():
        original = base.get(uid,{})
        fields = dict(actual_start=(t.get("ActualStart") or "")[:10],
                      actual_finish=(t.get("ActualFinish") or "")[:10],remaining="",expected="")
        rows.append(dict(uid=uid,name=t.get("Name"),wbs=t.get("WBS") or t.get("OutlineNumber"),
                         start=t.get("Start"),finish=t.get("Finish"),baseline_start=original.get("Start"),
                         baseline_finish=original.get("Finish"),duration=t.get("RemainingDuration"),
                         values=fields | values.get("changes",{}).get(uid,{})))
    return dict(project_id=pid,name=name,cutoff=values.get("cutoff") or (source["status_date"] or "")[:10],
                revision=revision,rows=rows,calculation=json.loads(calculation) if calculation else None)


def save(store, v):
    pid = v.get("project_id")
    cutoff = date.fromisoformat(v.get("cutoff") or "").isoformat()
    changes = v.get("changes")
    with store.connect() as db:
        db.execute("BEGIN IMMEDIATE")
        _,_,working,_,revision,_ = network(db,pid)
        if revision!=v.get("revision"):
            raise ValueError("工作資料已更新，請重新載入")
        tasks = project_xml(working)["tasks"]
        if not isinstance(changes,dict) or not changes.keys()<=tasks.keys():
            raise ValueError("不得增刪工作網圖工項")
        for uid,row in changes.items():
            if not isinstance(row,dict) or set(row)!=FIELDS:
                raise ValueError("僅可修改進度")
            for key in FIELDS-{"remaining"}:
                if row[key] and date.fromisoformat(row[key]).isoformat()!=row[key]:
                    raise ValueError("日期格式錯誤")
            start,end,hours = row["actual_start"],row["actual_finish"],row["remaining"]
            if start>cutoff or end>cutoff or end and (not start or start>end):
                raise ValueError(uid+" 實際開始、完成及截止日不一致")
            if hours!="" and (type(hours) is not int or hours<0):
                raise ValueError(uid+" 請填非負整數工作小時")
            if end and (hours not in ("",0) or row["expected"] and row["expected"]!=end):
                raise ValueError(uid+" 已完成，請核對剩餘工期或預計日期")
        db.execute("UPDATE building_networks SET draft=?,revision=revision+1,calculation=NULL WHERE project_id=?",
                   (json.dumps(dict(cutoff=cutoff,changes=changes)),pid))
    return editor(store,pid)
