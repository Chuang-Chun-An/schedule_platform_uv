"""Reproducible, isolated monthly reporting exercise for a synthetic Project site."""
import argparse
import base64
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
from xml.etree import ElementTree as ET

from openpyxl import load_workbook
from schedule_platform import monthly, site
from schedule_platform.governance import demo_actor
from schedule_platform.server import create_server
from schedule_platform.service import ScheduleService
from schedule_platform.store import SnapshotStore

PID = "SIM73"
NAME = "河岸活動中心（模擬工程）"
ACTOR = demo_actor("scheduler")
# uid, WBS, title, original days, planned dates, predecessor / link / working lag
TASKS = [
 (1,"1.1","工區圍籬與放樣",4,"10-01","10-06",[]),
 (2,"1.2","基礎開挖與整平",5,"10-07","10-13",[(1,1,0)]),
 (3,"1.3","基礎鋼筋及混凝土",7,"10-14","10-22",[(2,1,0)]),
 (4,"2.1","地上層柱梁模板",5,"10-23","10-29",[(3,1,0)]),
 (5,"2.2","屋頂版鋼筋及澆置",4,"10-30","11-04",[(4,1,0)]),
 (6,"2.3","結構封頂",0,"11-04","11-04",[(5,1,0)]),
 (7,"3.1","機電幹管與配線",8,"11-05","11-16",[(6,1,0)]),
 (8,"3.2","消防管線與閥件",5,"11-09","11-13",[(7,3,2)]),
 (9,"3.3","管線試壓及絕緣測試",7,"11-17","11-25",[(7,1,0),(8,1,0)]),
 (10,"3.4","機電隱蔽工程查驗",0,"11-25","11-25",[(9,1,0)]),
 (11,"4.1","室內天花與隔間",10,"12-01","12-14",[(10,1,0)]),
 (12,"4.2","地坪鋪面及收邊",6,"12-15","12-22",[(11,1,0)]),
 (13,"5.1","系統聯合測試",5,"12-23","12-29",[(12,1,0)]),
 (14,"5.2","缺失改善與複驗",5,"12-30","01-05",[(13,1,0)]),
 (15,"5.3","竣工點交",0,"01-05","01-05",[(14,1,0)]),
]
# Actual start, actual finish, remaining days, revised original days.
UPDATES = {
 "2026-10":{1:("10-01","10-06",0),2:("10-07","10-13",0),3:("10-14","10-22",0),
            4:("10-23","10-29",0),5:("10-30",None,5),7:("10-30",None,8),14:(None,None,None,7)},
 "2026-11":{5:("10-30","11-06",0),6:(None,"11-06",0),7:("10-30","11-18",0),
            8:("11-11","11-17",0),9:("11-19",None,2)},
 "2026-12":{9:("11-19","12-02",0),10:(None,"12-02",0),11:("12-03","12-16",0),
            12:("12-17","12-24",0),13:("12-25","12-30",0),14:("12-31",None,4)}
}
EXPECTED={"2026-10":["2026-11-06","2026-11-27","2027-01-07"],
          "2026-11":["2026-11-06","2026-12-02","2027-01-11"],
          "2026-12":["2026-11-06","2026-12-02","2027-01-06"]}


def day(short):
    return ("2027-" if short.startswith("01-") else "2026-")+short


