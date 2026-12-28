from copy import deepcopy
from datetime import datetime
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.error import HTTPError
from urllib.request import Request, urlopen
import hashlib
import json
import threading
import unittest
import zipfile

from openpyxl import load_workbook
from schedule_platform.query_export import xlsx_bytes, COLUMNS, MIME
from schedule_platform.service import ScheduleService
from schedule_platform.server import create_server
from schedule_platform.store import SnapshotStore
from test_schedule_service import CATALOG, snapshot


def many(root,catalog,project_id,month):
    d=snapshot(root,catalog,project_id,month)
    base=d['activities'][0]
    d['activities']=[dict(base,id=f'A{i:03}',wbs='05.1',name=['=1+1','+SUM(A1:A2)','-2+3','@SUM(A1:A2)','#N/A'][i%5]) for i in reversed(range(133))]
    d['activities'][0].update(has_baseline=False,baseline_start=None,baseline_finish=None,total_float=None)
    return d


class ExportTests(unittest.TestCase):
    def setUp(self):
        self.folder=TemporaryDirectory();self.root=Path(self.folder.name)
        self.store=SnapshotStore(self.root,deepcopy(CATALOG),loader=many);self.store.seed()
        self.service=ScheduleService(self.store)

    def tearDown(self):
        self.folder.cleanup()

    def test_xlsx_all_133_from_page_two_typed_values_blanks_and_literal_text(self):
        d=self.service.queries.query('P1','2026-11',conditions={'wbs':'05.1'},page=2,all_rows=True)
        raw=xlsx_bytes(d)
        self.assertTrue(zipfile.is_zipfile(BytesIO(raw)))
        book=load_workbook(BytesIO(raw),data_only=False)
        sheet=book['Activities'];meta={r[0]:r[1] for r in book['Metadata'].iter_rows(min_row=2,values_only=True)}
        self.assertEqual(sheet.max_row,134)
        columns={key:i+1 for i,(key,*_) in enumerate(COLUMNS)}
        self.assertEqual([sheet.cell(i,columns['id']).value for i in range(2,135)],[a['id'] for a in d['items']])
        for i in range(2,135):
            self.assertEqual(sheet.cell(i,columns['name']).data_type,'s')
            self.assertNotEqual(sheet.cell(i,columns['name']).data_type,'f')
            self.assertIsInstance(sheet.cell(i,columns['finish']).value,datetime)
            self.assertIsNone(sheet.cell(i,columns['classification']).value)
            self.assertIsNone(sheet.cell(i,columns['data_date']).value)
        self.assertIsInstance(sheet.cell(2,columns['total_float']).value,int)
        self.assertEqual(sheet.cell(2,columns['name']).value,'=1+1')
        self.assertEqual(sheet.cell(2,columns['wbs']).value,'05.1')
        self.assertEqual(sheet.cell(2,columns['wbs']).number_format,'@')
        self.assertEqual(sheet.cell(2,columns['total_float']).number_format,'#,##0')
        self.assertEqual(sheet.cell(134,columns['total_float']).value,None)
        self.assertEqual(sheet.cell(134,columns['baseline_finish']).value,None)
        self.assertEqual(json.loads(meta['normalized_query']),d['normalized_query'])
        self.assertEqual(meta['符合總數'],133)
        self.assertEqual(meta['contract_id'],'v2-negative-delay')
        self.assertIn('未設定',meta['工項分類'])
        self.assertFalse(any(c.data_type=='f' for s in book for row in s for c in row))
        self.assertEqual(sheet.freeze_panes,'F2')
        self.assertEqual(book.calculation.calcMode,'autoNoTable')

    def test_zero_result_has_only_headers_and_source_metadata(self):
        d=self.service.queries.query('P1','2026-11',conditions={'keyword':'ABSENT'},all_rows=True)
        book=load_workbook(BytesIO(xlsx_bytes(d)),data_only=False)
        self.assertEqual(book['Activities'].max_row,1)
        self.assertEqual(book['Activities'].max_column,len(COLUMNS))
        self.assertGreater(book['Metadata'].max_row,10)
        with self.assertRaises(ValueError):xlsx_bytes(self.service.queries.query('P1','2026-11'))

    def test_http_viewer_query_export_and_errors_are_read_only(self):
        server=create_server(self.service,self.root,0)
        thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start()
        base=f'http://127.0.0.1:{server.server_port}'
        # Use store.db_path rather than assuming the fixture database location.
        db=self.root/'data/demo.sqlite3';before=hashlib.sha256(db.read_bytes()).hexdigest()
        def get(path):return urlopen(Request(base+path,headers={'X-Demo-Role':'viewer'}))
        q='project_id=P1&month=2026-11&wbs=05.1'
        try:
            with get('/api/schedule-query?'+q) as response:
                d=json.load(response);self.assertEqual((d['total'],len(d['items'])),(133,100))
            with get('/api/schedule-query.xlsx?'+q+'&version=1&page=2') as response:
                self.assertEqual(response.headers['Content-Type'],MIME)
                self.assertIn('v1-query.xlsx',response.headers['Content-Disposition'])
                self.assertEqual(load_workbook(BytesIO(response.read()))['Activities'].max_row,134)
            for suffix in ['classification=x','crew=x','status=Unknown','version=99','version=0','start=2026-12-01&end=2026-11-01','keyword=a&keyword=b','page=0','page=a','contract=legacy']:
                with self.subTest(suffix=suffix),self.assertRaises(HTTPError) as failure:get('/api/schedule-query?'+q+'&'+suffix)
                self.assertEqual(failure.exception.code,400)
            for path in ['/api/schedule-query?project_id=P1&month=2026-12','/api/schedule-query?project_id=P1','/api/schedule-query.xlsx?'+q]:
                with self.assertRaises(HTTPError) as failure:get(path)
                self.assertEqual(failure.exception.code,400)
            self.assertEqual(hashlib.sha256(db.read_bytes()).hexdigest(),before)
        finally:
            server.shutdown();server.server_close();thread.join()

    def test_http_export_keeps_loaded_version_after_new_publication(self):
        original=self.service.queries.query('P1','2026-11')
        def newer(*args):
            d=many(*args)
            for a in d['activities']:a['finish']='2035-01-01'
            return d
        self.store.loader=newer;self.store.publish('P1','2026-11')
        full=self.service.queries.query('P1','2026-11',original['selected_ref']['version'],all_rows=True)
        book=load_workbook(BytesIO(xlsx_bytes(full)))
        meta={r[0]:r[1] for r in book['Metadata'].iter_rows(min_row=2,values_only=True)}
        self.assertEqual(meta['載入時Snapshot版本'],1)
        self.assertEqual(meta['目前有效版本（匯出時）'],2)
        self.assertIn('已被',meta['載入版本狀態'])
        self.assertEqual(book['Activities']['I2'].value,datetime(2031,6,8))
