"""Pure portfolio aggregation of saved V2 milestone projections; no I/O."""
from calendar import monthrange
from datetime import date

from .display import V2


def six_month_window(source_date: str | None) -> dict:
    if not source_date:
        return {"start": None, "end": None}
    start = date.fromisoformat(source_date)
    index = start.year * 12 + start.month - 1 + 6
    year, month = divmod(index, 12)
    month += 1
    end = date(year, month, min(start.day, monthrange(year, month)[1]))
    return {"start": start.isoformat(), "end": end.isoformat()}


def project_row(project: dict) -> dict:
    final = project.get("final_id")
    milestones = list({m["id"]: m for m in project["milestones"] if not final or m["id"] == final}.values())
    reasons, unknowns, worsening, recent = [], [], [], []
    window = six_month_window(project.get("data_date" if final else "source_date"))
    for milestone in milestones:
        display = milestone["display"]
        identity = {"milestone_id": milestone["id"], "label": milestone.get("label") or milestone["name"]}
        variance, float_ = display["schedule_variance_days"], milestone.get("total_float")
        if variance is not None and variance < 0:
            reasons.append(identity | {"field": "schedule_variance_days", "value": variance,
                                       "reference_date": display["reference_date"], "current_date": display["current_date"]})
        if float_ is not None and float_ < 0:
            reasons.append(identity | {"field": "total_float", "value": float_})
        for field, value in (("comparable_dates", variance), ("total_float", float_)):
            if value is None and not (field=="total_float" and project.get("management_mode")=="milestone"):
                unknowns.append(identity | {"field": field})
        change = display["monthly_change_days"]
        if change is not None and change < 0:
            worsening.append(identity | {"monthly_change_days": change})
        current = display["current_date"]
        if milestone["status"] != "Completed" and current and window["start"] and window["start"] <= current <= window["end"]:
            recent.append(identity | {"current_date": current})
    for identity in ([final] if not milestones else []) if final else project.get("missing_milestones", []):
        unknowns.append({"milestone_id": identity, "field": "missing_milestone"})
    if not milestones and not unknowns:
        unknowns.append({"milestone_id": None, "field": "missing_milestones"})
    if not window["start"]:
        unknowns.append({"milestone_id": None, "field": "data_date" if final else "source_date"})
    status = "attention" if reasons else "pending" if unknowns else "normal"
    next_id = (project.get("next_milestone") or {}).get("id")
    next_ = next((m for m in milestones if m["id"] == next_id), None)
    return {"management_mode":project.get("management_mode"),"figures":{k:v for k,v in project.get("figures",{}).items() if k!="cost"},"project_id": project["id"], "name": project["name"], "responsible": project.get("responsible"),
            "selected_ref": project["selected_ref"], "previous_ref": project.get("previous_ref"),
            "data_date": project.get("data_date"), "source_date": project.get("source_date"),
            "published_at": project.get("published_at"), "source_file": project.get("source_file"),
            "baseline_file": project.get("baseline_file"), "baseline_id": project.get("baseline_id"), "next_milestone": next_,
            "eot": milestones[0].get("eot") if final and milestones else None, "final_id": final, "department": project.get("department"),
            "final_milestone": milestones[0] if final and milestones else None,
            "status": status, "reasons": reasons, "unknowns": unknowns, "recent_window": window,
            "recent_milestones": recent, "worsening_milestones": worsening,
            "monthly_unknown_count": sum(m["display"]["monthly_change_days"] is None for m in milestones)}


def aggregate(projects: list[dict]) -> dict:
    rows = [project_row(p) for p in {p["id"]: p for p in projects}.values()]
    recent = [dict(item, project_id=r["project_id"], selected_ref=r["selected_ref"], window=r["recent_window"])
              for r in rows for item in r["recent_milestones"]]
    return {"contract_id": V2, "rows": rows, "summary": {
        "attention_projects": sum(r["status"] == "attention" for r in rows),
        "pending_projects": sum(r["status"] == "pending" for r in rows),
        "normal_projects": sum(r["status"] == "normal" for r in rows),
        "recent_milestones": len(recent), "recent_projects": sum(bool(r["recent_milestones"]) for r in rows),
        "worsening_projects": sum(bool(r["worsening_milestones"]) for r in rows),
        "monthly_unknown_projects": sum(bool(r["monthly_unknown_count"]) for r in rows)},
        "recent": recent, "recent_reference": "source-file-date", "window_months": 6,
        "window_inclusive": True}
