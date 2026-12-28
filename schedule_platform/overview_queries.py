"""A1 and A2 read projections. No direct file or database access."""
from collections import Counter
from .figures import published, trend
from .milestone_month import lookup as endpoints
from .analytics import next_milestone
from .display import activity_projection, contract_id, V2
from .portfolio import aggregate
from .schedule_dates import activity_date, day_difference, prior_month


class OverviewQueries:
    def overview(self, month: str | None = None, contract: str | None = None) -> dict:
        v2 = contract_id(contract) == V2
        latest = v2 and month is None
        target_month = month or self.months[-1]
        publications = self.snapshots.publications() if v2 else []
        projects = []
        registry = {p["id"]: p for p in self.governance.projects()}
        for config in self.catalog["projects"]:
            if not registry[config["id"]]["active"]:
                continue
            month = target_month
            if latest:
                month = max((p["month"] for p in publications if p["is_effective"] and p["project_id"] == config["id"]), default=None)
                if not month:
                    continue
            if not latest and month not in {s["month"] for s in config["snapshots"]}:
                continue
            snapshot = self.project(config["id"], month, contract=contract)
            lookup = endpoints(snapshot)
            managed = snapshot.get("registry") or registry[config["id"]]
            history_months = sorted({p["month"] for p in self.snapshots.publications()
                                     if p["project_id"] == config["id"] and p["is_effective"] and p["month"] <= month})
            history_sources = [(m, snapshot if v2 and m == month else self.snapshots.get(config["id"], m)) for m in history_months]
            milestones = []
            indexes=[endpoints(past,managed) for _,past in history_sources]
            for selected in (managed if v2 else config)["milestones"]:
                activity = lookup.get(selected["id"])
                if activity is None:
                    continue
                current_date = activity_date(activity)
                baseline_date = activity["baseline_finish"] or activity["baseline_start"]
                history = []
                previous_activity = None
                previous_month = None
                for (past_month, past),index in zip(history_sources,indexes):
                    if previous_month != prior_month(past_month):
                        previous_activity = None
                    previous_month = past_month
                    past_activity = index.get(selected["id"],{})
                    history.append({"month": past_month, "date": activity_date(past_activity), "status":past_activity.get("status"), "total_float": past_activity.get("total_float")})
                    if v2:
                        history[-1]["source_ref"] = {"project_id": config["id"], "month": past_month, "version": past["version"]}
                        history[-1].update(display=activity_projection(past_activity, previous_activity), baseline_id=past.get("baseline_id"), baseline_file=past.get("baseline_file"),
                                           data_date=past.get("data_date"), source_date=past.get("source_date"),
                                           published_at=past.get("published_at"), source_file=past.get("source_file"))
                        previous_activity = past_activity or None
                if snapshot.get("source_kind")=="milestone":
                    display=history[-1]["display"] if v2 else {}
                    activity.update(previous_finish=display.get("previous_date"),previous_start=None,
                                    month_change_days=day_difference(current_date,display.get("previous_date")),display=display)
                milestones.append({"id": activity["id"], "name": activity["name"], "label": selected["label"], "status": activity["status"], "current_date": current_date, "baseline_date": baseline_date,
                    "variance_days": day_difference(current_date, baseline_date), "previous_date": activity["previous_finish"] or activity["previous_start"], "month_change_days": activity["month_change_days"], "total_float": activity["total_float"], "history": history})
                if v2:
                    milestones[-1]["display"] = activity["display"]
            projects.append({key: snapshot[key] for key in ("id", "name", "month", "source_date", "version", "published_at", "baseline_count")} | {"name": managed["name"], "snapshot_name": snapshot["name"], "responsible": managed["responsible"], "active": managed["active"],
                            "published_by": snapshot.get("published_by"), "publish_note": snapshot.get("publish_note"), "data_date": snapshot.get("data_date"), "current_project": snapshot.get("current_project"),
                            "activity_count": len(snapshot["activities"]), "new_count": snapshot["counts"]["new"], "status_counts": dict(Counter(a["status"] for a in snapshot["activities"])), "milestones": milestones, "next_milestone": next_milestone(snapshot)})
            if v2:
                projects[-1].update({key: snapshot[key] for key in ("contract_id", "legacy_contract_id", "legacy_fields", "selected_ref", "previous_ref", "effective_ref", "mode", "formal_source")})
                figures=published(self.store,config["id"],month)
                projects[-1].update(management_mode=managed.get("mode"),figures={k:v for k,v in figures[-1].items() if k!="cost"} if figures else {},source_file=snapshot.get("source_file"), baseline_file=snapshot.get("baseline_file"),
                                    baseline_id=snapshot.get("baseline_id"), final_id=managed.get("final"), department=managed.get("department"),
                                    missing_milestones=[m["id"] for m in managed["milestones"] if m["id"] not in lookup])
                from .periods import enrich
                enrich(self,config["id"],milestones,snapshot.get("baseline_file"))
        return {"month": target_month, "months": self.months, "projects": projects} | ({"contract_id": V2, "portfolio": aggregate(projects)} if v2 else {})

    def project_overview(self, project_id: str, month: str | None = None, version: int | None = None) -> dict:
        """Pin one project; the final history point is always the selected version."""
        from .project_overview import project_overview
        snapshot = self.project(project_id, month, version, contract="v2")
        publications = self.snapshots.publications()
        earlier = sorted((p for p in publications if p["project_id"] == project_id and p["is_effective"]
                          and p["month"] < snapshot["month"]), key=lambda p: p["month"])
        history = [self.snapshots.get(project_id, p["month"], p["version"]) for p in earlier] + [snapshot]
        result = project_overview(snapshot, snapshot["milestones"], history)
        from .periods import enrich
        enrich(self,project_id,result["milestones"],snapshot.get("baseline_file"))
        from .wbs_overview import project_tree
        figures=published(self.store,project_id,snapshot["month"])
        result.update(progress=trend(figures),management_mode=snapshot["registry"].get("mode"),figures=figures[-1] if figures else {})
        result.update(focus=snapshot["focus"], wbs=[] if snapshot.get("source_kind")=="milestone" else project_tree(self.store, history), depth=snapshot["registry"].get("depth"),
                      final=snapshot["registry"].get("final"))
        return result
