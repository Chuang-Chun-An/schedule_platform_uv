"""Excel TASK adapter. The monthly workbook never supplies baseline values."""
from functools import lru_cache
from pathlib import Path
import warnings

from openpyxl import load_workbook

from .data import SourceDataError


@lru_cache(maxsize=12)
def _load_excel(path_text: str, modified: int, size: int) -> tuple[dict, ...]:
    path = Path(path_text)
    with warnings.catch_warnings():
        warnings.filterwarnings("ignore", message="Workbook contains no default style")
        book = load_workbook(path, read_only=True, data_only=True)
    try:
        if "TASK" not in book.sheetnames:
            raise SourceDataError(f"{path.name} 缺少 TASK 工作表")
        sheet = book["TASK"]
        sheet.reset_dimensions()
        rows = sheet.iter_rows(values_only=True)
        fields = next(rows, ())
        next(rows, ())  # P6 display labels; not an Activity.
        required = {"task_code", "task_name", "status_code", "wbs_path", "start_date", "end_date"}
        if not required.issubset(fields):
            raise SourceDataError(f"{path.name} 缺少欄位：{', '.join(sorted(required - set(fields)))}")
        records, seen = [], set()
        for source_row, values in enumerate(rows, 3):
            if not any(value is not None for value in values):
                continue
            record = {key: value for key, value in zip(fields, values) if key}
            key = str(record.get("task_code") or "").strip()
            if not key or key in seen:
                raise SourceDataError(f"{path.name} 第 {source_row} 列 Activity ID 空白或重複：{key}")
            seen.add(key)
            record["task_code"] = key
            record["source_row"] = source_row
            records.append(record)
        if not records:
            raise SourceDataError(f"{path.name} 沒有工項資料")
        return tuple(records)
    finally:
        book.close()


def read_excel(path: Path) -> tuple[dict, ...]:
    try:
        info = path.stat()
        return _load_excel(str(path.resolve()), info.st_mtime_ns, info.st_size)
    except (OSError, KeyError) as exc:
        raise SourceDataError(f"無法讀取來源 {path.name}：{exc}") from exc
