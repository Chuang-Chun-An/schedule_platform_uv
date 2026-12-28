"""Optional display metadata; never changes an immutable schedule payload."""
from pathlib import Path
import json
import re


def read_names(root: Path) -> tuple[dict, str | None]:
    path = root / 'config/wbs_names.json'
    if not path.exists():
        return {}, '未提供WBS名稱補充檔'
    try:
        value = json.loads(path.read_text(encoding='utf-8'))
        if value['schema_version'] != 1 or not isinstance(value['projects'], dict):
            raise ValueError('unsupported schema')
        return value['projects'], None
    except (OSError, ValueError, KeyError, TypeError):
        return {}, 'WBS名稱補充檔格式無法驗證'


def valid_field(item: dict, sheet: str) -> bool:
    if sheet == 'TASK':
        return item['field'] == 'wbs_name' and item['row'] == item['task_row']
    return item['field'] in {'predtask__projwbs__wbs_full_name', 'task__projwbs__wbs_full_name'}


def hierarchy_names(data: dict, config: dict, project_id: str) -> dict:
    if not data:
        return {}
    source, root = data['source'], data['root']
    if (source['kind'] != 'hierarchy' or source['sheet'] != project_id
            or source['file'] != config['wbs_file'] or source['baseline_file'] != config['baseline_file']
            or not isinstance(root, str) or root.partition('.')[0] != project_id
            or not re.fullmatch('[a-f0-9]{64}', source['sha256']) or not isinstance(data['nodes'], dict)):
        raise ValueError('wrong hierarchy source')
    names = {}
    for path, record in data['nodes'].items():
        if (record['code'] != root + '.' + path or type(record['row']) is not int or record['row'] < 3
                or not isinstance(record['name'], str) or not record['name'].strip()):
            raise ValueError('invalid WBS evidence')
        names[path] = (record['name'], dict(source, row=record['row'], code=record['code']))
    return names


def scope_note(path: str, config: dict, activities: dict, new_ids: set) -> str | None:
    """Show a reviewed scope only for the exact set of new activities, never as a P6 name."""
    note = config.get('wbs_scope_notes', {}).get(path)
    if not note:
        return None
    members = {key for key, value in activities.items() if value == path or value.startswith(path + '.')}
    if (members and members == set(note['ids']) and members <= new_ids
            and all(activities[key] == note['path'] for key in members)):
        return '暫稱：' + note['scope']
    return None


def project_nodes(snapshot: dict, config: dict, names: dict, error: str | None = None) -> dict:
    activities = {a['id']: str(a.get('wbs') or '未分類') for a in snapshot['activities']}
    paths = set()
    for path in activities.values():
        parts = path.split('.')
        paths.update('.'.join(parts[:i]) for i in range(1, len(parts) + 1))
    supplement = names.get(snapshot['id'], {})
    if not isinstance(supplement, dict):
        supplement = {}
        error = 'WBS名稱補充檔格式無法驗證'
    baseline = supplement.get('baseline', {})
    try:
        hierarchy = hierarchy_names(supplement.get('hierarchy'), config, snapshot['id'])
    except (KeyError, ValueError, TypeError):
        hierarchy, error = {}, 'WBS階層來源不適用或格式無法驗證'
    new_ids = {a['id'] for a in snapshot['activities'] if a.get('has_baseline') is False}
    sources = []
    for data, sheet in ((baseline, 'TASK'), (supplement, 'TASKPRED')):
        if not data or (sheet == 'TASKPRED' and set(data) <= {'baseline', 'hierarchy'}):
            continue
        try:
            source = data['source']
            if (not isinstance(source['sha256'], str) or not re.fullmatch(r'[a-f0-9]{64}', source['sha256'])
                    or source['sheet'] != sheet or not isinstance(data['nodes'], dict)):
                raise ValueError('unverified source')
            if sheet == 'TASK':
                if not source['file'] or source['file'] != config['baseline_file']:
                    raise ValueError('wrong baseline')
            elif (source['month'] > snapshot['month'] or
                  not any(s['month'] == source['month'] and s['file'] == source['file'] for s in config['snapshots'])):
                raise ValueError('unverified month')
            sources.append((source, data['nodes']))
        except (KeyError, ValueError, TypeError):
            error = 'WBS名稱補充來源不適用或格式無法驗證'
    nodes = []
    for path in sorted(paths):
        name, status, reason = None, 'missing', '名稱未提供'
        matches = [(src, records[path]) for src, records in sources if path in records]
        source, record = matches[0] if matches else (None, None)
        if record is not None:
            try:
                choices = record['candidates']
                if not isinstance(choices, list) or not choices:
                    raise ValueError('missing candidates')
                verified = []
                for choice in choices:
                    evidence = choice['evidence']
                    if not isinstance(choice['name'], str) or not choice['name'].strip() or not isinstance(evidence, list) or not evidence:
                        raise ValueError('invalid evidence')
                    for item in evidence:
                        if (not isinstance(item['activity_id'], str) or not item['activity_id']
                                or type(item['row']) is not int or item['row'] < 3
                                or type(item['task_row']) is not int or item['task_row'] < 3
                                or not valid_field(item, source['sheet'])):
                            raise ValueError('invalid evidence')
                    # Any changed path invalidates this node's cross-month evidence.
                    moved = any(i['activity_id'] in activities and activities[i['activity_id']] != path for i in evidence)
                    matched = any(activities.get(i['activity_id']) == path for i in evidence)
                    if moved or not matched:
                        status, reason = 'unmatched', 'Activity／WBS對應不一致'
                    else:
                        verified.append(choice['name'])
                different = any(c['name'] != choices[0]['name']
                                for _, other in matches[1:] for c in other['candidates'])
                if len(choices) > 1 or (different and path not in hierarchy):
                    status, reason = 'conflict', '來源名稱衝突'
                elif len(verified) == 1:
                    name, status, reason = verified[0], 'verified', '補充顯示名稱'
            except (KeyError, TypeError, ValueError):
                status, reason = 'invalid', '名稱證據格式無法驗證'
        if path in hierarchy and status in ('verified', 'missing'):
            title, origin = hierarchy[path]
            if status == 'verified' and source['sheet'] == 'TASK' and name != title:
                name, status, reason = None, 'conflict', '基準 WBS 與工項名稱衝突'
            else:
                name, source = title, origin
                status, reason = 'verified', '基準 WBS 階層名稱'
        names = snapshot.get("wbs_names", snapshot.get("xer_wbs", {}))
        if path in names:
            name, status, reason = names[path], 'verified', '當期網圖 WBS'
            source = dict(file=snapshot["source_file"], sheet="WBS" if snapshot.get("source_kind")=="p6" else "PROJWBS", code=path)
        note = scope_note(path, config, activities, new_ids) if status == 'missing' else None
        nodes.append({'path': path, 'parent_path': path.rpartition('.')[0] or None,
                      'code': path.split('.')[-1], 'name': name, 'name_status': status,
                      'name_reason': reason, 'name_source': source, 'scope_note': note})
    return {'wbs_nodes': nodes, 'wbs_metadata_notice': error}
