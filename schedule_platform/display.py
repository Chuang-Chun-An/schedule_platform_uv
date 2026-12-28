"""Versioned, read-only schedule presentation; source values stay untouched."""
from datetime import date
from typing import Protocol, TypedDict

V2 = "v2-negative-delay"
LEGACY = "legacy-positive-delay"


class SnapshotRef(TypedDict):
    project_id: str
    month: str
    version: int


class SnapshotReadPort(Protocol):
    def get(self, project_id: str, month: str, version: int | None = None) -> dict: ...
    def publications(self) -> list[dict]: ...


def contract_id(contract: str | None) -> str:
    if contract not in (None, "", "legacy", "v2"):
        raise ValueError("未知顯示契約，僅支援 legacy 或 v2")
    return V2 if contract == "v2" else LEGACY


def reference(snapshot: dict | None) -> SnapshotRef | None:
    return ({"project_id": snapshot["id"], "month": snapshot["month"], "version": snapshot["version"]}
            if snapshot else None)


def date_delta(reference_date: str | None, current_date: str | None) -> int | None:
    """Calendar dates only; no timezone, today, source-date or zero fallback."""
    if not reference_date or not current_date:
        return None
    dates = [date.fromisoformat(value) for value in (reference_date, current_date)]
    if [d.isoformat() for d in dates] != [reference_date, current_date]:
        raise ValueError("比較日期必須為 YYYY-MM-DD")
    return (dates[0] - dates[1]).days


def current_endpoint(activity: dict, kind: str) -> str | None:
    return (activity.get("actual_finish") or activity.get("finish")) if kind == "finish" else activity.get("start")


def activity_projection(activity: dict, previous: dict | None = None) -> dict:
    kind = "finish" if activity.get("actual_finish") or activity.get("finish") else "start"
    current = current_endpoint(activity, kind)
    baseline = activity.get("baseline_" + kind) if activity.get("has_baseline") else None
    before = current_endpoint(previous or {}, kind)
    variance = date_delta(baseline, current)
    monthly = date_delta(before, current)
    return {"contract_id": V2, "comparison_endpoint": kind,
            "current_date": current, "reference_date": baseline, "previous_date": before,
            "schedule_variance_days": variance, "monthly_change_days": monthly,
            "variance_reason": None if variance is not None else "no-baseline" if not activity.get("has_baseline") else "missing-comparable-date",
            "monthly_reason": None if monthly is not None else "no-previous-activity" if previous is None else "missing-comparable-date",
            "total_float": activity.get("total_float")}


def metadata(snapshot: dict, previous: dict | None = None) -> dict:
    return {"contract_id": V2, "legacy_contract_id": LEGACY,
            "legacy_fields": ["variance_days", "month_change_days", "start_change_days", "finish_change_days"],
            "selected_ref": reference(snapshot), "previous_ref": reference(previous),
            "mode": "local-excel", "formal_source": {"connected": False, "status": "未接通"}}
