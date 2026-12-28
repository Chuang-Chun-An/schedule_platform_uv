"""SQLite persistence for content-addressed independent baselines."""
import json
import sqlite3
import zlib

from .sources import baseline_key
from .data import SourceDataError


SCHEMA = """
CREATE TABLE IF NOT EXISTS schedule_baselines(
    digest TEXT PRIMARY KEY, project_id TEXT NOT NULL, payload BLOB NOT NULL);
CREATE TABLE IF NOT EXISTS publication_baselines(
    publication INTEGER PRIMARY KEY REFERENCES publications(id),
    digest TEXT NOT NULL REFERENCES schedule_baselines(digest));
"""


def save(db: sqlite3.Connection, publication: int, pid: str, key: str, data: dict) -> None:
    if key != baseline_key(pid, data["activities"], data["names"]):
        raise SourceDataError("基準內容與識別不符")
    if not db.execute("SELECT 1 FROM schedule_baselines WHERE digest=?", (key,)).fetchone():
        raw = json.dumps(data, ensure_ascii=False, allow_nan=False, separators=(",", ":"))
        db.execute("INSERT INTO schedule_baselines VALUES(?,?,?)", (key,pid,zlib.compress(raw.encode())))
    db.execute("INSERT INTO publication_baselines VALUES(?,?)", (publication,key))


def read(db: sqlite3.Connection, pid: str, key: str) -> dict:
    row = db.execute("SELECT payload FROM schedule_baselines WHERE digest=? AND project_id=?",
                     (key,pid)).fetchone()
    if not row:
        raise SourceDataError(f"{pid} 基準版本不存在")
    try:
        data = json.loads(zlib.decompress(row[0]))
        if baseline_key(pid, data["activities"], data["names"]) != key:
            raise ValueError
        return data
    except (KeyError, TypeError, ValueError, zlib.error) as exc:
        raise SourceDataError(f"{pid} 基準驗證失敗") from exc


def validate_backup(db: sqlite3.Connection, tables: set) -> None:
    required = {"publication_baselines", "schedule_baselines"}
    if not required.intersection(tables):
        return
    if not required.issubset(tables):
        raise ValueError("備份缺少基準資料表")
    for pid,key in db.execute("SELECT project_id,digest FROM schedule_baselines"):
        try:
            read(db, pid, key)
        except SourceDataError as exc:
            raise ValueError(str(exc)) from exc
    for payload,key in db.execute("""SELECT p.payload,b.digest FROM publications p
                LEFT JOIN publication_baselines b ON p.id=b.publication"""):
        expected = json.loads(zlib.decompress(payload)).get("baseline_id")
        if expected and expected != key:
            raise ValueError("備份的發布版與基準識別不符")
