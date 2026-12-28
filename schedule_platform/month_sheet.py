"""Round-trip progress on a project-specific, locked workbook."""
import io
import re
from datetime import date, datetime
from zipfile import ZipFile

from openpyxl import Workbook, load_workbook
from openpyxl.styles import Font, PatternFill, Protection, Alignment
from openpyxl.utils import get_column_letter

from .settings import project_xml
from .reschedule import calendar

HEAD = ("作業 UID","WBS","作業名稱","基準開始","基準完成","預定開始","預定完成","實際開始","實際完成","原始工期（日）","剩餘工期（日）")


def units(value, seconds, uid):
    m = re.fullmatch(r"PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?",value or "")
    if not m or not any(m.groups()):
        raise ValueError(uid+" 缺工期或不支援的工期格式")
    h,minute,s = [int(x or 0) for x in m.groups()]
    days, rem = divmod(h*3600+minute*60+s,seconds)
    if rem:
        raise ValueError(uid+" 目前僅支援整工作日工期")
    return days


def sheet_rows(data):
    source = project_xml(data["xml"])
    base = project_xml(data["baseline"])["tasks"]
    try:
        _,seconds = calendar(data["xml"],source["calendar"])
    except (TypeError,KeyError,ValueError) as exc:
        raise ValueError("日曆無法解析，受影響作業 "+", ".join(source["tasks"])+"："+str(exc)) from exc
    rows = {}
    for uid,t in source["tasks"].items():
        saved = data["progress"].get(uid,{})
        b = base.get(uid,{})
        mile = t.get("Milestone")=="1"
        start = saved.get("actual_start") or (t.get("ActualStart") or "")[:10]
        end = saved.get("actual_finish") or (t.get("ActualFinish") or "")[:10]
        original = saved.get("original")
        if original is None:
            duration = t.get("Duration") or (t.get("RemainingDuration") if not start or end else None)
            original = 0 if mile else units(duration,seconds,uid)
        remaining = 0 if end or mile else original if not start else saved.get("remaining")
        if remaining is None:
            remaining = units(t.get("RemainingDuration"),seconds,uid)
        rows[uid]=[uid,t.get("WBS") or t.get("OutlineNumber") or "",t.get("Name") or uid,
                   (b.get("Start") or "")[:10],(b.get("Finish") or "")[:10],
                   (t.get("Start") or "")[:10],(t.get("Finish") or "")[:10],start,end,original,remaining]
    return rows


def workbook(data, key):
    wb=Workbook()
    ws=wb.active
    ws.title="月度填報"
    ws.append(["工程",data["pid"],"月份",key[0],"網圖版本",data["revision"],"截止日",key[1]])
    ws.append(["僅填淺黃欄。未開工改原始工期，施工中填剩餘工期，已完成填實際完成並將剩餘清空或歸零。日期用 YYYY-MM-DD。"])
    ws.merge_cells("A2:K2")
    ws.append(HEAD)
    for j,width in enumerate((15,18,46,16,16,16,16,16,16,19,19),1):
        ws.column_dimensions[get_column_letter(j)].width=width
    for line,values in enumerate(sheet_rows(data).values(),4):
        ws.append(values if values[7] or not values[9] else values[:10]+[""])
        for i,cell in enumerate(ws[line]):
            if isinstance(cell.value,str):
                cell.data_type="s"
            if i in (7,8):
                cell.number_format="yyyy-mm-dd"
            editable=(i in (7,8) and not values[i]) or (i==9 and not values[7] and values[9]>0) or (i==10 and not values[8] and values[9]>0)
            cell.protection=Protection(locked=not editable)
            cell.fill=PatternFill("solid",fgColor="FFF2BF" if editable else "EDF4F6" if cell.row%2==0 else "FFFFFF")
    for cell in ws[3]:
        cell.font=Font(bold=True,color="FFFFFF")
        cell.fill=PatternFill("solid",fgColor="136D69")
        cell.alignment=Alignment(horizontal="center",vertical="center")
    ws.row_dimensions[3].height=26
    ws.freeze_panes="D4"
    ws.protection.sheet=True
    ws.auto_filter.ref=f"A3:K{ws.max_row}"
    ws.protection.autoFilter=False
    meta=wb.create_sheet("識別")
    meta.append(key)
    meta.sheet_state="veryHidden"
    out=io.BytesIO()
    wb.save(out)
    return out.getvalue()


