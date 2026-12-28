from copy import deepcopy
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
import json
import unittest

from tools.build_wbs_names import extract_baseline_names, extract_hierarchy, extract_names
from schedule_platform.wbs import read_names, project_nodes
from schedule_platform.service import ScheduleService
from schedule_platform.store import SnapshotStore
from test_schedule_service import CATALOG, snapshot


def supplement():
    return {'P1': {'source': {'month': '2026-10', 'file': 'oct.xlsx', 'sha256': 'a' * 64, 'sheet': 'TASKPRED'},
                   'nodes': {'01': {'candidates': [{'name': '車站工程', 'evidence': [
                       {'activity_id': 'MS.1', 'task_row': 3, 'row': 4, 'field': 'task__projwbs__wbs_full_name'}]}]}}}}


class WbsNamesTests(unittest.TestCase):
    def test_hierarchy_checks_project_paths_totals_and_unique_codes(self):
        rows = [('WBS Code', 'WBS Name', 'Total Activities'), ('P1.0版-1', '工程一', 1),
                ('  P1.0版-1.01', '里程碑', 1), ('    P1.0版-1.01.02', '交付', 1)]
        tasks = ({'wbs_id': 'P1.0版-1.01.02', 'wbs_path': '01.02'},)
        data = extract_hierarchy(iter(rows), 'P1', tasks)
        self.assertEqual(data['nodes']['01']['row'], 3)
        self.assertEqual(data['nodes']['01.02']['name'], '交付')
        for bad in (rows + rows[-1:], rows[:2] + rows[-1:], rows[:-1] + [('P1.0版-1.01.02', '交付', 2)],
                    rows[:-1] + [('P2.0版-1.01.02', '交付', 1)]):
            with self.assertRaises(ValueError):
                extract_hierarchy(iter(bad), 'P1', tasks)
        with self.assertRaises(ValueError):
            extract_hierarchy(iter(rows), 'P1A', tasks)

    def test_baseline_hierarchy_resolves_monthly_variant_but_not_moved_activity(self):
        data = snapshot(None, None, 'P1', '2026-11')
        config = dict(CATALOG['projects'][0], wbs_file='WBS.xlsx')
        names = supplement()
        task = {'task_code': 'MS.1', 'source_row': 3, 'wbs_path': '01', 'wbs_name': '基準名稱'}
        names['P1']['baseline'] = {
            'source': {'file': 'base.xlsx', 'sheet': 'TASK', 'sha256': '1' * 64},
            'nodes': extract_baseline_names([task])}
        hierarchy = names['P1']['hierarchy'] = {
            'root': 'P1.0版', 'source': {'kind': 'hierarchy', 'sheet': 'P1', 'sha256': 'a' * 64,
                                       'file': 'WBS.xlsx', 'baseline_file': 'base.xlsx'},
            'nodes': {'01': {'code': 'P1.0版.01', 'name': '基準名稱', 'row': 3}}}

        def node():
            return project_nodes(data, config, names)['wbs_nodes'][0]

        self.assertEqual(node()['name'], '基準名稱')
        self.assertEqual(node()['name_source']['row'], 3)
        hierarchy['source']['sheet'] = 'P1A'
        self.assertIsNone(node()['name'])
        hierarchy['source']['sheet'] = 'P1'
        hierarchy['nodes']['01']['name'] = '基準內部不一致'
        self.assertEqual(node()['name_status'], 'conflict')
        data['activities'][0]['wbs'] = '01.1'
        self.assertEqual(node()['name_status'], 'unmatched')
        names['P1'] = {'hierarchy': hierarchy}
        self.assertEqual(node()['name'], '基準內部不一致')

    def test_reviewed_scope_is_not_a_name_and_requires_the_same_new_work(self):
        data = snapshot(None, None, 'P1', '2026-11')
        data['activities'][0].update(wbs='01.2', has_baseline=False)
        config = dict(CATALOG['projects'][0], wbs_scope_notes={
            '01': {'scope': '車站新增工程', 'path': '01.2', 'ids': ['MS.1']}})

        def parent():
            return project_nodes(data, config, {})['wbs_nodes'][0]

        self.assertEqual(parent()['scope_note'], '暫稱：車站新增工程')
        self.assertIsNone(parent()['name'])
        data['activities'][0]['has_baseline'] = True
        self.assertIsNone(parent()['scope_note'])
        data['activities'][0]['has_baseline'] = False
        data['activities'].append({'id': 'OTHER', 'wbs': '01.3', 'has_baseline': False})
        self.assertIsNone(parent()['scope_note'])

    def test_builder_checks_full_path_and_preserves_conflicting_evidence(self):
        tasks = [{'task_code': 'A', 'wbs_path': '05.1', 'source_row': 3}]
        row = {'task_id': 'A', 'proj_id': 'P.V', 'source_row': 4,
               'task__projwbs__wbs_full_name': 'P.V.05.10 錯誤分支'}
        self.assertEqual(extract_names(tasks, [row]), {})
        row['task__projwbs__wbs_full_name'] = 'P.V.05.1 車站工程'
        other = dict(row, source_row=5, task__projwbs__wbs_full_name='P.V.05.1 衝突名稱')
        names = extract_names(tasks, [row, other])['05.1']['candidates']
        self.assertEqual(len(names), 2)
        self.assertEqual({n['evidence'][0]['row'] for n in names}, {4, 5})

    def test_projection_is_read_only_and_does_not_read_excel(self):
        with TemporaryDirectory() as folder:
            root = Path(folder)
            (root / 'config').mkdir()
            (root / 'config/wbs_names.json').write_text(json.dumps({'schema_version': 1, 'projects': supplement()}), encoding='utf-8')
            store = SnapshotStore(root, deepcopy(CATALOG), loader=snapshot)
            store.seed()
            service = ScheduleService(store)
            before = store.database.read_bytes()
            old = store.get('P1', '2026-11', 1)
            with patch.object(store, 'loader', side_effect=AssertionError('No Excel reads')):
                result = service.project('P1', '2026-11', 1)
            self.assertEqual(result['wbs_nodes'][0]['name'], '車站工程')
            self.assertEqual(result['wbs_nodes'][0]['name_source']['month'], '2026-10')
            self.assertEqual(store.database.read_bytes(), before)
            self.assertEqual(store.get('P1', '2026-11', 1), old)

    def test_missing_invalid_or_inapplicable_supplement_stays_code_only(self):
        data = snapshot(None, None, 'P1', '2026-11')
        with TemporaryDirectory() as folder:
            self.assertIn('未提供', read_names(Path(folder))[1])
            (Path(folder) / 'config').mkdir()
            path = Path(folder) / 'config/wbs_names.json'
            path.write_text('{bad', encoding='utf-8')
            self.assertIn('格式', read_names(Path(folder))[1])
        for change in ('project', 'month', 'file', 'sha256', 'evidence'):
            names = supplement()
            if change == 'project':
                names['OTHER'] = names.pop('P1')
            elif change == 'evidence':
                names['P1']['nodes']['01']['candidates'][0]['evidence'][0]['row'] = 'bad'
            else:
                names['P1']['source'][change] = {'month': '2027-01', 'file': 'other.xlsx', 'sha256': 'bad'}[change]
            with self.subTest(change=change):
                result = project_nodes(data, CATALOG['projects'][0], names)
                self.assertIsNone(result['wbs_nodes'][0]['name'])

    def test_conflict_and_moved_activity_never_apply_a_name(self):
        data = snapshot(None, None, 'P1', '2026-11')
        names = supplement()
        names['P1']['nodes']['01']['candidates'].append(deepcopy(names['P1']['nodes']['01']['candidates'][0]))
        self.assertEqual(project_nodes(data, CATALOG['projects'][0], names)['wbs_nodes'][0]['name_status'], 'conflict')
        names = supplement()
        names['P1']['nodes']['01.2'] = names['P1']['nodes'].pop('01')
        data['activities'][0]['wbs'] = '01.2'
        # The named leaf is valid; parent has no invented name.
        result = project_nodes(data, CATALOG['projects'][0], names)
        self.assertIsNone(result['wbs_nodes'][0]['name'])
        self.assertEqual(result['wbs_nodes'][1]['name'], '車站工程')
        data['activities'].append({'id': 'OTHER', 'wbs': '01.2'})
        data['activities'][0]['wbs'] = '02'
        result = project_nodes(data, CATALOG['projects'][0], names)
        leaf = next(n for n in result['wbs_nodes'] if n['path'] == '01.2')
        self.assertIsNone(leaf['name'])
        self.assertEqual(leaf['name_status'], 'unmatched')

    def test_baseline_task_name_and_update_only_fallback(self):
        data = snapshot(None, None, 'P1', '2026-11')
        names = supplement()
        task = {'task_code': 'MS.1', 'source_row': 8, 'wbs_path': '01', 'wbs_name': ' 車站工程 '}
        baseline = names['P1']['baseline'] = {
            'source': {'file': 'base.xlsx', 'sheet': 'TASK', 'sha256': '1' * 64},
            'nodes': extract_baseline_names([task])}

        def node():
            return project_nodes(data, CATALOG['projects'][0], names)['wbs_nodes'][0]

        self.assertEqual(node()['name'], '車站工程')
        self.assertEqual(node()['name_source'], baseline['source'])
        self.assertEqual(baseline['nodes']['01']['candidates'][0]['evidence'][0]['row'], 8)
        baseline['nodes'] = extract_baseline_names([dict(task, wbs_name=None)])
        self.assertEqual(node()['name_source']['sheet'], 'TASKPRED')
        baseline['nodes'] = extract_baseline_names([dict(task, wbs_name='別名')])
        self.assertEqual(node()['name_status'], 'conflict')
        self.assertIsNone(node()['name'])
        baseline['source']['file'] = 'other.xlsx'
        self.assertEqual(node()['name_source']['sheet'], 'TASKPRED')
        baseline['source']['file'] = 'base.xlsx'
        baseline['nodes'] = extract_baseline_names([dict(task, task_code='OLD')])
        self.assertEqual(node()['name_status'], 'unmatched')
        baseline['nodes'] = extract_baseline_names([task])
        baseline['nodes']['01']['candidates'][0]['evidence'][0]['field'] = 'task_name'
        self.assertEqual(node()['name_status'], 'invalid')
