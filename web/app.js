"use strict";
(() => {
const $=(q,r=document)=>r.querySelector(q), $$=(q,r=document)=>[...r.querySelectorAll(q)];
const DAY=86400000,PAGE=100,query=new URLSearchParams(location.search),pages=new Map();
const navigation=[
 {label:'工程總覽',code:'A1',view:'overview',scope:'portfolio'},
 {group:'工程時程分析',label:'專案概覽',code:'A2',view:'project-overview',scope:'selected'},
 {group:'工程時程分析',label:'工程時程查詢',code:'A5',view:'project',scope:'selected'},
 {group:'工程時程分析',label:'時間路徑圖',view:'time-path',scope:'selected'},
 {label:'工期展延管理',code:'A6',view:'extensions',scope:'related'},
 {label:'月度資料更新',view:'data',scope:'management',section:'publish-form'},
 {label:'工程設定',view:'management',scope:'management'},
 {group:'輔助工具',label:'發布紀錄',view:'data',scope:'management',section:'publication-history'},
 {group:'輔助工具',label:'分析與比較',view:'analysis',scope:'selected'},
 {group:'輔助工具',label:'報表與備份',view:'reports',scope:'effective'},
 {group:'既有工具',code:'A7',label:'時程資料查詢',view:'inquiry',scope:'query'}
];
const currentPage=()=>navigation.find(n=>n.view===state.view&&(!n.section||n.section===(state.section||'publish-form')));
const contextScope=()=>window.ConstructionReports?.inReport()?'related':navigation.find(n=>n.view===state.view)?.scope;
let savedRole='scheduler';try{savedRole=localStorage.getItem('schedule-demo-role')||savedRole;}catch{}
const reader=window.OfflineSchedule?.reader;
if(window.OfflineSchedule)savedRole=reader?'viewer':'admin';
const state={view:query.get('view')||'overview',month:query.get('month')??'',project:query.get('project')??'',version:query.get('version')||'',section:query.get('section')||'',snapshot:null,role:['viewer','scheduler','site_b','admin'].includes(savedRole)?savedRole:'scheduler',page:0,zoom:'month',collapsed:new Set(),request:0,history:'',ui:{},context:null,filters:{search:'',status:'',crew:'',risk:'',range:'three',start:'',end:''}};
if(window.IntegratedSchedule){
 navigation.splice(navigation.findIndex(n=>n.code==='A7'),1);
 if(state.view==='inquiry')state.view='project';
 for(let i=navigation.length-1;i>=0;i--)if(navigation[i].group==='輔助工具')navigation.splice(i,1);
 delete navigation.find(n=>n.view==='data').section;
 if(reader){
  for(let i=navigation.length-1;i>=0;i--)if(navigation[i].scope==='management')navigation.splice(i,1);
  navigation.find(n=>n.view==='extensions').label='工期展延';
  if(!currentPage())state.view='overview';
  state.version='';state.section='';
 }
 if(['analysis','reports'].includes(state.view)){
   state.oldTool=state.view;
   state.view='project';
 }
}
state.explicitMonth=query.has('month')&&state.view==='overview';
const content=$('#content');let previousFocus=null,timer;
if(['tracking','definitions'].includes(state.view))state.view='project-overview';
state.milestoneIntent=query.get('selected_milestone')||'';
state.returnTo=query.get('return_to')==='project-overview'?'project-overview':'';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const date=v=>v?new Date(String(v).slice(0,10)+'T00:00:00Z'):null,iso=v=>v.toISOString().slice(0,10),fmt=v=>v?String(v).slice(0,10).replaceAll('-','/'):'—';
const num=v=>v===null||v===undefined?'—':Number(v).toLocaleString('zh-TW',{maximumFractionDigits:2}),month=v=>v?v.replace('-',' 年 ')+' 月':'—';
const days=(a,b)=>a&&b?Math.round((date(a)-date(b))/DAY):null,amount=v=>v===null||v===undefined?'—':num(v)+' 天';
const delta=v=>v===null||v===undefined?'<span class="muted">—</span>':`<span class="delta ${v<0?'later':v>0?'earlier':''}">${v>0?'+':''}${num(v)} 天</span>`;
const signedFloat=v=>v==null?'未提供':(v>0?'+':'')+num(v);
const floatDelta=v=>v==null?'<span class="muted">未提供</span>':delta(v);
const status=v=>({Completed:'已完成','In Progress':'進行中','Not Started':'未開始',documented:'文件摘錄',draft:'草稿',submitted:'已提出',reviewing:'審查中',withdrawn:'已撤回',closed:'已結案'}[v]||v||'—');
const statusClass=v=>({Completed:'completed','In Progress':'in-progress'}[v]||'planned');
const badge=v=>`<span class="badge ${v==='In Progress'||v==='reviewing'?'teal':v==='Not Started'||v==='submitted'?'blue':''}">${esc(status(v))}</span>`;
const left=a=>a.start||a.finish,right=a=>a.finish||a.start,bleft=a=>a.has_baseline?(a.baseline_start||a.baseline_finish):null,bright=a=>a.has_baseline?(a.baseline_finish||a.baseline_start):null;
const timestamp=v=>v?new Intl.DateTimeFormat('zh-TW',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(v)):'—';
const params=values=>new URLSearchParams(Object.entries(values).filter(([,v])=>v!==''&&v!==null&&v!==undefined)).toString();
const can=p=>Boolean(state.context?.permissions?.[p]),disabled=p=>can(p)?'':'disabled title="目前展示身份沒有此操作權限"';
let noticeTimer;
function notice(text,error=false,duration=0){
 const el=$('#notice');
 clearTimeout(noticeTimer);
 if(duration)noticeTimer=setTimeout(()=>{el.hidden=true;},duration);
 el.textContent=text;el.className=error?'error':duration?'temporary':'';el.hidden=false;if(error&&!$('#backdrop').hidden){let alert=$('#drawer-error');if(!alert){alert=document.createElement('div');alert.id='drawer-error';alert.className='form-error';alert.setAttribute('role','alert');($('#drawer form')||$('#drawer')).prepend(alert);}alert.textContent=text;alert.scrollIntoView({block:'nearest'});}}
async function api(url,options={}){
 if(window.OfflineSchedule)return window.OfflineSchedule.get(url,options,state.role);
 if(/^\/api\/(overview|project|project-overview|schedule-query|analysis|reports)(\?|$)/.test(url))url+=(url.includes('?')?'&':'?')+'contract=v2';const response=await fetch(url,{...options,headers:{Accept:'application/json','X-Demo-Role':state.role,...(options.body?{'Content-Type':'application/json'}:{}),...(options.headers||{})}});let result;try{result=await response.json();}catch{throw Error(`資料格式錯誤，HTTP ${response.status}`);}if(!response.ok)throw Error(result.error||`HTTP ${response.status}`);return result;}
const post=(url,body={})=>api(url,{method:'POST',body:JSON.stringify(body)});
const heading=(code,title,subtitle,actions='')=>`<div class="heading"><div><div class="eyebrow">${esc(code)}</div><h1>${esc(title)}</h1><p class="subtitle">${esc(subtitle)}</p></div><div class="actions">${actions}</div></div>`;
const table=(headers,rows,empty='目前沒有資料')=>`<div class="table-scroll"><table><thead><tr>${headers.map(h=>`<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.length?rows.map(row=>`<tr>${row.map(cell=>`<td>${cell}</td>`).join('')}</tr>`).join(''):`<tr><td colspan="${headers.length}" class="table-empty">${esc(empty)}</td></tr>`}</tbody></table></div>`;
const panel=(title,body,actions='')=>`<section class="panel"><div class="panel-head"><h2>${esc(title)}</h2>${actions}</div>${body}</section>`;
const kpis=items=>`<section class="kpis">${items.map(([label,value,unit,note])=>`<div class="kpi"><span>${esc(label)}</span><strong>${esc(value)}<small> ${esc(unit||'')}</small></strong><small>${esc(note||'')}</small></div>`).join('')}</section>`;
const options=(items,value,label=v=>v)=>items.map(v=>`<option value="${esc(typeof v==='object'?v.id:v)}" ${String(typeof v==='object'?v.id:v)===String(value)?'selected':''}>${esc(label(v))}</option>`).join('');
const projectOptions=(value=state.project)=>options(state.context?.projects||[],value,p=>`${p.id}　${p.name}${p.active===false?'（停用）':''}`);
const versionOptions=(value=state.version,versions=state.versions||[])=>'<option value="">目前有效版本</option>'+versions.map(v=>`<option value="${v.version}" ${String(v.version)===String(value)?'selected':''}>v${v.version} ${v.is_effective?'・有效':'・歷史'} ${timestamp(v.published_at)}</option>`).join('');
// 所有時程頁改由共用歷史控制選版。
const scopeFilters=()=>'';
function quality(result){const issues=result?.issues||[];return issues.length?table(['檢查項目','層級','數量','說明／工項'],issues.map(i=>[esc(i.code),`<span class="badge ${i.severity==='error'?'orange':''}">${esc(i.severity)}</span>`,num(i.count),`${esc(i.message)}<small class="block muted">${esc((i.activity_ids||[]).slice(0,10).join('、'))}</small>`])):'<p class="body-copy">沒有回報品質異常。</p>';}
async function loadVersions(){const request=state.request,result=await api('/api/versions?'+params({project_id:state.project,month:state.month}));if(request!==state.request)return;state.versions=result.versions||[];if(state.version&&!state.versions.some(v=>String(v.version)===String(state.version)))throw Error('找不到指定Snapshot版本');}
function publicPreview(){
 const local=navigation.findIndex(n=>n.view==='time-path');
 if(local>=0)navigation.splice(local,1);
 state.role='viewer';
 document.body.classList.add('readonly-preview');
 $('#role').disabled=true;
 $('label[for="role"]').textContent='唯讀試用';
 $('.sidebar-note').textContent='唯讀副本 · 保留原始工程資料';
 $('.sidebar footer b').textContent='唯讀';
 $('.footnote').textContent='唯讀試用 · 資料固定於分享啟動時，版本與資料日期請見各工程。';
 for(const n of navigation)if(n.view==='reports')n.label='報表';
 if(!navigation.some(n=>n.view===state.view&&n.scope!=='management')){
  state.view='overview';state.section='';state.version='';content.dataset.view=state.view;
 }
}
function renderNavigation(){
 let previous;
 $('#navigation').innerHTML=navigation.map((n,i)=>{
  if(state.snapshot?.management_mode==='milestone'&&['inquiry','construction-report'].includes(n.view))return '';
  if(state.context?.mode==='readonly-preview'&&n.scope==='management')return '';
  if(state.context?.modules&&['time-path','analysis','reports'].includes(n.view)&&!state.context.modules.includes(n.view))return '';
  const label=n.group&&previous!==n.group?`<p class="${n.group==='工程時程分析'?'nav-parent':'nav-label'}">${esc(n.group)}</p>`:'';
  previous=n.group;
  return label+`<button data-nav="${i}" data-view="${n.view}" ${n===currentPage()?'class="active" aria-current="page"':''}><span>${esc(n.label)}</span>${n.code?`<b>${n.code}</b>`:''}</button>`;
 }).join('');
}
function renderContext(){
 const el=$('#context-header'),scope=contextScope(),s=state.snapshot;
 if(scope==='related'||state.view==='time-path'||scope==='portfolio'&&window.Dashboard){el.innerHTML='';return;}
 if(scope==='portfolio'){
  el.innerHTML=`<div class="context-title">全部啟用工程</div><p>${state.explicitMonth?esc(month(state.month)):""}　${state.explicitMonth?"各案依指定月正式版":"各案依各自最新有效月份"}及獨立基準比較，來源日期與版本見各案資料。</p>`;
  return;
 }
 if(scope==='management'&&window.SiteMonthly){el.innerHTML='';return;}
 if(scope==='management'){
  el.innerHTML='<div class="context-title">平台管理資料</div><p>納管、發布與紀錄依實際操作範圍顯示，不編輯歷史快照。</p>';
  return;
 }
 if(!s){el.innerHTML='';return;}
 const ref=s.selected_ref,official=s.effective_ref;
 const label=scope==='effective'?'月度報表・依操作時有效版':state.view==='project'?(window.IntegratedSchedule?'查詢主工程':'每次查詢單一工程'):'';
 const viewing=scope==='effective'?'載入時正式Snapshot':'正在檢視Snapshot';
 const note=scope==='effective'&&state.context?.mode!=='readonly-preview'?'報表連結依操作時有效版解析，備份為全平台資料。指定歷史版完整CSV請至A5下載。':'';
 el.innerHTML=`<div class="context-title">${esc(s.project.id)}｜${esc(s.project.name)}${label?`<span>${label}</span>`:''}</div>
  <dl class="snapshot-meta">
   <div><dt>${viewing}</dt><dd>${esc(ref.month)}${reader?'':' v'+ref.version} <span class="badge ${s.is_effective?'teal':''}">${s.is_effective?'正式':'歷史'}</span></dd></div>
   ${s.is_effective?'':`<div><dt>目前正式Snapshot（載入時）</dt><dd>${esc(official.month)} v${official.version}</dd></div>`}
   <div><dt>Data Date</dt><dd>${s.data_date?fmt(s.data_date):'未提供'}</dd></div>
   <div><dt>發布</dt><dd>${esc(timestamp(s.published_at))}</dd></div>
   <div><dt>基準</dt><dd>${s.management_mode==="milestone"?"核定里程碑":s.baseline_file?(s.baseline_id?'獨立基準 · '+esc(s.baseline_id.slice(0,8)):'獨立 0 版'):'未提供'}</dd></div>
  </dl>
  <details class="context-source"><summary>來源檔日期 ${fmt(s.source_date)}</summary>
   <div class="origin-box">當期　${esc(s.source_file||'未提供')}<br>獨立基準　${esc(s.baseline_file||'未提供')}<br>保存工程名稱　${esc(s.project.snapshot_name)}</div>
  </details>${note?`<p>${note}</p>`:''}`;
}
function snapshotInfo(){
 const snap=state.snapshot;
 if(!snap)return '';
 const r=snap.selected_ref;
 return `<p><b>${esc(r.project_id)}　${esc(r.month)}${reader?'':' v'+r.version}（${snap.is_effective?'正式':'歷史'}）</b><br>
  Data Date　${snap.data_date?esc(fmt(snap.data_date)):'未提供'}　來源檔日期　${esc(fmt(snap.source_date))}<br>
  發布　${esc(timestamp(snap.published_at))}<br>
  來源　${esc(snap.source_file)}<br>獨立基準　${esc(snap.baseline_file)}</p>`;
}
function refreshProjectTools(){
 const compact=['project-overview','project','time-path'].includes(state.view);
 const ref=compact&&state.snapshot?.selected_ref;
 $('#history-picker summary').textContent=ref&&reader?ref.month:ref?`${ref.month} v${ref.version}${state.snapshot.is_effective?'':'（歷史）'}`:'歷史查閱';
 if((!compact&&state.view!=='extensions')||!state.context)return;
 $('#workspace-project').innerHTML=options(state.context.projects,state.project,p=>p.id);
}
function shell(){
 const extension=state.view==='extensions';
 $('#history-picker').hidden=extension||!!window.ConstructionReports?.inReport();
 $('#history-picker').open=false;
 $('#history-versions').hidden=reader||(!!window.IntegratedSchedule&&state.view!=='time-path')||contextScope()!=='selected'||!state.snapshot;
 $('#history-version').innerHTML=versionOptions();
 $('#breadcrumb').textContent=currentPage()?.label||'尚未提供的頁面';renderNavigation();
 if(state.context){$('#month').innerHTML=options(state.context.months||[],state.month,month);$('#workspace-project').innerHTML=projectOptions();if(!reader)$('#role').innerHTML=options(state.context.roles||[],state.role,r=>r.label);}if(!reader)$('#role').value=state.role;
 refreshProjectTools();
 $('#workspace-project').disabled=state.view==='overview';
 $('#page-reports')?.remove();
 $('#workspace-project').hidden=state.view==='overview'||contextScope()==='management';
 $('#project-label').hidden=extension||$('#workspace-project').hidden;
 if(!window.OfflineSchedule)history.replaceState(null,'','?'+params({view:state.view,month:extension||state.view==='overview'&&!state.explicitMonth?'':state.month,project:state.project,version:extension?'':state.version,section:state.section,selected_milestone:state.view==='project'?state.milestoneIntent:'',return_to:state.view==='project'?state.returnTo:'',...pages.get(state.view)?.url?.()}));
}
function availableMonths(context,project){
 const sources=context.projects?.find(p=>p.id===project)?.snapshots;
 return sources?.length?sources.map(s=>s.month).sort():context.months
}
// Capture the mounted view before replacing its DOM (especially the chart iframe).
let mountedPage;
async function load(){
 if(mountedPage){
  const reading=mountedPage.captureReading?.();
  state.readingContext=reading?.project===state.project?reading:null;
  mountedPage.unmount?.();
  mountedPage=null;
 }
 const message=$('#notice');
 if(message.className==='temporary')message.hidden=true;
 clearTimeout(timer);const request=++state.request;state.snapshot=null;content.dataset.view=state.view;shell();$('#context-header').innerHTML='';content.innerHTML='<div class="loading" role="status">正在載入工作空間…</div>';
 try{const context=await api('/api/context');if(request!==state.request)return;state.context=context;
 if(context.mode==='readonly-preview')publicPreview();
 if(!state.project&&!query.has('project'))state.project=context.projects?.[0]?.id||'';
 if(state.view!=='overview')context.months=availableMonths(context,state.project);
 if(!state.month&&!query.has('month'))state.month=context.months?.at(-1)||'';
 if(!(context.months||[]).includes(state.month)){
  if(contextScope()!=='related')throw Error('找不到指定資料月份');
  state.month=context.months?.at(-1)||'';state.version='';
 }
 if(!(context.projects||[]).some(p=>p.id===state.project))throw Error('找不到指定工程');
 const chosenProject=context.projects.find(p=>p.id===state.project);
 if(state.view==='time-path'&&window.ConstructionReports?.inReport()&&
    (chosenProject?.mode==='milestone'||chosenProject?.switch&&state.month<chosenProject.switch))
   return navigate('project-overview',state.project,state.version);
 const page=pages.get(state.view);if(!page){
  if(navigation.some(n=>n.view===state.view&&!n.pending)){
   content.innerHTML='<div class="error" role="alert">頁面模組未載入。<button class="btn" data-action="reload-page">重新載入頁面</button></div>';
   return;
  }
  throw Error('此頁尚未提供，請從導覽選擇已開放功能');
 }
 const scope=contextScope();
 if(['selected','related','effective'].includes(scope)&&!window.ConstructionReports?.inReport()){
  // A6 is project-wide. Its reference month is independent of the schedule page's selection.
  const month=scope==='related'?context.months?.at(-1):state.month;
  let snapshot=null;
  if(month){
   try{
    snapshot=await api('/api/snapshot-context?'+params({project_id:state.project,month,version:scope==='selected'?state.version:''}));
   }catch(error){
    if(scope!=='related')throw error;
    if(request!==state.request)return;
    notice('對照時程無法載入，展延資料仍可查閱。'+error.message,true);
   }
  }
  if(request!==state.request)return;
  state.snapshot=snapshot;
 }
 if(scope==='selected')await loadVersions();if(request!==state.request)return;shell();const data=await page.load();if(request!==state.request)return;state.pageData=data;renderContext();page.render(data);mountedPage=page;
 window.SiteMonthly?.tools();
 if(state.oldTool){notice('比較及報表已整併。請從各頁匯出，指定版資料可從月度資料更新下載。備份請至工程設定的平台管理。');state.oldTool='';}
 if(state.section==='publication-history'){$$('section.panel').find(p=>p.querySelector('h2')?.textContent==='發布操作紀錄')?.setAttribute('id','publication-history');}if(state.section)document.getElementById(state.section)?.scrollIntoView({block:'start'});
 }catch(error){if(request===state.request){$('#context-header').innerHTML='';content.innerHTML=`<div class="error" role="alert">無法載入資料：${esc(error.message)}<p><button class="btn" data-action="retry">重新載入</button> <button class="btn" data-action="effective">返回此範圍有效資料</button>${state.view==='inquiry'?' <button class="btn" data-action="query-clear">解除查詢條件</button>':''}</p></div>`;}}
}
function navigate(view,project=state.project,version=undefined,section='',intent=null){
 if(reader&&!navigation.some(n=>n.view===view))return;
 if(window.SiteMonthly&&['reports','analysis'].includes(view)){state.oldTool=view;view='project';}
 if(window.ConstructionReports?.leave()===false){$('#workspace-project').value=state.project;return}
 closeDrawer();state.definition='';const changed=state.project!==project;if(changed){const months=availableMonths(state.context,project);if(!months.includes(state.month))state.month=months.at(-1);state.filters.crew='';state.filters.range='three';if(state.ui.analysis)Object.assign(state.ui.analysis,{previousVersion:'',previousMonth:''});}state.milestoneIntent='';state.pathIntent=!changed&&view==='project'?intent?.target||'':'';state.returnTo=!changed&&view==='project'?intent?.returnTo||'':'';state.view=view;state.project=project;state.version=version===undefined?(changed?'':state.version):version;state.section=section;state.history='';load();}
function openDrawer(html){previousFocus=document.activeElement;$('#drawer').innerHTML=html;$('#backdrop').hidden=false;document.body.style.overflow='hidden';$('#drawer').focus();}
function closeDrawer(){$('#backdrop').hidden=true;document.body.style.overflow='';if(previousFocus?.isConnected)previousFocus.focus();}
const drawerTop=title=>`<div class="drawer-top">${esc(title)}<button class="close" data-close aria-label="關閉詳細資料">×</button></div>`;
async function mutation(button,operation,message){if(button?.disabled)return;if(button)button.disabled=true;try{const result=await operation();notice(typeof message==='function'?message(result):message);return result;}catch(error){notice(error.message,true);throw error;}finally{if(button?.isConnected)button.disabled=false;}}
function trend(items){const points=items.filter(p=>p.date),values=points.map(p=>date(p.date).getTime());if(!values.length)return '無歷史日期';const lo=Math.min(...values)-3*DAY,hi=Math.max(...values)+3*DAY,coordinates=points.map((p,i)=>({...p,x:points.length===1?150:40+i*230/(points.length-1),y:65-(date(p.date)-lo)/(hi-lo)*40}));return `<svg viewBox="0 0 310 100" role="img" aria-label="里程碑月份日期趨勢"><line x1="20" y1="72" x2="290" y2="72" stroke="#dce7dd"/><polyline points="${coordinates.map(p=>`${p.x},${p.y}`).join(' ')}" fill="none" stroke="#178579" stroke-width="2"/>${coordinates.map(p=>`<circle cx="${p.x}" cy="${p.y}" r="4" fill="#178579"/><text x="${p.x}" y="${p.y-10}" text-anchor="middle" fill="#497359">${esc(fmt(p.date))}</text><text x="${p.x}" y="90" text-anchor="middle" fill="#84948b">${esc(p.month)}</text>`).join('')}</svg><span class="history-values">${points.map(p=>`<span><b>${esc(p.month)}</b>　${fmt(p.date)}　／　浮時 ${floatDelta(p.total_float)}</span>`).join('')}</span>`;}
function renderOverview(d){return window.PortfolioView.render(d);}
async function loadProject(){const previous=state.data,request=state.request,d=await api('/api/project?'+params({id:state.project,month:state.month,version:state.snapshot?.selected_ref.version??state.version}));if(request!==state.request)return d;d.is_effective=state.snapshot?.is_effective??d.is_effective;state.data=d;state.page=0;state.collapsed.clear();if(!state.filters.start||state.filters.range==='three'){state.filters.start=d.window.start;state.filters.end=d.window.end;}window.ScheduleView.loaded(d,previous);window.IntegratedSchedule?.prepare(d);return d;}
function clearPreview(){
 const target=$('#publish-preview');
 if(target){target.replaceChildren();target.preview=null;target.pending=null;}
}
function publishSelection(){
 return Object.fromEntries(new FormData($('#publish-form')));
}
async function previewPublication(button){
 clearPreview();
 const {project_id,month}=publishSelection(),target=$('#publish-preview');
 const token={};
 target.pending=token;
 button.disabled=true;
 target.textContent='正在讀取來源與檢查版本…';
 try{
  const result=await api('/api/publish-preview?'+params({project_id,month}));
  if(!target.isConnected||target.pending!==token)return;
  const current=result.effective_version;
  const blocked=!result.active||result.quality.summary.errors>0;
  const label=current?'確認重新發布':'確認正式發布';
  target.preview=blocked?null:result;
  target.innerHTML=`<div class="preview-summary" role="status">
    <strong>${esc(project_id)} ／ ${esc(month)}　${current?'目前正式版 v'+current:'尚未發布'} → v${result.next_version}</strong>
    <p>正式來源代碼　${esc(result.current_project)}　／　Data Date　${result.data_date?fmt(result.data_date):'舊展示資料未提供，依固定檔案辨識月份'}</p>
    <p>當期　${esc(result.source_file)}　／　獨立基準　${esc(result.baseline_file)}</p>
    <p>工項 ${num(result.activity_count)} 筆　新增 ${num(result.new_count)} 筆　里程碑 ${num(result.milestone_count)} 個</p>
    <b>${blocked?(result.active?'品質檢查有錯誤，無法發布。':'工程已停用，無法發布。'):
     '發布後 v'+result.next_version+' 將成為該月份正式時程版本。'+(current?'原 v'+current+' 保留於後端。':'')}</b>
   </div>`+(window.Reschedule?.review(result.review)||'')+quality(result.quality)+`<div class="actions">
    <button type="button" class="btn" data-action="cancel-publish">取消</button>
    ${blocked||!can('publish')?'':`<button type="button" class="btn primary" data-action="confirm-publish">${label} v${result.next_version}</button>`}
   </div>`;
  target.scrollIntoView({block:'nearest'});
 }catch(error){
  if(target.isConnected&&target.pending===token){clearPreview();throw error;}
 }finally{button.disabled=false;}
}
async function confirmPublication(button){
 const target=$('#publish-preview'),preview=target.preview,body=publishSelection();
 if(!can('publish')||!preview||!preview.confirmation||body.project_id!==preview.project_id||body.month!==preview.month){
  clearPreview();throw Error('請重新檢查發布範圍與身份');
 }
 const controls=$$('#publish-form input,#publish-form select,#publish-form button,#publish-preview button');
 target.preview=null;
 controls.forEach(el=>el.disabled=true);
 button.textContent='正在發布…';
 try{
  const result=await post('/api/publish',{...body,confirmation:preview.confirmation});
  notice(`${body.project_id} ${body.month} 已發布 v${result.version}，共 ${num(result.activity_count)} 筆工項。`);
  if(target.isConnected)await load();
 }finally{
  if(target.isConnected){clearPreview();controls.forEach(el=>el.disabled=false);}
 }
}
function renderSources(d){state.sources=d;
 content.innerHTML=heading('SOURCES / PUBLICATIONS','資料與發布',window.OfflineSchedule?'僅可預覽匯出時的已發布資料，正式發布請使用本機平台。':'檢查固定來源後發布月份版本，歷史來源與內容完整保留。','<button class="btn" data-action="retry">重新整理 ↻</button>')+(window.ProgressEditor?.entry(d.buildings||[])||"")+`<div class="source-grid">${d.projects.map(p=>`<section class="panel source-panel"><h2>${esc(p.id)} <span class="badge">${p.format==='xer'?'XER':'Excel'}</span></h2><div class="source-item"><small>獨立基準</small>${esc(p.baseline_file)}</div>${p.snapshots.map(s=>`<div class="source-item"><small>${month(s.month)} / 來源檔日期 ${fmt(s.source_date)}</small>${esc(s.file)}</div>`).join('')}</section>`).join('')}</div><section class="panel"><div class="panel-head"><div><h2>檢查與發布</h2><p class="small muted">${window.OfflineSchedule?'使用已保存版本，不重新讀取來源檔。':'先檢查來源，再建立新版本。P6 Data Date 未提供時保持空值。'}</p></div>${!can('publish')?'<span class="badge orange">目前身份僅供查閱</span>':''}</div><form id="publish-form" class="form-grid"><div class="field"><label for="publish-project">工程</label><select id="publish-project" name="project_id">${projectOptions()}</select></div><div class="field"><label for="publish-month">月份</label><select id="publish-month" name="month">${options(state.context.months,state.month,month)}</select></div><div class="field span-2"><label for="publish-note">發布備註</label><input id="publish-note" name="note" maxlength="1000" placeholder="例如：月報確認後重新發布"></div><div class="form-actions span-all"><button class="btn" type="button" data-action="preview">檢查來源與品質</button><span class="small muted">操作者依目前展示身份記錄</span></div></form><div id="publish-preview"></div></section>`+panel('月份與有效版本',table(['工程 / 月份','版本 / 狀態','工項數','發布時間 / 操作者','來源與備註','檢視'],d.publications.filter(p=>p.is_effective).map(p=>[`${esc(p.project_id)}<small class="block">${esc(p.month)}</small>`,`v${p.version} <span class="badge ${p.is_effective?'teal':''}">${p.is_effective?'有效':'歷史'}</span>`,num(p.activity_count),`${timestamp(p.published_at)}<small class="block muted">${esc(p.published_by||'—')}</small>`,`${esc(p.source_file)}<small class="block muted">基準：${esc(p.baseline_file||'—')}<br>Current：${esc(p.current_project||'—')}<br>Data Date：${fmt(p.data_date)}<br>${esc(p.publish_note||'')}</small>`,`<button class="btn small" data-action="open-version" data-project="${esc(p.project_id)}" data-month="${p.month}" data-version="${p.version}">開啟 v${p.version}</button>`])))+panel('發布操作紀錄',table(['操作','工程','月份','版本','時間'],(d.logs||[]).slice(0,50).map(l=>[l.action==='Publish'?'首次發布':'重新發布',esc(l.project_id),esc(l.month),'v'+l.version,timestamp(l.created_at)])));
}
pages.set('overview',{load:()=>api('/api/overview?'+params({month:state.month})),render:renderOverview});
pages.set('data',{load:()=>api('/api/sources'),render:renderSources});
function renderMilestoneEmpty(title,ref){
   content.innerHTML=`<section class="tp">
    <div class="tp-head"><div><h1>${esc(title)} <small>${esc(ref.project_id)}</small></h1>
    <div class="tp-sub">${esc(ref.month)}　／　里程碑管理</div></div></div>
    <div class="tp-board tp-empty" role="status"><strong>本月無${esc(title)}資料</strong>
    <p>本期採里程碑管理，沒有施工網圖。可至「專案概覽」查看里程碑進度。</p></div>
   </section>`;
}
window.ScheduleApp={renderMilestoneEmpty,snapshotInfo,refreshProjectTools,projectLanding:()=>{const p=navigation.find(n=>n.code==='A2');return p&&!p.pending&&pages.has(p.view)?p.view:'project';},register:(name,page)=>pages.set(name,page),state,$,$$,esc,date,iso,fmt,num,month,days,amount,delta,floatDelta,signedFloat,status,badge,timestamp,params,can,disabled,api,post,heading,table,panel,kpis,options,projectOptions,versionOptions,scopeFilters,quality,content,load,navigate,notice,openDrawer,closeDrawer,drawerTop,mutation,loadVersions,loadProject};
function setupSidebar(){
 const button=$('#sidebar-toggle')
 if(!button||!window.matchMedia)return
 const desktop=window.matchMedia('(min-width:801px)')
 const key='schedule.sidebar.collapsed'
 let collapsed=false
 try{collapsed=localStorage.getItem(key)==='1'}catch{}
 function apply(){
  const hidden=desktop.matches&&collapsed
  document.body.classList.toggle('sidebar-collapsed',hidden)
  button.setAttribute('aria-expanded',String(!hidden))
  button.title=hidden?'展開側邊欄':'收合側邊欄'
  button.setAttribute('aria-label',button.title)
 }
 button.onclick=()=>{
  collapsed=!collapsed
  try{localStorage.setItem(key,collapsed?'1':'0')}catch{}
  apply()
  window.dispatchEvent(new Event('resize'))
 }
 desktop.addEventListener('change',apply)
 apply()
}
setupSidebar()
$('#navigation').addEventListener('click',e=>{const b=e.target.closest('[data-nav]');if(!b||b.disabled)return;const n=navigation[Number(b.dataset.nav)];if(n?.view)navigate(n.view,state.project,undefined,n.section||'');});
$('#workspace-project').addEventListener('change',e=>navigate(state.view,e.target.value,'',state.section));
$('#history-version').addEventListener('change',e=>{state.version=e.target.value;load();});
document.addEventListener('click',e=>{
 for(const selector of ['.history-picker[open]','.context-source[open]']){
  const picker=$(selector);if(picker&&!picker.contains(e.target))picker.open=false;
 }
});
document.addEventListener('keydown',e=>{
 if(e.key!=='Escape'||!$('#backdrop').hidden)return;
 const picker=$('.history-picker[open],.context-source[open]');
 if(picker){picker.open=false;picker.querySelector('summary').focus();}
});
$('#month').addEventListener('change',e=>{if(window.ConstructionReports?.leave()===false){e.target.value=state.month;return}closeDrawer();state.definition='';state.month=e.target.value;state.explicitMonth=state.view==='overview';state.version='';state.history='';state.milestoneIntent='';state.returnTo='';load();});
$('#role')?.addEventListener('change',e=>{if(window.ConstructionReports?.leave()===false){e.target.value=state.role;return}state.role=e.target.value;try{if(!window.OfflineSchedule)localStorage.setItem('schedule-demo-role',state.role);}catch{}closeDrawer();load();});
content.addEventListener('input',e=>pages.get(state.view)?.input?.(e));
content.addEventListener('change',async e=>{try{const el=e.target;if(el.id==='publish-project'||el.id==='publish-month'){if(el.id==='publish-project'){const months=availableMonths(state.context,el.value);$('#publish-month').innerHTML=options(months,months.includes(state.month)?state.month:months.at(-1),month)}clearPreview();return;}if(el.id==='scope-project'){state.project=el.value;state.version='';state.milestoneIntent='';state.returnTo='';state.filters.crew='';if(state.ui.analysis)Object.assign(state.ui.analysis,{previousVersion:'',previousMonth:''});await load();return;}if(el.id==='scope-version'){state.version=el.value;await load();return;}await pages.get(state.view)?.change?.(e);}catch(error){notice(error.message,true);}});
async function click(e){const b=e.target.closest('[data-action]');if(!b||b.disabled)return;const action=b.dataset.action;
 if(action==='reload-page'){location.reload();return;}if(action==='retry'){await load();return;}if(action==='effective'){pages.get(state.view)?.recover?.();state.version='';if(!state.context?.months.includes(state.month))state.month=state.context?.months.at(-1)||'';if(!state.context?.projects.some(p=>p.id===state.project))state.project=state.context?.projects[0]?.id||'';if(!pages.has(state.view))state.view='overview';await load();return;}if(action==='open'){navigate('project',b.dataset.project,'');return;}if(action==='open-version'){state.month=b.dataset.month;navigate('project',b.dataset.project,b.dataset.version);return;}if(action==='history'){state.history=state.history===b.dataset.key?'':b.dataset.key;renderOverview(state.pageData);return;}
 if(action==='preview'){await previewPublication(b);return;}
 if(action==='cancel-publish'){clearPreview();$('[data-action=preview]').focus();return;}
 if(action==='confirm-publish'){await confirmPublication(b);return;}
 await pages.get(state.view)?.click?.(e,b,action);
}
content.addEventListener('click',e=>click(e).catch(error=>notice(error.message,true)));
async function submit(e){const form=e.target;if(!form.matches('form'))return;e.preventDefault();if(form.id==='publish-form')return;await pages.get(state.view)?.submit?.(e,form);}
content.addEventListener('submit',e=>submit(e).catch(error=>notice(error.message,true)));
$('#backdrop').addEventListener('click',e=>{if(e.target.id==='backdrop'||e.target.closest('[data-close]'))closeDrawer();});
$('#drawer').addEventListener('click',e=>click(e).catch(error=>notice(error.message,true)));
$('#drawer').addEventListener('submit',e=>{e.preventDefault();Promise.resolve(pages.get(state.view)?.submit?.(e,e.target)).catch(error=>notice(error.message,true));});
document.addEventListener('keydown',e=>{if($('#backdrop').hidden)return;if(e.key==='Escape')closeDrawer();if(e.key==='Tab'){const controls=$$('button:not(:disabled),a,input:not(:disabled),select:not(:disabled),textarea:not(:disabled)',$('#drawer')),first=controls[0],last=controls.at(-1);if(e.shiftKey&&(document.activeElement===first||document.activeElement===$('#drawer'))){e.preventDefault();last?.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus();}}});
window.ScheduleApp.syncURL=shell;
document.addEventListener('DOMContentLoaded',load);
})();
