"""Pinned, read-only A2 projection. No portfolio DTO or fabricated workfaces."""
from .schedule_dates import prior_month
from .analytics import next_milestone
from .display import activity_projection, date_delta, reference


def project_overview(snapshot: dict, configured: list[dict], history: list[dict]) -> dict:
    from .milestone_month import lookup as endpoints
    lookup = endpoints(snapshot)
    series = [endpoints(h,snapshot["registry"]) for h in history]
    tags = {t for a in snapshot["activities"] for t in a.get("milestone_tags", [])}
    milestones = []
    for config in configured:
        activity = lookup.get(config["id"])
        points, previous = [], None
        for past,index in zip(history,series):
            if points and points[-1]["month"] != prior_month(past["month"]):
                previous = None
            saved = index.get(config["id"])
            points.append({"month": past["month"], "source_ref": reference(past), "status":(saved or {}).get("status"),
                           "display": activity_projection(saved or {}, previous),
                           "total_float": (saved or {}).get("total_float"),
                           **{key: past.get(key) for key in ("data_date", "source_date", "published_at", "source_file", "baseline_file", "baseline_id")}})
            previous = saved
        display = points[-1]["display"] if points else activity_projection({})
        tag = config.get("tag")
        available = bool(activity and tag and tag in tags)
        milestones.append({"id": config["id"], "label": config["label"],
                           "name": (activity or {}).get("name"), "status": (activity or {}).get("status"),
                           "note":(activity or {}).get("note"), "available": activity is not None, "tag": tag, "display": display,
                           "total_float": (activity or {}).get("total_float"), "history": points,
                           "drilldown": {"available": available, "tag": tag,
                                         "reason": None if available else "未提供完整 UDF 標籤對應／活動"}})
    upcoming = next_milestone(snapshot)
    next_row = next((m for m in milestones if upcoming and m["id"] == upcoming["id"]), None)
    current = next_row["display"]["current_date"] if next_row else None
    # A file date is an explicitly separate reference, never a verified Data Date.
    countdown = {"days": date_delta(current, snapshot.get("data_date")),
                 "reference_date": snapshot.get("data_date"), "reference_kind": "data-date",
                 "source_reference_days": date_delta(current, snapshot.get("source_date")),
                 "source_reference_date": snapshot.get("source_date")}
    return {**{key: snapshot.get(key) for key in ("id", "month", "version", "selected_ref", "effective_ref", "previous_ref", "data_date", "source_date", "source_file", "baseline_file", "baseline_id", "published_at", "contract_id", "mode", "formal_source")},
            "name": snapshot["registry"]["name"], "is_effective": snapshot["selected_ref"] == snapshot["effective_ref"],
            "stage": "prototype", "milestones": milestones, "next_milestone": next_row,
            "countdown": countdown, "activity_count": snapshot["counts"]["total"],
            "workfaces": {"available": False, "status": "not-configured", "items": [],
                          "reason": "本月尚無生效工作面"}}