def xml():
    def add(parent, tag, **values):
        node=ET.SubElement(parent,tag)
        for k,v in values.items():
            ET.SubElement(node,k).text=str(v)
        return node
    tree=ET.Element("Project",xmlns="http://schemas.microsoft.com/project")
    for k,v in dict(SaveVersion=14,Name=NAME,ScheduleFromStart=1,StartDate="2026-10-01T08:00:00",
                    CalendarUID=1,MinutesPerDay=480,MinutesPerWeek=2400).items():
        ET.SubElement(tree,k).text=str(v)
    cal=add(add(tree,"Calendars"),"Calendar",UID=1,Name="模擬週一至週五",IsBaseCalendar=1,BaseCalendarUID=-1)
    days=add(cal,"WeekDays")
    for i in range(1,8):
        node=add(days,"WeekDay",DayType=i,DayWorking=int(2<=i<=6))
        if 2<=i<=6:
            times=add(node,"WorkingTimes")
            for a,b in (("08","12"),("13","17")):
                add(times,"WorkingTime",FromTime=a+":00:00",ToTime=b+":00:00")
    tasks=add(tree,"Tasks")
    for uid,wbs,title,n,start,end,links in TASKS:
        span=f"PT{n*8}H0M0S"
        task=add(tasks,"Task",UID=uid,ID=uid,Name=title,WBS=wbs,OutlineNumber=wbs,
                 Start=day(start)+("T08:00:00" if n else "T17:00:00"),Finish=day(end)+"T17:00:00",
                 Duration=span,DurationFormat=7,Milestone=int(not n),Summary=0,RemainingDuration=span)
        for prev,kind,lag in links:
            add(task,"PredecessorLink",PredecessorUID=prev,Type=kind,LinkLag=lag*4800,LagFormat=7)
    ET.indent(tree)
    return ET.tostring(tree,encoding="unicode",xml_declaration=True)


def create(app):
    v=dict(action="create",project_id=PID,name=NAME,file=PID+".xml",content=xml(),mode="platform",
           department="建築",depth=2,selected=["6","10","15"],final="15")
    check=site.setup(app,v,ACTOR)
    site.setup(app,dict(v,confirmation=check["confirmation"]),ACTOR)


def payload(app,month,updates=None):
    v=dict(project_id=PID,month=month,file=f"{PID}-{month}.xlsx")
    book=load_workbook(BytesIO(monthly.template(app,v,ACTOR)))
    for task,(start,end,left,*original) in (updates or UPDATES[month]).items():
        row=task+3
        if str(book.active.cell(row,1).value)!=str(task):
            raise ValueError("範本識別順序已變動")
        for col,value in enumerate((day(start) if start else None,day(end) if end else None),8):
            if value:
                book.active.cell(row,col).value=value
        if original:
            book.active.cell(row,10).value=original[0]
        book.active.cell(row,11).value=left
    result=BytesIO()
    book.save(result)
    return dict(v,content=base64.b64encode(result.getvalue()).decode())


def publish(app,v):
    check=monthly.submit(app,v,ACTOR)
    monthly.submit(app,dict(v,confirmation=check["confirmation"]),ACTOR)
    return check


def seed(app,out):
    create(app)
    out.mkdir(parents=True,exist_ok=True)
    (out/"SIM73.xml").write_text(xml(),"utf8")
    for month in UPDATES:
        v=payload(app,month)
        (out/v["file"]).write_bytes(base64.b64decode(v["content"]))
        check=publish(app,v)
        actual=[m["current_date"] for m in check["milestones"]]
        print(month,actual,flush=True)
        if actual!=EXPECTED[month]:
            raise ValueError(f"{month} 里程碑與手算不符 {EXPECTED[month]}")
    for left,name in [(6,"重發練習"),(-1,"錯誤練習")]:
        v=payload(app,"2026-12",UPDATES["2026-12"]|{14:("12-31",None,left)})
        (out/f"SIM73-{name}.xlsx").write_bytes(base64.b64decode(v["content"]))


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--port",type=int)
    args=parser.parse_args()
    Path("tmp").mkdir(exist_ok=True)
    with TemporaryDirectory(dir="tmp") as folder:
        db=Path(folder).resolve()/"sim.sqlite3"
        app=ScheduleService(SnapshotStore(db.parent,dict(projects=[]),db))
        seed(app,Path("outputs/SIM73"))
        if args.port:
            create_server(app,Path.cwd(),args.port).serve_forever()


if __name__=="__main__":
    main()
