"""Read P6 Excel exports without writing to or interpreting their embedded BL."""
from __future__ import annotations

from datetime import date, datetime
from pathlib import Path
import json
import math
import re


class SourceDataError(ValueError):
    """The fixed source cannot produce a valid complete snapshot."""


def read_catalog(root: Path) -> dict:
    from .catalog import catalog
    return catalog(root)


def baseline_path(root: Path, project: dict, name: str) -> Path:
    if project.get("project_folder"):
        from .catalog import project_file
        return project_file(root, project["id"], "baseline", name)
    return excel_path(root, name)


def excel_path(root: Path, filename: str) -> Path:
    """快照只記原檔名。獨立預覽及舊版資料夾仍可使用根目錄的網圖。"""
    directory = root / "原始資料" / "01_網圖與WBS"
    if filename.lower().endswith(".xer") and not (directory / filename).is_file():
        return root / filename
    return (directory if directory.is_dir() else root) / filename


def project_config(catalog: dict, project_id: str) -> dict:
    for project in catalog["projects"]:
        if project["id"] == project_id:
            return project
    raise SourceDataError(f"找不到工程：{project_id}")


def source_config(project: dict, month: str) -> dict:
    for source in project["snapshots"]:
        if source["month"] == month:
            return source
    raise SourceDataError(f"{project['id']} 沒有 {month} 的固定資料")


def as_date(value) -> str | None:
    if value is None or str(value).strip() == "":
        return None
    if isinstance(value, (datetime, date)):
        return value.date().isoformat() if isinstance(value, datetime) else value.isoformat()
    text = str(value).strip()
    for pattern in ("%Y-%m-%d %H:%M:%S", "%Y-%m-%d", "%Y/%m/%d", "%Y/%m/%d %H:%M:%S"):
        try:
            return datetime.strptime(text, pattern).date().isoformat()
        except ValueError:
            continue
    raise SourceDataError(f"無法辨識日期：{text}")


def as_number(value) -> float | None:
    if value is None or str(value).strip() == "":
        return None
    try:
        result = float(str(value).strip().replace(",", "").rstrip("%"))
    except ValueError as exc:
        raise SourceDataError(f"無法辨識數值：{value}") from exc
    if not math.isfinite(result):
        raise SourceDataError(f"數值必須為有限值：{value}")
    return result


def tags(value) -> list[str]:
    return list(dict.fromkeys(part.strip().upper() for part in re.split(r"[,，;；]", str(value or "")) if part.strip()))


def read_excel(path: Path) -> tuple[dict, ...]:
    from .excel_source import read_excel as read
    return read(path)


def normalize_activities(current: tuple[dict, ...] | list[dict], baseline: tuple[dict, ...] | list[dict], milestones: list[dict]) -> list[dict]:
    base = {row["task_code"]: row for row in baseline}
    milestone_ids = {item["id"] for item in milestones}
    activities = []
    for row in current:
        identity = row["task_code"]
        original = base.get(identity)
        activity = {
            "id": identity,
            "name": str(row.get("task_name") or identity),
            "task_type": row.get("task_type"),
            "status": str(row.get("status_code") or "Unknown"),
            "wbs": str(row.get("wbs_path") or "未分類"),
            "start": as_date(row.get("start_date")),
            "finish": as_date(row.get("end_date")),
            "actual_start": as_date(row.get("act_start_date")),
            "actual_finish": as_date(row.get("act_end_date")),
            "baseline_start": as_date(original.get("start_date")) if original else None,
            "baseline_finish": as_date(original.get("end_date")) if original else None,
            "original_duration": as_number(row.get("target_drtn_hr_cnt")),
            "actual_duration": as_number(row.get("act_drtn_hr_cnt")),
            "remaining_duration": as_number(row.get("remain_drtn_hr_cnt")),
            "percent": as_number(row.get("perfm_complete_pct")),
            "total_float": as_number(row.get("total_float_hr_cnt")),
            "milestone_tags": tags(row.get("user_field_814")),
            "crew": str(row.get("user_field_968") or ""),
            "has_baseline": original is not None,
            "is_milestone": identity in milestone_ids,
            "predecessors": str(row.get("pred_details") or ""),
            "successors": str(row.get("succ_details") or ""),
            "source_row": row.get("source_row"),
        }
        if activity["percent"] is not None and not 0 <= activity["percent"] <= 100:
            raise SourceDataError(f"{identity} 完成百分比不在 0～100")
        if row.get("remaining_source"):
            activity.update({k: row[k] for k in ("remaining_start", "remaining_finish", "remaining_source")})
        activities.append(activity)
    return activities


def build_snapshot(root: Path, catalog: dict, project_id: str, month: str) -> dict:
    from .sources import SnapshotLoader
    return SnapshotLoader()(root, catalog, project_id, month)
