"""工程管理清單與 Microsoft Project XML 匯入，保留原始基準。"""
from datetime import date
import json
import re
from xml.etree import ElementTree as ET


SCHEMA = """
CREATE TABLE IF NOT EXISTS schedule_settings (
 project_id TEXT PRIMARY KEY, settings TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS building_networks (
 project_id TEXT PRIMARY KEY, name TEXT NOT NULL, baseline_xml TEXT NOT NULL,
 working_xml TEXT NOT NULL, draft TEXT NOT NULL DEFAULT '{}', revision INTEGER NOT NULL DEFAULT 0,
 calculation TEXT);
"""


def project_xml(text: str) -> dict:
    if not isinstance(text, str) or re.search(r"<!DOCTYPE|<!ENTITY", text, re.I):
        raise ValueError("請提供不含 DTD 的 Project XML")
    try:
        root = ET.fromstring(text)
    except ET.ParseError as exc:
        raise ValueError("無法解析 Project XML，原生 MPP 尚未驗證") from exc
    for node in root.iter():
        node.tag = node.tag.split("}")[-1]
    if root.tag != "Project":
        raise ValueError("缺少 Project 根節點")
    tasks = {}
    for task in root.findall("Tasks/Task"):
        uid = task.findtext("UID")
        if not uid or not uid.isdigit() or uid in tasks:
            raise ValueError("工項 UID 缺漏或重複")
        tasks[uid] = {x.tag: x.text for x in task if not len(x)}
        tasks[uid]["links"] = [{x.tag: x.text for x in link} for link in task.findall("PredecessorLink")]
    items = {i: t for i, t in tasks.items() if i != '0' and t.get("Summary") != '1' and t.get("Null") != '1'}
    if not items:
        raise ValueError("沒有可用工項")
    return {"guid": (root.findtext("GUID") or "").strip().strip("{}").lower(), "tasks": items, "minutes_per_day": root.findtext("MinutesPerDay"), "calendar_ids": [n.findtext("UID") for n in root.findall("Calendars/Calendar")],
            "calendar": root.findtext("CalendarUID"), "status_date": root.findtext("StatusDate")}


def validate_selection(values: dict, available: dict, previous: list[dict], *, manual=False) -> dict:
    department = values.get("department")
    mode = values.get("mode")
    if department not in ("土木", "建築") or mode not in (("milestone",) if manual else ("external", "platform")):
        raise ValueError("請指定工程處與維護模式")
    depth = values.get("depth")
    if manual:
        depth = None
    elif type(depth) is not int or depth < 1:
        raise ValueError("WBS 層級須為正整數")
    start, finish = [values.get(k) or None for k in ("contract_start", "contract_finish")]
    for value in (start, finish):
        if value and (not isinstance(value, str) or date.fromisoformat(value).isoformat() != value):
            raise ValueError("契約日期格式錯誤")
    if start and finish and finish < start:
        raise ValueError("契約完工日不可早於開工日")
    selected, final = values.get("selected"), values.get("final")
    if not isinstance(selected, list) or not isinstance(final, str) or not final or final not in selected:
        raise ValueError("請指定唯一最終里程碑，並納入管理清單")
    if any(not isinstance(i, str) for i in selected) or len(selected) != len(set(selected)):
        raise ValueError("里程碑代碼不可重複")
    old = {m["id"]: m for m in previous}
    if not set(selected) <= available.keys() | old.keys():
        raise ValueError("選取工項不存在")
    milestones = [old[i] if i in old else {"id": i, "label": available[i] or i, "tag": None} for i in selected]
    return dict(department=department, mode=mode, contract_start=start, contract_finish=finish,
                depth=depth, final=final, milestones=milestones)


def source_settings(source: dict) -> dict:
    return {"department": source.get("department", "土木"), "mode": "external",
            "final": source.get("final"), "depth": source.get("depth"),
            "milestones": source["milestones"]}


def save_settings(db, pid: str, settings: dict) -> None:
    db.execute("INSERT OR REPLACE INTO schedule_settings VALUES (?,?)",
               (pid, json.dumps(settings, ensure_ascii=False)))


def import_network(store, values: dict) -> dict:
    pid, name = values.get("project_id"), values.get("name")
    if not isinstance(pid, str) or not re.fullmatch(r"[a-zA-Z0-9_.-]{1,80}", pid) or not isinstance(name, str) or not name.strip():
        raise ValueError("工程代碼或名稱無效")
    if values.get("mode") != "platform":
        raise ValueError("匯入工作網圖需採平台排程")
    baseline = values.get("baseline_xml")
    working = values.get("working_xml") or baseline
    base = project_xml(baseline)
    data = project_xml(working)
    activities = {k: t.get("Name") for k, t in data["tasks"].items()}
    result = dict(activities=activities, new_ids=sorted(activities.keys()-base["tasks"].keys()),
                  calendars=data["calendar_ids"], limitations="僅解析 Project XML。原生 MPP、資源平衡、手動排程與特殊限制尚未驗證。")
    if values.get("preview") is True:
        return result
    settings = validate_selection(values, activities, [])
    with store.connect() as db:
        db.execute("BEGIN IMMEDIATE")
        if any(p["id"] == pid for p in store.catalog["projects"]) or db.execute(
                "SELECT 1 FROM building_networks WHERE project_id=?", (pid,)).fetchone():
            raise ValueError("工程已存在，不得重新匯入或覆蓋基準")
        db.execute("INSERT INTO building_networks(project_id,name,baseline_xml,working_xml) VALUES(?,?,?,?)",
                   (pid, name.strip(), baseline, working))
        save_settings(db, pid, settings)
    return {"id": pid, "count": len(activities), "limitations": result["limitations"]}


def buildings(store) -> list:
    with store.connect() as db:
        return [dict(id=i, name=n, revision=r, **json.loads(s)) for i,n,r,s in db.execute(
            "SELECT project_id,name,revision,settings FROM building_networks JOIN schedule_settings USING(project_id)")]
