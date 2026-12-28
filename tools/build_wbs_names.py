"""Build traceable WBS names from the independent baseline and October exports."""
from collections import Counter, defaultdict
from pathlib import Path
import argparse
import hashlib
import json
import warnings

from openpyxl import load_workbook
from schedule_platform.data import excel_path, read_catalog, read_excel


def extract_hierarchy(rows, project_id: str, tasks: tuple) -> dict:
    """Match the sheet root to P6's full baseline codes, including any export suffix."""
    if tuple(next(rows, ()))[:3] != ('WBS Code', 'WBS Name', 'Total Activities'):
        raise ValueError(f'{project_id}: WBS 欄位不符')
    root, _, count = next(rows)[:3]
    root = str(root).strip()
    if root.partition('.')[0] != project_id or count != len(tasks):
        raise ValueError(f'{project_id}: WBS 根節點或基準工項數不符')
    prefix = root + '.'
    nodes = {}
    for row, values in enumerate(rows, 3):
        if not any(v is not None for v in values):
            continue
        code, name, total = values[:3]
        code = str(code or '').strip()
        path = code.removeprefix(prefix)
        if (not code.startswith(prefix) or not all(path.split('.')) or path in nodes
                or not isinstance(name, str) or not name.strip()):
            raise ValueError(f'{project_id}: WBS 第 {row} 列代碼重複、工程錯誤或缺名')
        nodes[path] = {'name': name.strip(), 'row': row, 'code': code, 'total': total}
    counts = Counter()
    for task in tasks:
        path = str(task['wbs_path']).strip()
        if str(task['wbs_id']).strip() != prefix + path:
            raise ValueError(f'{project_id}: WBS 與基準代碼不符 {path}')
        while path:
            counts[path] += 1
            path = path.rpartition('.')[0]
    if counts.keys() - nodes.keys():
        raise ValueError(f'{project_id}: WBS 缺少基準路徑 {sorted(counts.keys() - nodes.keys())}')
    for path, node in nodes.items():
        if ('.' in path and path.rpartition('.')[0] not in nodes) or node['total'] != counts[path]:
            raise ValueError(f'{project_id}: WBS 父層或工項數不符 {path}')
    return {'root': root, 'nodes': nodes}


def read_hierarchy(path: Path, project: dict, tasks: tuple) -> dict:
    digest = hashlib.sha256(path.read_bytes()).hexdigest()
    sheet = project['id']
    book = load_workbook(path, read_only=True, data_only=True)
    try:
        hierarchy = extract_hierarchy(book[sheet].values, sheet, tasks)
    finally:
        book.close()
    if hashlib.sha256(path.read_bytes()).hexdigest() != digest:
        raise ValueError(f'{path.name}: WBS changed during extraction')
    hierarchy['source'] = {'file': path.name, 'sheet': sheet, 'sha256': digest,
                           'baseline_file': project['baseline_file'], 'kind': 'hierarchy'}
    return hierarchy


def extract_baseline_names(tasks: list[dict] | tuple) -> dict:
    names = defaultdict(lambda: defaultdict(list))
    for task in tasks:
        path = str(task.get('wbs_path') or '').strip()
        name = str(task.get('wbs_name') or '').strip()
        if path and name:
            names[path][name].append({'activity_id': task['task_code'], 'task_row': task['source_row'],
                                     'row': task['source_row'], 'field': 'wbs_name'})
    return {path: {'candidates': [{'name': name, 'evidence': evidence}
                                 for name, evidence in sorted(candidates.items())]}
            for path, candidates in sorted(names.items())}


