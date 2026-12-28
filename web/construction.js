"use strict";
window.ConstructionReports=(()=>{
 const app=window.ScheduleApp,{state,content,esc,api,post,params}=app;
 const endpoint='/api/construction-reports';
 const inReport=()=>state.view==='time-path'&&state.section==='construction';
 function tabs(){
  return `<div class="construction-tabs" role="group" aria-label="時間路徑圖模式">
   <button type="button" class="btn" data-action="tp-network" aria-pressed="${!inReport()}">網圖檢視</button>
   <button type="button" class="btn" data-action="tp-report" aria-pressed="${inReport()}">施工報告</button>
  </div>`
 }
 function leave(){
  const frame=document.getElementById('construction-frame');
  return !frame||frame.contentWindow.canLeaveReport?.()!==false
 }
 function part(p,ref,missing){
  const lane=p.lane||'',name=lane&&!p.name.includes(lane)?lane+' · '+p.name:p.name;
  const [start,end]=p.current||['',''],[bs,be]=missing?['','']:p.baseline||['',''];
  const count=new Set(p.ids).size;
  return {name,start,end,bs,be,basis:missing?'核定修正網圖僅有里程碑':(bs||be?ref.baseline_file||'獨立基準':'無基準對應'),
   pct:p.pct==null?'':Number(p.pct.toFixed(1)),note:count>1?'帶入時彙整 '+count+' 筆網圖作業，已完成 '+p.done+' 筆。':''}
 }
 async function load(){
  const pid=state.project;
  const data=await api(endpoint+'?'+params({project_id:pid}));
  if(data.project!==pid)throw Error('報告工程不符');
  const options=state.context.months.slice().sort().reverse().map(month=>({month,label:month+' 有效版'}));
  if(state.version)options.unshift({month:state.month,version:state.version,label:state.month+' v'+state.version});
  const current=options.find(r=>r.month===state.month);
  if(current)options.splice(0,0,...options.splice(options.indexOf(current),1));
  const cache=new Map();
  async function source(i){
   if(cache.has(i))return cache.get(i);
   const {month,version}=options[i];
   const chart=await api('/api/time-path?'+params({project_id:pid,month,version}));
   const ref=chart.ref;
   if(ref.id!==pid||ref.month!==month||version&&String(ref.version)!==String(version))throw Error('網圖版次不符');
   const zones=chart.zones.map(z=>({name:z.name,groups:z.groups.map(g=>({name:g.name,
    items:g.parts.map(p=>part(p,ref,data.milestoneOnly))})).filter(g=>g.items.length)})).filter(z=>z.groups.length);
   if(!zones.length)throw Error('此圖面尚無施工作業。');
   const result={date:ref.data_date||ref.source_date||month+'-01',label:month+' v'+ref.version,zones};
   cache.set(i,result);return result
  }
  const editable=!!data.editable&&!window.OfflineSchedule;
  let example=null,message='';
  if(!data.reports.length&&options.length){
   try{example=await source(0)}catch(err){message=err.message}
  }
  function write(action,report){
   if(!editable||state.project!==pid||!inReport())throw Error('目前無法修改這份報告。');
   const {id,revision}=report;
   return post(endpoint,{project_id:pid,action,id,revision,report:action==='delete'?undefined:report})
  }
  return {pid,reports:data.reports,options,source,example,message,editable,write,offline:!!window.OfflineSchedule,
   basis:data.milestoneOnly?'核定修正網圖僅有里程碑，工序預定日期留白。':'預定日期取所選月版的獨立基準，無對應時留白。'}
 }
 function render(host){
  content.innerHTML=tabs()+'<iframe allowfullscreen id="construction-frame" title="施工進度報告"></iframe>';
  const frame=document.getElementById('construction-frame');
  frame.reportHost=host;
  const template=id=>document.getElementById(id).innerHTML;
  frame.srcdoc='<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><title>'+esc(host.pid)+' 施工進度報告</title>'+
   template('construction-style')+'</head><body>'+template('construction-body')+'<script>('+window.mountConstructionSheet.toString()+')(frameElement.reportHost,'+xlsx.toString()+')</script></body></html>'
 }
 function click(e,b,action){
  if(action==='tp-report'||action==='tp-network'){
   if((action==='tp-report')===inReport())return;
   app.navigate('time-path',state.project,undefined,action==='tp-report'?'construction':'')
  }
 }
 return {load,render,tabs,inReport,leave,click}
})();
