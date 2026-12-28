"""Reports built from the same saved records used by the interactive views."""
from html import escape
from urllib.parse import urlencode
import csv
import io

from .service import overlaps
from .display import V2, contract_id
import json


REPORTS = [
    {"id": "overview", "title": "重要里程碑報表", "description": "獨立基準、當期預估、Float 與月間變化"},
    {"id": "monthly", "title": "三個月施工計畫", "description": "所選月份首日起三個曆月內的活動與實際日期"},
    {"id": "comparison", "title": "月份差異報表", "description": "與前一可用月份比較的新增、移除與變動活動"},
    {"id": "extensions", "title": "展延案件與事件報表", "description": "文件申請與原文出處、事件最新處理狀態及人工核定依據"},
]


def report_catalog(project_id, month, contract=None):
    contract_id(contract)
    entries = []
    for report in REPORTS:
        for format_ in ("csv", "html"):
            entries.append(report | {"format": format_, "url": "/api/report?" + urlencode({"id": report["id"], "project_id": project_id, "month": month, "format": format_} | ({"contract": "v2"} if contract == "v2" else {}))})
    return {"project_id": project_id, "month": month, "reports": entries}


def export_context(snapshot):
    source_id = " (" + snapshot["baseline_id"] + ")" if snapshot.get("report_cutoff") and snapshot.get("baseline_id") else ""
    return {"contract_id": snapshot["contract_id"],
            "selected_ref": json.dumps(snapshot["selected_ref"], ensure_ascii=False),
            "previous_ref": json.dumps(snapshot.get("previous_ref"), ensure_ascii=False),
            "source_note": f"{snapshot['source_file']}；獨立基準 {snapshot.get('baseline_file', '未提供')}{source_id}；V2 延後／惡化為負，Float原值；Data Date {snapshot.get('data_date') or '未提供'}"}


def ref_label(value):
    return f"{value['project_id']}／{value['month']} v{value['version']}" if value else "無前期"


