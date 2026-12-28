"""Versioned site inputs. Only committed publications enter the read catalog."""
from __future__ import annotations

import base64
import json
import re
import zlib
from xml.etree import ElementTree as ET
from pathlib import Path
from tempfile import TemporaryDirectory

from .governance import GovernanceStore, require_permission, _now
from .settings import project_xml, save_settings, validate_selection, source_settings
from .sources import XerAdapter, SnapshotLoader, validate
from .store import preview_key

SCHEMA = """
CREATE TABLE IF NOT EXISTS site_revisions(
 id INTEGER PRIMARY KEY, project_id TEXT NOT NULL, owner TEXT NOT NULL, payload BLOB NOT NULL);
CREATE INDEX IF NOT EXISTS site_latest ON site_revisions(project_id,id);
CREATE TABLE IF NOT EXISTS eot_opening(project_id TEXT PRIMARY KEY, revision INTEGER, days INTEGER, original TEXT, approved TEXT);
CREATE TABLE IF NOT EXISTS civil_notes(
 project_id TEXT NOT NULL,month TEXT NOT NULL,revision INTEGER NOT NULL,note TEXT NOT NULL,
 operator TEXT NOT NULL,at TEXT NOT NULL,PRIMARY KEY(project_id,month,revision));
CREATE TABLE IF NOT EXISTS civil_sources(
 project_id TEXT NOT NULL,month TEXT NOT NULL,digest TEXT NOT NULL,payload BLOB NOT NULL,
 PRIMARY KEY(project_id,month,digest));
CREATE TABLE IF NOT EXISTS civil_figures(
 project_id TEXT NOT NULL,month TEXT NOT NULL,version INTEGER NOT NULL,payload BLOB NOT NULL,
 operator TEXT NOT NULL,at TEXT NOT NULL,PRIMARY KEY(project_id,month,version));
CREATE TABLE IF NOT EXISTS point_drafts(
 project_id TEXT,month TEXT, payload BLOB NOT NULL, PRIMARY KEY(project_id,month));
CREATE TABLE IF NOT EXISTS site_inputs(
 publication INTEGER PRIMARY KEY REFERENCES publications(id), revision INTEGER NOT NULL REFERENCES site_revisions(id),
 payload BLOB NOT NULL);
"""


def pack(value: dict) -> bytes:
    return zlib.compress(json.dumps(value, ensure_ascii=False, allow_nan=False).encode())


def unpack(value: bytes) -> dict:
    return json.loads(zlib.decompress(value))


def authorize(db, pid: str, actor: dict) -> None:
    require_permission(actor, "publish")
    row = db.execute("SELECT owner FROM site_revisions WHERE project_id=? ORDER BY id DESC LIMIT 1", (pid,)).fetchone()
    if actor["role"] not in ("admin", row[0] if row else "scheduler"):
        raise PermissionError("目前工程所無權變更此工程")


def refresh(store) -> None:
    """Merge uploaded month references without mutating the source catalog."""
    with store.connect() as db:
        projects = {p["id"]: p for p in store.catalog["projects"]}
        for pid, name, settings, month, file, stamp in db.execute("""
                SELECT p.project_id,m.name,s.settings,p.month,p.source_file,p.data_date
                FROM publications p JOIN site_inputs i ON i.publication=p.id
                JOIN managed_projects m USING(project_id) LEFT JOIN schedule_settings s USING(project_id)
                WHERE p.is_effective=1 ORDER BY p.month"""):
            sel = json.loads(settings or '{}')
            p = projects.get(pid) or dict(id=pid, name=name, milestones=sel.get("milestones", []),
                    baseline_file="獨立基準", snapshots=[], site=True)
            sources = {s["month"]:s for s in p["snapshots"]}
            if month not in sources or sources[month].get("uploaded"):
                sources[month] = dict(month=month, file=file, source_date=stamp, uploaded=True)
            projects[pid] = dict(p, snapshots=sorted(sources.values(), key=lambda s:s["month"]))
        store.catalog["projects"] = list(projects.values())


