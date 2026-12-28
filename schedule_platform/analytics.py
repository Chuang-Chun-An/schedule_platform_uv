"""Observable comparisons of saved schedules; no scheduling or CPM calculation."""
from collections import Counter
from datetime import date
from .display import activity_projection, contract_id, date_delta, metadata, V2


def difference(current, previous):
    return (date.fromisoformat(current) - date.fromisoformat(previous)).days if current and previous else None


def numeric_difference(current, previous):
    return current - previous if current is not None and previous is not None else None


def milestone_date(activity):
    return activity.get("actual_finish") or activity.get("finish") or activity.get("start")


def next_milestone(snapshot):
    from .milestone_month import lookup as endpoints
    candidates = []
    lookup = endpoints(snapshot)
    for item in snapshot["milestones"]:
        activity = lookup.get(item["id"])
        if not activity or activity["status"] == "Completed":
            continue
        current = milestone_date(activity)
        if current and current >= snapshot["source_date"]:
            candidates.append({"id": item["id"], "label": item["label"], "name": activity["name"], "date": current,
                               "baseline_date": activity["baseline_finish"] or activity["baseline_start"], "total_float": activity["total_float"], "status": activity["status"]})
    return min(candidates, key=lambda a: (a["date"], a["id"])) if candidates else None


def quality(snapshot):
    activities = snapshot["activities"]
    issues = []

    def add(code, severity, message, selected):
        ids = [a["id"] for a in selected]
        if ids:
            issues.append({"code": code, "severity": severity, "message": message, "count": len(ids), "activity_ids": ids[:20]})

    add("added_activity", "info", "實際新增、無基準對應，正常保留", [a for a in activities if not a["has_baseline"]])
    add("missing_dates", "warning", "當期起訖皆空，日期窗無法定位", [a for a in activities if not a["start"] and not a["finish"]])
    add("reversed_dates", "error", "完成早於開始，請檢查來源", [a for a in activities if a["start"] and a["finish"] and a["finish"] < a["start"]])
    add("actual_conflict", "error", "實際日期與狀態不一致", [
        a for a in activities if (a.get("status")=="Not Started" and (a.get("actual_start") or a.get("actual_finish")))
        or (a.get("actual_finish") and (a.get("status")=="In Progress" or
             a.get("actual_start") and a["actual_finish"]<a["actual_start"]))])
    add("missing_float", "info", "未提供浮時，不代填 0", [a for a in activities if a["total_float"] is None])
    add("missing_percent", "info", "未提供完成百分比，不納入平均", [a for a in activities if a["percent"] is None])
    add("baseline_issue","warning","基準完成早於開始，暫停比較",[a for a in activities if a.get("baseline_issue")])
    add("missing_baseline_dates", "warning", "有基準活動但無基準日期", [a for a in activities if a["has_baseline"] and not a.get("baseline_issue") and not a["baseline_start"] and not a["baseline_finish"]])
    if not snapshot.get("data_date") and snapshot.get("source_kind")!="project":
        issues.append({"code": "unverified_data_date", "severity": "info", "message": "目前依來源檔日期辨識月份，未提供已驗證 P6 Data Date", "count": 1, "activity_ids": []})
    counts = Counter(item["severity"] for item in issues)
    return {"summary": {"errors": counts["error"], "warnings": counts["warning"], "info": counts["info"], "activity_count": len(activities)}, "issues": issues}


COMPARE_FIELDS = ("start", "finish", "actual_start", "actual_finish", "status", "percent", "total_float", "wbs", "crew", "milestone_tags", "baseline_start", "baseline_finish", "original_duration", "remaining_duration")