def extract_names(tasks: list[dict] | tuple, relationships: list[dict]) -> dict:
    lookup = {t['task_code']: t for t in tasks}
    names = defaultdict(lambda: defaultdict(dict))
    for row in relationships:
        for identity, project, field in (
            ('pred_task_id', 'pred_proj_id', 'predtask__projwbs__wbs_full_name'),
            ('task_id', 'proj_id', 'task__projwbs__wbs_full_name'),
        ):
            task = lookup.get(str(row.get(identity) or '').strip())
            if not task:
                continue
            path = str(task.get('wbs_path') or '').strip()
            prefix = str(row.get(project) or '').strip() + '.' + path + ' '
            full = str(row.get(field) or '').strip()
            if not path or not full.startswith(prefix):
                continue
            name = full[len(prefix):].strip()
            if name:
                names[path][name].setdefault(task['task_code'], {
                    'activity_id': task['task_code'], 'task_row': task['source_row'],
                    'row': row['source_row'], 'field': field})
    return {path: {'candidates': [{'name': name, 'evidence': [evidence[key] for key in sorted(evidence)]}
                                for name, evidence in sorted(candidates.items())]}
            for path, candidates in sorted(names.items())}


def build(root: Path) -> dict:
    result = {'schema_version': 1, 'projects': {}}
    for project in read_catalog(root)['projects']:
        source = next(s for s in project['snapshots'] if s['month'] == '2026-10')
        path = excel_path(root, source['file'])
        digest = hashlib.sha256(path.read_bytes()).hexdigest()
        tasks = read_excel(path)
        with warnings.catch_warnings():
            warnings.filterwarnings('ignore', message='Workbook contains no default style')
            book = load_workbook(path, read_only=True, data_only=True)
        try:
            sheet = book['TASKPRED']
            sheet.reset_dimensions()
            rows = sheet.iter_rows(values_only=True)
            fields = next(rows)
            next(rows)
            required = {'pred_task_id', 'task_id', 'pred_proj_id', 'proj_id',
                        'predtask__projwbs__wbs_full_name', 'task__projwbs__wbs_full_name'}
            if not required.issubset(fields):
                raise ValueError(f'{path.name}: TASKPRED fields missing')
            relationships = [{**dict(zip(fields, values)), 'source_row': row}
                             for row, values in enumerate(rows, 3)]
            nodes = extract_names(tasks, relationships)
        finally:
            book.close()
        assert hashlib.sha256(path.read_bytes()).hexdigest() == digest
        baseline = excel_path(root, project['baseline_file'])
        baseline_hash = hashlib.sha256(baseline.read_bytes()).hexdigest()
        baseline_tasks = read_excel(baseline)
        baseline_nodes = extract_baseline_names(baseline_tasks)
        hierarchy = (read_hierarchy(excel_path(root, project['wbs_file']), project, baseline_tasks)
                     if project.get('wbs_file') else {})
        if hashlib.sha256(baseline.read_bytes()).hexdigest() != baseline_hash:
            raise ValueError(f'{baseline.name}: baseline changed during extraction')
        result['projects'][project['id']] = {
            'hierarchy': hierarchy,
            'baseline': {'source': {'file': project['baseline_file'], 'sha256': baseline_hash, 'sheet': 'TASK'},
                         'nodes': baseline_nodes},
            'source': {'month': source['month'], 'file': source['file'], 'sha256': digest, 'sheet': 'TASKPRED'},
            'nodes': nodes,
        }
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, default=Path('config/wbs_names.json'))
    args = parser.parse_args()
    result = build(Path(__file__).resolve().parents[1])
    args.output.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({p: {'hierarchy_paths': len(v['hierarchy'].get('nodes', {})),
                         'baseline_paths': len(v['baseline']['nodes']), 'october_paths': len(v['nodes']),
                         'different_names': sorted(k for k in v['nodes'].keys() & v['baseline']['nodes'].keys()
                                                   if {c['name'] for c in v['nodes'][k]['candidates']} !=
                                                      {c['name'] for c in v['baseline']['nodes'][k]['candidates']}),
                         'conflicts': sum(len(n['candidates']) > 1 for n in v['nodes'].values())}
                      for p, v in result['projects'].items()}))


if __name__ == '__main__':
    main()
