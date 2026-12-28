"""Read projections shared by HTTP and the frozen offline export."""
from .eot_documents import read_books

from .governance import ROLES, permissions, require_permission
from .settings import buildings
from .reports import csv_bytes


def context(service, actor) -> dict:
    return ({"projects": service.governance.projects(), "months": service.months, "role": actor["role"], "roles": ROLES, "permissions": permissions(actor), "mode": "local-excel"})


def management(service, actor) -> dict:
    require_permission(actor, "manage")
    audit = service.governance.audit_logs() + [{"id": f"publish-{log['id']}", "action": log["action"], "project_id": log["project_id"], "role": log.get("published_role"), "operator": log.get("published_by"), "created_at": log["created_at"], "detail": {"month": log["month"], "version": log["version"], "note": log.get("publish_note")}} for log in service.store.logs()]
    cases = {c["id"]: c for c in service.extensions.list_cases()["cases"]}
    for log in service.extensions.audit_logs():
        detail = log["detail"]
        project_id = detail.get("project_id") or cases.get(detail.get("case_id"), {}).get("project_id")
        audit.append({"id": f"extension-{log['id']}", "action": log["action"], "project_id": project_id, "role": log["actor"]["role"], "operator": log["actor"]["name"], "created_at": log["created_at"], "detail": {"record_id": log["record_id"], "title": detail.get("title", detail.get("name")), "revision": detail.get("revision")}})
    return ({"buildings": buildings(service.store), "projects": service.governance.projects(), "roles": ROLES, "permissions": permissions(actor), "audit": sorted(audit, key=lambda item: item["created_at"], reverse=True), "backups": service.governance.backups()})


def extensions(service, project: str | None) -> dict:
    from .periods import register
    from .eot_workspace import read
    cases = service.extensions.list_cases(project)
    books = read_books(service.store.root)
    workspace = read(service.extensions, project) if project else None
    selected = {r["id"] for r in cases["cases"]}
    evidence = {}
    for row in cases["events"] + cases["cases"]:
        book = books.get(row["id"])
        if book and book.get("case", row.get("case_id", row["id"])) in selected:
            evidence[row["id"]] = book
    for row in cases["cases"]:
        if row["id"] == "DEMO01A-EOT1" and row["id"] in evidence:
            row["source_notes"] = [s.replace("未將該矛盾事件納入種子", "依標題列管，日期待確認")
                                   for s in row.get("source_notes", [])]
    cases["source_notes"] = [s for row in cases["cases"] for s in row.get("source_notes", [])]
    if workspace:
        for case in workspace["cases"]:
            key = case["id"]
            if key not in evidence:
                continue
            prior = next((s for s in cases["submissions"] if s["case_id"] == key), None)
            case["document_status"] = ("已有送審紀錄" if case["history"] or prior else "尚未提送")
            case["previous_version"] = prior["business_version"] if prior else None
            if case["note"] in (
                "以文件申請主張展示；尚未取得本次展延核定結果。事件僅摘錄代表資料，不是完整事件集。",
                "文件以2024-01-01核定的整體施工網圖0版提出申請；本次展延核定結果未提供。事件僅摘錄代表資料。",
            ):
                case["note"] = "第一次展延計畫書（原稿）"
    return (cases | {
        "workspace": workspace,
        "register": register(service.store, project),
        "evidence": evidence,
    })


def snapshot_csv(snapshot: dict, contract: str | None) -> bytes:
    if snapshot.get("source_kind")=="milestone":
        fields=["id","label","approved","finish","done","variance","change","note"]
        return csv_bytes([(field,field) for field in fields],snapshot["milestones"])
    fields = ["id", "name", "status", "wbs", "baseline_start", "baseline_finish", "start", "finish", "total_float", "percent", "has_baseline", "crew"]
    rows = snapshot["activities"]
    if contract == "v2":
        fields += ["schedule_variance_days", "monthly_change_days", "comparison_endpoint", "contract_id", "selected_ref", "previous_ref", "source_note"]
        from .reports import export_context
        context = export_context(snapshot)
        rows = [a | a["display"] | context for a in rows]
    return csv_bytes([(field, field) for field in fields], rows)
