"""Append the approved monthly XER catalog. Run against a backup before the live database."""
import argparse
from pathlib import Path

from schedule_platform import baseline_store
from schedule_platform.sources import SnapshotLoader, baseline_key
from schedule_platform.data import read_catalog
from schedule_platform.store import SnapshotStore


def link_history(store, project, rows, legacy):
    pid = project["id"]
    if not rows:
        return
    candidates = [SnapshotLoader().read(store.root, project)]
    if legacy and legacy.name == project["baseline_file"]:
        candidates.append(SnapshotLoader().read(legacy.parent, project))
    for row in rows:
        snap = store.get(pid, row["month"], row["version"])
        if snap.get("baseline_id"):
            continue
        for kind, base in candidates:
            original = {a["id"]: a for a in base.activities}
            if snap["baseline_file"] != project["baseline_file"] or snap["baseline_count"] != len(original):
                continue
            if all(matches(act, original.get(act["id"], {})) for act in snap["activities"]):
                key = baseline_key(pid, base.activities, base.names)
                with store.connect() as db:
                    baseline_store.save(db, row["id"], pid, key,
                                        dict(activities=base.activities, names=base.names, kind=kind))
                break
        else:
            raise ValueError(f"{pid} {row['month']} v{row['version']} 舊版基準日期不符")


def matches(act, ref):
    return (act["has_baseline"] == bool(ref) and act["baseline_start"] == ref.get("start")
            and act["baseline_finish"] == ref.get("finish"))


def migrate(store: SnapshotStore, legacy: Path | None = None):
    pubs = store.publications()
    for project in store.catalog["projects"]:
        pid = project["id"]
        rows = [r for r in pubs if r["project_id"] == pid]
        link_history(store, project, rows, legacy)
        current = {r["month"]:r["source_file"] for r in rows if r["is_effective"]}
        for s in project["snapshots"]:
            if s.get("format", project.get("format")) != "xer":
                continue
            month = s["month"]
            if current.get(month) == s["file"]:
                continue
            if month in current and not current[month].lower().endswith(".xlsx"):
                raise ValueError(f"{pid} {month} 既有月報來源不符")
            print(pid, month, s["file"], flush=True)
            store.publish(pid, month, note="月報 XER 匯入，保留歷史版", role="admin")
    print("Publications",len(store.publications()))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--database", required=True, type=Path)
    parser.add_argument("--legacy-baseline", type=Path)
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[1]
    if not args.database.is_file():
        parser.error("請指定已備份的資料庫")
    migrate(SnapshotStore(root, read_catalog(root), database=args.database), args.legacy_baseline)
