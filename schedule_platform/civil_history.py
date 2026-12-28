"""Read the civil workbook as evidence. Apply only reviewed, point-only projects."""
from collections import defaultdict
from datetime import date, datetime, time
from hashlib import sha256
from pathlib import Path
from decimal import Decimal
from .figures import calculate

from openpyxl import load_workbook

from . import site
from .milestone_month import days, publish

# Workbook item identifiers, never scheduler task IDs.
FINALS = {"DEMO05":"6","DEMO06":"6","DEMO07":"6","示範洞道":"MS10","DEMO08":"4",
          "DEMO09":"1","DEMO10":"MS 1-1","DEMO11":"5","DEMO12":"8"}


# Verified against the adjacent 2025-10 and 2025-11 DEMO10 lists. Preserve column E in origins.
DEMO10_KEYS={f"M{suffix}":f"MS {suffix}" for suffix in
           ("1-1","2-1-1","2-1-2","2-2-1","2-2-2","2-3","2-4","2-5")}


def cell(x):
    return x.date().isoformat() if isinstance(x,datetime) else x.isoformat() if isinstance(x,(date,time)) else x


def preview(path: Path):
    book = load_workbook(path,read_only=True,data_only=True)
    raw, approvals = defaultdict(list),defaultdict(list)
    try:
        figures, gaps = figure_preview(book)
        archive,unmatched=source_rows(book,figures)
        for s in book:
            if not s.title.startswith(("2. ","3. ","4. ")) and not (len(s.title)==4 and s.title.isdigit()):
                continue
            for j,row in enumerate(s.iter_rows(min_row=4,values_only=True),4):
                if len(row)<16 or not isinstance(row[15],(date,datetime)):
                    continue
                origin = dict(sheet=s.title,row=j,values=list(map(cell,row)))
                stamp = cell(row[15])
                pid=row[2] if s.title.startswith("2. ") else row[3]
                if pid:
                    archive[pid,stamp[:7]].append(origin)
                if s.title.startswith("2. "):
                    approvals[row[2],stamp].append(origin)
                elif row[3] in FINALS:
                    key=str(row[4]).strip()
                    if pid=="DEMO10" and stamp<"2025-11":
                        key=DEMO10_KEYS.get(key,key)
                    raw[pid,stamp,key].append(origin)
    finally:
        book.close()
    items,issues,changes = defaultdict(list),[],[]
    for (pid,stamp,key),sources in raw.items():
        values=sources[0]["values"]
        reason=""
        if any(any(source["values"][i]!=values[i] for i in (5,8,10,13)) for source in sources):
            reason="重複來源不符"
        notes=list(dict.fromkeys(str(s["values"][14]) for s in sources if s["values"][14]))
        if len(notes)>1:
            reason="備註衝突"
        approved,finish=values[8],values[10]
        evidence=approvals[pid,stamp]
        if key==FINALS[pid] and evidence:
            dates=[r["values"][7] for r in evidence]
            if all(dates) and (len(set(dates))==1 or approved==max(dates)):
                if approved!=max(dates) and (pid, key) in {("DEMO07","6"),("DEMO11","5")} and (values[17]=="預估版" or (pid,stamp)==("DEMO07","2026-06-30")):
                    changes.append([pid,stamp,key,approved,max(dates),finish])
                    approved=max(dates)
            else:
                reason="核定竣工點待核對"
        elif len(values)>17 and values[17]=="預估版" and values[13]!="是":
            reason="核定日期待核對"
        if not approved or not finish or values[13] not in ("是","否"):
            reason="核定日、預估日或狀態不完整"
        if reason:
            issues.append([pid,stamp,key,reason])
        items[pid,stamp].append(dict(id=key,label=str(values[5]),approved=approved,
            finish=finish,done={"是":True,"否":False}.get(values[13]),note="\n".join(notes),
            origins=sources,issue=reason,variance=None if reason else days(approved,finish)))
    return dict(sources=archive,unmatched=unmatched,figures=figures,gaps=gaps,items=items,issues=issues,changes=changes,approvals=approvals,
                digest=sha256(path.read_bytes()).hexdigest(),file=path.name)


def apply_history(service, report, pid, actor, confirmation, *, project_id=None):
    """Caller confirms the reviewed workbook hash and selected project."""
    if confirmation!=report["digest"] or pid not in FINALS:
        raise ValueError("請確認來源及工程")
    store=service.store
    dates=sorted(d for p,d in report["items"] if p==pid)
    if not dates or len({d[:7] for d in dates})!=len(dates):
        raise ValueError("資料月份缺漏或重複")
    target = project_id or pid
    with store.connect() as db:
        db.execute("BEGIN IMMEDIATE")
        site.authorize(db,target,actor)
        info=site.registry(db,store,target)
        rev=site.state(db,store,target)
        if info["mode"]!="milestone" or not info["active"] or target!=pid and pid not in info["name"]:
            raise ValueError("請先確認里程碑模式及最終點")
        count=0
        previous={}
        for stamp in dates:
            points=report["items"][pid,stamp]
            month=stamp[:7]
            if info["final"]!=FINALS[pid] or not any(p["id"]==info["final"] for p in points):
                raise ValueError(month+" 最終點不符，請確認對應")
            old=db.execute("SELECT payload FROM publications WHERE project_id=? AND month=? AND is_effective=1",(target,month)).fetchone()
            from .schedule_dates import prior_month
            if any(p["issue"] for p in points):
                continue
            for p in points:
                p["prior"]=previous.get((prior_month(month),p["id"]))
                p["change"]=days(p["prior"],p["finish"])
                previous[month,p["id"]]=p["finish"]
            if old:
                if site.unpack(old[0]).get("import_hash")!=confirmation:
                    raise ValueError(month+" 已有其他來源，不覆寫")
                continue
            publish(db,store,info,rev["revision"],month,stamp,points,actor,report["file"],
                    import_hash=confirmation,source_approvals=report["approvals"][pid,stamp])
            count+=1
    site.refresh(store)
    return count

