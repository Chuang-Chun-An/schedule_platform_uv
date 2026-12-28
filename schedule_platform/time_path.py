"""Render a declarative time path against one published project snapshot."""
from __future__ import annotations

from collections import defaultdict
from datetime import datetime, timezone
import hashlib
import json
from statistics import fmean

from .data import project_config
from .governance import require_permission

ENGINE = "2.0"
RULES = {"count", "mean", "duration"}


def check(ok, message):
    if not ok:
        raise ValueError(message)


def label(value):
    check(isinstance(value, str) and value.strip() and len(value) <= 350, "模板名稱或編號不正確")
    value.encode("utf-8")
    return value


def objects(items, limit=3000, empty=False):
    check(isinstance(items, list) and (empty or items) and len(items) <= limit, "模板清單長度不符")
    for item in items:
        check(isinstance(item, dict), "模板成員須為物件")
        label(item.get("name"))
        yield item


def validate_months(active: dict, refs: dict) -> None:
    check(isinstance(active, dict), "工項適用月份必須為對照表")
    for key, month in active.items():
        check(key in refs and isinstance(month, str) and len(month) == 7 and month[4] == "-"
              and month[:4].isdigit() and month[5:].isdigit() and 1 <= int(month[5:]) <= 12,
              "工項適用月份須為 YYYY-MM")


def validate(template, project):
    check(isinstance(template, dict) and type(template.get("schema")) is int and template["schema"] == 1,
          "僅支援第 1 版時間路徑 JSON")
    check(template.get("project") == project, "模板標案與檢視工程不符")
    refs = template.get("reference")
    check(isinstance(refs, dict) and 0 < len(refs) <= 30000, "缺少來源作業索引")
    for key, pair in refs.items():
        label(key)
        check(isinstance(pair, list) and len(pair) == 2, "作業索引須含 WBS 和名稱")
        for text in pair:
            label(text)
    for field in ("active_from", "active_until"):
        validate_months(template.get(field, {}), refs)
    for key, last in template.get("active_until", {}).items():
        check(template.get("active_from", {}).get(key, last) <= last, "起始月份晚於結束月份")
    used, groups = set(), set()
    for zone in objects(template.get("zones"), 64):
        check(zone.get("kind") in ("station", "tunnel"), "工區類型錯誤")
        for group in objects(zone.get("groups"), 300):
            gid = label(group.get("id"))
            check(gid not in groups, f"群組編號重複 {gid}")
            groups.add(gid)
            check(group.get("rule") in RULES and type(group.get("overview")) is bool, f"{gid} 計算或顯示規則錯誤")
            for key in ("ordered", "shared"):
                check(type(group.get(key, False)) is bool, f"{gid} {key} 須為布林值")
            inner = set()
            for part in objects(group.get("parts")):
                label(part.get("lane"))
                if "section" in part:
                    label(part["section"])
                if "path" in part:
                    path = part["path"]
                    check(isinstance(path, list) and 1 <= len(path) <= 3, f"{gid} 顯示路徑須為一至三層")
                    for name in path:
                        label(name)
                for color in (group.get("color"), part.get("color", group["color"])):
                    check(type(color) is int and 0 <= color <= 10, "色系須為 0 至 10")
                ids = part.get("ids")
                check(isinstance(ids, list) and ids and all(label(k) in refs for k in ids), f"{gid} 成員缺少來源索引")
                check(len(ids) == len(set(ids)), f"{gid} 同一工序有重複編號")
                if group["rule"] != "count":
                    check(not inner.intersection(ids), f"{gid} 加權或平均成員重複")
                inner.update(ids)
            used.update(inner)
    members = used.copy()
    for key in ("milestones", "interfaces"):
        for point in objects(template.get(key), 120, empty=key == "interfaces"):
            check(label(point.get("id")) in refs, "節點缺少作業索引")
            check(point.get("type", "interface") in ("interface", "event"), "節點類型錯誤")
            if "anchor" in point:
                check(label(point["anchor"]) in used and point["anchor"] in members, "介面須連至色帶成員")
            used.add(point["id"])
    skipped = template.get("omitted")
    check(isinstance(skipped, list) and all(isinstance(k, str) for k in skipped)
          and set(skipped) == set(refs) - used, "每筆作業須分配群組、節點或省略，請核對 omitted")
    return used


