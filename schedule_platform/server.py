"""Loopback-only HTTP interface for the local PoC."""
from functools import partial
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse, quote
import json
import re
import traceback

from .service import ScheduleService
from .settings import buildings
from . import site
from .governance import demo_actor, require_permission
from . import views
from .reports import render_report, report_catalog


def attachment(filename: str) -> str:
    if filename.isascii() and re.fullmatch(r"[A-Za-z0-9_.-]+",filename):
        return f'attachment; filename="{filename}"'
    return "attachment; filename*=UTF-8''" + quote(filename,safe="")


def optional_version(value):
    if value in (None, ""):
        return None
    version = int(value)
    if version < 1:
        raise ValueError("版本必須為正整數")
    return version


class RequestHandler(BaseHTTPRequestHandler):
    def __init__(self, *args, service: ScheduleService, web_root: Path, **kwargs):
        self.service, self.web_root = service, web_root
        super().__init__(*args, **kwargs)

    def send_bytes(self, body: bytes, mime: str, code: int = 200, extra=None):
        self.send_response(code)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        for key, value in (extra or {}).items():
            self.send_header(key, value)
        self.end_headers()
        if self.command != 'HEAD':
            self.wfile.write(body)

    def send_json(self, value, code=200):
        self.send_bytes(json.dumps(value, ensure_ascii=False, allow_nan=False).encode("utf-8"), "application/json; charset=utf-8", code)

    def actor(self):
        return demo_actor(self.headers.get("X-Demo-Role"))

    def do_GET(self):
        parsed = urlparse(self.path)
        query = {key: values[0] for key, values in parse_qs(parsed.query).items()}
        try:
            actor = self.actor()
            project = query.get("project_id", self.service.catalog["projects"][0]["id"])
            month = query.get("month") or self.service.months[-1]
            version = optional_version(query.get("version"))
            contract = query.get("contract")
            if parsed.path == "/api/workfaces" and hasattr(self.service, "workfaces"):
                self.send_json(self.service.workfaces.read(project, month, version))
            elif parsed.path in {"/api/schedule-query", "/api/schedule-query.xlsx"}:
                from .query import QuerySpec
                from .query_export import MIME, xlsx_bytes
                values = parse_qs(parsed.query, keep_blank_values=True)
                allowed = {"project_id", "month", "version", "page", "contract"} | set(QuerySpec.__dataclass_fields__)
                if set(values) - allowed or any(len(v) != 1 for v in values.values()):
                    raise ValueError("不支援或重複的查詢條件")
                args = {k: v[0] for k, v in values.items()}
                if not args.get("project_id") or not args.get("month"):
                    raise ValueError("查詢需指定工程與資料月份")
                if args.get("contract", "v2") != "v2":
                    raise ValueError("A7僅支援V2顯示契約")
                if parsed.path.endswith(".xlsx") and version is None:
                    raise ValueError("匯出需指定已查詢的Snapshot版本")
                result = self.service.queries.query(args["project_id"], args["month"], version,
                    {k: v for k, v in args.items() if k in QuerySpec.__dataclass_fields__}, int(args.get("page", "1")),
                    all_rows=parsed.path.endswith(".xlsx"))
                if parsed.path.endswith(".xlsx"):
                    ref = result["selected_ref"]
                    filename = f"{ref['project_id']}-{ref['month']}-v{ref['version']}-query.xlsx"
                    self.send_bytes(xlsx_bytes(result), MIME, extra={"Content-Disposition": attachment(filename)})
                else:
                    self.send_json(result)
            elif parsed.path == "/api/overview":
                self.send_json(self.service.overview(query.get("month"), contract=contract))
            elif parsed.path == "/api/project":
                page = self.service.project(query.get("id", project), month, version, contract=contract)
                page.pop("notes", None)
                self.send_json(page)
            elif parsed.path == "/api/project-overview":
                self.send_json(self.service.project_overview(project, month, version))
            elif parsed.path == "/api/building":
                self.send_json({"error":"已改用工程專屬 Excel"},410)
            elif parsed.path == "/api/sources":
                self.send_json(self.service.sources() | {"buildings":buildings(self.service.store)})
            elif parsed.path == "/api/construction-reports":
                from .construction_reports import read
                self.send_json(read(self.service.store, project, actor))
            elif parsed.path == "/api/time-path":
                from .time_path import read_chart
                self.send_json(read_chart(self.service.store, project, month, version,
                                          optional_version(query.get("revision"))))
            elif parsed.path == "/api/context":
                self.send_json(views.context(self.service, actor))
            elif parsed.path == "/api/snapshot-context":
                self.send_json(self.service.snapshot_context(project, month, version))
            elif parsed.path == "/api/management":
                self.send_json(views.management(self.service, actor))
            elif parsed.path == "/api/versions":
                self.service.store.get(project, month)
                self.send_json({"versions": [p for p in self.service.store.publications() if p["project_id"] == project and p["month"] == month]})
            elif parsed.path == "/api/publish-preview":
                self.send_json(self.service.publish_preview(project, month))
            elif parsed.path == "/api/analysis":
                self.send_json(self.service.analysis(project, month, version, query.get("previous_month"), optional_version(query.get("previous_version")), contract=contract))
            elif parsed.path == "/api/notebooks":
                from .notebooks import bundle
                self.send_json(bundle(self.service.store, self.service.store.get(project, month, version), query.get("activity_id", "")))
            elif parsed.path == "/api/activity-history":
                self.send_json(self.service.activity_history(project, query.get("activity_id", "")))
            elif parsed.path == "/api/eot-figure":
                from .eot_documents import figure_bytes
                if not any(p["id"] == project for p in self.service.catalog["projects"]):
                    raise ValueError("找不到工程")
                self.send_bytes(figure_bytes(self.service.store.root, query.get("project_id"), query.get("id")),
                                "image/png")
            elif parsed.path == "/api/eot-file":
                from urllib.parse import quote
                with self.service.store.connect() as db:
                    row = db.execute("SELECT name,body FROM eot_files WHERE id=? AND project_id=?",
                                     (query.get("id"),project)).fetchone()
                if not row:
                    raise ValueError("找不到本工程附件")
                self.send_bytes(row[1], "application/octet-stream", extra={
                    "Content-Disposition": "attachment; filename*=UTF-8''" + quote(row[0], safe="")})
            elif parsed.path == "/api/extensions":
                self.send_json(views.extensions(self.service, query.get("project_id")))
            elif parsed.path == "/api/scenarios":
                self.send_json({"scenarios": self.service.extensions.list_cases(query.get("project_id"))["scenarios"]})
            elif parsed.path == "/api/reports":
                self.service.store.get(project, month)
                self.send_json(report_catalog(project, month, contract=contract))
            elif parsed.path == "/api/report":
                format_ = query.get("format", "html")
                body, mime = render_report(self.service, query.get("id", "overview"), project, month, format_, contract=contract)
                extra = {"Content-Disposition": attachment(f'{project}-{month}-{query.get("id", "overview")}.csv')} if format_ == "csv" else None
                self.send_bytes(body, mime, extra=extra)
            elif parsed.path == "/api/health":
                self.send_json({"ok": True, "mode": "local-excel", "version": "0.2.0"})
            elif parsed.path == "/api/export":
                snapshot = self.service.project(project, month, version, contract=contract)
                body = views.snapshot_csv(snapshot, contract)
                filename = f"{snapshot['id']}-{snapshot['month']}-v{snapshot['version']}.csv"
                self.send_bytes(body, "text/csv; charset=utf-8", extra={"Content-Disposition": attachment(filename)})
            elif parsed.path in ("/", "/index.html") or (re.fullmatch(r"/[a-z][a-z0-9_-]*\.(js|css)", parsed.path) and parsed.path not in {"/tracking.js","/definitions.js","/workfaces.css"} and (self.web_root / parsed.path[1:]).is_file()):
                name = "index.html" if parsed.path == "/" else parsed.path[1:]
                mime = "text/html" if name.endswith(".html") else "text/css" if name.endswith(".css") else "text/javascript"
                self.send_bytes((self.web_root / name).read_bytes(), mime + "; charset=utf-8")
            else:
                self.send_json({"error": "找不到此頁面"}, 404)
        except PermissionError as exc:
            self.send_json({"error": str(exc)}, 403)
        except (ValueError, FileNotFoundError, TypeError) as exc:
            self.send_json({"error": str(exc)}, 400)
        except Exception:
            traceback.print_exc()
            self.send_json({"error": "讀取失敗，請查看終端機錯誤並重試。"}, 500)

    def do_POST(self):
        routes = {"/api/buildings/compute":"publish","/api/buildings/save":"publish","/api/eot-register":"edit_extensions","/api/results.xlsx":None, "/api/buildings/import": "manage", "/api/publish": "publish", "/api/projects/update": "manage", "/api/extensions": "edit_extensions", "/api/extension-events": "edit_extensions", "/api/scenarios": "edit_extensions", "/api/backup": "backup", "/api/restore": "backup"}
        site_routes = ("/api/site/tracking","/api/site/figures","/api/site/points","/api/site/list","/api/site/setup","/api/site/template","/api/site/month","/api/site/receipt")
        routes.update(dict.fromkeys(site_routes,"publish"))
        routes.update({"/api/demo.html":"manage", "/api/reader.html":"manage", "/api/focus":"edit_extensions", "/api/submissions":"edit_extensions", "/api/submissions/status":"edit_extensions"})
        template_routes = ("/api/time-path/preview", "/api/time-path/import")
        routes["/api/construction-reports"] = "publish"
        routes["/api/notebooks"] = None
        routes["/api/eot-workspace"] = "edit_extensions"
        routes.update(dict.fromkeys(template_routes, "publish"))
        work = getattr(self.service, "workfaces", None)
        operations = {"/api/workfaces/define": work.define, "/api/workfaces/preview": lambda v,a: work.define(v,a,preview=True),
                      "/api/workfaces/anchor": work.anchor, "/api/workfaces/adopt": work.adopt} if work else {}
        routes.update(dict.fromkeys(operations, "workfaces"))
        if self.path not in routes:
            self.send_json({"error": "找不到此操作"}, 404)
            return
        origin = self.headers.get("Origin")
        if origin and urlparse(origin).netloc != self.headers.get("Host"):
            self.send_json({"error": "此操作僅接受本機頁面請求"}, 403)
            return
        try:
            actor = self.actor()
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 < size <= (2097152 if self.path in template_routes else 33554432 if self.path in site_routes or self.path in ("/api/construction-reports","/api/eot-workspace","/api/buildings/import","/api/buildings/save","/api/results.xlsx") else 1048576 if self.path in operations or self.path == "/api/notebooks" else 65536):
                raise ValueError("發布參數大小不正確")
            # Consume the bounded request before a 403 so Windows can deliver the
            # response without resetting a connection with an unread POST body.
            body = self.rfile.read(size)
            if routes[self.path]:
                require_permission(actor, routes[self.path])
            value = json.loads(body)
            if not isinstance(value, dict):
                raise ValueError("發布參數必須為物件")
            if self.path == "/api/reader.html":
                from urllib.parse import quote
                from .offline import build_reader
                body, name = build_reader(self.service, value)
                self.send_bytes(body, "text/html; charset=utf-8", extra={
                    "Content-Disposition": f"attachment; filename*=UTF-8''{quote(name)}"})
                return
            if self.path == "/api/demo.html":
                from .offline import build_demo
                body = build_demo(self.service, value)
                self.send_bytes(body, "text/html; charset=utf-8", extra={
                    "Content-Disposition": 'attachment; filename="SchedulePlatform-Demo.html"'})
                return
            if self.path == "/api/site/tracking":
                from .tracking import track
                result=track(self.service,value,actor)
            elif self.path == "/api/site/figures":
                from .figures import update_figures
                result=update_figures(self.service,value,actor)
            elif self.path == "/api/site/points":
                from .milestone_month import update
                result = update(self.service,value,actor)
            elif self.path == "/api/site/list":
                result = site.list_sites(self.service,actor)
            elif self.path == "/api/site/setup":
                result = site.setup(self.service,value,actor)
            elif self.path == "/api/site/template":
                from .monthly import template
                from .query_export import MIME
                self.send_bytes(template(self.service,value,actor), MIME, extra={"Content-Disposition":"attachment; filename=monthly.xlsx"})
                return
            elif self.path == "/api/site/receipt":
                from .monthly import receipt
                result = receipt(self.service,value,actor)
            elif self.path == "/api/site/month":
                from .monthly import submit
                result = submit(self.service,value,actor)
            elif self.path == "/api/construction-reports":
                from .construction_reports import write
                result = write(self.service, value, actor)
            elif self.path in template_routes:
                from .time_path import import_chart
                result = import_chart(self.service.store, value, actor, self.path.endswith("/import"))
            elif self.path in operations:
                result = operations[self.path](value, actor)
            elif self.path == "/api/results.xlsx":
                from .query_export import MIME
                from .inquiry import workbook
                filename = "time-path.xlsx" if value.get("summary") is not None else "schedule.xlsx"
                self.send_bytes(workbook(self.service,value | {"includeMemo": False}), MIME, extra={"Content-Disposition":f"attachment; filename={filename}"})
                return
            elif self.path == "/api/eot-register":
                from .periods import record
                result = record(self.service,value,actor)
            elif self.path == "/api/focus":
                from .focus import update_focus
                result = update_focus(self.service, value)
            elif self.path == "/api/notebooks":
                from .notebooks import save
                result = save(self.service, value, actor)
            elif self.path.startswith("/api/buildings/"):
                raise ValueError("舊版網頁填報已停用，請改用工程設定及 Excel 月報")
            elif self.path == "/api/publish":
                project_id, month = value.get("project_id", ""), value.get("month", "")
                with self.service.store.connect() as db:
                    site.authorize(db,project_id,actor)
                    if db.execute("SELECT 1 FROM site_revisions WHERE project_id=?", (project_id,)).fetchone():
                        raise ValueError("此工程請使用月度上傳預覽")
                managed = next((p for p in self.service.governance.projects() if p["id"] == project_id), None)
                if managed and not managed["active"]:
                    raise ValueError("工程已停用，請先由管理者啟用")
                confirmation = value.get("confirmation")
                if not managed:
                    raise ValueError("未驗證建築排程或未知工程，禁止正式發布")
                if ("confirmation" in value or managed.get("final")) and (not isinstance(confirmation, str) or not confirmation):
                    raise ValueError("請重新檢查發布資料")
                # Programmatic callers without an interactive preview keep the legacy contract.
                # The store validates the actual loaded snapshot before committing.
                result = self.service.store.publish(
                    project_id, month, operator=actor["name"], note=value.get("note", ""),
                    current_project=managed["current_project"] if managed else None,
                    role=actor["role"], confirmation=confirmation)
            elif self.path == "/api/projects/update":
                result = self.service.governance.update_project(value.get("project_id", ""), value, actor)
            elif self.path == "/api/eot-workspace":
                from .eot_workspace import write
                result = write(self.service.extensions, value, actor)
            elif self.path == "/api/extensions":
                result = self.service.extensions.save_case(value, actor)
            elif self.path == "/api/extension-events":
                result = self.service.extensions.save_event(value, actor)
            elif self.path == "/api/submissions":
                result = self.service.extensions.save_submission(value,actor)
            elif self.path == "/api/submissions/status":
                result = self.service.extensions.save_status(value,actor)
            elif self.path == "/api/scenarios":
                result = self.service.extensions.create_scenario(value, actor)
            elif self.path == "/api/backup":
                result = self.service.governance.create_backup(actor)
            else:
                result = self.service.governance.restore_backup(value.get("backup_id", ""), actor)
            self.send_json(result)
        except PermissionError as exc:
            self.send_json({"error": str(exc)}, 403)
        except (ValueError, OSError, KeyError, TypeError) as exc:
            self.send_json({"error": str(exc)}, 400)
        except Exception:
            traceback.print_exc()
            self.send_json({"error": "發布失敗，原有有效版本仍保留。"}, 500)


class LocalHTTPServer(ThreadingHTTPServer):
    # A reload can start the next batch of deferred scripts while the previous
    # page still has requests in flight. Allow both batches to queue locally.
    request_queue_size = 64


def create_server(service: ScheduleService, root: Path, port: int = 8765):
    return LocalHTTPServer(("127.0.0.1", port), partial(RequestHandler, service=service, web_root=root / "web"))