def compare_snapshots(before, after):
    if before is None:
        return {"summary": {"comparable": False, "added": 0, "removed": 0, "changed": 0, "unchanged": 0}, "activities": []}
    if before["id"] != after["id"]:
        raise ValueError("只能比較同一工程的保存版本")
    left, right = ({a["id"]: a for a in snapshot["activities"]} for snapshot in (before, after))
    summary = {"comparable": True, "added": 0, "removed": 0, "changed": 0, "unchanged": 0}
    records = []
    for identity in sorted(left.keys() | right.keys()):
        old, new = left.get(identity), right.get(identity)
        fields = [field for field in COMPARE_FIELDS if old and new and old.get(field) != new.get(field)]
        kind = "added" if old is None else "removed" if new is None else "changed" if fields else "unchanged"
        summary[kind] += 1
        if kind == "unchanged":
            continue
        records.append({"id": identity, "name": (new or old)["name"], "change_type": kind, "before": old, "after": new,
                        "start_change_days": difference(new.get("start"), old.get("start")) if old and new else None,
                        "finish_change_days": difference(new.get("finish"), old.get("finish")) if old and new else None,
                        "float_change": numeric_difference(new.get("total_float"), old.get("total_float")) if old and new else None,
                        "percent_change": numeric_difference(new.get("percent"), old.get("percent")) if old and new else None,
                        "changed_fields": fields})
    return {"summary": summary, "activities": records}


def analyze(snapshot, previous=None, contract=None):
    v2 = contract_id(contract) == V2
    activities = snapshot["activities"]
    statuses = Counter(a["status"] for a in activities)
    percentages = [a["percent"] for a in activities if a["percent"] is not None]
    negatives = [a for a in activities if a["total_float"] is not None and a["total_float"] < 0]
    near = [a for a in activities if a["total_float"] is not None and 0 <= a["total_float"] <= 30]
    wbs = Counter()
    for activity in activities:
        parts = activity["wbs"].split(".")
        for depth in range(1, len(parts) + 1):
            wbs[".".join(parts[:depth])] += 1
    comparison = compare_snapshots(previous, snapshot)
    if v2:
        for change in comparison["activities"]:
            old, new = change["before"], change["after"]
            change["display"] = {"contract_id": V2,
                "start_change_days": date_delta(old.get("start"), new.get("start")) if old and new else None,
                "finish_change_days": date_delta(old.get("finish"), new.get("finish")) if old and new else None}
    lookup = {a["id"]: a for a in activities}
    old_lookup = {a["id"]: a for a in previous["activities"]} if previous else {}
    milestones = []
    for configured in snapshot["milestones"]:
        activity = lookup.get(configured["id"])
        if activity:
            current = milestone_date(activity)
            baseline = activity["baseline_finish"] or activity["baseline_start"]
            milestones.append(configured | {"name": activity["name"], "current_date": current, "baseline_date": baseline,
                                            "variance_days": difference(current, baseline), "month_change_days": activity.get("month_change_days"), "status": activity["status"], "total_float": activity["total_float"]})
            if v2:
                milestones[-1]["display"] = activity_projection(activity, old_lookup.get(activity["id"]))
    return ({"project_id": snapshot["id"], "month": snapshot["month"], "version": snapshot["version"], "source_date": snapshot["source_date"],
            "previous_month": previous["month"] if previous else None, "previous_version": previous["version"] if previous else None,
            "summary": {"total": len(activities), "completed": statuses["Completed"], "in_progress": statuses["In Progress"], "not_started": statuses["Not Started"],
                        "new_count": sum(not a["has_baseline"] for a in activities), "negative_float": len(negatives), "near_critical": len(near),
                        "average_percent": round(sum(percentages) / len(percentages), 2) if percentages else None, "changed_count": comparison["summary"]["changed"]},
            "quality": quality(snapshot), "milestones": milestones, "next_milestone": next_milestone(snapshot), "comparison": comparison,
            "status_counts": dict(statuses), "wbs": [{"path": path, "count": count} for path, count in sorted(wbs.items())],
            "crew_counts": dict(Counter(a["crew"] or "未分類" for a in activities)),
            "risks": sorted(negatives + near, key=lambda a: (a["total_float"], a["id"]))[:100],
            "definitions": {"average_percent": "活動未加權平均，忽略空值", "risk": "來源Float風險篩選，未重算CPM", "near_critical": "0 <= Float <= 30 天"}}
            | (metadata(snapshot, previous) if v2 else {}))