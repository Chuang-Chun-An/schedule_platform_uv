"""Read-only plan sources. Never project a document as a business submission."""
import hashlib
import json
import re
import struct
from pathlib import Path


def read_books(root: Path) -> dict:
    path = root / "config/event-evidence.json"
    return json.loads(path.read_text(encoding="utf8")) if path.is_file() else {}


def figure_bytes(root: Path, pid: str, key: str, books: dict | None = None) -> bytes:
    if not pid or not re.fullmatch(r"[a-f0-9]{64}",key or ""):
        raise ValueError("圖件識別錯誤")
    if books is None:
        books = read_books(root)
    ref = next((f for b in books.values() if b.get("project") == pid
                for f in b.get("figures",[]) if f["asset"] == key),None)
    if not ref:
        raise ValueError("找不到本工程圖件")
    folder = root / "config/eot-figures"
    path = (folder/(key+".png")).resolve()
    if path.parent != folder.resolve() or not path.is_relative_to(root.resolve()):
        raise ValueError("圖件路徑錯誤")
    try:
        if not 32 <= path.stat().st_size <= 16*1024*1024:
            raise ValueError("圖件大小異常")
        data = path.read_bytes()
    except OSError as exc:
        raise ValueError(f"{pid} 缺少圖件 {ref['source']}") from exc
    if (not data.startswith(b"\x89PNG\r\n\x1a\n") or hashlib.sha256(data).hexdigest()!=key
            or list(struct.unpack_from(">II",data,16)) != ref["size"]):
        raise ValueError(f"{pid} 圖件損壞 {ref['source']}")
    return data


def validate_plan(root: Path, data: dict, cases: dict, events: list, catalog: dict) -> None:
    expected = data.get("plan_sources")
    if expected is None:
        return  # legacy seed or another project
    books = read_books(root)
    by_id = {e["id"]: e for e in events}
    if len(by_id) != len(events) or len(cases) != len(data["cases"]):
        raise ValueError("計畫書案件或事件識別重複")
    for key, spec in expected.items():
        plan = books.get(key, {})
        case = cases.get(key, {})
        pid = plan.get("project")
        ids = plan.get("event_ids", [])
        if (not pid or pid != case.get("project_id") or plan.get("document") != case.get("document")
                or plan.get("fingerprint") != spec["fingerprint"] or len(set(ids)) != 9
                or ids != [e for e in spec["events"]]
                or set(ids) != {e["id"] for e in events if e["case_id"] == key}):
            raise ValueError(f"{key} 計畫書版本或事件對照不符")
        tags = {m["id"] for p in catalog["projects"] if p["id"] == pid for m in p["milestones"]}
        records = [books.get(eid,{}) for eid in ids+[key]]
        for i, record in enumerate(records):
            if (record.get("case") != key or record.get("project") != pid or record.get("order") != i+1
                    or set(record.get("impacts",{})) - tags):
                raise ValueError(f"{key} 第 {i+1} 節來源或里程碑不符")
        digest = hashlib.sha256(json.dumps(records,sort_keys=True).encode()).hexdigest()
        if digest != spec["digest"]:
            raise ValueError(f"{key} 計畫書圖文索引不符")


def check_existing(db, cases: dict, events: list) -> None:
    owners = {}
    for key,pid,raw in db.execute("SELECT id,project_id,payload FROM extension_cases"):
        owners[key] = pid
        if key in cases and (cases[key]["project_id"] != pid or json.loads(raw)["project_id"] != pid):
            raise ValueError(f"{key} 既有案件工程不符")
    existing = {}
    titles = set()
    for key,owner,raw in db.execute("SELECT id,case_id,payload FROM extension_events"):
        row = json.loads(raw)
        pid = owners.get(owner) or row.get("project_id")
        titles.add((pid,row["title"].strip()))
        existing[key] = (owner,row.get("case_id"),row.get("project_id",pid))
    for event in events:
        key,owner = event["id"],event["case_id"]
        pid = cases[owner]["project_id"]
        if key in existing:
            if existing[key] != (owner,owner,pid):
                raise ValueError(f"{key} 既有事件歸屬不符")
        elif (pid,event["title"].strip()) in titles:
            raise ValueError(f"{key} 已有同名事件，請核對來源")
