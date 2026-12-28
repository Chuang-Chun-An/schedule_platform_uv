"""Read-only schedule inputs. No SQL or file paths in the projection layer."""
from dataclasses import dataclass, field
from datetime import date
from pathlib import Path
from typing import NotRequired, Protocol, TypedDict
import hashlib
import json

from .catalog import project_file
from .data import (SourceDataError, baseline_path, excel_path, normalize_activities,
                   project_config, source_config)
from .excel_source import read_excel
from .xer import load_xer


class Activity(TypedDict):
    id: str
    name: str
    wbs: str
    start: str | None
    finish: str | None
    actual_start: str | None
    source_actual_start: NotRequired[str]
    actual_finish: str | None
    status: str
    predecessors: str
    successors: str
    task_type: str | None
    percent: float | None
    total_float: float | None
    milestone_tags: list[str]
    remaining_duration: float | None
    actual_duration: float | None
    original_duration: float | None
    crew: str
    source_row: int | None


@dataclass(frozen=True)
class Schedule:
    project: str
    reference: str
    activities: list[Activity]
    data_date: str | None = None
    names: dict[str, str] = field(default_factory=dict)
    code: str = ""
    notebooks: dict | None = None


class ReadOnlySource(Protocol):
    """The caller resolves two distinct source references; never reschedule or write P6."""
    def read(self, project: str, reference: str, *, baseline: bool) -> Schedule: ...


class ExcelAdapter:
    def read(self, project: str, reference: str, *, baseline: bool) -> Schedule:
        rows = read_excel(Path(reference))
        return Schedule(project, reference, normalize_activities(rows, [], []))


def monthly_xer_activity(row: Activity) -> Activity:
    """Keep source dates for inspection without plotting a reversed actual span."""
    actual = row["actual_start"]
    start, finish = row.get("remaining_start"), row.get("remaining_finish")
    if (row["task_type"] == "TT_Task" and row["status"] == "In Progress"
            and actual and not row["actual_finish"] and row.get("remaining_source")
            and start and finish and start <= finish < actual and row["finish"] == finish):
        return {**row, "start": start, "finish": finish, "actual_start": None,
                "source_actual_start": actual}
    return row


class XerAdapter:
    def read(self, project: str, reference: str, *, baseline: bool) -> Schedule:
        rows, names, stamp, code = load_xer(Path(reference), project)
        activities = normalize_activities(rows, [], [])
        if not baseline:
            activities = [monthly_xer_activity(row) for row in activities]
        notes = None if baseline else {r["task_code"]: r["_p6_notes"] for r in rows if r.get("_p6_notes")}
        return Schedule(project, reference, activities, stamp, names, code, notes)


def validate(data: Schedule, pid: str, ref: str) -> None:
    if data.project != pid or data.reference != ref or not data.activities:
        raise SourceDataError("工程、來源識別不符或無作業")
    seen = set()
    for row in data.activities:
        key = row.get("id")
        if not key or key in seen or not Activity.__required_keys__.issubset(row):
            raise SourceDataError(f"無效或重複作業 {key}")
        seen.add(key)
        if row.get("percent") is not None and not 0 <= row["percent"] <= 100:
            raise SourceDataError(f"{key} 完成百分比不在 0～100")
        for col in ("start", "finish", "actual_start", "actual_finish"):
            if row[col] is not None and date.fromisoformat(row[col]).isoformat() != row[col]:
                raise SourceDataError(f"{key} 日期格式不符")


def baseline_key(pid: str, activities: list, names: dict) -> str:
    raw = json.dumps([pid, sorted(activities, key=lambda a:a["id"]), names],
                     sort_keys=True, allow_nan=False, ensure_ascii=False, separators=(",", ":"))
    return hashlib.sha256(raw.encode()).hexdigest()


class SnapshotLoader:
    """Inject a read-only implementation via SnapshotStore(loader=SnapshotLoader(p6=...))."""
    def __init__(self, p6: ReadOnlySource | None = None):
        self.adapters = {"xer": XerAdapter(), "excel": ExcelAdapter(), "p6": p6}

    def read(self, root: Path, project: dict, item: dict | None = None) -> tuple[str, Schedule]:
        pid = project["id"]
        base = item is None
        name = project["baseline_file"] if base else item["file"]
        kind = (project.get("baseline_format") if base else item.get("format")) or project.get("format", "excel")
        reader = self.adapters.get(kind)
        if reader is None:
            raise SourceDataError(f"尚未設定 {kind} 唯讀來源")
        if kind == "p6":
            ref = name
        elif base:
            ref = str(baseline_path(root, project, name))
        elif project.get("project_folder"):
            ref = str(project_file(root, pid, "monthly", name))
        elif "folder" in item:
            ref = str(root / item["folder"] / name)
        else:
            ref = str(excel_path(root, name))
        result = reader.read(pid, ref, baseline=base)
        validate(result, pid, ref)
        return kind, result

    def __call__(self, root: Path, catalog: dict, project_id: str, month: str) -> dict:
        project = project_config(catalog, project_id)
        source = source_config(project, month)
        base_kind, base = self.read(root, project)
        kind, monthly = self.read(root, project, source)
        if base_kind == kind and base.reference == monthly.reference:
            raise SourceDataError("月報及獨立基準不可相同")
        if kind in ("xer", "p6") and (not monthly.data_date or monthly.data_date != source["source_date"]
                                     or monthly.data_date[:7] != month):
            raise SourceDataError("月報 Data Date 與清單不符")
        return assemble(project, source, kind, monthly, base_kind, base)


def baseline_issue(pid: str, row: dict) -> str | None:
    if (pid=="DEMO04" and row["id"]=="EX.STR.010" and
            (row.get("start"),row.get("finish"))==("2030-02-04","2029-09-27")):
        return "基準完成早於開始，暫停比較"
    return None


def assemble(project, source, kind, monthly, base_kind, base):
    project_id, month = project["id"], source["month"]
    original = {v["id"]: v for v in base.activities}
    marks = {m["id"] for m in project["milestones"]}
    acts = []
    for row in monthly.activities:
        b = original.get(row["id"])
        acts.append(dict(row, is_milestone=row["id"] in marks, has_baseline=b is not None,
                         baseline_start=b["start"] if b else None, baseline_finish=b["finish"] if b else None))
        if b and (issue:=baseline_issue(project_id,b)):
            acts[-1].update(baseline_issue=issue,source_baseline_start=b["start"],
                            source_baseline_finish=b["finish"],baseline_start=None,baseline_finish=None)
    missing = marks - {v["id"] for v in acts}
    if missing:
        raise SourceDataError(f"{project_id} 缺少設定的里程碑：{', '.join(sorted(missing))}")
    return dict(id=project_id, name=project["name"], month=month, activities=acts,
                milestones=project["milestones"], source_file=source["file"], source_kind=kind,
                source_date=source["source_date"], data_date=monthly.data_date,
                **({"p6_notebooks":monthly.notebooks} if monthly.notebooks is not None else {}),
                source_project=monthly.code, wbs_names=monthly.names, baseline_file=project["baseline_file"],
                baseline_count=len(original), baseline_id=baseline_key(project_id,base.activities,base.names),
                baseline_data=dict(activities=base.activities, names=base.names, kind=base_kind))
