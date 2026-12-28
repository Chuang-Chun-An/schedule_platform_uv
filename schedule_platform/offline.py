"""Build a local, self-contained HTML from a consistent copy of published data."""
from base64 import b64encode
from contextlib import closing, contextmanager
from datetime import datetime, timedelta, timezone
from functools import lru_cache
from pathlib import Path
import gzip
import json
import re
import sqlite3

from . import views
from .analytics import COMPARE_FIELDS
from .governance import demo_actor, permissions
from .reports import render_report, report_catalog
from .service import ScheduleService
from .store import SnapshotStore
from .time_path import read_chart


class FrozenStore(SnapshotStore):
    """One private connection per export. Never write to the platform database."""

    def __init__(self, original, database):
        self._db = database
        self._db.row_factory = sqlite3.Row
        super().__init__(original.root, original.catalog, original.database)
        self._rows = super().publications()
        self.baseline = lru_cache(maxsize=4)(super().baseline)
        self._get = lru_cache(maxsize=24)(super().get)

    @contextmanager
    def connect(self):
        with self._db:
            yield self._db

    def publications(self):
        return self._rows

    def get(self, project_id, month, version=None):
        snapshot = self._get(project_id, month, version)
        # ScheduleService.project adds display projections to the activity dictionaries.
        return {**snapshot, "activities": [a.copy() for a in snapshot["activities"]]}


class ExportService(ScheduleService):
    """Bound the caches to this export. Pinned projections are treated as immutable."""

    def __init__(self, store):
        super().__init__(store)
        self._project = lru_cache(maxsize=4)(super().project)
        self._publications = store.publications()
        self._effective = {(r["project_id"], r["month"]): r["version"]
                           for r in self._publications if r["is_effective"]}

    def project(self, project_id, month=None, version=None, contract=None):
        month = month or self.months[-1]
        return self._project(project_id, month, version or self._effective[project_id, month], contract)


def _select(service, options):
    projects = service.catalog["projects"]
    available = {p["id"] for p in projects}
    ids = options.get("projects", sorted(available))
    if (not isinstance(ids, list) or not ids or
            not all(isinstance(pid, str) and pid in available for pid in ids)):
        raise ValueError("請選擇有效工程")
    if options.get("scope", "all") not in ("all", "latest"):
        raise ValueError("不支援此展示範圍")
    return {**service.catalog, "projects": [p for p in projects if p["id"] in ids]}


def _refs(service, latest):
    selected = []
    for p in service.catalog["projects"]:
        pid = p["id"]
        rows = [r for r in service._publications if r["project_id"] == pid]
        effective = [r for r in rows if r["is_effective"]]
        if not effective:
            raise ValueError(f"{pid} 尚未發布")
        selected.extend([max(effective, key=lambda r: r["month"])] if latest else rows)
    return selected


def _safe_record(value):
    if isinstance(value, dict):
        return {k: _safe_record(v) for k, v in value.items()}
    if isinstance(value, list):
        return [_safe_record(v) for v in value]
    if isinstance(value, str) and re.search(r'[a-zA-Z]:[\\/]|127\.0\.0\.1:', value):
        return "（已隱去本機路徑）"
    return value


