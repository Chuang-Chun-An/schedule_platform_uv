"use strict";
(() => {
 const A=window.ScheduleApp,{state,api,params,esc,fmt,delta,table,panel,options,content,can}=A;
 const load=()=>api('/api/workfaces?'+params(state.snapshot.selected_ref));
 const initial=new URLSearchParams(location.search);
 state.face=initial.get('face')||'';
 const ref=p=>p?p.month+' v'+p.version+' · 定義 #'+p.definition_ref:'—';
 const selected=d=>d.items.find(f=>f.id===Number(state.face))||d.items[0];
 const count=m=>Number(m.slice(0,4))*12+Number(m.slice(5));
 function chart(f){
  const a=f.anchor,points=f.points;
  if(!points.length)return '<p class="body-copy">尚無已採用追蹤點。請選擇月份與版本，再採用當月資料。</p>';
  const date=v=>Date.parse(v)/86400000;
  const start=count(f.start_month),span=count(state.month)-start;
  const width=Math.max(860,180+span*134);
  const x=m=>120+(count(m)-start)*(width-240)/Math.max(1,span);
  function series(key,base,top,color,format,convert){
   const known=[base,...points.map(p=>p[key])].filter(v=>v!=null).map(convert);
   if(!known.length)return '';
   const lo=Math.min(...known),hi=Math.max(...known);
   const y=v=>top+78-(convert(v)-lo)*65/Math.max(1,hi-lo);
   let svg=base==null?'':'<path d="M85 '+y(base)+' H'+(width-50)+'" stroke="#8196a4" stroke-dasharray="5 4"/>';
   points.forEach((p,i)=>{
    if(p[key]==null)return;
    const q=points[i-1],px=x(p.month),py=y(p[key]);
    if(q&&q[key]!=null&&count(p.month)-count(q.month)===1)svg+='<line stroke="'+color+'" stroke-width="2" x1="'+x(q.month)+'" y1="'+y(q[key])+'" x2="'+px+'" y2="'+py+'"/>';
    svg+='<circle cx="'+px+'" cy="'+py+'" r="5" fill="'+color+'"/><text x="'+px+'" y="'+(py-10)+'" text-anchor="middle" fill="'+color+'">'+format(p[key])+'</text>';
   });
   return svg;
  }
  return `<div class="table-scroll"><svg width="${width}" height="255" role="img" aria-label="逐月已採用預測日期與增量" style="font-size:13px;font-weight:600">
  <text x="12" y="55">預測日</text><text x="12" y="170">增量</text>
  ${series('forecast',a.forecast,20,'#126797',fmt,date)}
  ${series('increment',a.forecast?0:null,135,'#a54927',v=>v+' 天',Number)}
  ${points.map(p=>`<text x="${x(p.month)}" y="244" text-anchor="middle">${p.month}</text>`).join('')}</svg></div>`;
 }
 function render(d){
  const f=selected(d),def=f?.definition,a=f?.anchor,p=f?.point;
  state.face=f?.id||'';A.syncURL();
  const edit=can('workfaces');
  const setup=edit?`<details class="wf-quick"><summary>快速建立工作面</summary><form id="wf-new" class="filters">
    <label>名稱<input name="name" required></label><label>成員 ID（逗號分隔）<input name="members" required></label>
    <label>人工確認完工 ID<input required name="completion"></label><button class="btn primary">以 ${d.month} 為起始及生效月</button></form></details>`:'';
  content.innerHTML=A.heading('A3 / TRACKING','工作面追蹤','依人工採用版本比較預測完成日，日期差不代表延誤責任。')+'<div class="wf-toolbar">'+A.scopeFilters()+
   `<section class="filters">${f?`<label>工作面 <select id="wf-select">${options(d.items,f.id,x=>(x.definition||x.definitions.at(-1)).name+' · #'+x.id)}</select></label>`:''}${setup}</section></div>`;
  content.innerHTML+=A.startGap(d,f);
  if(!def){content.innerHTML+=panel('追蹤狀態','<p class="body-copy">'+(f?'本月尚無生效定義':'尚未設定工作面')+'</p>');return;}
  const different=p&&p.definition_ref!==def.id;
  const action=!a?'anchor':'adopt';
  const controls=edit&&def.completion&&(a||d.month===f.start_month)?
    `<button class="btn primary" data-action="wf-${action}">${a?(p?'另存並取代當月採用點':'採用當月追蹤點'):'凍結起始值'} · ${d.month} v${d.version} ／ #${def.id}</button>`:'';
  const value=v=>v==null?'—':(v>0?'+':'')+v;
  const rows=new Map(d.activities.map(x=>[x.id,x]));
  const members=def.members.map(id=>rows.get(id)||{id,name:'此版本缺少工項'});
  const drill=t=>`<a class="btn small" href="?${params({view:'project',project:d.project_id,month:t.month,version:t.version,definition:t.definition_ref})}">A5 成員 ↗</a>`;
  content.innerHTML+=A.kpis([['起始追蹤',f.start_month,'',a?fmt(a.forecast):'尚未凍結'],['凍結承接',value(a?.inherited),'天','MS.6 工程完工'],['本月預測',fmt(p?.forecast),'',p?ref(p):'本月尚未採用'],['起始後增量',value(p?.increment),'天','延後為負'],['月趨勢',value(p?.trend),'天',p?.previous_ref?'前期點 #'+p.previous_ref:'無前期']])+
   panel('採用來源與定義',`<div class="body-copy">目前生效 #${def.id} · ${esc(def.name)} · 完工 ${esc(def.completion||'未確認')} · 預測 ${fmt(rows.get(def.completion)?.finish)}
    ${different?'<strong class="block">新定義待採用，原點仍採 #'+p.definition_ref+'</strong>':''}
    ${p&&p.version!==d.version?'所選來源與已採用 v'+p.version+' 不同':''}<br>
    ${a?'起始 '+ref(a)+' · '+esc(a.completion)+' · MS.6 獨立基準 '+fmt(a.baseline)+' ／ 當期 '+fmt(a.current):'請至起始月確認完工工項並凍結起始值。'}
    ${esc(a?.reason)} ${esc(p?.reason)}</div>`,controls)+
   panel('預測完成與增量趨勢',a?'<div class="wf-trend">'+chart(f)+'<aside><b>重點說明</b><p>承接是起始時專案 MS.6 對獨立基準的差距。</p>增量只比較工作面起始預測與各月採用日。負值為延後，不能據此判定責任。</aside></div>':'<p class="body-copy">尚未凍結起始值</p>','<small>虛線為起始值 · 缺月不連線</small>')+
   panel('歷次採用紀錄',table(['點／狀態','月版／定義','完工工項','預測日','增量','月趨勢','前期／取代','採用者','下探'],f.history.slice().reverse().map(t=>[
    '#'+t.id+(f.history.some(x=>x.supersedes===t.id)?' 已取代':' 已採用'),ref(t),esc(t.completion),fmt(t.forecast)+esc(t.reason),delta(t.increment),delta(t.trend),
    (t.previous_ref||'—')+' ／ '+(t.supersedes||'—'),esc(t.operator)+' '+A.timestamp(t.created_at),drill(t)])))+
   panel('目前定義成員 · '+members.length+' 筆，最多列 10 筆',table(['Activity','名稱','狀態','預測完成'],members.slice(0,10).map(x=>[esc(x.id),esc(x.name),A.badge(x.status),fmt(x.finish)])),drill({...d,definition_ref:def.id}));
 }
 async function commit(action,data,b){
  const d=state.pageData;
  const saved=await A.mutation(b,()=>A.post('/api/workfaces/'+action,{project_id:d.project_id,month:d.month,version:d.version,...data}),'已保存工作面紀錄');
  if(saved&&state.pageData===d){state.face=saved.face;await A.load();}
 }
 A.register('tracking',{load,render,url:()=>({face:state.face}),
  change:e=>{if(e.target.id==='wf-select'){state.face=e.target.value;render(state.pageData);}},
  click:async(e,b,action)=>{
   if(!['wf-anchor','wf-adopt'].includes(action))return;
   const f=selected(state.pageData);
   await commit(action.slice(3),{face:f.id,definition_ref:f.definition.id},b);
  },
  submit:async(e,form)=>{
   const v=Object.fromEntries(new FormData(form));
   await commit('define',{...v,members:v.members.split(/[,，]/).map(s=>s.trim()),completion:v.completion.trim(),revision:0,start_month:state.month,effective:state.month},form.querySelector('button'));
  }});
})();