def period(row, base):
    if base:
        if not row["has_baseline"]:
            return None
        start, end = row["baseline_start"], row["baseline_finish"]
    else:
        start = row["actual_start"] or row["start"]
        end = row["actual_finish"] or row["finish"]
    kind = row.get("task_type")
    if not kind and (row.get("is_milestone") or row.get("original_duration") == 0) and bool(start) != bool(end):
        return [start or end] * 2
    if kind in ("TT_Mile", "Start Milestone", "開始里程碑"):
        end = start
    if kind in ("TT_FinMile", "Finish Milestone", "完成里程碑"):
        start = end
    if start and end and start <= end:
        return [start, end]
    return None


def progress(rule, rows, children=()):
    if not rows or any(r is None for r in rows):
        return None
    if rule == "count" and len(rows) > 1:
        if any(r["status"] not in ("Completed", "In Progress", "Not Started") for r in rows):
            return None
        return 100 * sum(r["status"] == "Completed" for r in rows) / len(rows)
    if rule == "mean" and children:
        values = [p["pct"] for p in children]
        return None if None in values else fmean(values)
    if rule == "duration":
        if any(r.get("original_duration") is None or r["original_duration"] < 0 for r in rows):
            return None
        rows = [r for r in rows if r["original_duration"] > 0]
        if not rows:
            return None
    values = [r["percent"] for r in rows]
    if any(v is None or not 0 <= v <= 100 for v in values):
        return None
    if rule == "duration":
        durations = [r["original_duration"] for r in rows]
        return sum(p * d for p, d in zip(values, durations)) / sum(durations)
    return fmean(values)


def aggregate(ids, index, rule, children=()):
    ids = list(dict.fromkeys(ids))
    rows = [index.get(key) for key in ids]
    known = [r for r in rows if r]
    done = sum(r["status"] == "Completed" for r in known)
    state = 2 if done == len(rows) else 1 if done or any(r["status"] == "In Progress" for r in known) else 0
    result = dict(ids=ids, done=done, state=state, pct=progress(rule, rows, children))
    for field in ("baseline", "current"):
        dates = [r[field] for r in known if r[field]]
        result[field] = [min(d[0] for d in dates), max(d[1] for d in dates)] if dates else None
    return result

def project_chart(snap, template):
    used = validate(template, snap["id"])
    keys = ("name", "wbs", "percent", "original_duration", "status", "has_baseline")
    index = {}
    issues = defaultdict(list)
    refs = template["reference"]
    for row in snap["activities"]:
        k = row["id"]
        item = {key: row.get(key) for key in keys}
        item.update(baseline=period(row, True), current=period(row, False))
        index[k] = item
        if not row["has_baseline"]:
            issues["新增工項／無基準對應"].append(k)
        if k not in refs:
            issues["尚未分類"].append(k)
        else:
            if refs[k][0] != item["wbs"]:
                issues["WBS 變更"].append(k)
            if refs[k][1].strip() != item["name"].strip():
                issues["名稱變更"].append(k)
        if k in used:
            if not item["current"] or row["has_baseline"] and not item["baseline"]:
                issues["日期待核對"].append(k)
            if row["percent"] is None:
                issues["未提供百分比"].append(k)
    future = {key for key, month in template.get("active_from", {}).items()
              if key not in index and snap["month"] < month}
    future.update(key for key, month in template.get("active_until", {}).items()
                  if key not in index and snap["month"] > month)
    for k in sorted(set(refs) - index.keys() - future):
        issues["成員缺漏" if k in used else "省略項已移除"].append(k)
    zones, shared = [], []
    for zone in template["zones"]:
        groups = []
        for g in zone["groups"]:
            # Legacy rule codes remain inputs to facet classification only.
            rule = "duration"
            lanes = defaultdict(list)
            parts = []
            for part in g["parts"]:
                ids = [key for key in part["ids"] if key not in future]
                if not ids:
                    continue
                p = aggregate(ids, index, rule)
                p.update(name=part["name"], lane=part["lane"], section=part.get("section"), color=part.get("color", g["color"]))
                if "path" in part:
                    p["path"] = part["path"]
                parts.append(p)
                lanes[p["lane"]].append(p)
            if not parts:
                continue
            def summarize(items):
                return aggregate([k for p in items for k in p["ids"]], index, rule, items)
            rollups = [dict(name=name, **summarize(items)) for name, items in lanes.items()]
            target = shared if g.get("shared") else groups
            target.append({**g, **summarize(parts), "parts": parts, "lanes": rollups})
        zones.append(dict(name=zone["name"], kind=zone["kind"], groups=groups))
    if shared:
        zones.append(dict(name="跨站 共用工程", kind="station", groups=shared))
    return dict(index=index, zones=zones, issues=issues, mapped=len(used & index.keys()),
                omitted=len(set(template["omitted"]) & index.keys()), engine=ENGINE,
                ref={k: snap.get(k) for k in ("id","month","version","data_date","source_date",
                                              "source_file","baseline_file","baseline_id","is_effective")})


