"""Typed XLSX from the complete pinned QueryResult; no source or database writes."""
from datetime import date
from io import BytesIO
import json

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.workbook.properties import CalcProperties
from openpyxl.worksheet.page import PageMargins

MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
COLUMNS = [("project_id", "Project", 14), ("wbs", "WBS Path", 18), ("wbs_name", "WBS 名稱", 36),
           ("id", "Activity ID", 20), ("name", "工程內容", 68),
           ("baseline_start", "Baseline Start", 19), ("baseline_finish", "Baseline Finish", 19),
           ("start", "Current Start", 19), ("finish", "Current Finish", 19),
           ("status", "Status", 18), ("data_date", "Data Date", 19),
           ("classification", "工項分類", 16), ("schedule_variance_days", "V2日期偏差（日曆天）", 25),
           ("total_float", "來源Float（天）", 20), ("monthly_change_days", "本月變化（日曆天）", 25)]
DATE_FIELDS = {"baseline_start", "baseline_finish", "start", "finish", "data_date"}


def cell_value(cell, value):
    cell.value = value
    if isinstance(value, str):
        cell.data_type = "s"  # Preserve = / + / - / @ / # text literally, including metadata.
        cell.number_format = "@"
    cell.font = Font(name="Helvetica Neue", size=10)
    cell.alignment = Alignment(vertical="center", horizontal="left" if isinstance(value, str) else "right", wrap_text=True)
    if isinstance(value, date):
        cell.number_format = "yyyy/mm/dd"
    elif isinstance(value, (float, int)):
        cell.number_format = "#,##0" if isinstance(value, int) or value.is_integer() else "General"


def style_sheet(sheet, widths):
    from openpyxl.utils import get_column_letter
    sheet.sheet_view.showGridLines = False
    sheet.freeze_panes = "F2" if sheet.title == "Activities" else "B2"
    for i, width in enumerate(widths, 1):
        sheet.column_dimensions[get_column_letter(i)].width = width
    for cell in sheet[1]:
        cell.font = Font(name="Helvetica Neue", size=10, bold=True, color="233B50")
        cell.fill = PatternFill("solid", fgColor="F2F2F2")
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
    sheet.row_dimensions[1].height = 28
    sheet.auto_filter.ref = sheet.dimensions
    sheet.page_setup.orientation = "landscape"
    sheet.page_setup.fitToWidth, sheet.page_setup.fitToHeight = 1, 0
    sheet.sheet_properties.pageSetUpPr.fitToPage = True
    sheet.page_margins = PageMargins(left=.25, right=.25, top=.25, bottom=.25)
    sheet.print_title_rows = "1:1"
    sheet.print_area = sheet.dimensions


def xlsx_bytes(result: dict) -> bytes:
    if len(result["items"]) != result["total"]:
        raise ValueError("Excel匯出需要全部符合資料，不能使用單頁結果")
    book = Workbook()
    book.calculation = CalcProperties(calcMode="autoNoTable", iterate=True, iterateCount=100, iterateDelta=.001)
    sheet = book.active
    sheet.title = "Activities"
    sheet.append([label for _, label, _ in COLUMNS])
    for row_number, item in enumerate(result["items"], 2):
        for column, (key, _, _) in enumerate(COLUMNS, 1):
            value = item.get(key) if key not in {"schedule_variance_days", "monthly_change_days"} else item["display"].get(key)
            if key in DATE_FIELDS and value:
                value = date.fromisoformat(value)
            cell_value(sheet.cell(row_number, column), value)
        # Names wrap at a usable width; identifiers and full source text remain available.
        sheet.row_dimensions[row_number].height = max(28, 14 * ((len(item.get("name") or "") // 32) + 1))
    style_sheet(sheet, [width for _, _, width in COLUMNS])
    metadata = book.create_sheet("Metadata")
    metadata.append(["欄位", "內容"])
    ref, effective = result["selected_ref"], result["effective_ref"]
    values = {"Project": ref["project_id"], "工程名稱": result["project_name"], "月份": ref["month"],
              "載入時Snapshot版本": ref["version"], "目前有效版本（匯出時）": effective["version"],
              "載入版本狀態": "目前有效" if result["is_effective"] else "已被同月新版取代；本檔仍使用原載入版本",
              "SnapshotRef": json.dumps(ref, ensure_ascii=False, sort_keys=True),
              "normalized_query": json.dumps(result["normalized_query"], ensure_ascii=False, sort_keys=True),
              "符合總數": result["total"], "排序": "WBS Path、Activity ID（升冪）", "contract_id": result["contract_id"],
              "工項分類": "未設定（來源未提供已確認分類，空白不是已分類）",
              "資料口徑": "本資料依最近一次正式發布之 Monthly Schedule Snapshot 為準；本檔固定載入時版本。",
              "數值口徑": "V2延後／惡化為負，提前／改善為正；Float為來源值，日期差採日曆天。",
              "空值": "未提供值留白，不補0；來源檔日期不等於已驗證Data Date。",
              **result["source"]}
    for row_number, (key, value) in enumerate(values.items(), 2):
        if key in {"data_date", "source_date"} and value:
            value = date.fromisoformat(value)
        cell_value(metadata.cell(row_number, 1), key)
        cell_value(metadata.cell(row_number, 2), value)
        metadata.row_dimensions[row_number].height = 30 if key != "normalized_query" else 44
    style_sheet(metadata, [33, 110])
    output = BytesIO()
    book.save(output)
    return output.getvalue()
