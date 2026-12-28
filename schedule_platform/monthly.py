"""Explicit preview and atomic publish of user-uploaded monthly reports."""
import base64
from calendar import monthrange
from datetime import date
from . import site, month_sheet, project_trial, baseline_store
from .analytics import quality
from .schedule_dates import prior_month
from .wbs_overview import groups, period, compare
from .display import activity_projection
from .store import preview_key, next_version
from .sources import Schedule, SnapshotLoader, assemble, validate


def receipt(service, v, actor):
    """Recover a lost acknowledgement, including after a later republication."""
    pid, month = v["project_id"], v["month"]
    token = v.get("confirmation")
    if not isinstance(token, str) or len(token)!=64:
        raise ValueError("缺少發布確認識別")
    with service.store.connect() as db:
        site.authorize(db,pid,actor)
        for row in db.execute("""SELECT p.version,p.is_effective,p.published_at,i.payload
                FROM site_inputs i JOIN publications p ON p.id=i.publication
                WHERE p.project_id=? AND p.month=? ORDER BY p.version DESC""",(pid,month)):
            if site.unpack(row["payload"]).get("confirmation")==token:
                return dict(found=True,version=row["version"],active=bool(row["is_effective"]),
                            published_at=row["published_at"])
    return dict(found=False)


def gap_basis(db, store, pid, month, mode):
    """Use a proven prior closing state, never the latest working network."""
    sql = """SELECT p.id,p.month,p.version,p.payload,i.revision,b.digest
             FROM publications p LEFT JOIN site_inputs i ON i.publication=p.id
             LEFT JOIN publication_baselines b ON b.publication=p.id
             WHERE p.project_id=? AND p.is_effective=1 AND p.month {} ?
             ORDER BY p.month {} LIMIT 1"""
    before=db.execute(sql.format("<","DESC"),(pid,month)).fetchone()
    after=db.execute(sql.format(">","ASC"),(pid,month)).fetchone()
    if not before or not after or not before["digest"] or before["digest"]!=after["digest"]:
        raise ValueError("無法補報，前後月缺少一致的獨立基準，請核對歷史來源")
    refs=[dict(month=r["month"],version=r["version"]) for r in (before,after)]
    if mode=="platform":
        if not before["revision"] or not after["revision"]:
            raise ValueError("缺少前後期 Project 工作修訂")
        prior=site.state(db,store,pid,before["revision"])
        data=site.state(db,store,pid,after["revision"])
        if prior["xml"]!=data["xml"] or prior["baseline"]!=data["baseline"]:
            raise ValueError("前後期網圖不同，無法自動還原缺月範本")
        saved=site.unpack(before["payload"])["activities"]
        closing={a["id"]:dict(actual_start=a["actual_start"] or "",actual_finish=a["actual_finish"] or "",
                              original=a["original_duration"],remaining=a["remaining_duration"]) for a in saved}
        if closing!=data["progress"]:
            raise ValueError("前期實績與後期填報起點不同，請核對前期重發資料")
    else:
        data=site.state(db,store,pid,before["revision"]) if before["revision"] else dict(
            pid=pid,owner="scheduler",xml=None,baseline=None,file="",revision=0,progress={})
    return data,refs,before


