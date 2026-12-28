/* Pure schedule reading calculations shared by the A5 renderer and unit tests. */
(function createScheduleReading(root){
 'use strict';
 const DAY=86400000;
 function time(value){if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return null;const t=Date.parse(value+'T00:00:00Z');return Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===value?t:null;}
 const iso=t=>new Date(t).toISOString().slice(0,10);
 function interval(start,finish){const l=start||finish,r=finish||start;if(time(l)===null||time(r)===null||l>r)return null;return {start:l,end:r,point:l===r};}
 const current=a=>interval(a.start,a.finish);
 const baseline=a=>a.has_baseline?interval(a.baseline_start,a.baseline_finish):null;
 const overlap=(range,window)=>Boolean(range&&range.start<=window.end&&range.end>=window.start);
 const usesWindow=f=>!['network','critical'].includes(f.range)&&f.range!=='all'&&(f.range!=='milestone'||Boolean(f.limitWindow));
 // Dates are inclusive calendar days. A finish boundary is the end of its day.
 function boundary(a,end){
  const start=a.actual_start||a.start,finish=a.actual_finish||a.finish;
  const point=(a.is_milestone||a.original_duration===0||/^(TT_Mile|TT_FinMile|Start Milestone|Finish Milestone)$/i.test(a.task_type))&&!!start!==!!finish;
  const atFinish=point?!!finish:end==='F';
  const date=atFinish?finish:start,t=time(date);
  return t===null?null:{date,side:atFinish?'完成':'開始',day:t/DAY+Number(atFinish)};
 }
 function linkGap(before,after,type,lag){
  const from=boundary(before,type[0]),to=boundary(after,type[1]);
  return {from,to,gap:from&&to&&Number.isInteger(lag)?to.day-from.day-lag:null};
 }
 // Union the two directions in a single project snapshot. Truncated text may omit links.
 function relations(rows,ids=new Map(rows.map(a=>[a.id,a]))){
  const parents=new Map(),damaged=new Set(),links=new Set();
  for(const row of rows){
   for(const key of ['predecessors','successors']){
    const raw=row[key]||'';
    if(raw.length>=255&&row.relationship_source!=='TASKPRED')damaged.add(row);
    for(const part of raw.split(/[,，;；\n]/)){
     if(!part.trim())continue;
     const m=/^(.+?):\s*(FS|FF|SS|SF)(?:\s*([+-]?\d+(?:\.\d+)?))?$/i.exec(part.trim());
     const other=m&&ids.get(m[1].trim());
     if(!other){damaged.add(row);continue;}
     const [before,after]=key==='predecessors'?[other,row]:[row,other];
     const type=m[2].toUpperCase(),lag=Number(m[3]||0);
     const id=JSON.stringify([before.id,after.id,type,lag]);
     if(links.has(id))continue;
     links.add(id);
     if(!parents.has(after))parents.set(after,[]);
     parents.get(after).push({before,after,type,lag,...linkGap(before,after,type,lag)});
    }
   }
  }
  return {parents,damaged}
 }
 function upstream(activities,target){
  const rows=activities.filter(a=>!target.project||a.ref?.project_id===target.project);
  const ids=new Map(rows.map(a=>[a.id,a])),endpoint=ids.get(target.id);
  if(!endpoint)return {members:new Set(),missing:true};
  const {parents,damaged}=relations(rows,ids);
  // Keep all ties. Missing or contradictory dates must not bridge a break.
  const members=new Set([endpoint]),distance=new Map([[endpoint,0]]),via=new Map();
  for(const row of members)for(const edge of parents.get(row)||[])members.add(edge.before);
  const pending=new Set([endpoint]);
  for(const row of pending){
   pending.delete(row);
   for(const edge of parents.get(row)||[]){
    if(edge.gap===null||edge.gap<0)continue;
    const next=distance.get(row)+edge.gap;
    if(next>=(distance.get(edge.before)??Infinity))continue;
    distance.set(edge.before,next);
    via.set(edge.before,edge);
    pending.add(edge.before);
   }
  }
  const main=new Set([...members].filter(a=>distance.get(a)===0));
  for(const list of parents.values())list.sort((a,b)=>{
   const priority=e=>e.gap===null||e.gap<0?Infinity:e.gap;
   return priority(a)-priority(b)||a.before.id.localeCompare(b.before.id);
  });
  const minGap=[...distance.values()].reduce((min,g)=>g>0&&g<min?g:min,Infinity);
  const nearest=new Set([...members].filter(a=>distance.get(a)===minGap));
  const stops=[...main].filter(a=>!parents.get(a)?.some(e=>e.gap===0));
  return {members,endpoint,parents,main,distance,via,stops,minGap,nearest,damaged:damaged.size};
 }
 function select(activities,f,targets=[]){
  if(!['three','custom','all','milestone','network','critical'].includes(f.range))throw Error('未知閱讀模式');
  const window={start:f.start,end:f.end};
  if(usesWindow(f)&&(time(f.start)===null||time(f.end)===null||f.start>f.end))throw Error('請選擇有效日期範圍：結束日期須晚於或等於開始日期');
  if(f.range==='milestone'&&!f.milestone)return {items:[],prompt:'請選擇里程碑要徑標籤（來源UDF，非P6 Critical）'};
  let network;
  if(['network','critical'].includes(f.range)){
   const target=targets.find(m=>m.key===f.target);
   if(!target)return {items:[],prompt:'請選擇要追溯的工程與里程碑'};
   network=upstream(activities,target);
   if(network.missing)return {items:[],prompt:'本版沒有對應的里程碑作業，無法追溯'};
   network.tag=target.tag;
   network.tagged=new Set([...network.members].filter(a=>target.tag&&a.milestone_tags?.includes(target.tag)));
  }
  const search=(f.search||'').trim().toLowerCase();
  const items=activities.filter(a=>(!search||`${a.id} ${a.name}`.toLowerCase().includes(search))&&
   (!f.status||a.status===f.status)&&(network?network.members.has(a)&&
     (f.range==='critical'?network.main.has(a):f.branch==='waiting'?!network.distance.has(a):
      f.branch==='nearest'?network.nearest.has(a):f.branch==='secondary'?network.distance.get(a)>0:f.branch==='tagged'?network.tagged.has(a):f.branch==='other'?!network.tagged.has(a):
      f.branch?.startsWith('gap:')?network.distance.get(a)===Number(f.branch.slice(4)):true)
     :!f.milestone||(a.milestone_tags||[]).includes(f.milestone))&&
   (!f.wbs||a.wbs===f.wbs||String(a.wbs).startsWith(f.wbs+'.'))&&(!f.crew||a.crew===f.crew)&&
   (!f.risk||(Number.isFinite(a.total_float)&&(f.risk==='negative'?a.total_float<0:a.total_float>=0&&a.total_float<=30)))&&
   (!usesWindow(f)||overlap(current(a),window)));
  return network?{items,prompt:null,network}:{items,prompt:null};
 }
 function comparison(a){
  if(a.display?.contract_id==='v2-negative-delay')return {days:a.display.schedule_variance_days,kind:a.display.comparison_endpoint,current:a.display.current_date,baseline:a.display.reference_date,contract:'v2'};
  if(!a.has_baseline)return {days:null,kind:'none',current:null,baseline:null};
  // Compare like endpoints; a start-only milestone is not a completion forecast.
  const kind=a.finish?'finish':'start',c=kind==='finish'?a.finish:a.start,b=kind==='finish'?a.baseline_finish:a.baseline_start;
  return {days:time(c)===null||time(b)===null?null:(time(c)-time(b))/DAY,kind,current:c||null,baseline:b||null};
 }
 function geometry(range,axis){
  if(!range)return {kind:'unknown'};
  if(range.end<axis.start)return {kind:'before',range};
  if(range.start>axis.end)return {kind:'after',range};
  const span=(time(axis.end)-time(axis.start))/DAY+1;
  return {kind:'visible',range,left:Math.max(0,(time(range.start)-time(axis.start))/DAY)/span,
   width:((time(range.end)>time(axis.end)?time(axis.end):time(range.end))-(time(range.start)<time(axis.start)?time(axis.start):time(range.start))+DAY)/(DAY*span),
   clipLeft:range.start<axis.start,clipRight:range.end>axis.end};
 }
 function actual(a){
  if(a.actual_start&&a.actual_finish)return interval(a.actual_start,a.actual_finish);
  if(a.actual_start)return interval(a.actual_start,a.actual_start);
  if(a.actual_finish)return interval(a.actual_finish,a.actual_finish);
  return null;
 }
 function remaining(a,dataDate){return time(dataDate)!==null&&a.remaining_start&&a.remaining_finish&&
   typeof a.remaining_source==='string'&&a.remaining_source.trim()?interval(a.remaining_start,a.remaining_finish):null;}
 function axis(items,f,axisMode){
  if(usesWindow(f)&&axisMode!=='comparison')return {start:f.start,end:f.end,mode:'query'};
  const dates=items.flatMap(a=>[current(a),baseline(a),actual(a)]).filter(Boolean).flatMap(r=>[time(r.start),time(r.end)]);
  if(!dates.length)return {start:f.start,end:f.end,mode:'comparison',notice:'沒有可用日期，暫以查詢窗顯示'};
  return {start:iso(Math.min(...dates)-7*DAY),end:iso(Math.max(...dates)+7*DAY),mode:'comparison'};
 }
 function summarize(items,window){
  const result={total:items.length,later:0,earlier:0,same:0,unknown:0,noBaseline:0,baselineOutside:0},groups=new Map();
  const validWindow=time(window.start)!==null&&time(window.end)!==null&&window.start<=window.end;
  for(const a of items){
   const c=comparison(a),diff=c.days,base=baseline(a),later=diff!==null&&(c.contract==='v2'?diff<0:diff>0),earlier=diff!==null&&(c.contract==='v2'?diff>0:diff<0);
   if(!a.has_baseline)result.noBaseline++;
   if(diff===null)result.unknown++;else if(later)result.later++;else if(earlier)result.earlier++;else result.same++;
   if(validWindow&&base&&!overlap(base,window))result.baselineOutside++;
   const parts=String(a.wbs||'未分類').split('.');
   for(let i=1;i<=parts.length;i++){const path=parts.slice(0,i).join('.');if(!groups.has(path))groups.set(path,{path,count:0,later:0,maxDays:null});const group=groups.get(path);group.count++;if(later){group.later++;group.maxDays=Math.max(group.maxDays??Math.abs(diff),Math.abs(diff));}}
  }
  result.groups=groups;
  const leaves=new Set(items.map(a=>a.wbs||'未分類'));
  result.problems=[...groups.values()].filter(g=>leaves.has(g.path)&&g.later>0).sort((a,b)=>b.later-a.later||b.maxDays-a.maxDays||a.path.localeCompare(b.path)).slice(0,5);
  return result;
 }
 // One activity model feeds all three regions; numeric differences come from V2.
 function rowModel(a,dataDate){return {activity:a,current:current(a),baseline:baseline(a),actual:actual(a),remaining:remaining(a,dataDate),comparison:comparison(a)};}
 function dateMarkers(snapshot,axis){
  const span=time(axis.end)-time(axis.start)+DAY;
  return [['data-date',snapshot.data_date,'Data Date'],['source',snapshot.source_date,'來源檔日期']]
   .filter(([,date])=>time(date)!==null&&date>=axis.start&&date<=axis.end)
   .map(([kind,date,label])=>({kind,date,label,left:(time(date)-time(axis.start))/span}));
 }
 // Same saved-project policy as analytics.next_milestone, independent of filters.
 function nextMilestone(snapshot){
  if(time(snapshot.source_date)===null)return null;
  const lookup=new Map(snapshot.activities.map(a=>[a.id,a]));
  return (snapshot.milestones||[]).map(m=>({activity:lookup.get(m.id),label:m.label}))
   .filter(m=>m.activity&&m.activity.status!=='Completed')
   .map(m=>({...m,date:m.activity.actual_finish||m.activity.finish||m.activity.start}))
   .filter(m=>time(m.date)!==null&&m.date>=snapshot.source_date)
   .sort((a,b)=>a.date.localeCompare(b.date)||a.activity.id.localeCompare(b.activity.id))[0]||null;
 }
 function dateNotes(activities,esc){
  const rows=(activities||[]).filter(a=>a.source_actual_start);
  if(!rows.length)return '';
  return '<details class="schedule-date-notes" style="font-size:12px;color:#536d7c;margin:6px 12px">'+
   '<summary style="cursor:pointer">排程日期說明</summary>'+
   '<p>下列作業的原始開工日晚於剩餘完工日，當期圖表只顯示月報的剩餘排程。施工狀態與百分比沿用原報表。</p>'+
   rows.map(a=>'<div>'+esc([a.ref?.project_id,a.id,a.name].filter(Boolean).join('　'))+
    '<br>原始實際開工 '+esc(a.source_actual_start)+'　剩餘排程 '+esc(a.remaining_start)+' ～ '+esc(a.remaining_finish)+'</div>').join('')+
   '</details>'
 }
 const api={createScheduleReading,dateNotes,DAY,time,iso,interval,current,baseline,overlap,usesWindow,linkGap,relations,upstream,select,comparison,geometry,actual,remaining,axis,summarize,rowModel,dateMarkers,nextMilestone};
 if(typeof module==='object'&&module.exports)module.exports=api;
 root.ScheduleReading=api;
})(typeof window==='object'?window:globalThis);