def _datasets(service, latest: bool, partial: bool, modules: list[str], release=None):
    actor = demo_actor("viewer" if release else "admin")
    refs = _refs(service, latest)
    keys = {(v["project_id"], v["month"]) for v in refs}
    ids = {p for p, _ in keys}
    months = sorted({m for _, m in keys})
    context = views.context(service, actor)
    projects = [{**p, "snapshots": [s for s in p["snapshots"] if (p["id"], s["month"]) in keys]}
                for p in context["projects"]]
    context.update(projects=projects, months=months, mode="offline", modules=modules)
    if release:
        yield "context", dict(context, roles=[], release=release)
        yield "sources", {"projects": projects, "publications": refs}
    else:
        yield "context", dict(context,
                          profiles={r: permissions(demo_actor(r)) for r in ("admin", "viewer", "scheduler", "site_b")},
                          compare_fields=COMPARE_FIELDS)
        sources = service.sources()
        logs = [r for r in sources["logs"] if (r["project_id"], r["month"]) in keys]
        yield "sources", dict(sources, projects=projects, publications=refs, logs=logs, buildings=[])
        admin = views.management(service, actor)
        if partial:
            admin["backups"] = []
            admin["audit"] = [a for a in admin["audit"] if a["project_id"] in ids]
        yield "management", _safe_record(dict(admin, projects=projects, buildings=[]))
    from .eot_documents import figure_bytes
    packed_figures = set()
    for pid in sorted(ids):
        extension = views.extensions(service, pid)
        yield "extensions-" + pid, extension
        books = extension["evidence"]
        for book in books.values():
            for figure in book.get("figures", []):
                if book.get("project") != pid:
                    raise ValueError("計畫書圖件不屬於選取工程")
                key = figure["asset"]
                if key not in packed_figures:
                    yield "eot-figure-" + key, figure_bytes(service.store.root, pid, key, books)
                    packed_figures.add(key)
        if "time-path" in modules and not release:
            from .construction_reports import read
            yield "construction-reports-" + pid, _safe_record(read(service.store, pid))
    yield "overview", service.overview(contract="v2")
    for m in months:
        yield "overview-" + m, service.overview(m, contract="v2")
    for row in sorted(refs, key=lambda r: (r["project_id"], r["month"], r["version"])):
        pid, m, v = row["project_id"], row["month"], row["version"]
        key = f"{pid}-{m}-{v}"
        page = service.project(pid, m, v, "v2")
        if len(page["activities"]) != row["activity_count"] or page["version"] != v:
            raise ValueError(f"{key} 版本或作業數不符")
        yield "snapshot-context-" + key, service.snapshot_context(pid, m, v)
        page.pop("notes", None)
        if release:
            for field in ("published_by", "published_role", "publish_note"):
                page.pop(field, None)
        yield "project-" + key, page
        from .notebooks import bundle
        book = bundle(service.store, service.store.get(pid, m, v))
        if release:
            book.update(topics=[], team=[])
        yield "notebooks-" + key, book
        yield "project-overview-" + key, service.project_overview(pid, m, v)
        if page.get("source_kind")=="milestone":
            yield "export-" + key, views.snapshot_csv(page, "v2")
            continue
        if "time-path" in modules:
            try:
                chart = read_chart(service.store, pid, m, v)
            except ValueError as exc:
                if "尚未建立時間路徑圖模板" not in str(exc):
                    raise
                chart = {"unavailable": str(exc)}
            else:
                # New, not yet classified tasks still belong to the source index.
                if chart["ref"]["version"] != v or set(chart["index"]) != {a["id"] for a in page["activities"]}:
                    raise ValueError(f"{key} 圖面資料版本不符")
                chart["versions"] = [r for r in chart["versions"] if r["revision"] == chart["revision"]]
            yield "time-path-" + key, chart
        if "analysis" in modules:
            result = service.analysis(pid, m, v, contract="v2")
            if not latest:
                result["comparison"]["activities"] = []
            yield "analysis-" + key, result
        yield "export-" + key, views.snapshot_csv(page, "v2")
        if not row["is_effective"]:
            continue
        if not release:
            preview = service.preview_summary(pid, m, service.store.get(pid, m, v))
            preview.pop("confirmation")
            yield f"publish-preview-{pid}-{m}", preview
        if "reports" not in modules:
            continue
        reports = report_catalog(pid, m, contract="v2")
        yield f"reports-{pid}-{m}", reports
        for report in reports["reports"]:
            name, fmt = report["id"], report["format"]
            body, _ = render_report(service, name, pid, m, fmt, contract="v2")
            yield f"report-{pid}-{m}-{name}-{fmt}", body


def _block(key, value):
    if not re.fullmatch("[A-Za-z0-9一-鿿_-]+", key):
        raise ValueError("無效的資料代碼")
    if not isinstance(value, bytes):
        value = json.dumps(value, ensure_ascii=False, allow_nan=False, separators=(",", ":")).encode()
    packed = b64encode(gzip.compress(value, compresslevel=4, mtime=0)).decode("ascii")
    return f'<script type="application/octet-stream" id="zip-{key}">{packed}</script>'


def _reader_blocks(records):
    """Records arrive grouped by project, ascending month. Cap each chain at 24."""
    from .offline_delta import changes
    previous = {}
    for key, value in records:
        block = _block(key, value)
        match = re.fullmatch(r"(project-overview|project|time-path)-(.+)-\d{4}-\d{2}-\d+", key)
        if match:
            kind, project = match.groups()
            depth = 0
            if kind in previous:
                pid, base, old, length = previous[kind]
                if pid == project and length < 23:
                    delta = _block(key, {"$base": base, "patch": changes(old, value)})
                    if len(delta) < len(block):
                        block, depth = delta, length + 1
            previous[kind] = (project, key, value, depth)
        yield block


def _html(web: Path, records, *, reader=False) -> bytes:
    def read(name):
        return (web / name).read_text(encoding="utf-8")

    scripts = ["offline-comparison.js", "offline.js"]
    exclude = {"demo-export.js"}
    if reader:
        scripts.insert(0, "offline-delta.js")
        exclude.update({"construction-sheet.js", "construction.js", "administration.js", "onboarding.js"})

    def collect(match):
        if match[1] not in exclude:
            scripts.append(match[1])
        return ""

    index = re.sub(r'<script defer src="/([\w-]+\.js)"></script>', collect, read("index.html"))
    if reader:
        index = index.replace("<html lang=", "<html data-reader lang=")
        index = re.sub(r'<label for="role">.*?</select>', "", index)
        index = re.sub(r'<template id="construction-(?:body|style)">.*?</template>', "", index, flags=re.S)
    index = re.sub(r'<link rel="stylesheet" href="/([\w-]+\.css)">',
                   lambda m: "<style>" + read(m[1]) + "</style>", index)
    if 'src="/' in index or 'href="/' in index.replace('href="/"', '') or "app.js" not in scripts:
        raise ValueError("頁面仍有未封裝資源")
    head, tail = index.replace('href="/"', 'href="#"').split("</body>")
    blocks = "".join(_reader_blocks(records) if reader else (_block(k, v) for k, v in records))
    code = "".join("<script>" + re.sub(r"</script", r"<\\/script", read(name), flags=re.I)
                   + "</script>\n" for name in scripts)
    return (head + blocks + code + "</body>" + tail).encode("utf-8")


