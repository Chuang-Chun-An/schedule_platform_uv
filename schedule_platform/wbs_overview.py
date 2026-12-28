"""Aggregate leaf activities separately for every pinned source."""
from datetime import date



def groups(rows):
    result = {}
    for row in rows:
        if row.get("summary") or row.get("task_type") in ("TT_WBS", "WBS Summary"):
            continue
        path = (row.get("wbs") or "未分類").split(".")
        for i in range(1, len(path)+1):
            result.setdefault(".".join(path[:i]), {})[row["id"]] = row
    return result


def period(rows):
    """Ignore the non-applicable side of a P6 point, never supply a missing date."""
    starts, ends = [], []
    inferred = False
    for r in rows.values():
        a = r.get("actual_start") or r.get("start")
        b = r.get("actual_finish") or r.get("finish")
        kind = str(r.get("task_type") or "").strip().lower()
        start_only = kind in {"tt_mile", "start milestone", "開始里程碑"}
        end_only = kind in {"tt_finmile", "finish milestone", "完成里程碑"}
        if not kind and (r.get("original_duration") == 0 or r.get("is_milestone")) and bool(a) != bool(b):
            start_only, end_only = bool(a), bool(b)
            inferred = True
        if not end_only:
            starts.append(a)
        if not start_only:
            ends.append(b)
    def edge(values, aggregate):
        known = aggregate(filter(None, values), default=None)
        return dict(date=known if all(values) else None, partial=known if not all(values) else None,
                    missing=values.count(None), applicable=bool(values))
    return dict(start=edge(starts, min), finish=edge(ends, max), inferred=inferred)


def bounds(rows):
    result = period(rows)
    return result["start"]["date"], result["finish"]["date"]


def compare(left, right):
    if left and right:
        return (date.fromisoformat(left) - date.fromisoformat(right)).days


def project_tree(store, history):
    current = history[-1]
    # Load each independent baseline once per projection, including baseline-only tasks.
    from .sources import baseline_issue
    baselines = {k: groups([a for a in store.baseline(current["id"], k)["activities"]
                           if not baseline_issue(current["id"],a)])
                 for k in {snap.get("baseline_id") for snap in history} if k}
    months = [groups(s["activities"]) for s in history]
    labels = {n["path"]: n.get("name") or n.get("scope_note") for n in current.get("wbs_nodes", [])}
    nodes = []
    for key in sorted(months[-1]):
        previous = None
        prior_finish = prior_month = None
        points = []
        for snapshot, tree in zip(history, months):
            baseline = baselines.get(snapshot.get("baseline_id"), {})
            original = baseline.get(key, {})
            base = period(original)
            reference = base["finish"]["date"]
            rows = tree.get(key, {})
            current_period = period(rows)
            start = current_period["start"]["date"]
            finish = current_period["finish"]["date"]
            stamp = date.fromisoformat(snapshot["month"] + "-01")
            month = stamp.year * 12 + stamp.month
            changed = original.keys() != rows.keys()
            moved = previous is not None and previous.keys() != rows.keys()
            flags = []
            if changed:
                flags.append("基準範圍變更" if original else "無基準對應")
            if moved:
                flags.append("跨月範圍變更")
            if any(t[k]["missing"] for t in (base, current_period) for k in ("start", "finish")):
                flags.append("日期不完整")
            if base["inferred"] or current_period["inferred"]:
                flags.append("依零工期或里程碑單端日期推定")
            partial = current_period["finish"]["partial"]
            partial_base = base["finish"]["partial"]
            display = dict(current_date=finish, reference_date=reference,
                           partial_finish=partial, partial_base=partial_base,
                           schedule_variance_days=None if changed else compare(reference, finish),
                           monthly_change_days=compare(prior_finish, finish)
                           if prior_month == month-1 and not moved else None)
            points.append({k: snapshot.get(k) for k in ("month","data_date","source_date","source_file","published_at")}
                          | dict(source_ref=dict(project_id=current["id"], month=snapshot["month"], version=snapshot["version"]),
                                 display=display, start=start, period=current_period, flags=flags, count=len(rows)))
            previous, prior_finish, prior_month = rows, finish, month
        nodes.append(dict(id=key, label=labels.get(key) or key, history=points, baseline=base, depth=key.count(".")+1))
    return nodes