def report_records(service, report_id, project_id, month, contract=None):
    v2 = contract_id(contract) == V2
    if report_id not in {r["id"] for r in REPORTS}:
        raise ValueError("找不到此報表")
    snapshot = service.project(project_id, month, contract=contract)
    source_note = f"{snapshot['source_file']}；獨立基準 {snapshot['baseline_file']}；來源檔日期 {snapshot['source_date']}；有效版本 v{snapshot['version']}；P6 Data Date {snapshot.get('data_date') or '未提供'}"
    if report_id == "overview":
        fields = [("project", "工程"), ("id", "Activity ID"), ("name", "里程碑"), ("status", "來源狀態"), ("baseline", "基準日期"), ("current", "當期日期"), ("variance", "基準差_日曆天"), ("monthly", "月間差_日曆天"), ("float", "來源浮時_天")]
        overview = service.overview(month) if not v2 else {"projects": []}
        # Direct history/report requests remain readable even if the project is inactive.
        selected = next((p for p in overview["projects"] if p["id"] == project_id), None)
        if selected:
            milestones = selected["milestones"]
        else:
            analysis = service.analysis(project_id, month, version=snapshot["version"], contract=contract)
            milestones = analysis["milestones"]
        records = [{"project": project_id, "id": m["id"], "name": m.get("label", m["name"]), "status": m["status"], "baseline": m["baseline_date"], "current": m["current_date"], "variance": m["variance_days"], "monthly": m.get("month_change_days"), "float": m["total_float"]} for m in milestones]
        if v2:
            # Reuse the pinned snapshot; an intervening republish cannot change this report.
            analysis = service.analysis(project_id, month, version=snapshot["version"], contract="v2")
            records = [{"project": project_id, "id": m["id"], "name": m.get("label", m["name"]), "status": m["status"],
                        "baseline": m["display"]["reference_date"], "current": m["display"]["current_date"],
                        "variance": m["display"]["schedule_variance_days"], "monthly": m["display"]["monthly_change_days"], "float": m["total_float"]} for m in analysis["milestones"]]
    elif report_id == "monthly":
        fields = [("id", "Activity ID"), ("name", "工項"), ("wbs", "WBS"), ("status", "來源狀態"), ("start", "當期開始"), ("finish", "當期完成"), ("actual_start", "實際開始"), ("actual_finish", "實際完成"), ("percent", "完成百分比"), ("remaining_duration", "剩餘工期_來源天"), ("crew", "工班分配")]
        records = [a for a in snapshot["activities"] if overlaps(a, snapshot["window"]["start"], snapshot["window"]["end"])]
        source_note += f"；日期窗 {snapshot['window']['start']}～{snapshot['window']['end']}，含邊界"
    elif report_id == "comparison":
        fields = [("id", "Activity ID"), ("name", "工項"), ("type", "變化類型"), ("before_finish", "前期完成"), ("after_finish", "當期完成"), ("finish_change_days", "完成日差_日曆天"), ("float_change", "浮時變化_天"), ("percent_change", "百分點變化"), ("fields", "變化欄位")]
        analysis = service.analysis(project_id, month, version=snapshot["version"] if v2 else None, contract=contract)
        records = [{"id": item["id"], "name": item["name"], "type": item["change_type"], "before_finish": (item["before"] or {}).get("finish"), "after_finish": (item["after"] or {}).get("finish"), "finish_change_days": item["finish_change_days"], "float_change": item["float_change"], "percent_change": item["percent_change"], "fields": ", ".join(item["changed_fields"])} for item in analysis["comparison"]["activities"]]
        if v2:
            for row, item in zip(records, analysis["comparison"]["activities"]):
                row["finish_change_days"] = item["display"]["finish_change_days"]
        source_note += f"；比較月份 {analysis['previous_month'] or '無前期，不能比較'}"
    else:
        fields = [("case", "案件"), ("type", "紀錄種類"), ("name", "里程碑或事件"), ("start", "事件開始"), ("end", "事件結束"), ("claimed", "文件申請_天"), ("approved", "核定_天"), ("status", "資料狀態"), ("source", "原文出處")]
        fields += [("workflow", "事件處理狀態"), ("manual_days", "人工核定_天"),
                   ("manual_date", "人工核定日期"), ("manual_source", "人工核定來源")]
        data = service.extensions.list_cases(project_id)
        cases = {c["id"]: c for c in data["cases"]}
        records = []
        for case in cases.values():
            for milestone in case.get("claimed_milestones", []):
                records.append({"case": case["title"], "type": "里程碑申請主張", "name": milestone.get("tag", milestone.get("milestone_id")), "start": None, "end": None, "claimed": milestone["claimed_days"], "approved": milestone.get("approved_days"), "status": case["status"], "source": str(milestone.get("source_ref", case.get("document", "")))})
        for event in data["events"]:
            approval = event.get("approval") or {}
            records.append({"case": cases.get(event["case_id"], {}).get("title", "工程列管"), "type": "事件紀錄", "name": event["title"], "start": event.get("start_date"), "end": event.get("end_date"), "claimed": event.get("claimed_days"), "approved": event.get("approved_days"), "status": event["status"], "source": str(event.get("source_ref", "")),
                            "workflow": event.get("workflow"), "manual_days": approval.get("days"),
                            "manual_date": approval.get("date"), "manual_source": approval.get("source_ref")})
        if v2:
            from .periods import register
            fields += [("individual","個別評估"),("overall","整體分析"),("requested","送審申請"),("revision","引用版次")]
            for event in data["events"]:
                for item in event.get("evaluations",[]):
                    records.append(dict(case=cases.get(event["case_id"], {}).get("title", "工程列管"),type="個別評估",
                                        name=event["title"]+" "+item["tag"],individual=item.get("days"),
                                        source=item.get("source_ref"),start=item.get("analysis_date"),revision=item.get("revision")))
                analysis = event.get("analysis", {})
                for milestone, days in analysis.get("days", {}).items():
                    records.append(dict(case="工程列管", type="事件分析", name=event["title"]+" "+milestone,
                                        individual=days, start=analysis.get("at"), revision=event["revision"]))
            for case in cases.values():
                work = case.get("workspace")
                if not work:
                    continue
                for item in [work, *work["history"]]:
                    for idx, milestone in enumerate(work["ids"]):
                        records.append(dict(case=case["title"], type="整體分析" if item is work else "計畫書送審",
                                            name=milestone, start=item["at"], overall=item["vals"][idx],
                                            revision=item.get("label"), source=item.get("ref",work["basis"]),
                                            manual_days=work["approval"]["vals"][idx] if item is work and work.get("approval") else None))
            for row in register(service.store,project_id):
                kind=row["kind"]
                if kind not in ("analysis","submit","approve"):
                    continue
                values=row["days"] if kind=="analysis" else row["claims"] if kind=="submit" else {row["milestone"]:row["days"]}
                for k,v in values.items():
                    records.append(dict(case=project_id, name=k, start=row["date"], source=row["source"],
                                        type={"analysis":"整體分析","submit":"計畫書送審","approve":"人工核定"}[kind],
                                        revision=" / ".join(row[t] for t in ("label","analysis","plan","baseline") if row.get(t)),
                                        **{{"analysis":"overall","submit":"requested","approve":"manual_days"}[kind]:v}))
        source_note += "；「核定_天」與「資料狀態」為原始紀錄。事件處理狀態及人工核定依匯出時最新事件，與所選時程月份及送審版本分開。事件區間不等於淨展延"
    if v2:
        context = export_context(snapshot)
        if report_id in ("overview", "comparison"):
            context["previous_ref"] = json.dumps(analysis["previous_ref"], ensure_ascii=False)
        fields += [("contract_id", "顯示契約"), ("selected_ref", "所選版本引用"), ("previous_ref", "比較版本引用")]
        records = [r | context for r in records]
        source_note += "；V2 延後／惡化為負、提前／改善為正，Float保持來源值；本次 " + ref_label(snapshot["selected_ref"]) + "；比較 " + ref_label(json.loads(context["previous_ref"]))
    else:
        source_note += "；legacy日期差：延後為正、提前為負"
    return {"title": next(r["title"] for r in REPORTS if r["id"] == report_id), "project_id": project_id, "month": month, "source_note": source_note, "fields": fields, "records": records, "export_context": context if v2 else {}}