def state(db, store, pid: str, revision=None, *, month=None) -> dict:
    row = db.execute("SELECT * FROM site_revisions WHERE project_id=? AND (? IS NULL OR id=?) ORDER BY id DESC LIMIT 1",
                     (pid, revision, revision)).fetchone()
    if row:
        result = dict(unpack(row["payload"]), revision=row["id"], owner=row["owner"])
        if month and result.get("switch") and month < result["switch"]:
            return state(db, store, pid, result["previous_revision"])
        return result
    if revision:
        raise ValueError("找不到工作網圖修訂")
    old = db.execute("SELECT * FROM building_networks WHERE project_id=?", (pid,)).fetchone()
    if old:
        return dict(pid=pid, xml=old["working_xml"], baseline=old["baseline_xml"],
                    file="原始基準.xml", owner="scheduler", revision=0, progress={})
    if any(p["id"] == pid for p in store.catalog["projects"]):
        return dict(pid=pid, xml=None, baseline=None, file="", owner="scheduler", revision=0, progress={})
    raise ValueError("工程不存在")


def append(db, data: dict) -> int:
    return db.execute("INSERT INTO site_revisions(project_id,owner,payload) VALUES(?,?,?)",
          (data["pid"], data["owner"], pack(data))).lastrowid


def read_xer(pid: str, content: str, baseline: bool):
    if not isinstance(content, str):
        raise ValueError("請選取 P6 XER")
    with TemporaryDirectory() as folder:
        path = Path(folder)/("baseline.xer" if baseline else "monthly.xer")
        path.write_bytes(base64.b64decode(content, validate=True))
        return XerAdapter().read(pid, str(path), baseline=baseline)


def registry(db, store, pid: str) -> dict:
    row = db.execute("SELECT * FROM managed_projects WHERE project_id=?", (pid,)).fetchone()
    old = db.execute("SELECT settings FROM schedule_settings WHERE project_id=?", (pid,)).fetchone()
    if row:
        info = dict(row)
    else:
        info = dict(name=db.execute("SELECT name FROM building_networks WHERE project_id=?", (pid,)).fetchone()[0],
                    active=True, current_project=pid, responsible="")
    config = json.loads(old[0]) if old else source_settings(next(p for p in store.catalog["projects"] if p["id"]==pid))
    return dict(info, **config)


def list_sites(service, actor: dict) -> list:
    store = service.store
    result = []
    with store.connect() as db:
        for (pid,) in db.execute("SELECT project_id FROM managed_projects UNION SELECT project_id FROM building_networks"):
            try:
                authorize(db, pid, actor)
            except PermissionError:
                continue
            info = registry(db, store, pid)
            rev = db.execute("SELECT MAX(id) FROM site_revisions WHERE project_id=?", (pid,)).fetchone()[0]
            result.append(dict(info, id=pid, revision=rev or 0))
    return result


def calendar_signature(xml: str):
    root = ET.fromstring(xml)
    for node in root.iter():
        node.tag = node.tag.split("}")[-1]
    return (root.findtext("CalendarUID"),[ET.tostring(c) for c in root.findall("Calendars/Calendar")])


def valid_month(month):
    if not isinstance(month,str) or not re.fullmatch(r"[1-9][0-9]{3}-(0[1-9]|1[0-2])",month):
        raise ValueError("月份格式錯誤")
    return month


def manual_points(rows):
    from datetime import date
    if not isinstance(rows,list) or not rows:
        raise ValueError("請建立里程碑")
    result, keys = [], set()
    for row in rows:
        if not isinstance(row,dict) or not all(isinstance(row.get(k),str) and row[k].strip() for k in ("id","label","approved")):
            raise ValueError("請填寫代碼、名稱及核定日")
        key = row["id"].strip()
        if key in keys:
            raise ValueError("里程碑代碼重複")
        keys.add(key)
        if date.fromisoformat(row["approved"]).isoformat()!=row["approved"]:
            raise ValueError("核定日期格式錯誤")
        result.append(dict(id=key,label=row["label"].strip(),approved=row["approved"],tag=None))
    return result


def initial_final(candidates):
    if not candidates or any(not p.get("approved") for p in candidates):
        return None
    latest = max(p["approved"] for p in candidates)
    ids = [p["id"] for p in candidates if p["approved"] == latest]
    return ids[0] if len(ids)==1 else None


