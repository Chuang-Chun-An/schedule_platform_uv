"""Project-level WBS watch list. Snapshot references validate additions only."""
from .data import project_config
from .wbs_overview import groups


def focus(store, project: str) -> list[str]:
    project_config(store.catalog, project)
    with store.connect() as db:
        return [r[0] for r in db.execute(
            "SELECT path FROM project_focus WHERE project_id=? ORDER BY path", (project,))]


def update_focus(service, value: dict) -> dict:
    project, path, mark = (value.get(k) for k in ("project_id", "path", "mark"))
    project_config(service.catalog, project)
    if not isinstance(path, str) or not path or type(mark) is not bool:
        raise ValueError("請指定 WBS 和追蹤狀態")
    if mark:
        if not isinstance(value.get("month"), str) or type(value.get("version")) is not int:
            raise ValueError("請指定資料月版")
        data = service.snapshots.get(project, value["month"], value["version"])
        if path not in groups(data["activities"]):
            raise ValueError("本版找不到指定 WBS")
    with service.store.connect() as db:
        sql = ("INSERT OR IGNORE INTO project_focus(project_id,path) VALUES(?,?)" if mark
               else "DELETE FROM project_focus WHERE project_id=? AND path=?")
        db.execute(sql, (project, path))
    return {"focus": focus(service.store, project)}
