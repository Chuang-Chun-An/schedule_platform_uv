"""Department monthly data is published independently of schedule versions."""
from decimal import Decimal, InvalidOperation, localcontext
import re
from . import site
from .store import preview_key
from .governance import _now, GovernanceStore

FIELDS = ("edition","original","adjustment","amount","construction","cost")
PERCENT = ("construction","cost")


def number(value, percent=False):
    if value is None or str(value).strip()=="":
        return None
    text=str(value).strip()
    if percent:
        text=text.removesuffix("%").removesuffix("％")
    if not re.fullmatch(r"[+-]?(?:[0-9]+|[0-9]{1,3}(?:,[0-9]{3})+)(?:\.[0-9]+)?",text):
        raise ValueError("數值格式錯誤")
    text=text.replace(",","")
    try:
        x=Decimal(text)
    except InvalidOperation:
        raise ValueError("數值格式錯誤")
    if not x.is_finite() or x.adjusted()>18 or x.as_tuple().exponent < -16:
        raise ValueError("數值超出可保存精度")
    return x


def calculate(raw):
    result={}
    for k in FIELDS:
        if k=="edition":
            result[k]=str(raw.get(k) if raw.get(k) is not None else "").strip()
            continue
        try:
            x=number(raw.get(k),k in PERCENT)
        except ValueError as e:
            raise ValueError(k+" "+str(e))
        result[k]=format(x,"f") if x is not None else None
    a,b,d=(number(result[k]) for k in ("adjustment","amount","construction"))
    with localcontext() as context:
        context.prec=80
        result["total"]=str(a+b) if a is not None and b is not None else None
        result["remaining"]=str(b*(1-d/100)) if b is not None and d is not None else None
    return result


def history(db,pid,month):
    rows=db.execute("""SELECT * FROM civil_figures WHERE project_id=? AND month<=?
                    AND version>0 ORDER BY month,version""",(pid,month))
    return [dict(site.unpack(r["payload"]),month=r["month"],version=r["version"],
                 operator=r["operator"],at=r["at"]) for r in rows]


def update_figures(service,v,actor):
    action=v["action"]
    month=site.valid_month(v["month"])
    sites={p["id"]:p for p in site.list_sites(service,actor) if p["active"]}
    if action not in ("read","draft","publish"):
        raise ValueError("基本資料操作錯誤")
    selected=v.get("rows",[])
    if action!="read" and (not selected or len({r["id"] for r in selected})!=len(selected)):
        raise ValueError("請確認工程，不得重複或留空")
    with service.store.connect() as db:
        db.execute("BEGIN" if action=="read" else "BEGIN IMMEDIATE")
        result=[]
        for row in ([dict(id=k) for k in sites] if action=="read" else selected):
            pid=row["id"]
            site.authorize(db,pid,actor)
            info=site.registry(db,service.store,pid) if pid in sites else {}
            if not info.get("active"):
                raise ValueError("工程無效")
            versions=history(db,pid,month)
            latest=versions[-1] if versions else {}
            draft=db.execute("SELECT payload FROM civil_figures WHERE project_id=? AND month=? AND version=0",(pid,month)).fetchone()
            current=latest.get("month")==month
            version=latest["version"] if current else 0
            saved=site.unpack(draft[0]) if draft else {}
            original=info.get("original",latest.get("original"))
            token=preview_key([month,saved,latest,original],pid,version)
            if action=="read":
                result.append(dict(id=pid,token=token,source=dict(saved or latest,original=original),versions=versions,
                                   draft=bool(draft),published=current))
                continue
            if row.get("token")!=token:
                raise ValueError(pid+" 資料已變更，請重新讀取")
            try:
                values=calculate(dict(row,original=original))
            except ValueError as e:
                raise ValueError(pid+" "+str(e))
            if not any(values[k] is not None for k in FIELDS[2:]):
                raise ValueError(pid+" 請填寫基本資料")
            db.execute("DELETE FROM civil_figures WHERE project_id=? AND month=? AND version=0",(pid,month))
            seq=version+1 if action=="publish" else 0
            db.execute("INSERT INTO civil_figures VALUES(?,?,?,?,?,?)",
                      (pid,month,seq,site.pack(values),actor["name"],_now()))
            GovernanceStore._record(db,"Figures."+action,pid,actor,dict(month=month,version=seq))
        return result

def published(store,pid,month):
    if not hasattr(store,"connect"):
        return []
    with store.connect() as db:
        rows=history(db,pid,month)
    return list({r["month"]:{k:v for k,v in r.items() if k not in ("origins","operator","digest")} for r in rows}.values())

def trend(rows):
    """Consecutive calendar periods only, after selecting one official version per month."""
    from .schedule_dates import prior_month
    result={}
    for row in rows:
        month=row["month"]
        before=result.get(prior_month(month),{})
        point=dict(month=month,version=row["version"],source=row.get("source") or "平台月度基本資料",
                   at=row.get("at"),continuous=bool(before))
        for key in PERCENT:
            x=number(row.get(key))
            previous=before.get(key,{})
            last=number(previous.get("value"))
            prior=number(previous.get("delta"))
            delta=x-last if x is not None and last is not None else None
            change=delta-prior if delta is not None and prior is not None else None
            point[key]={k:str(v) if v is not None else None for k,v in
                        (("value",x),("delta",delta),("change",change))}
        result[month]=point
    return list(result.values())
