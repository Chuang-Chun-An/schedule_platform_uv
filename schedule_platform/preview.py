"""Isolated, read-only projection of the local demo for short review sessions."""
from contextlib import closing, contextmanager
from copy import deepcopy
from functools import partial
import gzip
from pathlib import Path
import re
import shutil
import socket
import sqlite3
from tempfile import TemporaryDirectory
from urllib.parse import urlparse

from .data import read_catalog
from .governance import demo_actor, permissions
from .server import LocalHTTPServer, RequestHandler
from .service import ScheduleService
from .store import SnapshotStore


class PreviewStore(SnapshotStore):
    frozen = False

    @contextmanager
    def connect(self):
        if not self.frozen:
            with super().connect() as db:
                yield db
            return
        with closing(sqlite3.connect(self.database.resolve().as_uri() + '?mode=ro', uri=True)) as db:
            db.row_factory = sqlite3.Row
            db.execute('PRAGMA query_only=ON')
            yield db


class PreviewService(ScheduleService):
    """Prepare the landing page once per immutable review copy."""

    def __init__(self, store: PreviewStore):
        super().__init__(store)
        store.frozen = True
        self._landing = super().overview(contract="v2")

    def overview(self, month: str | None = None, contract: str | None = None) -> dict:
        if month is None and contract == "v2":
            return deepcopy(self._landing)
        return super().overview(month, contract)


def snapshot(root: Path, folder: Path) -> ScheduleService:
    catalog = read_catalog(root)
    (folder / 'config').mkdir()
    for filename in ('sources.json', 'extensions.json', 'wbs_names.json', 'event-evidence.json'):
        src = root / 'config' / filename
        if src.is_file():
            shutil.copyfile(src, folder / 'config' / filename)
    from .eot_documents import figure_bytes, read_books
    books = read_books(root)
    assets = folder/'config/eot-figures'
    for book in books.values():
        for fig in book.get("figures", []):
            assets.mkdir(exist_ok=True)
            key = fig["asset"]
            path = assets/(key+".png")
            if not path.exists():
                path.write_bytes(figure_bytes(root,book["project"],key,books))
    dest = folder / 'snapshot.sqlite3'
    uri = (root / 'data/demo.sqlite3').resolve().as_uri() + '?mode=ro'
    with closing(sqlite3.connect(uri, uri=True)) as source, closing(sqlite3.connect(dest)) as copy:
        source.backup(copy)
    store = PreviewStore(folder, catalog, database=dest)
    return PreviewService(store)


READ_ROUTES = frozenset('/api/' + name for name in (
    'overview', 'project', 'project-overview', 'snapshot-context', 'versions',
    'activity-history', 'extensions', 'eot-figure', 'analysis', 'export', 'reports', 'report',
))


class PreviewHandler(RequestHandler):
    timeout = 25

    def actor(self):
        return demo_actor('viewer')

    def parse_request(self):
        if not super().parse_request():
            return False
        self.close_connection = True
        if self.command not in ('GET', 'HEAD'):
            self.send_json({'error': '展示站只接受唯讀查詢'}, 405)
            return False
        return True

    def do_HEAD(self):
        self.do_GET()

    def send_bytes(self, body, mime, code=200, extra=None):
        headers = {'X-Robots-Tag': 'noindex, nofollow, noarchive', 'Referrer-Policy': 'no-referrer',
                   'X-Frame-Options': 'DENY', 'Vary': 'Accept-Encoding', **(extra or {})}
        if code == 405:
            headers['Allow'] = 'GET, HEAD'
        if len(body) > 4096 and 'gzip' in self.headers.get('Accept-Encoding', ''):
            body = gzip.compress(body, compresslevel=3)
            headers['Content-Encoding'] = 'gzip'
        super().send_bytes(body, mime, code, headers)

    def do_GET(self):
        path = urlparse(self.path).path
        if path == '/api/health':
            return self.send_json({'ok': True, 'mode': 'readonly-preview'})
        if path == '/api/context':
            actor = self.actor()
            return self.send_json({'mode': 'readonly-preview', 'role': 'viewer',
                                   'roles': [{'id': 'viewer', 'label': '唯讀試用'}],
                                   'permissions': permissions(actor), 'months': self.service.months,
                                   'projects': self.service.governance.projects()})
        if path == '/api/sources':
            return self.send_json({'publications': self.service.store.publications()})
        if path not in READ_ROUTES and path not in self.server.assets:
            return self.send_json({'error': '此項目未開放'}, 404)
        return super().do_GET()


class PreviewServer(LocalHTTPServer):
    allow_reuse_address = False
    daemon_threads = False
    allow_reuse_port = False

    def server_bind(self):
        if hasattr(socket, 'SO_EXCLUSIVEADDRUSE'):
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()


@contextmanager
def preview_server(root: Path, port: int = 0):
    web = root / 'web'
    with TemporaryDirectory(prefix='schedule-review-') as folder:
        service = snapshot(root, Path(folder))
        handler = partial(PreviewHandler, service=service, web_root=web)
        with PreviewServer(('127.0.0.1', port), handler) as server:
            index = (web / 'index.html').read_text('utf8')
            server.assets = {'/', '/index.html', *re.findall(r'(?:href|src)="(/[a-z0-9_-]+\.(?:css|js))"', index)}
            yield server
