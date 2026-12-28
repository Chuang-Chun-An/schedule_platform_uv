"""Catalog for self-contained project folders. Legacy sources stay in place."""
from datetime import date
from pathlib import Path
import json
import re


def inside(folder: Path, name: str) -> Path:
    if not isinstance(name, str) or not name or Path(name).name != name or name in (".", "..") or ":" in name:
        raise ValueError(f"檔名不可含路徑：{name}")
    path = folder / name
    if path.is_symlink() or not path.resolve().is_relative_to(folder.resolve()):
        raise ValueError(f"檔案超出工程範圍：{name}")
    return path


def project_file(root: Path, pid: str, group: str, name: str) -> Path:
    folder = root / "projects" / pid
    parent = folder / group
    if not parent.resolve().is_relative_to(folder.resolve()) or folder.resolve() != root.resolve() / "projects" / pid:
        raise ValueError("工程資料夾超出範圍")
    return inside(parent, name)


def load_project(root: Path, pid: str) -> dict:
    if not re.fullmatch("[A-Za-z0-9]+", pid):
        raise ValueError("工程代號限英數字")
    def file(group, name):
        path = project_file(root, pid, group, name)
        if not path.is_file():
            raise ValueError(f"{pid} 缺少 {name}")
        return path

    p = json.loads(file("", "project.json").read_text(encoding="utf-8-sig"))
    if p.get("id") != pid or not p.get("name") or p.get("format") not in ("xer", "excel", "p6"):
        raise ValueError(f"{pid} 工程設定不符")
    marks = p.get("milestones") or []
    ids = {m["id"] for m in marks if m.get("id") and m.get("label") and m.get("tag")}
    if not marks or len(ids) != len(marks) or p.get("final") not in ids:
        raise ValueError(f"{pid} 缺少里程碑資料或完工節點")
    def origin(kind, group, name):
        if kind == "p6" and isinstance(name,str) and name.strip():
            return name
        path = file(group, name)
        if path.suffix.lower() != {"xer": ".xer", "excel": ".xlsx"}.get(kind):
            raise ValueError(f"{pid} 來源格式不符")
        return path

    baseline = origin(p.get("baseline_format", p["format"]), "baseline", p["baseline_file"])
    if not p.get("snapshots"):
        raise ValueError(f"{pid} 請確認獨立基準及月份")
    months = set()
    for s in p["snapshots"]:
        month = s["month"]
        current = origin(s.get("format", p["format"]), "monthly", s["file"])
        if current == baseline or (isinstance(current, Path) and isinstance(baseline, Path) and current.samefile(baseline)):
            raise ValueError(f"{pid} 基準與月報須獨立")
        if month in months or date.fromisoformat(s["source_date"]).isoformat()[:7] != month:
            raise ValueError(f"{pid} 月份重複或日期不符：{month}")
        months.add(month)
    p["snapshots"].sort(key=lambda s: s["month"])
    return p | {"project_folder": True}


def catalog(root: Path) -> dict:
    data = json.loads((root / "config/sources.json").read_text(encoding="utf-8-sig"))
    for path in sorted((root / "projects").glob("*/project.json")):
        data["projects"].append(load_project(root, path.parent.name))
    config = root / "config/presentation.json"
    defaults = json.loads(config.read_text(encoding="utf8")) if config.is_file() else {}
    seen = set()
    for p in data["projects"]:
        pid = p["id"]
        if pid.casefold() in seen:
            raise ValueError(f"工程代碼重複：{pid}")
        seen.add(pid.casefold())
        if pid in defaults:
            p.setdefault("presentation", defaults[pid])
    return data
