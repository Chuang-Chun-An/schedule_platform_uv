"""Two independent monthly receipts and append-only site notes."""
from . import site
from .governance import _now, require_permission, GovernanceStore


def originals(db, pid, month):
    return [site.unpack(r[0]) for r in db.execute(
        "SELECT payload FROM civil_sources WHERE project_id=? AND month=?",(pid,month))]


def track(service, v, actor):
    require_permission(actor,"publish")
    month=site.valid_month(v["month"])
    ids={p["id"] for p in site.list_sites(service,actor) if p["active"]}
    action=v["action"]
    with service.store.connect() as db:
        db.execute("BEGIN IMMEDIATE" if action=="note" else "BEGIN")
        if action=="note":
            pid=v["id"]
            site.authorize(db,pid,actor)
            if pid not in ids or not site.registry(db,service.store,pid)["active"]:
                raise PermissionError("無權修改該標案")
            seq=db.execute("SELECT COALESCE(MAX(revision),0) FROM civil_notes WHERE project_id=? AND month=?",
                           (pid,month)).fetchone()[0]
            if v.get("revision")!=seq:
                raise ValueError("備註已更新，請重新讀取後核對")
            if not isinstance(v.get("note"),str):
                raise ValueError("備註須為文字")
            at=_now()
            db.execute("INSERT INTO civil_notes VALUES(?,?,?,?,?,?)",(pid,month,seq+1,v["note"],actor["name"],at))
            GovernanceStore._record(db,"Tracking.note",pid,actor,dict(month=month,revision=seq+1))
            return dict(revision=seq+1,operator=actor["name"],at=at)
        if action!="read":
            raise ValueError("不支援的操作")
        rows=[]
        # Unassigned source rows are available to administrators for reconciliation only.
        pending=set()
        if actor["role"]=="admin":
            pending={r[0] for r in db.execute("""SELECT project_id FROM civil_sources WHERE month=?
                     EXCEPT SELECT project_id FROM managed_projects""",(month,))}
        for pid in sorted(ids|pending):
            site.authorize(db,pid,actor)
            def records(sql):
                return [dict(r) for r in db.execute(sql,(pid,month))]
            schedule=records("""SELECT version,published_by AS operator,published_at AS at FROM publications
                     WHERE project_id=? AND month=? AND is_effective=1""")
            basic=records("""SELECT version,operator,at FROM civil_figures WHERE project_id=? AND month=?
                     AND version>0 ORDER BY version DESC LIMIT 1""")
            notes=records("""SELECT revision,note,operator,at FROM civil_notes
                          WHERE project_id=? AND month=? ORDER BY revision DESC""")
            rows.append(dict(id=pid,unassigned=pid in pending,schedule=next(iter(schedule),None),
                        figures=next(iter(basic),None),notes=notes,sources=originals(db,pid,month)))
        return rows
