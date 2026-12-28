"""Versioned P6 notebook sources and project-scoped shared activity notes."""
from datetime import datetime, timezone
from functools import lru_cache
from hashlib import sha256
from html import escape
from html.parser import HTMLParser
import json
from pathlib import Path

from .data import project_config, source_config

SCHEMA = """
CREATE TABLE IF NOT EXISTS notebook_topics(
 project TEXT NOT NULL, topic TEXT NOT NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL,
 PRIMARY KEY(project,topic));
CREATE TABLE IF NOT EXISTS notebook_edits(
 project TEXT NOT NULL, activity TEXT NOT NULL, topic TEXT NOT NULL, rev INTEGER NOT NULL,
 body TEXT NOT NULL, author TEXT NOT NULL, updated TEXT NOT NULL,
 PRIMARY KEY(project,activity,topic,rev));
"""


class NoteHTML(HTMLParser):
    """Serialize only passive formatting, text and table cells."""
    tags = set("p div br b strong em i u s sup sub ul ol li table thead tbody tfoot tr th td pre".split())

    def __init__(self):
        super().__init__()
        self.parts = []
        self.skip = None

    def handle_starttag(self, tag, attrs):
        if self.skip:
            return
        if tag in {"script", "style", "head", "iframe", "object", "template"}:
            self.skip = tag
        elif tag in self.tags:
            spans = ""
            if tag in ("td", "th"):
                for name, value in attrs:
                    if name in ("rowspan", "colspan") and value and value.isdecimal() and len(value) <= 3:
                        spans += f' {name}="{int(value)}"'
            self.parts.append(f"<{tag}{spans}>")

    def handle_endtag(self, tag):
        if self.skip:
            if tag == self.skip:
                self.skip = None
        elif tag in self.tags and tag != "br":
            self.parts.append(f"</{tag}>")

    def handle_data(self, data):
        if not self.skip:
            self.parts.append(escape(data, quote=False))


def clean(body: str) -> str:
    parser = NoteHTML()
    parser.feed(body)
    parser.close()
    return "".join(parser.parts)


def decode_memo(raw: bytes) -> tuple[str, bool]:
    # XER encodes embedded line breaks as DEL and doubles quotes inside HTML.
    raw = raw.replace(b"\x7f\x7f", b"\n").replace(b"\x7f", b"\n")
    for codec in ("utf-8-sig", "cp950"):
        try:
            return raw.decode(codec), False
        except UnicodeDecodeError:
            pass
    return raw.decode("utf-8" if raw.startswith(b"\xef\xbb") else "cp950", "replace"), True


def extract(raw: bytes, task_codes: dict | None = None) -> dict:
    if b"%T\tTASKMEMO" not in raw:
        return {}
    topics, codes, rows = {}, task_codes or {}, []
    section = None
    fields = []
    for line in raw.splitlines():
        if line.startswith(b"%T\t"):
            section = line[3:].strip()
            fields = []
        if section not in (b"TASK", b"MEMOTYPE", b"TASKMEMO"):
            continue
        if line.startswith(b"%F\t"):
            fields = line[3:].split(b"\t")
            continue
        if not fields or not line.startswith(b"%R\t"):
            continue
        values = line[3:].split(b"\t", len(fields)-1)
        if len(values) != len(fields):
            continue
        r = dict(zip(fields, values))
        if section == b"TASK":
            codes[r[b"proj_id"], r[b"task_id"]] = r[b"task_code"].decode("cp950")
        elif section == b"MEMOTYPE":
            topics[r[b"memo_type_id"]] = decode_memo(r[b"memo_type"])[0]
        else:
            rows.append(r)
    result = {}
    for row in rows:
        code = codes.get((row.get(b"proj_id"), row.get(b"task_id")))
        if not code:
            continue
        title = topics.get(row.get(b"memo_type_id")) or "未命名主題"
        body, damaged = decode_memo(row.get(b"task_memo", b""))
        if "<" in body and ">" in body:
            body = clean(body.replace('""', '"'))
        else:
            body = escape(body, quote=False)
        result.setdefault(code, []).append(dict(topic=title, html=body, damaged=damaged))
    return result


@lru_cache(maxsize=4)
def verified_file(path: Path, stamp: int, size: int, digest: str) -> dict:
    raw = path.read_bytes()
    if sha256(raw).hexdigest() != digest:
        raise ValueError("XER 來源已變更")
    return extract(raw)


