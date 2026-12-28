from datetime import date
from io import BytesIO
from openpyxl import Workbook
from .query_export import COLUMNS, cell_value
import json

SCHEMA = """CREATE TABLE IF NOT EXISTS current_notes(
 project TEXT, activity TEXT, note TEXT NOT NULL, PRIMARY KEY(project,activity))"""


def notes(store, project):
    with store.connect() as db:
        return dict(db.execute("SELECT activity,note FROM current_notes WHERE project=?", (project,)))


def save_note(service, value):
    p, activity, text = (value.get(k) for k in ("project_id","activity","note"))
    if not isinstance(text,str) or len(text)>2000:
        raise ValueError("備註上限 2000 字")
    source = service.snapshots.get(p, value.get("month"), value.get("version"))
    if not any(a["id"]==activity for a in source["activities"]):
        raise ValueError("工項未對應")
    with service.store.connect() as db:
        db.execute("INSERT OR REPLACE INTO current_notes VALUES (?,?,?)", (p,activity,text))
    return {"note":text}


def workbook(service, value):
    wb = Workbook()
    ws = wb.active
    summary = value.get("summary")
    if summary is not None:
        if not isinstance(summary, list) or not summary or any(
            not isinstance(row, list) or len(row) != 16 or
            any(v is not None and not isinstance(v, (str, int, float)) for v in row)
            for row in summary
        ):
            raise ValueError("工序彙整格式錯誤")
        ws.title = "作業明細"
        meta = wb.create_sheet("工序彙整", 0)
    else:
        ws.title = "符合工項"
        meta = wb.create_sheet("查詢來源")
    counts = {}
    def write(sheet, values):
        row = counts.get(sheet.title,0)+1
        counts[sheet.title] = row
        for i, v in enumerate(values,1):
            cell_value(sheet.cell(row,i), "、".join(map(str,v)) if isinstance(v,list) else v)
    if summary is not None:
        for row in summary:
            write(meta, row)
        meta.freeze_panes = "D2"
        meta.auto_filter.ref = meta.dimensions
    else:
        write(meta,["執行條件",json.dumps(value.get("filters"),ensure_ascii=False)])
        write(meta,["工程","月份","版本","Data Date","基準","來源","入選筆數","顯示契約","載入時有效版","匯出時有效版"])
    columns = {k:title for k,title,_ in COLUMNS if k!="classification"}
    columns.update(month="月份",version="發布版",baseline_file="基準",note="目前備註（非快照）",
                   actual_start="實際開始",actual_finish="實際完成",remaining_duration="剩餘工期",
                   predecessors="前置",successors="後置",milestone_tags="里程碑要徑",crew="工班")
    if summary is not None or "includeMemo" in value:
        columns["percent"] = "進度 (%)"
        columns["original_duration"] = "原始工期"
    fields = value.get("fields")
    if fields:
        keep = {"project_id","id","name","wbs","month","version","data_date","baseline_file","note"} | set(fields)
        columns = {k:v for k,v in columns.items() if k in keep}
        if "includeMemo" in value:
            ordered = ["project_id", "month", "version", *fields, *columns]
            columns = {k:columns[k] for k in ordered if k in columns}
    if value.get("includeMemo") is False:
        columns.pop("note", None)
    elif value.get("includeMemo") is True:
        columns["note"] = "個人備忘"
    write(ws,columns.values())
    for block in value.get("groups",[]):
        ref = block["ref"]
        snap = service.project(ref["project_id"],ref["month"],ref["version"],contract="v2")
        if summary is None:
            write(meta,[snap["id"],snap["month"],snap["version"],snap.get("data_date") or "未提供",
                    snap.get("baseline_file"),snap.get("source_file"),len(block["ids"]),snap["contract_id"],block.get("loaded_version"),snap["effective_ref"]["version"]])
        names = {n["path"]:n.get("name") for n in snap["wbs_nodes"]}
        entries = {a["id"]:a for a in snap["activities"]}
        for index,key in enumerate(block["ids"]):
            if key not in entries:
                raise ValueError("版本與工項不符")
            a = entries[key]
            data = a | a["display"] | ref | dict(data_date=snap.get("data_date"), baseline_file=snap.get("baseline_file"),
                                                   wbs_name=names.get(a.get("wbs")), note=block["notes"][index] if "notes" in block and value.get("includeMemo") is not False else "")
            for k in ("baseline_start","baseline_finish","start","finish","actual_start","actual_finish","data_date"):
                if data.get(k):
                    data[k]=date.fromisoformat(data[k])
            write(ws,[data.get(k) for k in columns])
    ws.freeze_panes = "D2"
    ws.auto_filter.ref = ws.dimensions
    for sheet in wb:
        for c in sheet[1]:
            sheet.column_dimensions[c.column_letter].width = 44 if c.value in ("工程內容","目前備註（非快照）","來源","基準") else 20
    out = BytesIO()
    wb.save(out)
    return out.getvalue()
