"""Project XML to the same activity contract used by published P6 snapshots."""
from collections import defaultdict
from .data import normalize_activities
from .settings import project_xml
from .reschedule import calendar,forward


def activities(xml: str, changes=None, cutoff=None):
    source = project_xml(xml)
    tasks = source["tasks"]
    results = {}
    if changes is not None:
        _,seconds = calendar(xml,source["calendar"])
        draft = {uid:dict(r,remaining=r["remaining"]*seconds/3600) for uid,r in changes.items()}
        results = {r["uid"]:r for r in forward(xml,dict(cutoff=cutoff,changes=draft))}
    pred,succ=defaultdict(list),defaultdict(list)
    for uid,t in tasks.items():
        for edge in t["links"]:
            prev=edge.get("PredecessorUID","")
            kind={"0":"FF","1":"FS","2":"SF","3":"SS"}.get(edge.get("Type"),"?")
            lag=int(edge.get("LinkLag","0"))*6/seconds if results else 0
            desc=":"+kind+(f"{lag:+g}" if lag else "")
            pred[uid].append(prev+desc)
            succ[prev].append(uid+desc)
    rows=[]
    for uid,t in tasks.items():
        r = (changes or {}).get(uid,{})
        result = results.get(uid,{})
        a,b=r.get("actual_start"),r.get("actual_finish")
        mile=t.get("Milestone")=="1"
        finished=bool(b or (mile and a))
        start_mile=mile and (bool(a and not b) or not pred[uid] and not b)
        row = dict(task_code=uid, task_name=t.get("Name"), wbs_path=t.get("WBS") or t.get("OutlineNumber"),
                   task_type="TT_Mile" if start_mile else "TT_FinMile" if mile else "TT_Task",
                   start_date=None if mile and not start_mile else result.get("start") or (t.get("Start") or "")[:10],
                   end_date=None if start_mile else result.get("finish") or (t.get("Finish") or "")[:10],
                   act_start_date=a,act_end_date=b, target_drtn_hr_cnt=r.get("original"),
                   remain_drtn_hr_cnt=r.get("remaining"), perfm_complete_pct=100 if finished else None if a else 0,
                   status_code="Completed" if finished else "In Progress" if a else "Not Started",
                   pred_details=", ".join(pred[uid]),succ_details=", ".join(succ[uid]))
        if result.get("resume"):
            row.update(remaining_start=result["resume"],remaining_finish=result["finish"],remaining_source="Project 月報試排")
        rows.append(row)
    return normalize_activities(rows,[],[])
