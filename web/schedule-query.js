"use strict";
(() => {
 const A=window.ScheduleApp,{state,esc,fmt,num,params,api,heading,table,options,content}=A;
 const query=new URLSearchParams(location.search),keys=['wbs','status','start','end','keyword','classification'];
 const empty=()=>Object.fromEntries(keys.map(k=>[k,'']));
 const ui=state.ui.inquiry={scope:'',ref:null,page:1,conditions:empty(),dirty:false,initialized:false};
 async function load(){
  const scope=state.project+'|'+state.month,request=state.request;
  if(scope!==ui.scope){
   ui.scope=scope;ui.ref=null;ui.page=1;ui.conditions=empty();
   if(!ui.initialized&&query.get('view')==='inquiry'){
    ui.conditions=Object.fromEntries(keys.map(k=>[k,query.get('q_'+k)||'']));
    if(query.get('version'))ui.ref={project_id:state.project,month:state.month,version:query.get('version')};
   }
   ui.initialized=true;
  }
  const d=await api('/api/schedule-query?'+params({project_id:state.project,month:state.month,version:ui.ref?.version,page:ui.page,...ui.conditions}));
  if(request!==state.request)return d;
  ui.ref=d.selected_ref;ui.conditions=d.normalized_query;ui.dirty=false;
  state.version=String(d.selected_ref.version);
  state.snapshot={project:{id:d.selected_ref.project_id,name:d.project_name,snapshot_name:d.snapshot_name},
   selected_ref:d.selected_ref,effective_ref:d.effective_ref,is_effective:d.is_effective,...d.source};
  A.syncURL();return d;
 }
 const exportURL=d=>'/api/schedule-query.xlsx?'+params({...d.selected_ref,...d.normalized_query,contract:'v2'});
 function render(d){
  const q=ui.conditions,totalPages=Math.max(1,Math.ceil(d.total/d.page_size)),r=d.selected_ref;
  content.innerHTML='<div class="a7-inquiry">'+heading('A7 / SCHEDULE DATA INQUIRY','時程資料查詢','查詢已發布月份資料，Excel 匯出沿用畫面結果與保存版本。',`<button class="btn" data-action="query-refresh">刷新至目前正式版</button><a class="btn primary" id="query-export" href="${exportURL(d)}">匯出全部 ${num(d.total)} 筆 Excel ↓</a>`)+
   `<section class="query-version ${d.is_effective?'':'superseded'}" aria-label="查詢版本"><strong>載入時 Snapshot：${esc(r.project_id)}／${esc(r.month)} v${r.version}</strong><span>${d.is_effective?'目前正式版':'已被同月新版取代，結果仍固定載入時版本'}</span><small>目前正式版 v${d.effective_ref.version} · 換頁及匯出保留 v${r.version}</small><button class="text-btn" data-action="query-a5">A5 檢視此版本 ↗</button></section>`+
   `<form id="schedule-query-form" class="query-form"><div class="field wide"><label for="query-wbs">WBS（含子階）</label><select name="wbs" id="query-wbs"><option value="">全部 WBS</option>${options(d.wbs_nodes.map(n=>({id:n.path,label:n.name?n.name+' ('+n.path+')':n.path+' · 名稱未提供'})),q.wbs,x=>x.label)}</select></div><div class="field"><label for="query-classification">工項分類</label><select id="query-classification" disabled><option>未設定（來源未提供）</option></select></div><div class="field"><label for="query-status">Activity Status</label><select name="status" id="query-status"><option value="">全部狀態</option>${options(['Not Started','In Progress','Completed'],q.status,A.status)}</select></div><div class="field"><label for="query-start">Current 日期開始（含）</label><input type="date" name="start" id="query-start" value="${esc(q.start)}"></div><div class="field"><label for="query-end">Current 日期結束（含）</label><input type="date" name="end" id="query-end" value="${esc(q.end)}"></div><div class="field query-keyword"><label for="query-keyword">Activity ID／工程內容</label><input type="search" name="keyword" id="query-keyword" value="${esc(q.keyword)}" placeholder="例如：支撐"></div><div class="actions"><button type="submit" class="btn primary">查詢</button><button type="button" class="btn" data-action="query-clear">解除條件</button></div><p>條件採交集；日期窗依 Current 起訖重疊、含兩端。未填日期窗時保留未知日期工項。分類未設定，可使用名稱關鍵字與WBS查詢。</p></form><p id="query-draft" role="status" hidden>條件已修改；按「查詢」套用。表格與匯出仍沿用上次查詢結果。</p>`+
   `<section class="panel query-results"><div class="panel-head"><h2>符合 <b id="query-total">${num(d.total)}</b> 筆</h2><span>第 ${d.page}／${totalPages} 頁 · 本頁 ${d.items.length} 筆 · 依 WBS／Activity ID 穩定排序</span></div>${table(['Project','WBS','Activity ID','工程內容','Baseline Start','Baseline Finish','Current Start','Current Finish','Status','Data Date','工項分類'],d.items.map(a=>[esc(a.project_id),`<span>${esc(a.wbs)}</span><small class="block muted">${esc(a.wbs_name||'名稱未提供')}</small>`,esc(a.id),esc(a.name),fmt(a.baseline_start),fmt(a.baseline_finish),fmt(a.start),fmt(a.finish),A.badge(a.status),a.data_date?fmt(a.data_date):'未提供','未設定']),'沒有符合資料，可解除或調整條件。')}<div class="query-pagination"><span>總數與匯出均以全部符合活動為準；每頁100筆。</span><div><button class="btn" data-action="query-prev" ${d.page<=1?'disabled':''}>上一頁</button><button class="btn" data-action="query-next" ${d.page>=totalPages?'disabled':''}>下一頁</button></div></div></section>`+
   `<section class="query-source"><strong>本資料依最近一次正式發布之 Monthly Schedule Snapshot 為準。</strong><p>本次固定 ${esc(r.month)} v${r.version}；來源檔日期 ${fmt(d.source.source_date)}，Data Date ${d.source.data_date?fmt(d.source.data_date):'未提供'}。Excel 是查詢結果輸出。</p><details><summary>查詢條件、來源與獨立基準</summary><pre>${esc(JSON.stringify(d.normalized_query,null,2))}</pre><p>${esc(d.source.source_file)}<br>獨立基準：${esc(d.source.baseline_file||'未提供')}<br>Published Date：${esc(A.timestamp(d.source.published_at))}</p></details></section></div>`;
 }
 function apply(conditions){ui.conditions={...empty(),...conditions};ui.page=1;return A.load();}
 function refresh(){ui.ref=null;ui.page=1;state.version='';return A.load();}
 function recover(){ui.ref=null;ui.page=1;ui.conditions=empty();}
 function click(e,b,action){
  if(action==='query-refresh')return refresh();
  if(action==='query-clear')return apply(empty());
  if(action==='query-prev'||action==='query-next'){ui.page+=action==='query-prev'?-1:1;return A.load();}
  if(action==='query-a5')A.navigate('project',ui.ref.project_id,String(ui.ref.version));
 }
 function draft(){ui.dirty=true;const el=A.$('#query-draft');if(el)el.hidden=false;}
 A.register('inquiry',{load,render,recover,submit:(e,form)=>apply(Object.fromEntries(new FormData(form))),input:draft,change:draft,click,
  url:()=>Object.fromEntries(keys.filter(k=>ui.conditions[k]).map(k=>['q_'+k,ui.conditions[k]]))});
 window.ScheduleQuery={load,render,apply,refresh,click,exportURL};
})();
