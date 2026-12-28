"""Read single-project P6 XER schedules for the local catalog, without rescheduling."""
from collections import defaultdict
from datetime import date
from functools import lru_cache
from pathlib import Path
import re
from .data import SourceDataError, as_number


def require(condition, reason):
    if not condition:
        raise SourceDataError(reason)


def day(value):
    return date.fromisoformat(value[:10]).isoformat() if value else None


def tables(path: Path, memo: bytearray | None = None) -> dict:
    result = defaultdict(list)
    name, fields = "", []
    wanted = {"PROJECT", "TASK", "TASKPRED", "PROJWBS", "CALENDAR", "UDFTYPE", "UDFVALUE"}
    # Free-text memo tables may use another encoding. Never lossy-decode schedule data.
    with path.open("rb") as stream:
        for number, raw in enumerate(stream, 1):
            if raw.startswith(b"%T\t"):
                name = raw.rstrip(b"\r\n").split(b"\t")[1].decode("ascii")
                fields = []
            if memo is not None and name in ("MEMOTYPE", "TASKMEMO"):
                memo.extend(raw)
            elif name in wanted and raw.startswith((b"%F\t", b"%R\t")):
                flag, *values = raw.rstrip(b"\r\n").decode("cp950").split("\t")
                if flag == "%F":
                    fields = values
                else:
                    require(fields and len(values) == len(fields), f"{path.name} 第 {number} 列欄數異常")
                    result[name].append(dict(zip(fields, values), source_row=number))
    require(len(result["PROJECT"]) == 1 and result["TASK"] and result["TASKPRED"],
            f"{path.name} 須有單一工程、作業及關係")
    return result


def hierarchy(rows):
    items = {r["wbs_id"]: r for r in rows}
    paths, names = {}, {}
    for key in items:
        node, parts, seen = key, [], set()
        while node:
            require(node in items and node not in seen, f"WBS 缺漏或循環 {key}")
            seen.add(node)
            r = items[node]
            if r["proj_node_flag"] == "Y":
                break
            node = r["parent_wbs_id"]
            if node:
                parts.append(r["wbs_short_name"])
        path = ".".join(reversed(parts))
        paths[key] = path
        if path:
            require(path not in names, f"WBS 路徑重複 {path}")
            names[path] = items[key]["wbs_name"]
    return paths, names


def relationships(rows, tasks, hours):
    pred, succ = defaultdict(list), defaultdict(list)
    for r in rows:
        a, b = r["pred_task_id"], r["task_id"]
        kind = r["pred_type"].removeprefix("PR_")
        require(a in tasks and b in tasks and kind in ("SS", "SF", "FF", "FS"), "無法對應前後置關係")
        lag = as_number(r["lag_hr_cnt"]) / hours[tasks[a]["clndr_id"]]
        suffix = ":" + kind + (f"{lag:+g}" if lag else "")
        pred[b].append(tasks[a]["task_code"] + suffix)
        succ[a].append(tasks[b]["task_code"] + suffix)
    return pred, succ


def duration_percent(row):
    if row["status_code"] == "TK_Complete":
        return 100
    if row["status_code"] == "TK_NotStart":
        return 0
    original, remaining = map(as_number, (row["target_drtn_hr_cnt"], row["remain_drtn_hr_cnt"]))
    if row["complete_pct_type"] == "CP_Drtn" and original and remaining is not None:
        return round(max(0, 1 - remaining / original) * 100, 2)
    return None


@lru_cache(maxsize=2)
def parse(path, mtime, size):
    from .notebooks import extract
    memo = bytearray()
    data = tables(path, memo)
    project = data["PROJECT"][0]
    paths, names = hierarchy(data["PROJWBS"])
    tasks = {r["task_id"]: r for r in data["TASK"]}
    codes = {r["task_code"] for r in tasks.values()}
    require(len(codes) == len(tasks) == len(data["TASK"]) and "" not in codes, "作業編號缺漏或重複")
    hours = {r["clndr_id"]: as_number(r["day_hr_cnt"]) for r in data["CALENDAR"]}
    require(all(hours.get(t["clndr_id"]) and hours[t["clndr_id"]] > 0 for t in tasks.values()), "缺少每日工時")
    pred, succ = relationships(data["TASKPRED"], tasks, hours)
    labels = {"對應里程碑": "user_field_814", "工班分配": "user_field_968"}
    fields = {r["udf_type_id"]: labels[r["udf_type_label"]] for r in data.get("UDFTYPE", [])
              if r["table_name"] == "TASK" and r["udf_type_label"] in labels}
    extras = defaultdict(dict)
    for item in data.get("UDFVALUE", []):
        col = fields.get(item["udf_type_id"])
        if col and item["proj_id"] == project["proj_id"]:
            extras[item["fk_id"]][col] = item["udf_text"]
    notes = extract(bytes(memo), {(t["proj_id"].encode(), key.encode()): t["task_code"]
                                  for key, t in tasks.items()}) if memo else {}
    rows = []
    for key, task in tasks.items():
        require(task["proj_id"] == project["proj_id"], "混入不同工程的作業")
        start, finish = day(task["act_start_date"]), day(task["act_end_date"])
        rs, re = day(task["restart_date"]), day(task["reend_date"])
        kind = task["task_type"]
        status = {"TK_Complete":"Completed", "TK_NotStart":"Not Started", "TK_Active":"In Progress"}[task["status_code"]]
        row = dict(task_code=task["task_code"], task_name=task["task_name"], task_type=kind,
                   wbs_path=paths[task["wbs_id"]], source_row=task["source_row"], status_code=status,
                   start_date=None if kind=="TT_FinMile" else start or rs or day(task["early_start_date"]),
                   end_date=None if kind=="TT_Mile" else finish or re or day(task["early_end_date"]),
                   act_start_date=None if kind=="TT_FinMile" else start,
                   act_end_date=None if kind=="TT_Mile" else finish,
                   perfm_complete_pct=duration_percent(task), pred_details=", ".join(pred[key]),
                   succ_details=", ".join(succ[key]))
        for field in ("target_drtn_hr_cnt", "remain_drtn_hr_cnt", "total_float_hr_cnt"):
            value = as_number(task[field])
            row[field] = value / hours[task["clndr_id"]] if value is not None else None
        if status != "Completed" and kind=="TT_Task" and rs and re and rs<=re:
            row.update(remaining_start=rs, remaining_finish=re, remaining_source=path.name+" TASK.restart_date/reend_date")
        if task["task_code"] in notes:
            row["_p6_notes"] = notes[task["task_code"]]
        row.update(extras[key])
        rows.append(row)
    return rows, names, day(project["last_recalc_date"]), project["proj_short_name"]


def matches_project(project: str, code: str) -> bool:
    """Explicit P6 source identities. Do not match unrelated shared prefixes."""
    prefix=code.partition(".")[0]
    if prefix==project:
        return True
    if project=="DEMO04":
        return prefix=="DEMO04示範車站"
    if project=="示範隧道":
        return bool(re.fullmatch(r"S-EX_(?:ver\.B_(?:BL|MR\d{4,6})|(?:B|R1)_MR\d{4,6})",code))
    return False


def load_xer(path: Path, project: str):
    try:
        info = path.stat()
        result = parse(path, info.st_mtime_ns, info.st_size)
        require(matches_project(project,result[3]), f"{path.name} 工程代碼不符")
        return result
    except (KeyError, OSError, ValueError, TypeError) as exc:
        raise SourceDataError(f"無法載入 {path.name}：{exc}") from exc