def setup(service, v: dict, actor: dict) -> dict:
    store = service.store
    pid, action = v.get("project_id"), v.get("action")
    if not isinstance(pid, str) or not re.fullmatch(r"[a-zA-Z0-9一-鿿][a-zA-Z0-9一-鿿_.-]{0,79}", pid):
        raise ValueError("工程代碼格式錯誤")
    if action not in ("create","revise","baseline","settings","upgrade"):
        raise ValueError("不明工程操作")
    content = v.get("content")
    with store.connect() as db:
        db.execute("BEGIN IMMEDIATE")
        require_permission(actor, "publish")
        if action=="create":
            if db.execute("SELECT 1 FROM managed_projects WHERE project_id=? UNION SELECT 1 FROM building_networks WHERE project_id=?", (pid,pid)).fetchone():
                raise ValueError("工程代碼已存在")
            mode = v.get("mode")
            if mode not in ("platform","external","milestone"):
                raise ValueError("請指定里程碑、Project XML 或 P6 XER")
            info = dict(name="", milestones=[], mode=mode)
            data = dict(pid=pid, xml=content if mode=="platform" else None, revision=0,
                        progress={}, owner="site_b" if actor["role"]=="site_b" else "scheduler")
        else:
            authorize(db,pid,actor)
            info = registry(db,store,pid)
            data = state(db,store,pid)
            mode = info["mode"]
            if action == "upgrade":
                target = v.get("mode")
                if mode != "milestone" or target not in ("external", "platform"):
                    raise ValueError("僅可從里程碑管理升級為網圖管理")
                switch = valid_month(v.get("switch"))
                if db.execute("SELECT 1 FROM publications WHERE project_id=? AND month>=?", (pid,switch)).fetchone():
                    raise ValueError("切換月份不得覆蓋已發布時程")
                mode = target
                data.update(previous_revision=data["revision"], switch=switch,
                            xml=content if target=="platform" else None)
            elif v.get("mode", mode) != mode or (mode=="milestone" and action!="settings"):
                raise ValueError("工程模式不符，請使用升級流程")
        name = v.get("name",info["name"])
        if not isinstance(name,str):
            raise ValueError("工程名稱格式錯誤")
        name = name.strip()
        if not name or len(name)>200:
            raise ValueError("請填工程名稱")
        if mode=="platform" and action=="create" and not data["xml"]:
            raise ValueError("請上傳 Project XML")
        prior_xml=data["xml"]
        old = project_xml(prior_xml)["tasks"] if prior_xml else {}
        if action in ("create","baseline","upgrade") and mode != "milestone":
            if not content or not isinstance(v.get("file",""),str):
                raise ValueError("未提供獨立基準")
            data.update(baseline=content, file=v.get("file") or "獨立基準")
        if action=="revise":
            if mode!="platform":
                raise ValueError("僅 Project 可修訂 XML")
            data["xml"]=content
        if mode=="milestone":
            if content:
                raise ValueError("里程碑管理不接受網圖檔案")
            points = manual_points(v.get("points", info.get("points")))
            dates={p["id"]:p["approved"] for p in points}
            if any(dates.get(p["id"])!=p["approved"] for p in info.get("points",[])):
                raise ValueError("既有點須保留，核定日期僅可透過展延核定更新")
            base = available = {p["id"]:p["label"] for p in points}
            data.update(points=points, baseline=None, file="核定里程碑")
        elif mode=="platform":
            tasks = project_xml(data["xml"])["tasks"]
            base = project_xml(data["baseline"])["tasks"]
            if action == "baseline":
                working_id = project_xml(data["xml"]).get("guid")
                candidate_id = project_xml(content).get("guid")
                if working_id and candidate_id and working_id != candidate_id:
                    raise ValueError("Project XML 工程 GUID 與工作網圖不符，請核對工程")
                from .project_trial import activities
                from .sources import Schedule
                validate(Schedule(pid, data["file"], activities(content)), pid, data["file"])
            for key,row in base.items():
                if not row.get("Start") and not row.get("Finish"):
                    raise ValueError(key+" 基準缺開始及完成日期")
            available = {k:t.get("Name") or k for k,t in tasks.items()}
            if action=="revise":
                for k,prior in old.items():
                    saved = data["progress"].get(k,{})
                    if saved.get("actual_start") or saved.get("actual_finish") or prior.get("ActualStart") or prior.get("ActualFinish"):
                        if k not in tasks or prior.get("Name")!=tasks[k].get("Name"):
                            raise ValueError(k+" 已有實績，對應不明，請核對 XML")
                        for tag,field in (("ActualStart","actual_start"),("ActualFinish","actual_finish")):
                            value = saved.get(field) or (prior.get(tag) or "")[:10]
                            if value and (tasks[k].get(tag) or value)[:10]!=value:
                                raise ValueError(k+" 實績不符")
                            if value and not saved and not tasks[k].get(tag):
                                raise ValueError(k+" 修訂缺原有實績")
                data["progress"]={k:r for k,r in data["progress"].items() if k in tasks and
                                  (r["actual_start"] or r["actual_finish"] or old[k].get("Duration")==tasks[k].get("Duration"))}
        else:
            if data["baseline"]:
                source = read_xer(pid,data["baseline"],True)
                if action in ("create", "baseline", "upgrade"):
                    validate(source, pid, source.reference)
                    for row in source.activities:
                        if not row["start"] and not row["finish"]:
                            raise ValueError(row["id"]+" 基準缺開始及完成日期")
            else:
                source = SnapshotLoader().read(store.root,next(p for p in store.catalog["projects"] if p["id"]==pid))[1]
            base = available = {r["id"]:r["name"] for r in source.activities}
            latest = db.execute("SELECT payload FROM publications WHERE project_id=? ORDER BY month DESC,version DESC LIMIT 1",(pid,)).fetchone()
            if latest:
                available = available | {a["id"]:a["name"] for a in unpack(latest[0])["activities"]}
        previous = old if action=="revise" else available
        changes = dict(added=sorted(available.keys()-previous.keys()), removed=sorted(previous.keys()-available.keys()),
                       unmatched=sorted(available.keys()-base.keys()),
                       changed=[k for k in old.keys() & available.keys() if old[k]!=tasks[k]],
                       calendar_changed=action=="revise" and calendar_signature(data["xml"])!=calendar_signature(prior_xml))
        from .figures import number
        original=number(v.get("original",info.get("original")))
        data["original"]=format(original,"f") if original is not None else None
        previous_pub=db.execute("SELECT MAX(id) FROM publications WHERE project_id=?",(pid,)).fetchone()[0]
        token = preview_key([action,data,info,name,previous_pub],pid,data["revision"])
        if not v.get("confirmation"):
            return dict(confirmation=token, activities=available, changes=changes, settings=info)
        if v["confirmation"]!=token:
            raise ValueError("工程或檔案已變更，請重新檢查")
        selection = validate_selection(dict(v,mode=mode),available,[], manual=mode=="milestone")
        if mode=="milestone":
            selection["points"] = points
            selection["milestones"] = [p for p in points if p["id"] in v["selected"]]
            ids=[p["id"] for p in selection["milestones"]]
            for (raw,) in db.execute("SELECT payload FROM extension_cases WHERE project_id=?",(pid,)):
                case=json.loads(raw).get("workspace",{})
                if case and not case.get("synced") and (ids!=case["ids"] or selection["final"]!=case.get("final")):
                    raise ValueError("展延案件尚未核定，請保留案件採用的管理點、順序與最終點")
        if action=="upgrade":
            mapping = v.get("mapping")
            ids = {p["id"] for p in info["points"]}
            if not isinstance(mapping,dict) or set(mapping)!=ids:
                raise ValueError("請逐項指定對應或保留歷史")
            targets = [a for a in mapping.values() if a is not None]
            if any(not isinstance(a,str) or a not in v["selected"] for a in targets) or len(set(targets))!=len(targets):
                raise ValueError("對應須唯一且屬於本工程新管理清單")
            data.update(mapping=mapping)
            for (raw,) in db.execute("SELECT payload FROM extension_cases WHERE project_id=?",(pid,)):
                case = json.loads(raw).get("workspace",{})
                if not case.get("synced"):
                    raise ValueError("切換前請先完成既有展延核定，避免未結案基準異動")
        for key in ("mapping","switch","previous_revision"):
            if key in data:
                selection[key] = data[key]
        selection["original"]=data["original"]
        data.update(mode=mode, selection=selection)
        responsible = v.get("responsible",info.get("responsible","")).strip()
        current=info.get("current_project",pid)
        active=bool(info.get("active",True))
        if actor["role"]=="admin":
            current=v.get("current_project",current).strip()
            active=v.get("active",active)
        if not current or len(current)>200 or not isinstance(active,bool):
            raise ValueError("請核對來源代碼與啟用狀態")
        db.execute("""INSERT INTO managed_projects VALUES(?,?,?,?,?,?)
                      ON CONFLICT(project_id) DO UPDATE SET name=excluded.name,responsible=excluded.responsible,
                      current_project=excluded.current_project,active=excluded.active,updated_at=excluded.updated_at""",(pid,name,responsible,current,int(active),_now()))
        save_settings(db,pid,selection)
        revision = append(db,data)
        GovernanceStore._record(db,"Site."+action,pid,actor,dict(revision=revision,changes=changes,active=active,current_project=current))
        return dict(id=pid, revision=revision)