def csv_bytes(fields, records):
    output = io.StringIO(newline="")
    writer = csv.writer(output)
    writer.writerow([label for _, label in fields])
    for row in records:
        values = []
        for key, _ in fields:
            value = row.get(key)
            # Exported text must stay text when opened in a spreadsheet.
            if isinstance(value, str) and value.lstrip().startswith(("=", "+", "-", "@")):
                value = "'" + value
            values.append(value)
        writer.writerow(values)
    return output.getvalue().encode("utf-8-sig")


def render_report(service, report_id, project_id, month, format_, contract=None):
    data = report_records(service, report_id, project_id, month, contract=contract)
    if format_ == "csv":
        context = data["export_context"] | {"report_project": project_id, "report_month": month, "report_source": data["source_note"]}
        rows = [record | context | {"record_status": "資料"} for record in data["records"]] or [context | {"record_status": "無符合資料"}]
        fields = data["fields"] + [("record_status", "紀錄狀態"), ("report_project", "工程代碼"), ("report_month", "報表月份"), ("report_source", "來源與限制")]
        return csv_bytes(fields, rows), "text/csv; charset=utf-8"
    if format_ != "html":
        raise ValueError("報表格式僅支援 csv 或 html")
    visible_fields = [(key, label) for key, label in data["fields"] if key not in ("contract_id", "selected_ref", "previous_ref")]
    columns = "".join(f"<th>{escape(label)}</th>" for _, label in visible_fields)
    rows = "".join("<tr>" + "".join(f"<td>{escape(str(row.get(key))) if row.get(key) is not None else '—'}</td>" for key, _ in visible_fields) + "</tr>" for row in data["records"])
    html = f'''<!doctype html><html lang="zh-Hant"><meta charset="utf-8"><title>{escape(data['title'])}</title>
<style>body{{font:13px 'Microsoft JhengHei',sans-serif;color:#253d4a;margin:30px}}h1{{font-size:23px}}p{{line-height:1.8}}.source{{background:#eef5f0;padding:12px;font-size:11px}}table{{border-collapse:collapse;width:100%;font-size:11px}}th,td{{border:1px solid #d6e1dd;padding:7px;text-align:left;vertical-align:top;overflow-wrap:anywhere}}th{{background:#edf4ef}}button{{padding:10px 20px;background:#147d70;color:white;border:0;border-radius:4px}}@media print{{@page{{size:A4 landscape;margin:12mm}}body{{margin:0}}button{{display:none}}thead{{display:table-header-group}}tr{{break-inside:avoid}}}}</style>
<button onclick="window.print()">列印／另存 PDF</button><h1>{escape(data['title'])}</h1><p>{escape(project_id)} ／ {escape(month)} ／ 共 {len(data['records'])} 筆</p><p class="source">{escape(data['source_note'])}</p><table><thead><tr>{columns}</tr></thead><tbody>{rows}</tbody></table><p>未知資料以 — 顯示；日期差為日曆日，來源 Float 與核定展延分開。</p></html>'''
    return html.encode("utf-8"), "text/html; charset=utf-8"