def stamp(value):
    if isinstance(value,datetime):
        value=value.date()
    if isinstance(value,date):
        return value.isoformat()
    if value=="":
        return ""
    if not isinstance(value,str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}",value):
        raise ValueError
    return date.fromisoformat(value).isoformat()


def validate_row(row, ref, cutoff, mile):
    if row[:7]!=ref[:7]:
        raise ValueError("唯讀欄位已變更，請恢復 "+next(HEAD[i] for i in range(7) if row[i]!=ref[i]))
    try:
        start,end=map(stamp,row[7:9])
    except ValueError:
        raise ValueError("實際開始或完成請填 YYYY-MM-DD") from None
    if (ref[7] and start!=ref[7]) or (ref[8] and end!=ref[8]):
        raise ValueError("不可刪改既有實績")
    if start>cutoff or end>cutoff or (end and (not start and not mile or start>end)):
        raise ValueError("實際日期請依開始、完成、截止日順序填寫")
    original,left=row[9:]
    if type(original) is not int or original<0 or (original==0)!=mile:
        raise ValueError("原始工期須為正整數工作日，里程碑為零")
    if (start or end) and original!=ref[9]:
        raise ValueError("已開始不可改原始工期")
    if left!="" and (type(left) is not int or left<0):
        raise ValueError("剩餘工期須為非負整數工作日")
    if mile or end:
        if left not in ("",0):
            raise ValueError("已完成或里程碑的剩餘工期請清空或填零")
        left=0
    elif not start:
        if left not in ("",original):
            raise ValueError("未開工請改原始工期")
        left=original
    elif not left:
        raise ValueError("施工中須填正整數剩餘工期")
    return dict(actual_start=start,actual_finish=end,original=original,remaining=left)


def parse(raw, data, key):
    try:
        with ZipFile(io.BytesIO(raw)) as z:
            if sum(i.file_size for i in z.infolist())>100_000_000:
                raise ValueError
        wb=load_workbook(io.BytesIO(raw),read_only=True)
        sheet=wb["月度填報"]
        if sheet.max_column!=len(HEAD) or sheet.max_row>len(project_xml(data["xml"])["tasks"])+3 or len(wb.sheetnames)!=2:
            raise ValueError("列數不符")
        meta=next(wb["識別"].values)
        rows=iter(sheet.values)
        info,_,head=next(rows),next(rows),next(rows)
        content=list(rows)
        wb.close()
    except ValueError as exc:
        raise ValueError("月報格式或工項列數不符，請用完整範本重傳") from exc
    except Exception as exc:
        raise ValueError("無法讀取月報，請重新下載本案 Excel 範本") from exc
    if (tuple(key)!=meta or info[:8]!=("工程",data["pid"],"月份",key[0],"網圖版本",data["revision"],"截止日",key[1]) or head!=HEAD):
        raise ValueError("工程、月份、截止日或範本版本不符，請重新下載")
    refs=sheet_rows(data)
    changes,seen,errors={},set(),[]
    for index,values in enumerate(content,4):
        row=["" if v is None else v for v in values]
        if all(v=="" for v in row):
            continue
        uid=row[0]
        try:
            if uid not in refs or uid in seen:
                raise ValueError("作業識別未知或重複")
            seen.add(uid)
            changes[uid]=validate_row(row,refs[uid],key[1],refs[uid][9]==0)
        except ValueError as exc:
            errors.append(f"第 {index} 列／作業 {uid}：{exc}")
    missing=refs.keys()-seen
    if missing:
        errors.append("請補回缺漏作業 "+", ".join(sorted(missing)))
    if errors:
        raise ValueError("\n".join(errors))
    return changes
