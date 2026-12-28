"use strict";
(() => {
 const A=window.ScheduleApp,R=window.ScheduleReading;
 const {state,$,esc,fmt,num,month,amount,delta,badge,params,api,heading,options,table,openDrawer,closeDrawer,drawerTop,content}=A;
 const ui=state.ui.reading={axisMode:'query',filtersOpen:false};
 const entry=new URLSearchParams(location.search);
 let initialMode=entry.get('view')==='project'?entry.get('reading'):'';
 if(initialMode==='network')initialMode='critical';
 function legacyTarget(d,tag){
  const matches=targets(d).filter(m=>tag&&m.tag===tag);
  return matches.length===1?matches[0].key:'';
 }
 function url(){
  if(state.snapshot?.management_mode==='milestone')return {};
  const f=state.filters;
  if(initialMode)return {reading:initialMode,target:entry.get('target')||''};
  if(state.view!=='project'||state.data?.groups?.length>1)return {};
  return pathMode(f)?{reading:f.range,target:f.target?.split('/').at(-1)}:f.range==='three'?{reading:'three'}:{};
 }
 const mode=f=>f.range==='custom'?'three':f.range;
 const metadata=path=>(state.data.wbs_nodes||[]).find(n=>n.path===path);
 const label=path=>{const n=metadata(path);const text=n?.name||n?.scope_note;return text?`${text} (${path})`:path;};
 function loaded(d,previous){
  const shared=state.readingContext;
  ui.pending=null;
  if(!initialMode&&!state.taskIntent&&!state.wbsIntent&&!state.threeIntent&&!state.pathIntent&&!state.milestoneIntent&&shared?.project===d.id){
   const f=state.filters=window.ScheduleFacets.toQuery(shared,d);
   ui.pending=shared.selection;
   if(f.wbs&&!d.wbs_nodes?.some(n=>n.path===f.wbs)){
    A.notice('本版找不到 WBS '+f.wbs+'，已移除此條件。',true,6000);
    f.wbs='';
   }
   if(f.range==='critical'&&!d.milestones.some(m=>d.id+'/'+m.id===f.target))f.target='';
   if(f.crew&&!d.activities.some(a=>a.crew===f.crew)){
    A.notice('本版找不到工班 '+f.crew+'，已移除此條件。',true,6000);
    f.crew='';
   }
   ui.axisMode=R.usesWindow(f)?'query':'comparison';
   return;
  }
  const f=state.filters;
  if(previous&&(previous.id!==d.id||previous.groups?.length>1)){
   Object.assign(f,{search:'',wbs:'',crew:'',status:'',risk:'',range:'all'});
   delete f.target;
   window.CompactPlan.clearFacets();
  }
  if(!previous||previous.id!==d.id||previous.month!==d.month){
   f.start=d.window.start;f.end=d.window.end;f.wbs='';f.range=state.threeIntent?'three':'all';delete f.target;
   if(previous?.id!==d.id)f.crew='';
   ui.axisMode='query';state.zoom='month';
  }
  if(initialMode){
   if(['three','critical'].includes(initialMode)){
    f.range=initialMode;
    if(pathMode(f)&&entry.get('target'))f.target=d.id+'/'+entry.get('target');
   }
   initialMode='';
  }
  if(state.taskIntent||state.wbsIntent||state.threeIntent||state.pathIntent||state.milestoneIntent)window.CompactPlan.clearFacets();
  if(state.taskIntent){Object.assign(f,{range:'all',search:state.taskIntent,wbs:'',status:'',risk:'',crew:''});state.taskIntent='';}
  if(state.threeIntent){f.range='three';state.threeIntent=false}
  if(f.wbs&&!(d.wbs_nodes||[]).some(n=>n.path===f.wbs))f.wbs='';
  if(state.wbsIntent){
   Object.assign(f,{range:'all',search:'',status:'',crew:'',risk:'',wbs:state.wbsIntent});
   state.wbsIntent='';ui.axisMode='comparison';state.zoom='quarter';
  }
  if(state.pathIntent||state.milestoneIntent){
   const target=state.pathIntent?d.id+'/'+state.pathIntent:legacyTarget(d,state.milestoneIntent);
   Object.assign(f,{search:'',status:'',crew:'',risk:'',wbs:'',range:'critical',target});
   state.pathIntent='';
   if(target)state.milestoneIntent='';
   A.syncURL();
   ui.axisMode='comparison';
  }
 }
 function selectedSummary(){
  const f=state.filters,parts=[];
  if(f.wbs)parts.push('WBS '+label(f.wbs));if(f.status)parts.push(A.status(f.status));
  if(f.crew)parts.push('工班 '+f.crew);
  if(f.risk)parts.push(f.risk==='negative'?'負浮時':'浮時 0～30天');if(f.search)parts.push('搜尋「'+f.search+'」');
  return parts.length?parts.join(' · '):'尚無進階條件';
 }
 const pathMode=f=>f.range==='critical';
 const readings=[['all','全部工程'],['three','三個月進度表'],['critical','要徑']];
 function targets(d){
  const sources=d.groups?.length>1?Object.values(d.focusSources):[d];
  return sources.flatMap(p=>p.milestones.map(m=>({
   ...m,key:p.id+'/'+m.id,project:sources.length>1?p.id:null,
   caption:(sources.length>1?p.id+'　':'')+m.id+' '+m.label
  })));
 }
 function header(f,d){
  const choices=readings.map(([id,label])=>`<button type="button" data-action="reading-range" data-mode="${id}" aria-pressed="${mode(f)===id}">${label}</button>`).join('');
  const tools=`<div class="mode-buttons" role="group" aria-label="時程檢視">${choices}</div>
   <div class="a5-actions">${d.groups?.length>1?`<span>${d.groups.length} 工程</span>`:''}
   <button class="btn" data-action="saved-views">我的版面</button>
   <button class="btn" id="matches" data-action="matches">匯出</button>
   ${d.groups?.length>1?'':`<template id="plan-csv"><a href="/api/export?${params({project_id:d.id,month:d.month,version:d.version,contract:'v2'})}">下載此版本全部工項 CSV</a></template>`}
   <button class="btn" data-action="schedule-source">資料依據</button>
   </div>`;
  return heading('A5','工程時程查詢',month(d.month)+' · '+(d.is_effective?'正式':'歷史')+' v'+d.version,tools);
 }
 function toolbar(f){
  const dates=R.usesWindow(f)?`<label>起 <input type="date" id="start" data-reading="start" value="${esc(f.start)}"></label><label>迄 <input type="date" id="end" data-reading="end" value="${esc(f.end)}"></label>${f.range==='custom'?'<button class="text-btn" data-action="reading-range" data-mode="three">重設三個月</button>':''}`:'';
  const target=pathMode(f)?`<label class="path-choice"><span>要徑終點</span><select id="path-target" data-reading="target">${(!f.target?'<option value="">請選擇終點</option>':'')+options(ui.targets.map(m=>({id:m.key,label:m.caption})),f.target,x=>x.label)}</select></label><div id="path-summary" aria-live="polite"></div>`:'';
  return target||dates?`<section class="path-toolbar">${target}${dates}</section>`:'';
 }
 const {pathSummary,pathInfo,trace}=window.SchedulePathPanel(A,ui);
 function inheritedFilters(f){
  const items=[['search',f.search&&'搜尋 '+f.search],['wbs',f.wbs&&'WBS '+label(f.wbs)],['status',f.status&&A.status(f.status)],['crew',f.crew],['risk',f.risk==='negative'?'負浮時':f.risk?'浮時 0～30 天':''],];
  const chips=items.filter(([,v])=>v).map(([key,v])=>`<button type="button" data-action="remove-inherited" data-key="${key}" aria-label="移除${esc(v)}">${esc(v)} ×</button>`);
  return chips.length?'<div class="inherited-filters">帶入條件'+chips.join('')+'</div>':'';
 }
 function render(d=state.data,layout){
  if(d?.milestoneOnly)return A.renderMilestoneEmpty('工程時程查詢',d.ref);
  const f=state.filters;
  ui.targets=targets(d);
  if(ui.pending)A.syncURL();
  if(pathMode(f)&&f.target===undefined){
   f.target=(ui.targets.find(m=>m.id===d.registry?.final)||ui.targets[0])?.key||'';
  }
  if(pathMode(f)&&!ui.targets.some(m=>m.key===f.target))f.target='';

  content.innerHTML='<div class="a5-reader compact p6-view">'+header(f,d)+
   (state.returnTo==='project-overview'?'<button class="btn" data-action="return-a2">← 返回 A2 單案概覽</button>':'')+
   (d.missing?`<div class="reading-note">${esc(d.missing)}</div>`:'')+toolbar(f)+
   inheritedFilters(f)+'<div id="gantt"></div><section id="activity-details" aria-label="作業明細" hidden></section>'+R.dateNotes(d.activities,esc)+'<div id="schedule-footer" class="a5-footer"></div></div>';
  renderChart(layout);
 }
 function renderChart(layout){
  const f=state.filters,d=state.data,target=$('#gantt');if(!target||!d)return;
  $('#schedule-footer').innerHTML='';
  let selected;
  try{
   selected=R.select(d.activities,f,ui.targets);
   if(selected.prompt)throw Error(!f.target?'無法對應唯一的要徑終點，請重新選擇。':selected.prompt);
  }catch(error){
   ui.network=null;
   if($('#path-summary'))$('#path-summary').textContent='';
   if($('#matches'))$('#matches').disabled=true;
   state.filtered=[];
   target.innerHTML=`<div class="error" role="alert">${esc(error.message)}</div>`;
   return;
  }
  ui.network=selected.network;
  pathSummary(ui.network);
  const filtered=selected.items;state.filtered=filtered;
  state.readingAxis=R.axis(filtered,f,ui.axisMode);
  if($('#filter-summary'))$('#filter-summary').textContent=selectedSummary();
  window.CompactPlan.mount(d,filtered,ui.network,layout?.plan,ui.pending);
  ui.pending=null;
  window.ActivityDetails?.sync(layout?.details);
 }
 function reset(){window.CompactPlan.clearFacets();state.definition='';state.milestoneIntent='';state.filters={search:'',status:'',crew:'',risk:'',wbs:'',range:'three',start:state.data.window.start,end:state.data.window.end};A.syncURL();state.page=0;state.zoom='month';state.collapsed.clear();ui.axisMode='query';render();}
 function changed(el){
  const key=el.dataset.reading,f=state.filters;
  if(!key||['milestone','limitWindow'].includes(key))return;
  if(key==='range'){
   if(!readings.some(([id])=>id===el.value))return;
   if(el.value==='three'){f.start=state.data.window.start;f.end=state.data.window.end;}
   if(!f.target)delete f.target;
  }
  if(key==='range'||key==='target')state.milestoneIntent='';
  f[key]=el.value;
  state.page=0;ui.axisMode='query';
  if((key==='start'||key==='end')&&mode(f)==='three')f.range='custom';
  if(key==='range'){
   ui.axisMode=R.usesWindow(f)?'query':'comparison';state.zoom=R.usesWindow(f)?'month':'quarter';state.collapsed.clear();
  }
  render();
  if(['range','target','start','end'].includes(key))A.syncURL();
 }
 function saveView(){
  const f=state.filters;
  if(pathMode(f)&&!ui.network)throw Error('請先選擇有效的要徑終點。');
  if(R.usesWindow(f)&&(R.time(f.start)===null||R.time(f.end)===null||f.start>f.end))throw Error('請先設定有效的起訖日期。');
  const plan=$('#searchTask')?window.CompactPlan.saveView():null;
  const {axisMode,filtersOpen,optionsOpen}=ui;
  const dates=f.range==='three'?'三個月':R.usesWindow(f)?f.start+' 至 '+f.end:
   pathMode(f)?'要徑 '+f.target:'全部工程';
  const summary=[dates,f.wbs,plan?.scope,f.search,plan?.needle,plan?.focusSummary,f.crew,
   f.status&&A.status(f.status),plan&&plan.tab!=='all'&&(plan.tab==='ms'?'重要里程碑':A.status(plan.tab))].filter(Boolean).join(' · ');
  return {summary,settings:{filters:{...f},plan,details:window.ActivityDetails?.capture(),axisMode,filtersOpen,optionsOpen}};
 }
 function restoreView(v){
  const d=state.data,f={...v.filters};
  if(f.range==='milestone'){
   f.target=legacyTarget(d,f.milestone);
   if(!f.target)throw Error('舊版面無法對應唯一的要徑終點，請重新選擇。');
   f.range='critical';
  }
  delete f.note;
  delete f.milestone;
  delete f.limitWindow;
  if(f.range==='network')f.range='critical';
  if(!['three','custom','critical','all'].includes(f.range))throw Error('無法還原此版面。');
  if(f.range==='three')Object.assign(f,{start:d.window.start,end:d.window.end});
  if(v.plan)window.CompactPlan.validateView(v.plan);
  if(f.wbs&&!d.wbs_nodes.some(w=>w.path===f.wbs))throw Error('本月找不到 WBS '+f.wbs);
  if(f.crew&&!d.activities.some(a=>a.crew===f.crew))throw Error('本月沒有已存的工班。');
  const selected=R.select(d.activities,f,targets(d));
  if(selected.prompt)throw Error(selected.prompt);
  const scope=v.plan?.scope;
  if(scope&&!selected.items.some(a=>a.wbs===scope||a.wbs?.startsWith(scope+'.')))
   throw Error('目前條件下沒有 WBS '+scope+' 的工項。');
  state.milestoneIntent='';state.filters=f;state.page=0;
  for(const k of ['axisMode','filtersOpen','optionsOpen'])ui[k]=v[k];
  render(d,v);A.syncURL();
 }
 function click(e,b,action){
  if(action==='saved-views'){
   const d=state.data;
   return window.ScheduleLayouts().open({page:'query',projects:d.groups?.map(g=>g.project_id)||[d.id],
    capture:saveView,apply:restoreView});
  }
  if(action==='schedule-source'){
   const data=state.data;
   const origins=data.groups?.length>1?data.groups.map(ref=>{
    const row=data.focusSources[ref.project_id];
    return `<p><b>${esc(ref.project_id)}　${esc(ref.month)} v${ref.version}</b><br>來源　${esc(row.source_file)}<br>獨立基準　${esc(row.baseline_file)}<br>Data Date　${fmt(row.data_date)}　來源檔日期　${fmt(row.source_date)}</p>`;
   }).join(''):A.snapshotInfo();
   const sources=data.groups?.length>1?Object.values(data.focusSources):[data];
   const notices=sources.filter(p=>p.wbs_metadata_notice)
    .map(p=>`<p>${esc(p.id)}　${esc(p.wbs_metadata_notice)}，以 WBS 代碼顯示。</p>`).join('');
   openDrawer(drawerTop('資料依據')+'<h2 id="drawer-title">工程時程查詢</h2>'+origins+notices+
    '<p>開始與完成採用本版日期。超前／落後以各案獨立基準比較，正數表示超前，負數表示落後。浮時採來源資料。單端里程碑僅列適用日期。</p>');
   return;
  }
  if(action==='remove-inherited'&&['search','wbs','status'].includes(b.dataset.key)){
   state.filters[b.dataset.key]='';state.page=0;state.collapsed.clear();ui.axisMode='query';render();return;
  }
  if(action==='path-info')return pathInfo();
  if(action==='reading-range'){
   ui.optionsOpen=false;
   return changed({dataset:{reading:'range'},value:b.dataset.mode});
  }
  if(action==='trace')return trace(b.dataset.id);
  if(action==='return-a2'){A.navigate('project-overview',state.project,String(state.data.version));return;}
  if(action==='detail'){detail(b.dataset.id,b.dataset.project);return;}
  if(action==='matches')return window.IntegratedSchedule.click(action,b);
  if(action==='compare-axis'||action==='compare-from-detail'){ui.axisMode='comparison';state.zoom='quarter';if(action==='compare-from-detail')closeDrawer();renderChart();return;}
  if(action==='query-axis'){ui.axisMode='query';state.zoom='month';renderChart();return;}
  if(action==='reset')reset();
 }
 function detail(id,pid){
  if(pid&&pid!==state.data.id)return;
  if(!$('#backdrop').hidden)closeDrawer();
  return window.ActivityDetails.open(id)
 }
 let searchTimer;
 content.addEventListener('toggle',e=>{if(e.target.id==='schedule-filters')ui.filtersOpen=e.target.open;},true);
 async function loadQuery(){
  const ref=state.snapshot.selected_ref;
  if(state.snapshot.management_mode==='milestone'){
   clearTimeout(searchTimer);initialMode='';ui.pending=null;ui.targets=[];
   Object.assign(state,{data:null,readingContext:null,taskIntent:'',wbsIntent:'',pathIntent:'',
    milestoneIntent:'',threeIntent:false,returnTo:'',page:0});
   Object.assign(state.filters,{search:'',wbs:'',status:'',risk:'',crew:'',range:'all',start:'',end:''});
   delete state.filters.target;
   state.collapsed.clear();
   window.CompactPlan.clearFacets();
   return {milestoneOnly:true,ref};
  }
  const [d,chart]=await Promise.all([A.loadProject(),window.ScheduleFacets.fetchChart(ref)]);
  if(d.groups)window.ScheduleFacets.attach(d,[chart]);
  return d;
 }
 function onlySearch(){
  Object.assign(state.filters,{range:'all',wbs:'',search:'',status:'',risk:'',crew:''});
  state.milestoneIntent='';ui.axisMode='comparison';
  render();A.syncURL();
 }
 function captureReading(){
  const d=state.data,f=state.filters;
  if(!d||d.groups?.length>1||d.id!==state.project)return null;
  if(R.usesWindow(f)&&(R.time(f.start)===null||R.time(f.end)===null||f.start>f.end))return null;
  return window.ScheduleFacets.captureReading(d.id,f,ui.pending||window.CompactPlan.captureSelection());
 }
 A.register('project',{url,load:loadQuery,render,captureReading,change:e=>changed(e.target),input:e=>{if(e.target.dataset.reading==='search'){state.filters.search=e.target.value;state.page=0;ui.axisMode='query';clearTimeout(searchTimer);renderChart();}},click});
 window.ScheduleView={loaded,render,renderChart,detail,change:changed,click,reset,onlySearch};
})();
