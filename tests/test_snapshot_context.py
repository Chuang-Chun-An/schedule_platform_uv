from copy import deepcopy
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
import unittest

from schedule_platform.service import ScheduleService
from schedule_platform.store import SnapshotStore
from test_full_platform_http import fixture
from test_schedule_service import CATALOG


class SnapshotContextTests(unittest.TestCase):
    def setUp(self):
        self.folder = TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)
        self.store = SnapshotStore(Path(self.folder.name), deepcopy(CATALOG), loader=fixture)
        self.store.seed()
        self.service = ScheduleService(self.store)

    def test_selected_metadata_is_read_only_and_names_have_separate_sources(self):
        first = self.store.get('P1', '2026-11', 1)
        self.store.publish('P1', '2026-11', data_date='2026-11-29')
        self.service.governance.update_project('P1', {'name': '新顯示名稱'}, {'role': 'admin'})
        before = self.store.database.read_bytes()
        with patch.object(self.store, 'loader', side_effect=AssertionError('must not read Excel')):
            old = self.service.snapshot_context('P1', '2026-11', 1)
            current = self.service.snapshot_context('P1')
        self.assertEqual(self.store.database.read_bytes(), before)
        self.assertEqual(old['selected_ref']['version'], 1)
        self.assertEqual(old['effective_ref']['version'], 2)
        self.assertFalse(old['is_effective'])
        self.assertIsNone(old['data_date'])
        self.assertEqual(old['source_file'], first['source_file'])
        self.assertEqual(old['baseline_file'], first['baseline_file'])
        self.assertEqual(old['published_at'], first['published_at'])
        self.assertEqual(old['project'], {'id': 'P1', 'name': '新顯示名稱', 'snapshot_name': '工程一'})
        self.assertEqual(current['data_date'], '2026-11-29')
        self.assertEqual(current['selected_ref'], current['effective_ref'])
        self.assertNotIn('activities', old)

    def test_explicit_invalid_reference_never_falls_back(self):
        for project, month, version in [('UNKNOWN', '2026-11', None), ('P1', '', None),
                                        ('P1', '2026-12', None), ('P1', '2026-11', 99),
                                        ('P1', '2026-11', 0), ('P1', '2026-11', True)]:
            with self.subTest(project=project, month=month, version=version), self.assertRaises(ValueError):
                self.service.snapshot_context(project, month, version)

    def test_republish_after_metadata_capture_does_not_mix_reference_flags(self):
        captured = self.store.publications()
        original_get = self.store.get
        def republish_then_get(*args):
            self.store.publish('P1', '2026-11', data_date='2026-11-28')
            return original_get(*args)
        with patch.object(self.store, 'publications', return_value=captured), patch.object(self.store, 'get', side_effect=republish_then_get):
            context = self.service.snapshot_context('P1', '2026-11')
        self.assertEqual(context['selected_ref']['version'], 1)
        self.assertEqual(context['effective_ref']['version'], 1)
        self.assertTrue(context['is_effective'])  # As of the one captured metadata read.
        self.assertIsNone(context['data_date'])
        self.assertFalse(original_get('P1', '2026-11', 1)['is_effective'])

    def test_resolved_body_stays_on_old_version_after_republication(self):
        context = self.service.snapshot_context('P1', '2026-11')
        def revised(*args):
            result = fixture(*args)
            result['activities'][0]['finish'] = '2032-01-01'
            result['source_file'] = 'revised.xlsx'
            return result
        self.store.loader = revised
        self.store.publish('P1', '2026-11')
        selected = context['selected_ref']
        body = self.service.project(selected['project_id'], selected['month'], selected['version'])
        self.assertEqual(body['version'], 1)
        self.assertEqual(body['source_file'], context['source_file'])
        self.assertEqual(body['activities'][0]['finish'], '2031-06-08')
        self.assertEqual(self.service.project('P1', '2026-11')['activities'][0]['finish'], '2032-01-01')
