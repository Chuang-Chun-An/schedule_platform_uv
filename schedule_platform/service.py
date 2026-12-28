"""Read models for A1/A5; calculations use published snapshot values only."""
from datetime import date

from .data import project_config
from .store import SnapshotStore, preview_key
from .analytics import analyze, quality
from .wbs import read_names, project_nodes
from .display import SnapshotReadPort, activity_projection, contract_id, metadata, V2
from .overview_queries import OverviewQueries
from .schedule_dates import day_difference, activity_date, default_window, overlaps, prior_month
from .focus import focus


class ScheduleService(OverviewQueries):
    def __init__(self, store: SnapshotStore):
        self.store, self.catalog = store, store.catalog
        self.snapshots: SnapshotReadPort = store
        from .governance import GovernanceStore
        from .extensions import ExtensionService
        self.governance = GovernanceStore(store)
        self.extensions = ExtensionService(store)
        self.wbs_names, self.wbs_notice = read_names(store.root)
        from .query import ScheduleQueryService
        self.queries = ScheduleQueryService(self)

    @property
    def months(self):
        return sorted({source["month"] for project in self.catalog["projects"] for source in project["snapshots"]})

    def snapshot_context(self, project_id: str, month: str | None = None, version: int | None = None) -> dict:
        """Resolve both references from one metadata read, then pin the payload."""
        project_config(self.catalog, project_id)
        month = self.months[-1] if month is None else month
        if version is not None and (type(version) is not int or version < 1):
            raise ValueError("版本必須為正整數")
        versions = [p for p in self.store.publications() if p["project_id"] == project_id and p["month"] == month]
        effective = next((p for p in versions if p["is_effective"]), None)
        selected = effective if version is None else next((p for p in versions if p["version"] == version), None)
        if effective is None or selected is None:
            raise ValueError(f"找不到指定Snapshot：{project_id} / {month} / {version or '有效版'}")
        ref = {"project_id": project_id, "month": month, "version": selected["version"]}
        effective_ref = {"project_id": project_id, "month": month, "version": effective["version"]}
        # A concurrent republish can change effective flags, never this payload.
        saved = self.store.get(project_id, month, ref["version"])
        managed = next(p for p in self.governance.projects() if p["id"] == project_id)
        return {"management_mode":"milestone" if saved.get("source_kind")=="milestone" else managed.get("mode"),"project": {"id": project_id, "name": managed["name"], "snapshot_name": saved["name"]},
                "selected_ref": ref, "effective_ref": effective_ref, "is_effective": ref == effective_ref,
                **{key: saved.get(key) for key in ("data_date", "source_date", "published_at", "source_file", "baseline_file", "baseline_id")}}

    def project(self, project_id: str, month: str | None = None, version: int | None = None, contract: str | None = None) -> dict:
        v2 = contract_id(contract) == V2
        config = project_config(self.catalog, project_id)
        month = month or self.months[-1]
        if v2:
            context = self.snapshot_context(project_id, month, version)
            version = context["selected_ref"]["version"]
        result = self.snapshots.get(project_id, month, version)
        result.pop("p6_notebooks", None)
        earlier = [item["month"] for item in config["snapshots"] if item["month"] < month]
        previous = self.snapshots.get(project_id, max(earlier)) if earlier else None
        from .milestone_month import lookup
        registry = next(p for p in self.governance.projects() if p["id"] == project_id)
        if result.get("source_kind")=="milestone":
            registry=dict(registry,mode="milestone",final=result["final"],milestones=result["milestones"])
        old = lookup(previous,registry) if previous and previous["month"] == prior_month(month) else {}
        for activity in result["activities"]:
            if result.get("source_kind") == "xer" or result.get("xer_project"):
                activity["relationship_source"] = "TASKPRED"
            before = old.get(activity["id"], {})
            activity.update(previous_start=before.get("start"), previous_finish=before.get("finish"), month_change_days=day_difference(activity_date(activity), activity_date(before)))
            if v2:
                activity["display"] = activity_projection(activity, old.get(activity["id"]))
        if v2:
            from .inquiry import notes
            result["notes"] = notes(self.store, project_id)
            result["focus"] = focus(self.store, project_id)
            result["milestones"] = registry["milestones"]
        result.update(months=sorted(r["month"] for r in config["snapshots"]), counts={"total": len(result["activities"]), "new": sum(not a["has_baseline"] for a in result["activities"])}, window=default_window(month), registry=registry,
                      versions=[p for p in self.store.publications() if p["project_id"] == project_id and p["month"] == month])
        result.update(project_nodes(result, config, self.wbs_names, self.wbs_notice))
        if v2:
            result.update(metadata(result, previous), effective_ref=context["effective_ref"])
        return result

    def sources(self):
        return {"projects": self.governance.projects(), "publications": self.store.publications(), "logs": self.store.logs(), "mode": "published-snapshots"}

    def analysis(self, project_id, month=None, version=None, previous_month=None, previous_version=None, contract=None):
        contract_id(contract)
        current = self.project(project_id, month, version, contract)
        if previous_month is None:
            earlier = [m for m in current["months"] if m < current["month"]]
            previous_month = max(earlier) if earlier else None
        previous = self.store.get(project_id, previous_month, previous_version) if previous_month else None
        return analyze(current, previous, contract=contract)

    def activity_history(self, project_id, activity_id):
        project_config(self.catalog, project_id)
        history = []
        for publication in sorted(self.store.publications(), key=lambda p: (p["month"], p["version"])):
            if publication["project_id"] != project_id:
                continue
            snapshot = self.store.get(project_id, publication["month"], publication["version"])
            activity = next((a for a in snapshot["activities"] if a["id"] == activity_id), None)
            if activity:
                fields = ("start", "finish", "actual_start", "actual_finish", "percent", "total_float", "status", "baseline_start", "baseline_finish")
                history.append({"month": snapshot["month"], "version": snapshot["version"], "is_effective": snapshot["is_effective"], "published_at": snapshot["published_at"], **{k: activity[k] for k in fields}})
        return {"project_id": project_id, "activity_id": activity_id, "history": history}

    def publish_preview(self, project_id, month):
        snapshot = self.store.loader(self.store.root, self.catalog, project_id, month)
        return self.preview_summary(project_id, month, snapshot)

    def preview_summary(self, project_id, month, snapshot):
        """Offline previews explicitly use the saved snapshot, never a newer source file."""
        registry = next(p for p in self.governance.projects() if p["id"] == project_id)
        version, active = self.store.version_state(project_id, month)
        from .wbs_overview import groups, bounds, compare
        from datetime import date, timedelta
        prev = (date.fromisoformat(month+"-01")-timedelta(days=1)).isoformat()[:7]
        before = next((p for p in self.store.publications() if p["project_id"]==project_id
                       and p["month"]==prev and p["is_effective"]),None)
        old = self.store.get(project_id,prev,before["version"])["activities"] if before else []
        current = {a["id"]:a for a in snapshot["activities"]}
        original = {a["id"]:a for a in old}
        review = []
        for m in registry["milestones"]:
            k=m["id"]
            start = original.get(k,{}).get("finish")
            end = current.get(k,{}).get("finish")
            review.append([k+" "+m["label"],start,end,compare(start,end)])
        prior = groups(old)
        for k,rows in sorted(groups(snapshot["activities"]).items()):
            previous = prior.get(k,{})
            start,end = bounds(previous)[1],bounds(rows)[1]
            review.append(["WBS "+k,start,end,compare(start,end) if rows.keys()==previous.keys() else None])
        return {"review":review,"project_id": project_id, "month": month, "activity_count": len(snapshot["activities"]),
                "new_count": sum(not a["has_baseline"] for a in snapshot["activities"]),
                "milestone_count": len(snapshot["milestones"]), "current_project": registry["current_project"],
                "active": registry["active"], "effective_version": active,
                "next_version": version, "confirmation": preview_key(snapshot, registry["current_project"], version),
                "quality": quality(snapshot), "source_file": snapshot["source_file"], "baseline_file": snapshot.get("baseline_file", project_config(self.catalog, project_id)["baseline_file"]), "data_date": snapshot.get("data_date")}
