from copy import deepcopy
from pathlib import Path
from tempfile import TemporaryDirectory
import json
import unittest

from schedule_platform.query import QuerySpec, ScheduleQueryService, matches
from schedule_platform.service import ScheduleService
from schedule_platform.store import SnapshotStore
from test_schedule_service import CATALOG, snapshot

FIXTURE = json.loads((Path(__file__).parent/'fixtures/schedule_query.json').read_text(encoding='utf-8'))


class QueryTests(unittest.TestCase):
    def setUp(self):
        self.folder=TemporaryDirectory()
        self.root=Path(self.folder.name)
        self.store=SnapshotStore(self.root,deepcopy(CATALOG),loader=snapshot)
        self.store.seed()
        self.service=ScheduleService(self.store)
        self.query=ScheduleQueryService(self.service)

    def tearDown(self):
        self.folder.cleanup()

    def test_shared_a5_fixture_intersection_boundary_path_and_unknown_dates(self):
        for case in FIXTURE['cases']:
            spec=QuerySpec.normalize(case['query'])
            self.assertEqual([a['id'] for a in FIXTURE['activities'] if matches(a,spec)],case['ids'])
        self.assertEqual(QuerySpec.normalize({'keyword':'  AbC  '}).keyword,'abc')

    def test_reject_invalid_conditions_and_unsupported_classification(self):
        for q in [{'classification':'支撐材料'},{'crew':'支撐'},{'sort':'float'},{'status':'Unknown'},
                  {'start':'2026-02-30','end':'2026-11-01'},{'start':'20261101','end':'2026-11-01'},
                  {'start':'2026-12-01','end':'2026-11-01'},{'start':'2026-11-01'},{'keyword':True}]:
            with self.subTest(q=q),self.assertRaises(ValueError):QuerySpec.normalize(q)
        for page in (0,-1,True,'1'):
            with self.assertRaises(ValueError):self.query.query('P1','2026-11',page=page)

    def test_page_and_export_reference_survive_republication(self):
        first=self.query.query('P1','2026-11')
        self.assertEqual(first['selected_ref']['version'],1)
        old_date=first['items'][0]['finish']
        def changed(*args):
            d=snapshot(*args);d['activities'][0]['finish']='2035-01-01';return d
        self.store.loader=changed;self.store.publish('P1','2026-11')
        pinned=self.query.query('P1','2026-11',1,first['normalized_query'],all_rows=True)
        self.assertEqual(pinned['items'][0]['finish'],old_date)
        self.assertEqual(pinned['effective_ref']['version'],2)
        self.assertFalse(pinned['is_effective'])
        refreshed=self.query.query('P1','2026-11')
        self.assertEqual(refreshed['selected_ref']['version'],2)
        self.assertEqual(refreshed['items'][0]['finish'],'2035-01-01')

    def test_stable_133_pagination_and_full_result(self):
        def many(*args):
            d=snapshot(*args);base=d['activities'][0]
            d['activities']=[dict(base,id=f'A{i:03}',wbs='05.1' if i%2 else '05.1.2') for i in reversed(range(133))]
            return d
        self.store.loader=many;self.store.publish('P1','2026-11')
        first=self.query.query('P1','2026-11',conditions={'wbs':'05.1'})
        second=self.query.query('P1','2026-11',first['selected_ref']['version'],first['normalized_query'],2)
        full=self.query.query('P1','2026-11',first['selected_ref']['version'],first['normalized_query'],2,all_rows=True)
        self.assertEqual((first['total'],second['total'],len(first['items']),len(second['items'])),(133,133,100,33))
        self.assertEqual([a['id'] for a in first['items']+second['items']],[a['id'] for a in full['items']])
        self.assertEqual([(a['wbs'],a['id']) for a in full['items']],sorted((a['wbs'],a['id']) for a in full['items']))
        self.assertFalse(full['classification']['available'])
        self.assertTrue(all(a['classification'] is None for a in full['items']))
        self.assertEqual(self.query.query('P1','2026-11',conditions={'keyword':'ABSENT'})['total'],0)

    def test_invalid_project_month_version_never_falls_back(self):
        for project,month,version in [('UNKNOWN','2026-11',None),('P1','2026-12',None),('P1','2026-11',99)]:
            with self.subTest(ref=(project,month,version)),self.assertRaises(ValueError):self.query.query(project,month,version)