def figure_preview(book):
    """202611 company layout. Match the complete key, including the Excel date."""
    def records(index, first):
        sheet=book.worksheets[index]
        for n,row in enumerate(sheet.iter_rows(min_row=first,values_only=True),first):
            yield row,dict(sheet=sheet.title,row=n,values=list(map(cell,row)))
    totals={r[1]:s for r,s in records(1,4) if r[1] and r[2]}
    costs={r[0]:s for r,s in records(10,4) if r[0] and r[1]}
    result,gaps={},[]
    for row,origin in records(2,4):
        if not isinstance(row[10],date) or not row[3]:
            continue
        pid,month=row[3],cell(row[10])[:7]
        origins=[origin]
        def percent(x):
            if isinstance(x,(float,int)):
                return format(Decimal(str(x))*100,"f")
            gaps.append([pid,month,"進度待核",origin["row"]])
        raw=dict(construction=percent(row[5]),cost=percent(row[4]))
        if month=="2026-11":
            total,cost=totals.get(row[2]),costs.get(row[2])
            if not total or not cost or total["values"][2]!=pid:
                gaps.append([pid,month,"標別對應待核"])
                continue
            origins.extend([total,cost])
            t,c=total["values"],cost["values"]
            if c[3]!=row[4] or t[11]!=row[5]:
                gaps.append([pid,month,"進度不同",row[2]])
                continue
            raw.update(edition=t[3],original=t[4],adjustment=t[5],amount=t[6])
        if (pid,month) in result:
            raise ValueError(f"{pid} {month} 進度重複")
        result[pid,month]=dict(calculate(raw),origins=origins)
    return result,gaps

def source_rows(book,figures):
    """Index by original project and month. Do not mix independent right-hand tables."""
    known={p for p,m in figures}
    archive=defaultdict(list)
    unknown=[]
    for i,s in enumerate(book):
        if i in (2,3,4,5,6,7,8):
            continue
        start,col={0:(2,2),1:(4,2),9:(3,2),10:(4,0),11:(2,1)}[i]
        group=None
        for n,r in enumerate(s.iter_rows(min_row=start,values_only=True),start):
            pid=r[col]
            if not pid:
                continue
            if i==10:
                pid=str(pid).removesuffix("46356")
            if i==1 and n in (19,20,21):
                pid="DEMO07"
            elif pid not in known:
                unknown.append([s.title,n,str(pid),list(map(cell,r[:6]))])
                continue
            if i==11:
                group=r[0] or group
            m=cell(r[1])[:7] if i==0 and isinstance(r[1],date) else "2026-11"
            archive[pid,m].append(dict(sheet=s.title,row=n,group=group,
                    values=list(map(cell,r[:6] if i in (9,10) else r))))
    for (pid,m),r in figures.items():
        archive[pid,m].append(r["origins"][0])
    return archive,unknown


def save_sources(service,report,name,target,actor):
    """Attach evidence separately so even unresolved months are searchable."""
    from .governance import GovernanceStore, require_permission
    require_permission(actor,"manage")
    rows=0
    with service.store.connect() as db:
        db.execute("BEGIN IMMEDIATE")
        site.authorize(db,target,actor)
        for (pid,m),items in report["sources"].items():
            if pid!=name:
                continue
            raw=dict(file=report["file"],digest=report["digest"],rows=items,
                     issues=[r for r in report["issues"] if r[0]==pid and r[1][:7]==m],
                     corrections=[r for r in report["changes"] if r[0]==pid and r[1][:7]==m])
            changed=db.execute("INSERT OR IGNORE INTO civil_sources VALUES(?,?,?,?)",
                (target,m,report["digest"],site.pack(raw))).rowcount
            rows+=changed
            fig=report["figures"].get((pid,m))
            if not fig or not changed:
                continue
            if db.execute("SELECT 1 FROM civil_figures WHERE project_id=? AND month=?",(target,m)).fetchone():
                raise ValueError(f"{target} {m} 已有基本資料，請核對")
            payload=dict(fig,source=report["file"],digest=report["digest"])
            db.execute("INSERT INTO civil_figures VALUES(?,?,?,?,?,?)",
                       (target,m,1,site.pack(payload),actor["name"],site._now()))
        if rows:
            GovernanceStore._record(db,"Civil.import",target,actor,dict(months=rows,digest=report["digest"]))
    return rows