def original(store, snap: dict) -> tuple[dict, str]:
    if "p6_notebooks" in snap:
        return snap["p6_notebooks"], "已發布 XER"
    if not str(snap.get("source_file", "")).lower().endswith(".xer"):
        return {}, "這個月版沒有 XER 記事本來源"
    try:
        pid, month = snap["id"], snap["month"]
        item = source_config(project_config(store.catalog, pid), month)
        pins = json.loads((store.root / "config/legacy-notebook-sources.json").read_text("utf8"))
        digest = pins[f"{pid}-{month}-{snap['version']}"]
        if item["file"] != snap["source_file"] or item["source_date"] != snap.get("source_date"):
            raise ValueError("來源版本不符")
        path = store.root / item["folder"] / item["file"]
        stat = path.stat()
        rows = verified_file(path, stat.st_mtime_ns, stat.st_size, digest)
        if not rows.keys() <= {a["id"] for a in snap["activities"]}:
            raise ValueError("工項對應不符")
        return rows, "已核對原始 XER"
    except (KeyError, ValueError, OSError):
        return {}, "無法核對此月版的原始 XER"


def bundle(store, snap: dict, activity: str | None = None) -> dict:
    pid = snap["id"]
    ids = {a["id"] for a in snap["activities"]}
    if activity is not None:
        if activity not in ids:
            raise ValueError("工項未對應所選月版")
        ids = {activity}
    source, label = original(store, snap)
    team = []
    with store.connect() as db:
        topics = [r[0] for r in db.execute(
            "SELECT topic FROM notebook_topics WHERE project=? ORDER BY rowid", (pid,))]
        for row in db.execute("""SELECT activity,topic,body,author,updated,rev FROM notebook_edits e
                WHERE project=? AND (? IS NULL OR activity=?) AND rev=(
                  SELECT max(rev) FROM notebook_edits t WHERE t.project=e.project
                    AND t.activity=e.activity AND t.topic=e.topic)""", (pid, activity, activity)):
            if row["activity"] in ids:
                team.append(dict(row))
    return dict(source={k:v for k,v in source.items() if k in ids}, label=label, topics=topics, team=team)


def save(service, value: dict, actor: dict) -> dict:
    pid, month, version, activity = (value[k] for k in ("project_id","month","version","activity"))
    if not all(isinstance(t, str) and t for t in (pid, month, activity)) or type(version) is not int:
        raise ValueError("需要指定工程、月版與作業")
    snap = service.store.get(pid, month, version)
    if not any(a["id"] == activity for a in snap["activities"]):
        raise ValueError("所選月版沒有這個工項")
    title = value.get("topic")
    if not isinstance(title, str) or not 1 <= len(title.strip()) <= 80:
        raise ValueError("記事本名稱須為 1 至 80 字")
    title = title.strip()
    now = datetime.now(timezone.utc).isoformat(timespec="seconds")
    with service.store.connect() as db:
        db.execute("BEGIN IMMEDIATE")
        exists = db.execute("SELECT 1 FROM notebook_topics WHERE project=? AND topic=?", (pid,title)).fetchone()
        if value.get("action") == "create":
            if exists:
                raise ValueError("這個工程已有同名記事本")
            db.execute("INSERT INTO notebook_topics VALUES (?,?,?,?)", (pid,title,actor["name"],now))
            return {"topic":title}
        if not exists or value.get("action") != "save":
            raise ValueError("請先選擇記事本")
        body = value.get("body")
        if not isinstance(body, str) or len(body) > 200000:
            raise ValueError("筆記內容過長，請分成較小的表格")
        rev = db.execute("SELECT coalesce(max(rev),0) FROM notebook_edits WHERE project=? AND activity=? AND topic=?",
                         (pid,activity,title)).fetchone()[0]
        if type(value.get("rev")) is not int or value["rev"] != rev:
            raise ValueError("已有其他人更新，請先複製你的內容，再重新載入核對。")
        body = clean(body)
        db.execute("INSERT INTO notebook_edits VALUES (?,?,?,?,?,?,?)",
                   (pid,activity,title,rev+1,body,actor["name"],now))
    return dict(activity=activity,topic=title,rev=rev+1,body=body,author=actor["name"],updated=now)