def context(db, service, v, actor):
    pid, month = v["project_id"],v["month"]
    first=date.fromisoformat(month+"-01")
    if first.isoformat()[:7]!=month:
        raise ValueError("月份格式錯誤")
    site.authorize(db,pid,actor)
    current=site.state(db,service.store,pid)
    info=site.registry(db,service.store,pid)
    if info["mode"]=="milestone" or month < info.get("switch",""):
        raise ValueError("此月份請使用里程碑填報")
    if not info["active"]:
        raise ValueError("工程已停用")
    version=next_version(db,pid,month)
    latest=db.execute("SELECT MAX(month) FROM publications WHERE project_id=?",(pid,)).fetchone()[0]
    old=db.execute("""SELECT p.id,p.payload,i.revision,b.digest
                       FROM publications p LEFT JOIN site_inputs i ON i.publication=p.id
                       LEFT JOIN publication_baselines b ON b.publication=p.id
                       WHERE project_id=? AND month=? AND is_effective=1""",
                   (pid,month)).fetchone()
    historical=bool(latest and latest>month)
    refs=[]
    basis=old
    if historical and not old:
        data,refs,basis=gap_basis(db,service.store,pid,month,info["mode"])
    else:
        data=site.state(db,service.store,pid,old["revision"]) if old and old["revision"] else current
    if old and not old["revision"] and not old["digest"]:
        raise ValueError("舊月缺可驗證的基準")
    cutoff=v.get("cutoff") or first.replace(day=monthrange(first.year,first.month)[1]).isoformat()
    if date.fromisoformat(cutoff).isoformat()!=cutoff or cutoff[:7]!=month:
        raise ValueError("截止日需屬於指定月份")
    key=(month,cutoff,preview_key([current["revision"],data["revision"],info,latest,refs,old["id"] if old else None],pid,version))
    return info,data,key,version,old,historical,current,refs,basis


def template(service,v,actor):
    with service.store.connect() as db:
        db.execute("BEGIN")
        info,data,key,*_=context(db,service,v,actor)
    if info["mode"]!="platform":
        raise ValueError("P6 工程請上傳 XER")
    return month_sheet.workbook(data,key)


def prepare(db,service,v,ctx):
    info,data,key,version,old,historical,current,refs,basis=ctx
    pid,month=data["pid"],key[0]
    file=v["file"]
    if not isinstance(file,str) or not file or len(file)>255 or "/" in file or "\\" in file:
        raise ValueError("請提供來源檔名")
    project=dict(info,id=pid,baseline_file=data["file"])
    progress={}
    if info["mode"]=="platform":
        if not file.lower().endswith(".xlsx"):
            raise ValueError("月報請上傳 Excel，修訂 XML 請至工程設定")
        progress=month_sheet.parse(base64.b64decode(v["content"],validate=True),data,key)
        trial=project_trial.activities(data["xml"],progress,key[1])
        source=Schedule(pid,file,trial,None)
        base=Schedule(pid,data["file"],project_trial.activities(data["baseline"]))
        kind,base_kind="project","xml"
    else:
        if not file.lower().endswith(".xer"):
            raise ValueError("P6 月報請上傳 XER")
        kind="xer"
        source=site.read_xer(pid,v["content"],False)
        if refs and not source.data_date:
            raise ValueError("歷史補報須提供可辨識當月的 XER 資料日期")
        if source.data_date and source.data_date[:7]!=month:
            raise ValueError("XER 資料日期與月份不符")
        if basis and basis["digest"]:
            saved=baseline_store.read(db,pid,basis["digest"])
            project["baseline_file"]=site.unpack(basis["payload"])["baseline_file"]
            base=Schedule(pid,project["baseline_file"],saved["activities"],names=saved["names"])
            base_kind=saved["kind"]
        elif data["baseline"]:
            base=site.read_xer(pid,data["baseline"],True)
            base_kind="xer"
        else:
            cfg=next(p for p in service.catalog["projects"] if p["id"]==pid)
            base_kind,base=SnapshotLoader().read(service.store.root,cfg)
            project["baseline_file"]=cfg["baseline_file"]
    validate(source,pid,source.reference)
    validate(base,pid,base.reference)
    ref=dict(month=month,file=file,source_date=source.data_date or key[1])
    snapshot=assemble(project,ref,kind,source,base_kind,base)
    snapshot["report_cutoff"]=key[1]
    snapshot["gap_basis"]=refs
    return snapshot,progress


