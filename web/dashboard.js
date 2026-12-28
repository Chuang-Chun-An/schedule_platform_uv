"use strict";
window.Dashboard=(()=>{
 const A=window.ScheduleApp,{esc,table,state}=A,R=ScheduleRisk,B=Board;
 const {settings,signed,link,select,box}=B;
 const T=window.TrendRange;
 const ui={department:'',sort:'',selection:[]};
 const icon=path=>`<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`;
 function toolbar(depts,months){
  const period=state.explicitMonth?state.month:months.size===1?[...months][0]:'各案最新';
  const latest=state.explicitMonth?'<button class="text-btn" data-action="dash-latest">回到最新</button>':'';
  const department=depts.length?select('dash-dept','工程處',[['','全部工程處'],...depts.map(id=>[id,id])],ui.department):'';
  const modes=[['net','淨工期'],['raw','原始工期']].map(([value,label])=>
   `<label><input type="radio" name="a1-mode" value="${value}" ${settings.mode===value?'checked':''}><span>${label}</span></label>`).join('');
  return `<div class="heading">
   <div><h1>工程總覽</h1><span class="a1-period">${esc(period)}</span>${latest}</div>
   <div class="a1-actions">${department}<div role="group" aria-label="工期分析" class="a1-modes">${modes}</div>
    <button class="btn" data-action="risk-source">${icon('M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M12 11v5M12 7.5v.2')}資料依據</button>
    ${window.ManagementPrint?`<button class="btn" title="匯出工程總覽及標準報表" data-management-pdf>${icon('M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5')}匯出</button>`:''}
   </div></div>`;
 }
 function summary({sorted,attention,top,change,recent}){
  const count=label=>sorted.filter(p=>p.level===label).length;
  const ranks=top.map(p=>`<div class="ranked"><b><span class="a1-rank">${p.rank}</span> ${link(p.pid)}</b>
   <b>${p.speed==null?'—':B.rate(p)+' <em>天／月</em>'}</b>${B.badge(p)}</div>`).join('');
  const next=recent.slice(0,3).map(p=>`<div class="ranked">${link(p.pid)}<b>${p.d} 天</b><span>${B.mode()} ${signed(p.value)}</span></div>`).join('');
  return `<section class="band a1-band" aria-label="工程管理摘要">
   ${B.metric('需關注工程',attention+' <em>／ '+sorted.length+' 案</em>',(change==null?'前月不可比':'較上月 '+signed(change)+' 案')+'　待確認 '+count('待確認')+' 案',attention?'urgent':'')}
   <div><label>工期風險 Top 3</label>${ranks||'<b>目前無風險工程入榜</b>'}</div>
   <div><label>一年內到期目標${recent.length?' · '+recent.length+' 案':''}
     ${recent.length>3?'<button class="text-btn" data-action="all-recent">查看全部</button>':''}</label>
     ${next||`<strong>0 <em>案</em></strong><small>逾期 ${count('逾期')}　已完成 ${count('已完成')}　日期未知 ${sorted.filter(p=>!p.done&&p.d==null).length}</small>`}</div>
  </section>`;
 }
 function updateReadout(matrix,marks,pid){
  const out=matrix.querySelector('.matrix-readout');
  if(!out)return;
  const selected=pid&&Array.from(marks).find(g=>g.dataset.project===pid);
  if(!selected){
   const late=Array.from(marks).filter(g=>Number(g.dataset.days)<0).length;
   out.textContent='可見 '+marks.length+' 標　｜　逾期未完成 '+late+' 標';
   return;
  }
  const p=ui.model.sorted.find(row=>row.pid===pid);
  const days=Number(selected.dataset.days),finish=Number(selected.dataset.finish);
  const target=days<0?'原目標已過 '+(-days)+' 天':days===0?'今日到期':'距原目標 '+days+' 天';
  const forecast=finish<0?'預測完成日已過 '+(-finish)+' 天':'距預測完成 '+finish+' 天';
  const variance=B.mode()+' '+signed(p.value)+(p.value==null?'':' 天');
  out.textContent=[pid,target,forecast,variance].join('　｜　');
  if(out.getComputedTextLength()>out.ownerSVGElement.viewBox.baseVal.width-154)
   out.textContent=[pid,target,variance].join('　｜　');
 }
 function showFocus(pid=ui.model.pinned){
  const matrix=A.content.querySelector('.matrix-panel');
  const trend=A.content.querySelector('.trend-panel');
  if(!matrix||!trend)return;
  const marks=matrix.querySelectorAll('.risk-marker[data-project]');
  updateReadout(matrix,marks,pid);
  const groups=trend.querySelectorAll('[data-series]');
  const inMatrix=pid&&Array.from(marks).some(g=>g.dataset.project===pid);
  const inTrend=pid&&Array.from(groups).some(g=>g.dataset.series===pid&&!g.classList.contains('focus-numbers'));
  if(inMatrix)matrix.dataset.focus=pid;
  else delete matrix.dataset.focus;
  for(const g of marks){
   g.classList.toggle('emphasis',g.dataset.project===pid);
   g.setAttribute('aria-pressed',String(g.dataset.project===ui.model.pinned));
  }
  for(const g of matrix.querySelectorAll('.risk-guide'))g.classList.toggle('emphasis',g.dataset.guide===pid);
  if(inTrend)trend.dataset.focus=pid;
  else delete trend.dataset.focus;
  for(const g of groups)g.classList.toggle('emphasis',g.dataset.series===pid);
  if(inMatrix&&!inTrend){
   trend.dataset.missing=pid+(ui.model.series.some(p=>p.pid===pid)?' 在此範圍無趨勢資料':' 未列入目前選標');
  }else delete trend.dataset.missing;
 }
 function toggleFocus(pid){
  ui.model.pinned=pid&&ui.model.pinned!==pid?pid:null;
  showFocus();
 }
 let frameObserver;
 function enableZoom(svg){
  const panel=svg.closest('.board-box'),heading=panel.querySelector('header');
  const isMatrix=svg.getAttribute('aria-label')==='工期風險矩陣';
  const {left,top,width:baseWidth,height}=B.areas[isMatrix?'matrix':'trend'];
  let width=baseWidth;
  const original=svg.innerHTML;
  const draw=view=>isMatrix?B.matrix(ui.model.sorted,view,width):B.plot(ui.model.series,false,view,ui.model.range);
  let x=0,y=0,scale=1,drag=null,skipClick=false;
  const clamp=(n,min,max)=>Math.max(min,Math.min(n,max));
  const tools=document.createElement('div');
  tools.className='chart-zoom';
  tools.setAttribute('role','group');
  tools.setAttribute('aria-label',heading.querySelector('h2').textContent+'縮放');
  tools.innerHTML='<button type="button" aria-label="縮小">−</button><button type="button" aria-label="還原全圖" title="還原全圖">100%</button><button type="button" aria-label="放大">＋</button>';
  heading.append(tools);
  const [minus,reset,plus]=tools.children;
  const update=(a,b,s)=>{
   scale=Math.round(s*100)===100?1:s;
   // Leave room to bring the last project near the centre without changing the full chart.
   const margin=isMatrix?Math.min(.5,scale-1):0;
   x=clamp(a,0,width-(1-margin)*width/scale);
   y=clamp(b,0,height-(1-margin)*height/scale);
   if(scale>1)svg.innerHTML=draw({x,y,scale});
   else if(isMatrix)svg.innerHTML=draw(null);
   else if(svg.classList.contains('zoomed'))svg.innerHTML=original;
   svg.classList.toggle('zoomed',scale>1);
   reset.textContent=Math.round(scale*100)+'%';
   minus.disabled=scale===1;
   plus.disabled=scale===8;
   if(isMatrix)syncMatrix(svg,scale);
   if(isMatrix||ui.model.pinned||panel.dataset.focus)showFocus();
  };
  const zoom=(factor,cx=x+width/(2*scale),cy=y+height/(2*scale))=>{
   const next=clamp(scale*factor,1,8),ratio=scale/next;
   update(cx-(cx-x)*ratio,cy-(cy-y)*ratio,next);
  };
  minus.onclick=()=>zoom(.8);
  plus.onclick=()=>zoom(1.25);
  reset.onclick=()=>update(0,0,1);
  svg.addEventListener('wheel',event=>{
   if(event.ctrlKey||event.metaKey||!event.deltaY||drag)return;
   const matrix=svg.getScreenCTM();
   if(!matrix)return;
   event.preventDefault();
   const p=new DOMPoint(event.clientX,event.clientY).matrixTransform(matrix.inverse());
   const delta=event.deltaY*(event.deltaMode===1?16:event.deltaMode===2?120:1);
   zoom(Math.exp(-clamp(delta,-160,160)*.002),
    x+clamp(p.x-left,0,width)/scale,y+clamp(p.y-top,0,height)/scale);
  },{passive:false});
  svg.addEventListener('pointerdown',e=>{
   skipClick=false;
   if(scale===1||e.button!==0||!e.isPrimary)return;
   drag={id:e.pointerId,x,y,left:e.clientX,top:e.clientY,unit:svg.getScreenCTM().a*scale};
  });
  svg.addEventListener('pointermove',e=>{
   if(!drag||drag.id!==e.pointerId)return;
   const dx=e.clientX-drag.left,dy=e.clientY-drag.top;
   if(!skipClick){
    if(Math.hypot(dx,dy)<4)return;
    skipClick=true;
    svg.setPointerCapture(e.pointerId);
   }
   update(drag.x-dx/drag.unit,drag.y-dy/drag.unit,scale);
  });
  const end=e=>{if(drag?.id===e.pointerId)drag=null};
  for(const name of ['pointerup','pointercancel','lostpointercapture'])svg.addEventListener(name,end);
  svg.addEventListener('pointerleave',e=>{if(!svg.hasPointerCapture(e.pointerId))end(e)});
  svg.addEventListener('click',e=>{
   if(skipClick&&e.detail){e.stopImmediatePropagation();e.preventDefault();skipClick=false}
  },true);
  svg.addEventListener('click',e=>{
   const hit=e.target.closest(isMatrix?'.risk-marker':'[data-series]');
   toggleFocus(isMatrix?hit?.dataset.project:hit?.dataset.series);
  });
  update(0,0,1);
  if(isMatrix&&svg.viewBox.baseVal){
   const {width:baseFrame,height:frameHeight}=svg.viewBox.baseVal;
   frameObserver?.disconnect();
   frameObserver=new ResizeObserver(([entry],observer)=>{
    const box=entry.contentRect;
    if(!svg.isConnected){observer.disconnect();return}
    if(!box.height||!box.width)return;
    const frame=Math.max(baseFrame,Math.floor(frameHeight*box.width/box.height));
    const next=baseWidth+frame-baseFrame;
    if(next===width)return;
    x=x*next/width;
    width=next;
    svg.viewBox.baseVal.width=frame;
    update(x,y,scale);
   });
   frameObserver.observe(svg);
  }
 }
 function syncMatrix(svg,scale){
  const previous=ui.model.visible;
  const visible=scale>1?new Set(Array.from(svg.querySelectorAll('.risk-marker[data-project]'),g=>g.dataset.project)):null;
  if(visible===previous||visible&&previous&&visible.size===previous.size&&[...visible].every(id=>previous.has(id)))return;
  if(visible&&!visible.has(ui.model.pinned))ui.model.pinned=null;
  ui.model.visible=visible;
  refreshHistory();
 }
 function historyPanel(){
  const {sorted,visible}=ui.model;
  const cutoff=state.explicitMonth?state.month:sorted.map(p=>p.month).sort().at(-1);
  const key=ui.department+'|'+cutoff+'|'+!!state.explicitMonth;
  if(ui.key!==key){ui.key=key;ui.choice=null}
  const range=T.period(cutoff,sorted.flatMap(p=>p.trend.map(h=>h.month)),ui.choice);
  ui.selection=T.retained(ui.selection,sorted);
  const series=sorted.filter(p=>visible?visible.has(p.pid):!ui.selection.length||ui.selection.includes(p.pid))
   .map(p=>T.slice(p,range));
  const legend=series.map(p=>`<span style="color:${B.color(p.pid)}">${B.styleKey(p.pid)} ${esc(p.pid)}</span>`).join('　');
  Object.assign(ui.model,{series,range,legend});
  const picker=T.picker(sorted,ui.selection,visible);
  const chart=visible?.size===0?'<div class="no-chart" role="status">矩陣範圍內沒有標別，請拖曳或縮小左圖。</div>':B.plot(series,false,null,range);
  return box('歷史趨勢 · '+B.mode()+T.infoButton,chart,T.button(range)+picker,'trend-panel');
 }
 function bindHistory(){
  const panel=A.content.querySelector?.('.trend-panel');
  if(!panel)return;
  const svg=panel.querySelector?.('svg.board-svg');
  if(svg?.viewBox)enableZoom(svg);
  T.bindInfo(panel,ui.model.series);
  const {visible,series,sorted}=ui.model;
  T.bindPicker(panel,visible?series:sorted,ui.selection,visible?null:ids=>{
   ui.selection=ids;
   refreshHistory('[data-trend-projects]');
  },showFocus);
  T.bindRange(panel,ui.model.range,choice=>{
   ui.choice=choice;
   refreshHistory('[data-trend-range]');
  });
 }
 function refreshHistory(focus){
  const old=A.content.querySelector('.trend-panel');
  old.outerHTML=historyPanel();
  bindHistory();
  showFocus();
  if(focus)A.content.querySelector(focus)?.focus({preventScroll:true});
 }
 function render(d){
  const all=d.portfolio.rows,depts=[...new Set(all.map(r=>r.department).filter(Boolean))];
  if(depts.length===1&&all.every(r=>r.department===depts[0]))depts.length=0;
  if(!depts.includes(ui.department))ui.department='';
  const rows=all.filter(r=>!ui.department||r.department===ui.department);
  const report=R.portfolio(rows,settings.mode,true,ui.sort);
  const {sorted}=report;
  sorted.forEach(p=>p.events=p.row.currentEvents);
  const kpis=summary(report);
  ui.model={...report,kpis,visible:null,pinned:null};
  const history=historyPanel();
  const grid=table(['排名','工程','完工里程碑','原始','淨值','距目標日','追趕/月','月變','狀態'],sorted.map(p=>[
    p.rank??'—',link(p.pid),esc(p.id||'缺指定')+` <small>${esc(p.m.label||'')}</small>`,signed(p.raw),signed(p.net),p.done?'—':p.d??'—',B.rate(p),signed(p.change),B.badge(p)]));
  const progress=box('工程時程總覽',grid,
   `<small>單位：日曆天</small>`+select('dash-sort','工程排序',[['','風險排序'],['pid','工程代號'],['raw','原始偏差 ↑'],['net','淨偏差 ↑'],['change','月變化 ↑']],ui.sort),'schedule-summary');
  const events=table(['工程','基準','未評','已評','送審件','EOT 天','檢討截止'],sorted.map(p=>[
   link(p.pid,'eot'),esc(p.baseline||'—'),p.events.pending,p.events.assessed,p.events.sent,
   (p.c??'—')+(p.plan?'＊':''),esc(B.cutoff(p))]));
  const eot=box('工期展延概況',events+`<small>${sorted.some(p=>p.plan)?'＊ 計畫書試算，非核定（追溯首份月報）':'未提供不代表零天'}</small>`,'<small>點工程進入 A6</small>');
  A.content.innerHTML=`<div class="board portfolio-reader final-overview">
   ${toolbar(depts,new Set(sorted.map(p=>p.month)))}
   <div class="a1-body">${kpis}${box('工期風險矩陣',B.matrix(sorted),'<small>'+B.matrixKey()+'</small>','matrix-panel')}${history}${progress}${eot}</div></div>`;
  for(const svg of A.content.querySelectorAll?.('.a1-body svg.board-svg:not(.trend-panel svg)')||[])enableZoom(svg);
  bindHistory();
 }
 function change(e){
  const key={'dash-dept':'department','dash-sort':'sort'}[e.target.id];
  if(e.target.name==='a1-mode')settings.mode=e.target.value;
  else if(key)ui[key]=e.target.value;
  else if(!B.change(e.target))return false;
  render(state.pageData);
  if(e.target.name==='a1-mode')A.$('[name=a1-mode]:checked').focus();
  return true;
 }
 function click(action){
  if(action==='risk-source'){
   B.info(ui.model.sorted,{
    scope:state.explicitMonth?state.month+' 正式版':'各案最新有效月份',
    actions:window.ManagementPrint?'<button class="btn" data-action="dash-full-pdf">匯出含附表 PDF</button>':''
   });
   return true;
  }
  if(action==='dash-full-pdf'){window.ManagementPrint.build(true);window.print();return true;}
  if(action==='all-recent'){
   A.openDrawer(A.drawerTop('近期目標')+table(['工程','距目標日',B.mode()],ui.model.recent.map(p=>[esc(p.pid),p.d,signed(p.value)])));return true;
  }
  if(action!=='dash-latest')return false;
  state.explicitMonth=false;state.month=state.context.months.at(-1);state.version='';A.load();return true;
 }
 document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&!e.defaultPrevented&&ui.model?.pinned&&A.content.querySelector('.matrix-panel')&&!document.querySelector('.trend-pop:popover-open'))toggleFocus(null);
 });
 A.content.addEventListener('keydown',e=>{
  const point=e.target.closest('g[data-project]');
  if(point&&['Enter',' '].includes(e.key)){e.preventDefault();point.dispatchEvent(new MouseEvent('click',{bubbles:true}));}
 });
 return {render,change,click,ui};
})();
