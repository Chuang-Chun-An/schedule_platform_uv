"""Calendar-aware forward pass. Publication requires a validated month workbook."""
from datetime import date, timedelta
from graphlib import TopologicalSorter, CycleError
import json
import re
from xml.etree import ElementTree
from .progress import network
from .settings import project_xml


def calendar(xml, uid):
    tree = ElementTree.fromstring(xml)
    for e in tree.iter():
        e.tag = e.tag.split("}")[-1]
    cal = next((c for c in tree.findall("Calendars/Calendar") if uid and c.findtext("UID")==uid), None)
    if cal is None or cal.findall(".//Exception") or cal.findall(".//WorkWeek") or cal.findtext("BaseCalendarUID") not in (None,"-1"):
        raise ValueError("缺工作日曆或包含未支援的例外、繼承或工作週")
    week = {}
    for day in cal.findall("WeekDays/WeekDay"):
        index = int(day.findtext("DayType"))
        if not 1<=index<=7:
            raise ValueError("特殊日曆無法重排")
        if day.findtext("DayWorking")!="1":
            continue
        def seconds(tag):
            h,m,s=map(int,tag.split(":"))
            return h*3600+m*60+s
        intervals = [(seconds(t.findtext("FromTime")),seconds(t.findtext("ToTime")))
                     for t in day.findall("WorkingTimes/WorkingTime")]
        if not intervals or any(a>=b for a,b in intervals) or any(a[1]>b[0] for a,b in zip(intervals,intervals[1:])):
            raise ValueError("工作時間無效")
        week[(index+5)%7]=sum(b-a for a,b in intervals)
    if not week or len(set(week.values()))!=1 or tree.findall("Assignments/Assignment"):
        raise ValueError("僅支援等長工作日且無資源指派")
    return week, next(iter(week.values()))


def forward(xml, draft):
    source = project_xml(xml)
    tasks = source["tasks"]
    uid=source["calendar"]
    week,seconds=calendar(xml,uid)
    cutoff=date.fromisoformat(draft["cutoff"])
    if source.get("minutes_per_day") and int(source["minutes_per_day"])*60!=seconds:
        raise ValueError("每日工時設定與來源日曆不符")
    def shift(d,n):
        if abs(n)>50000:
            raise ValueError("工期過長")
        while d.weekday() not in week:
            d+=timedelta(days=1)
        step=1 if n>0 else -1
        while n:
            d+=timedelta(days=step)
            if d.weekday() in week:
                n-=step
        return d
    def units(value):
        n,r=divmod(value,seconds)
        if r:
            raise ValueError("僅支援整工作日工期與 Lag")
        return n
    edges={i:{link.get("PredecessorUID") for link in t["links"]} for i,t in tasks.items()}
    if any(not pred<=tasks.keys() for pred in edges.values()):
        raise ValueError("前置工項缺漏或指向摘要列：" + ", ".join(i for i,p in edges.items() if not p<=tasks.keys()))
    try:
        order=list(TopologicalSorter(edges).static_order())
    except CycleError as exc:
        raise ValueError("前後置存在循環：" + " → ".join(exc.args[1])) from None
    results={}
    for i in order:
        t=tasks[i]
        if t.get("CalendarUID") not in (None,"-1",uid) or t.get("Manual","0")!="0" or t.get("ConstraintType","0")!="0" or t.get("LevelingDelay","0")!="0":
            raise ValueError(i+" 跨日曆、手動排程、資源平衡或特殊限制尚未支援")
        row=draft["changes"][i]
        actual=date.fromisoformat(row["actual_start"]) if row["actual_start"] else None
        for link in t["links"]:
            if link.get("Type") not in ("0","1","2","3") or link.get("CrossProject")=="1":
                raise ValueError(i+" 不支援的關係")
            if link.get("LagFormat") not in (None,"3","5","7","9","11","35","37","39","41","43") and link.get("LinkLag","0")!="0":
                raise ValueError(i+" 不支援的時距單位")
            try:
                units(int(link.get("LinkLag","0"))*6)
            except (ValueError,TypeError):
                raise ValueError(i+" 時距需為整工作日") from None
        if actual and t.get("Milestone")=="1" and not row["actual_finish"]:
            results[i]=(actual,actual,0,None)
            continue
        if row["actual_finish"]:
            end=date.fromisoformat(row["actual_finish"])
            results[i]=(actual or end,end,0,None)
            continue
        if not t.get("Start") and not actual:
            raise ValueError(i+" 缺工作網圖開始日期")
        first=shift(max(cutoff+timedelta(days=1),actual or date.fromisoformat(t["Start"][:10])),0)
        finish_limit=None
        for link in t["links"]:
            pred_start,pred_end,_,_=results[link["PredecessorUID"]]
            kind=link.get("Type")
            if kind not in ("0","1","2","3") or link.get("CrossProject")=="1":
                raise ValueError(i+" 不支援的關係")
            lag=units(int(link.get("LinkLag","0"))*6)
            anchor=pred_end if kind in ("0","1") else pred_start
            if anchor.weekday() not in week:
                raise ValueError(i+" 非工作日依賴需原 Project 核對")
            if kind in ("1","3"):
                bound=shift(anchor,lag+int(kind=="1" and t.get("Milestone")!="1"))
                first=max(first,bound)
            else:
                bound=shift(anchor,lag)
                finish_limit=max(finish_limit or bound,bound)
        if row.get("expected"):
            raise ValueError(i+" 不可手填預計完成")
        hours=row["remaining"]
        if hours!="":
            n=units(hours*3600)
        elif t.get("Milestone")=="1":
            n=0
        else:
            match=re.fullmatch(r"PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?",t.get("RemainingDuration") or "")
            if not match:
                raise ValueError(i+" 缺剩餘工期")
            h,m,s=(int(x or 0) for x in match.groups())
            n=units(h*3600+m*60+s)
        if (n==0)!=(t.get("Milestone")=="1"):
            raise ValueError(i+" 里程碑或剩餘工期矛盾")
        if finish_limit:
            first=max(first,shift(finish_limit,-max(0,n-1)))
        finish=shift(first,max(0,n-1))
        results[i]=(actual or first,finish,n*seconds/3600,first if n else None)
    return [dict(uid=i,start=str(a),finish=str(b),hours=h,resume=str(e) if e else None) for i,(a,b,h,e) in results.items()]


def compute(store,v,engine=forward):
    pid=v.get("project_id")
    with store.connect() as db:
        db.execute("BEGIN IMMEDIATE")
        _,_,xml,draft,revision,_=network(db,pid)
        values=json.loads(draft)
        if revision!=v.get("revision") or not values.get("cutoff") or set(values["changes"])!=set(project_xml(xml)["tasks"]):
            raise ValueError("請確認截止日並重新保存完整進度")
        result=dict(revision=revision,cutoff=values["cutoff"],rows=engine(xml,values),publishable=False)
        db.execute("UPDATE building_networks SET calculation=? WHERE project_id=?",(json.dumps(result),pid))
    return result
