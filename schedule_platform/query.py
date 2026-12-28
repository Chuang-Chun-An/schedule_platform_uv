"""Read-only, pinned schedule inquiry shared by pagination and XLSX export."""
from dataclasses import asdict, dataclass
from datetime import date
from typing import TypedDict

from .display import V2

PAGE_SIZE = 100
STATUSES = {"Not Started", "In Progress", "Completed"}


@dataclass(frozen=True)
class QuerySpec:
    wbs: str = ""
    status: str = ""
    start: str = ""
    end: str = ""
    keyword: str = ""
    classification: str = ""

    @classmethod
    def normalize(cls, values: dict | None = None):
        values = values or {}
        unknown = set(values) - set(cls.__dataclass_fields__)
        if unknown:
            raise ValueError("不支援的查詢條件：" + "、".join(sorted(unknown)))
        if any(not isinstance(v, str) for v in values.values()):
            raise ValueError("查詢條件必須為文字")
        q = cls(**{k: v.strip().lower() if k == "keyword" else v.strip() for k, v in values.items()})
        if q.status and q.status not in STATUSES:
            raise ValueError("不支援的活動狀態")
        if q.classification:
            raise ValueError("工項分類未設定，尚不支援分類查詢")
        if bool(q.start) != bool(q.end):
            raise ValueError("日期窗必須同時提供開始與結束日期")
        for value in (q.start, q.end):
            if value:
                try:
                    if date.fromisoformat(value).isoformat() != value:
                        raise ValueError()
                except ValueError:
                    raise ValueError("日期必須為有效 YYYY-MM-DD") from None
        if q.start > q.end:
            raise ValueError("結束日期必須晚於或等於開始日期")
        return q


class QueryResult(TypedDict):
    selected_ref: dict
    effective_ref: dict
    normalized_query: dict
    total: int
    page: int
    page_size: int
    items: list[dict]
    is_effective: bool
    sort: list[str]
    contract_id: str
    project_name: str
    snapshot_name: str
    source: dict
    classification: dict
    wbs_nodes: list[dict]


def matches(activity: dict, query: QuerySpec) -> bool:
    """Same Current interval, exact WBS branch and keyword semantics as A5."""
    if query.wbs and not (activity.get("wbs") == query.wbs or str(activity.get("wbs") or "").startswith(query.wbs + ".")):
        return False
    if query.status and activity.get("status") != query.status:
        return False
    if query.keyword and query.keyword not in f"{activity['id']} {activity['name']}".lower():
        return False
    if query.start:
        left, right = activity.get("start") or activity.get("finish"), activity.get("finish") or activity.get("start")
        if not left or not right or left > right or left > query.end or right < query.start:
            return False
    return True


class ScheduleQueryService:
    def __init__(self, schedules):
        self.schedules = schedules

    def query(self, project_id: str, month: str | None = None, version: int | None = None,
              conditions: dict | None = None, page: int = 1, *, all_rows: bool = False) -> QueryResult:
        spec = QuerySpec.normalize(conditions)
        if type(page) is not int or page < 1:
            raise ValueError("頁碼必須為正整數")
        snapshot = self.schedules.project(project_id, month, version, contract="v2")
        selected = sorted((a for a in snapshot["activities"] if matches(a, spec)), key=lambda a: (a.get("wbs") or "", a["id"]))
        names = {n["path"]: n.get("name") for n in snapshot["wbs_nodes"]}
        total = len(selected)
        # A changed effective publication never changes the selected immutable payload.
        context = self.schedules.snapshot_context(project_id, snapshot["month"], snapshot["version"])
        rows = selected if all_rows else selected[(page - 1) * PAGE_SIZE:page * PAGE_SIZE]
        fields = ("id", "name", "wbs", "status", "baseline_start", "baseline_finish", "start", "finish", "total_float", "percent", "has_baseline", "display")
        return {"selected_ref": snapshot["selected_ref"], "effective_ref": context["effective_ref"],
                "is_effective": snapshot["selected_ref"] == context["effective_ref"],
                "normalized_query": asdict(spec), "total": total, "page": page, "page_size": PAGE_SIZE,
                "sort": ["wbs", "id"], "contract_id": V2, "project_name": snapshot["registry"]["name"], "snapshot_name": snapshot["name"],
                "source": {k: snapshot.get(k) for k in ("data_date", "source_date", "published_at", "source_file", "baseline_file")},
                "classification": {"available": False, "reason": "來源未提供已確認的工項分類"},
                "wbs_nodes": snapshot["wbs_nodes"],
                "items": [{**{k: a.get(k) for k in fields}, "project_id": project_id, "wbs_name": names.get(a.get("wbs")),
                           "classification": None, "data_date": snapshot.get("data_date")} for a in rows]}