def build_demo(service: ScheduleService, options: dict) -> bytes:
    catalog = _select(service, options)
    partial = len(catalog["projects"]) != len(service.catalog["projects"])
    modules = options.get("modules", ["time-path", "analysis", "reports"])
    if not isinstance(modules, list) or any(m not in ("time-path", "analysis", "reports") for m in modules):
        raise ValueError("不支援此展示頁面")
    uri = service.store.database.resolve().as_uri() + "?mode=ro"
    with closing(sqlite3.connect(":memory:")) as copy:
        with closing(sqlite3.connect(uri, uri=True)) as source:
            source.backup(copy)
        store = FrozenStore(service.store, copy)
        frozen = ExportService(store)
        store.catalog = frozen.catalog = catalog
        try:
            records = _datasets(frozen, options.get("scope") == "latest", partial, modules)
            return _html(service.store.root / "web", records)
        finally:
            frozen._project.cache_clear()
            store._get.cache_clear()



def _reader_records(records):
    for key, value in records:
        if key == "overview" or key.startswith("overview-"):
            for project in value["projects"]:
                project.pop("published_by", None)
                project.pop("publish_note", None)
        if key.startswith("time-path-") and "versions" in value:
            value["versions"] = []
        if key.startswith("extensions-"):
            value = _reader_extension(value)
        yield key, value


def _reader_extension(value):
    if isinstance(value, list):
        return [_reader_extension(v) for v in value]
    if isinstance(value, dict):
        return {k: _reader_extension(v) for k, v in value.items()
                if k not in {"created_by", "updated_by", "published_by", "publish_note"}}
    return _safe_record(value)


def _reader_scope(store: FrozenStore, catalog: dict) -> str:
    """Limit the common projections before any overview or comparison is computed."""
    projects = catalog["projects"]
    ids = {p["id"] for p in projects}
    store._rows = [{k: v for k, v in r.items() if k not in ("published_by", "publish_note", "published_role")}
                   for r in store.publications() if r["project_id"] in ids and r["is_effective"]]
    for p in projects:
        refs = {r["month"]: r for r in store._rows if r["project_id"] == p["id"]}
        if not refs:
            raise ValueError(f"{p['id']} 尚未發布")
        p["snapshots"] = [dict(month=m, source_date=r.get("data_date"), file=r["source_file"])
                          for m, r in sorted(refs.items())]
    store.catalog = catalog
    return max(r["month"] for r in store._rows)


def build_reader(service: ScheduleService, options: dict) -> tuple[bytes, str]:
    """Create a self-contained reader. Failed builds do not consume a release number."""
    if set(options) != {"projects"}:
        raise ValueError("請指定要發行的工程")
    catalog = _select(service, options)
    catalog["projects"] = [p.copy() for p in catalog["projects"]]
    uri = service.store.database.resolve().as_uri() + "?mode=ro"
    counter = service.store.database.with_name("reader-releases.sqlite3")
    with closing(sqlite3.connect(":memory:")) as copy:
        with closing(sqlite3.connect(uri, uri=True)) as source:
            source.backup(copy)
        store = FrozenStore(service.store, copy)
        frozen = ExportService(store)
        month = _reader_scope(store, catalog)
        frozen.catalog = catalog
        frozen._publications = store.publications()
        with closing(sqlite3.connect(counter, timeout=180)) as db, db:
            db.execute("CREATE TABLE IF NOT EXISTS releases(month TEXT PRIMARY KEY, revision INTEGER)")
            db.execute("""INSERT INTO releases VALUES (?,1) ON CONFLICT(month)
                          DO UPDATE SET revision=revision+1""", (month,))
            revision = db.execute("SELECT revision FROM releases WHERE month=?", (month,)).fetchone()[0]
            issued = datetime.now(timezone(timedelta(hours=8))).date().isoformat()
            release = dict(month=month, issued=issued, revision=revision)
            records = _datasets(frozen, False, False, ["time-path", "reports"], release)
            body = _html(service.store.root / "web", _reader_records(records), reader=True)
            return body, f"工程時程資訊平台_{month.replace('-', '')}_R{revision}.html"