def wbs_changes(activities: list, prior: list | None) -> list[dict]:
    """Compare completed ranges only when the WBS membership matches."""
    current = groups(activities)
    previous = groups(prior or [])
    changes = []
    for path in sorted(current.keys() | previous.keys()):
        rows, old = current.get(path, {}), previous.get(path, {})
        finish = period(rows)["finish"]["date"]
        before = period(old)["finish"]["date"]
        reason = None
        if prior is None:
            reason = "上月無正式版"
        elif rows.keys() != old.keys():
            reason = "範圍異動"
        elif not finish or not before:
            reason = "無可比完成日"
        changes.append(dict(path=path, finish=finish, prior_finish=before, reason=reason,
                            change_days=None if reason else compare(before, finish)))
    return changes


def submit(service,v,actor):
    store=service.store
    confirm=v.get("confirmation")
    with store.connect() as db:
        db.execute("BEGIN IMMEDIATE" if confirm else "BEGIN")
        ctx=context(db,service,v,actor)
        info,data,key,version,old,historical,current,refs,basis=ctx
        pid,month=data["pid"],key[0]
        snapshot,progress=prepare(db,service,v,ctx)
        report=quality(snapshot)
        if report["summary"]["errors"]:
            raise ValueError("月報品質檢查失敗："+str([r for r in report["issues"] if r["severity"]=="error"]))
        prior = db.execute("""SELECT id,month,version,payload FROM publications
                              WHERE project_id=? AND month=? AND is_effective=1""",
                           (pid, prior_month(month))).fetchone()
        token=preview_key([key,v["content"],snapshot,prior["id"] if prior else None],pid,version)
        if not confirm:
            prior_rows = site.unpack(prior["payload"])["activities"] if prior else None
            from .milestone_month import lookup
            prior_by_id=lookup(site.unpack(prior["payload"]),info) if prior else {}
            existing=site.unpack(old["payload"])["activities"] if old else []
            current_ids={a["id"] for a in snapshot["activities"]}
            previous={a["id"]:a for a in existing}
            active=db.execute("SELECT version FROM publications WHERE id=?",(old["id"],)).fetchone()[0] if old else None
            return dict(confirmation=token,active_version=active,gap_basis=refs,
                        added=len(current_ids-previous.keys()) if old else None,
                        removed=len(previous.keys()-current_ids) if old else None,project_id=pid,month=month,version=version,quality=report,
                        file=v["file"],data_date=snapshot["data_date"],baseline=snapshot["baseline_file"],
                        baseline_id=snapshot["baseline_id"], historical=historical,
                        new_count=sum(not a["has_baseline"] for a in snapshot["activities"]),
                        prior_ref=dict(month=prior["month"],version=prior["version"]) if prior else None,
                        wbs_changes=wbs_changes(snapshot["activities"],prior_rows),
                        milestones=[dict(id=a["id"],name=a["name"],
                                         prior_change_days=activity_projection(a,prior_by_id.get(a["id"]))["monthly_change_days"],
                                         **activity_projection(a,previous.get(a["id"])))
                                    for a in snapshot["activities"] if a["is_milestone"]])
        if confirm!=token:
            raise ValueError("資料、基準或版本已變更，請重新檢查")
        note=v.get("note","")
        if not isinstance(note,str) or len(note)>2000:
            raise ValueError("備註長度不正確")
        metadata=dict(published_by=actor["name"],publish_note=note,current_project=info["current_project"],
                      data_date=snapshot["data_date"],published_role=actor["role"])
        result,pub=store.commit_snapshot(db,snapshot,metadata,version)
        revision=data["revision"] or site.append(db,data)
        db.execute("INSERT INTO site_inputs VALUES(?,?,?)",(pub,revision,site.pack(dict(file=v["file"],content=v["content"],key=key,confirmation=confirm))))
        if not historical and progress:
            if current["xml"]!=data["xml"]:
                raise ValueError("工作網圖已修訂，無法以舊結構覆蓋目前進度")
            site.append(db,dict(current,progress=progress))
    site.refresh(store)
    return result
