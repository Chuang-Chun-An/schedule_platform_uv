"use strict";
// Pure read model. No source DTO is changed or sent back to the service.
const ScheduleRisk = (() => {
 function settings(pid){
  if(typeof module!=='undefined'&&module.exports)return require('../config/presentation.json')[pid]||{};
  const projects=window.ScheduleApp?.state?.context?.projects||[];
  return projects.find(p=>p.id===pid)?.presentation||window.SchedulePresentation?.[pid]||{};
 }
 const index=m=>Number(m.slice(0,4))*12+Number(m.slice(5,7));
 const next=ms=>ms.filter(m=>m.available!==false&&m.status!=='Completed'&&m.display.current_date)
  .sort((a,b)=>a.display.current_date.localeCompare(b.display.current_date))[0];
 const delta=(a,b)=>a&&b&&Number.isFinite(Date.parse(a)-Date.parse(b))?(Date.parse(a)-Date.parse(b))/86400000:null;
 const catchUp={period:30,threshold:5};
 function risk(d,v,complete=false){
  const loss=Number.isFinite(v)?Math.max(0,-v):null;
  const speed=!complete&&d>0&&loss!=null?catchUp.period*loss/d:null;
  const level=complete?'已完成':d===0?'今日到期':d<0?'逾期':speed==null?'待確認':speed>catchUp.threshold?'明顯落後':speed>0?'落後':'正常';
  const order=['逾期','今日到期','明顯落後','落後','正常','待確認','已完成'].indexOf(level);
  return {d,loss,speed,level,order,attention:order<3,rankable:order<5,recent:!complete&&d!=null&&d>=0&&d<=365};
 }
 function compare(a,b){
  return a.order-b.order||(a.order===0?a.d-b.d||((b.loss??-1)-(a.loss??-1)):0)||
   b.speed-a.speed||(a.d??Infinity)-(b.d??Infinity)||a.pid.localeCompare(b.pid);
 }
 function point(row,m,h,mode,demo){
  const pid=row.project_id||row.id, month=h.month||row.selected_ref.month;
  const baseline=h.baseline_file||row.baseline_file, config=settings(pid).plan;
  const plan=demo&&config&&(config.dates?.[month]||h.pdf)?config:null;
  const source=h.eot||{}, a=h.display?.schedule_variance_days??null;
  const baselineId=h.baseline_id||null;
  const seeded=!!(plan&&(!baselineId||plan.baselineIds?.includes(baselineId))&&baseline===plan.baseline&&h.display?.reference_date&&
   Number.isFinite(plan.values[m.id])&&source.days==null&&source.net==null&&
   (!source.label||source.label==='未提供')&&!source.baseline&&!source.absorbed);
  const c=seeded?plan.values[m.id]:source.net!=null&&!source.absorbed?source.days:null;
  const b=c!=null&&a!=null?a+c:null;
  const date=h.data_date||(plan?plan.dates[month]:null);
  const value=mode==='net'?b:a;
  const done=h.status==='Completed';
  return {pid,id:m.id,month,version:h.pdf?null:h.source_ref?.version??row.selected_ref.version,source_ref:h.source_ref,pdf:h.pdf,raw:a,net:b,c,value,date,
    demoDate:!!date&&!h.data_date,plan:seeded?plan:null,baseline,baselineId,analysis:seeded?plan.file:source.label,
    source,status:h.status,display:h.display||{},sourceFile:h.source_file,done,
    ...risk(delta(h.display?.reference_date,date),value,done)};
 }
 // Report-only dates are chart observations. Never pass them to prior-month
 // comparisons, snapshot selection, or the work breakdown structure.
 function milestoneTrend(row,m,history,mode,demo){
  const pid=row.project_id||row.id;
  const reports=settings(pid).milestoneReports||[];
  const extra=[];
  for(const report of reports){
   const month=report.dataDate.slice(0,7),entry=report.activities[m.id];
   if(!entry||month>=row.selected_ref.month||history.some(p=>p.month===month))continue;
   const adjacent=[-1,1].map(n=>m.history.find(h=>index(h.month)===index(month)+n));
   const kind=entry.actualStart?'start':'finish',current=entry.actualStart||entry.earlyFinish;
   const baseline=adjacent[0]?.display?.reference_date;
   if(!baseline||!current||!adjacent.every(h=>h?.baseline_id===report.baselineId&&
    h.source_ref?.project_id===pid&&h.display?.comparison_endpoint===kind&&h.display.reference_date===baseline))continue;
   const display={comparison_endpoint:kind,current_date:current,reference_date:baseline,
    schedule_variance_days:delta(baseline,current),total_float:entry.totalFloat,monthly_change_days:null};
   const correction=report.correction?'（原印 '+report.printedDataDate+'，'+report.correction+'）':'';
   const label=report.file+' · 第 '+report.page+' 頁 · 資料日 '+report.dataDate+correction;
   const h={month,display,source_file:report.file,data_date:report.dataDate,baseline_file:adjacent[0].baseline_file,baseline_id:report.baselineId,
    pdf:{file:report.file,page:report.page,dataDate:report.dataDate,sha256:report.sha256,label}};
   extra.push(point(row,m,h,mode,demo))
  }
  return extra.length?[...history,...extra].sort((a,b)=>a.month.localeCompare(b.month)):history
 }
 function sameBaseline(a,b){
  return a.baselineId||b.baselineId?a.baselineId===b.baselineId:!!a.baseline&&a.baseline===b.baseline;
 }
 function project(row,m,mode,demo){
  m=m||{id:row.final_id,history:[],display:{}};
  const history=m.history.map(h=>point(row,m,{...h,status:h.month===row.previous_ref?.month?row.previousStatus:h.status},mode,demo));
  const now=point(row,m,{...m,month:row.selected_ref.month,baseline_file:row.baseline_file,baseline_id:row.baseline_id,data_date:row.data_date},mode,demo);
  const prev=history.find(p=>index(now.month)-index(p.month)===1);
  const change=prev&&sameBaseline(prev,now)?
   (mode==='raw'?m.display.monthly_change_days:now.net!=null&&prev.net!=null?now.net-prev.net:null):null;
  return {...now,history,trend:milestoneTrend(row,m,history,mode,demo),m,row,change};
 }
 function portfolio(rows,mode,demo,sort){
  const ranked=rows.map(r=>project(r,r.final_milestone,mode,demo)).sort(compare);
  ranked.forEach((p,i)=>p.rank=p.rankable?i+1:null);
  const attention=ranked.filter(p=>p.attention).length;
  const prior=ranked.map(p=>p.history.find(q=>index(p.month)-index(q.month)===1));
  const comparable=ranked.length&&ranked.every((p,i)=>p.month===ranked[0].month&&p.level!=='待確認'&&
   prior[i]&&prior[i].level!=='待確認'&&prior[i].id===p.id&&sameBaseline(prior[i],p)&&
   !!prior[i].plan===!!p.plan&&prior[i].status!=null);
  const sorted=ranked.slice();
  if(sort)sorted.sort((a,b)=>sort==='pid'?a.pid.localeCompare(b.pid):(a[sort]??Infinity)-(b[sort]??Infinity));
  return {sorted,attention,change:comparable?attention-prior.filter(p=>p.attention).length:null,
   top:ranked.filter(p=>p.order<4).slice(0,3),recent:ranked.filter(p=>p.recent).sort((a,b)=>a.d-b.d||a.pid.localeCompare(b.pid))};
 }
 function six(history,month){
  const slots=Array(6).fill(null);
  for(const p of history){
   const i=5-index(month)+index(p.month);
   if(i>=0&&i<6)slots[i]=p.display.schedule_variance_days;
  }
  return slots;
 }
 function events(data){
  const register=data.register||[],cuts=register.filter(r=>r.kind==='cut');
  const closed=new Set(cuts.filter(r=>r.action!=='續列').map(r=>r.event));
  const active=new Map(data.events.filter(e=>!closed.has(e.id)&&e.workflow!=='註銷').map(e=>[e.id,e]));
  const items=[...active.values()];
  const assessed=data.workspace?data.workspace.events.filter(e=>active.has(e.id)&&e.status===2).length:
   items.filter(e=>e.workflow!=='粗估'&&(e.workflow==='網圖已計算'||Object.keys(data.evidence?.[e.id]?.impacts||{}).length||register.some(r=>r.kind==='analysis'&&r.events?.includes(e.id))||e.evaluations?.some(x=>Number.isFinite(x.days)&&x.days>=0))).length;
  const submissions=[...register.filter(r=>r.kind==='submit').map(r=>r.events),
   ...(data.workspace?.cases||[]).flatMap(c=>c.history.map(v=>v.items.map(s=>s.id))),
   ...(data.submissions||[]).filter(s=>!['withdrawn','撤回'].includes(s.history?.at(-1)?.status)).map(s=>s.event_snapshots.map(e=>e.id))];
  const batches=submissions.filter(list=>list.some(id=>active.has(id)));
  const sent=new Set(batches.flat().filter(id=>active.has(id))).size;
  return {items,assessed,pending:items.length-assessed,sent,batches:batches.length,last:cuts.at(-1)?.date,
   analyses:register.filter(r=>r.kind==='analysis')};
 }
 return {index,next,delta,catchUp,risk,compare,project,portfolio,six,events,settings,sameBaseline};
})();
if(typeof module!=='undefined')module.exports=ScheduleRisk;
