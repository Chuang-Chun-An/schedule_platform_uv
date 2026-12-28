"""JSON differences for immutable, monthly projections. See web/offline-delta.js."""
from typing import Any


def _by_id(rows: list) -> dict | None:
    result = {}
    for row in rows:
        if not isinstance(row, dict) or not isinstance(row.get("id"), str) or row["id"] in result:
            return None
        result[row["id"]] = row
    return result


def changes(old: Any, new: Any) -> list | None:
    """Return an edit or None. Keep false distinct from zero, including in nested data."""
    if isinstance(old, dict) and isinstance(new, dict):
        edits = {}
        for k, value in new.items():
            edit = changes(old[k], value) if k in old else [0, value]
            if edit is not None:
                edits[k] = edit
        removed = [k for k in old if k not in new]
        order = [k for k in old if k in new] + [k for k in new if k not in old]
        if order != list(new):
            return [1, edits, removed, list(new)]
        return [1, edits, removed] if edits or removed else None
    if isinstance(old, list) and isinstance(new, list):
        if len(new) >= 15:
            before, after = _by_id(old), _by_id(new)
            if before is not None and after is not None:
                edits = {}
                for k, row in after.items():
                    edit = changes(before.get(k), row)
                    if edit is not None:
                        edits[k] = edit
                order = list(after) if list(before) != list(after) else None
                return [3, order, edits] if edits or order else None
        edits = {}
        for i, value in enumerate(new):
            edit = changes(old[i], value) if i < len(old) else [0, value]
            if edit is not None:
                edits[i] = edit
        if len(new) > len(old) and all(i >= len(old) for i in edits):
            return [4, new[len(old):]]
        return [2, len(new), edits] if edits or len(old) != len(new) else None
    return None if type(old) is type(new) and old == new else [0, new]