def encode(obj):
    return json.dumps(obj, ensure_ascii=False, allow_nan=False, separators=(",", ":"), sort_keys=True)


def templates(store, project):
    entry = project_config(store.catalog, project)
    check(project.isalnum() and all(c.isascii() or "一" <= c <= "鿿" for c in project), "不支援此工程代碼")
    path = store.root / "config" / "time-path" / (project + ".json")
    if entry.get("project_folder"):
        from .catalog import project_file
        path = project_file(store.root, project, "", "time-path.json")
    if not path.is_file():
        raise ValueError("此工程尚未建立時間路徑圖模板")
    entries = [dict(revision=1, effective="0000-00", author="內建", document=path.read_text(encoding="utf8"))]
    with store.connect() as db:
        if db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='time_path_revisions'").fetchone():
            entries.extend(dict(r) for r in db.execute(
                "SELECT revision,effective,author,created,document FROM time_path_revisions "
                "WHERE project=? ORDER BY revision", (project,)))
    return entries


def read_chart(store, project, month, version=None, revision=None, candidate=None):
    snap = store.get(project, month, version)
    entries = templates(store, project)
    active = max(r["revision"] for r in entries if r["effective"] <= month)
    chosen = next((r for r in entries if r["revision"] == (revision or active)), None)
    check(chosen is not None, "找不到模板版本")
    template = json.loads(chosen["document"]) if candidate is None else candidate
    data = project_chart(snap, template)
    data.update(template=template, active=active, revision=chosen["revision"],
                versions=[{k: v for k, v in r.items() if k != "document"} for r in entries])
    return data


def import_chart(store, payload, actor, save=False):
    require_permission(actor, "publish")
    project, month, version = payload["project_id"], payload["month"], payload["version"]
    check(type(version) is int and version > 0, "請指定月版")
    proposed = payload["template"]
    check(isinstance(proposed, dict), "請選擇 JSON 模板")
    chart = read_chart(store, project, month, version, candidate=proposed)
    check(chart["ref"]["is_effective"], "請從該月有效版本預覽")
    check(chart["mapped"] > 0, "沒有可對應的工項")
    entries = templates(store, project)
    old = json.loads(entries[chart["active"] - 1]["document"])
    def groups(t):
        return {g["id"]: (z["name"], g) for z in t["zones"] for g in z["groups"]}
    a, b = groups(old), groups(proposed)
    changes = sorted(k for k in a.keys() | b.keys() if a.get(k) != b.get(k))
    document = encode(proposed)
    check(len(document.encode()) < 1800000, "模板過大")
    next_rev = chart["versions"][-1]["revision"] + 1
    key = hashlib.sha256(encode([project, month, version, next_rev, proposed]).encode()).hexdigest()
    if not save:
        chart.update(token=key, changes=changes, revision=next_rev, identical=document == encode(old))
        return chart
    check(payload.get("token") == key, "模板或版本已變更，請重新預覽")
    check(document != encode(old), "模板與目前版本相同")
    with store.connect() as db:
        db.execute("BEGIN IMMEDIATE")
        db.execute("""CREATE TABLE IF NOT EXISTS time_path_revisions(
            project TEXT, revision INTEGER, effective TEXT, author TEXT, created TEXT,
            document TEXT NOT NULL, PRIMARY KEY(project,revision))""")
        latest = db.execute("SELECT MAX(revision) FROM time_path_revisions WHERE project=?", (project,)).fetchone()[0] or 1
        check(latest + 1 == next_rev and db.execute(
            "SELECT 1 FROM publications WHERE project_id=? AND month=? AND version=? AND is_effective=1",
            (project, month, version)).fetchone(), "月版或模板已變更，請重新預覽")
        db.execute("INSERT INTO time_path_revisions VALUES(?,?,?,?,?,?)",
                   (project, next_rev, month, actor["name"], datetime.now(timezone.utc).isoformat(), document))
    return {"revision": next_rev}
