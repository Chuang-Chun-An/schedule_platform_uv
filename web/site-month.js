"use strict";
(()=>{
const A=window.ScheduleApp;
const {state,esc,fmt,table,content,panel,api,post,params,can,notice,timestamp,options,heading,$}=A;
const editable=()=>!window.OfflineSchedule && can('publish');
const list=()=>editable()?post('/api/site/list'):Promise.resolve([]);
const label=p=>p.mode==='milestone'?'里程碑管理':p.mode==='platform'?'Project · Excel':'P6 · XER';
const button=(action,text,primary=false)=>`<button type="button" class="btn ${primary?'primary':''}" data-action="${action}">${text}</button>`;
const download=p=>`<a class="btn small" href="/api/export?${esc(params({project_id:p.project_id,month:p.month,version:p.version,contract:'v2'}))}">CSV ↓</a>`;
let activeSite='',draft=null,preview=null;
const hasReports=()=>!state.context.modules||state.context.modules.includes('reports');
function standardReports(project,kinds){
 const id=project.id,month=project.month;
 const active=project.effective_ref?.version??(project.is_effective?project.version:null);
 const selected=project.selected_ref?.version??project.version;
 const labels={overview:'重要里程碑',monthly:'三個月施工計畫',comparison:'前期差異',extensions:'展延案件與事件'};
 const source=esc(id)+'　'+esc(month)+'　當月有效版'+(active&&!window.OfflineSchedule?.reader?' v'+esc(active):'');
 const diff=active&&selected&&Number(selected)!==Number(active)?
  '<p class="report-warning">目前檢視的是歷史版 v'+esc(selected)+'。標準報表使用有效版 v'+esc(active)+'。</p>':'';
 return '<section class="standard-reports"><strong>'+source+'</strong>'+diff+
  kinds.map(key=>{
   const href='/api/report?'+params({id:key,project_id:id,month,contract:'v2'});
   return '<div class="report-row"><span>'+labels[key]+'</span><a class="btn small" href="'+esc(href+'&format=csv')+'">CSV ↓</a><a class="btn small" href="'+esc(href+'&format=html')+'" target="_blank" rel="noopener">列印／PDF</a></div>';
  }).join('')+'</section>';
}
function reportPanel(d){
 return hasReports()?'<p>標準報表採當月有效版，不套用畫面篩選。</p>'+
  standardReports(d,['overview','monthly','comparison']):'';
}
function openReports(){
 const pdf=state.view!=='extensions'&&window.ManagementPrint;
 const extension=state.view==='extensions';
 const items=state.view==='overview'?state.pageData.projects:[{id:state.project,month:extension?state.snapshot?.selected_ref?.month:state.month,
  selected_ref:state.snapshot?.selected_ref,effective_ref:state.snapshot?.effective_ref}];
 const types=state.view==='extensions'?['extensions']:['overview'];
 A.openDrawer(A.drawerTop('匯出')+'<h2 id="drawer-title">匯出</h2>'+
  (pdf?'<h3>目前畫面</h3><div class="site-line"><button class="btn primary" data-print-view="brief">單頁摘要 PDF</button><button class="btn" data-print-view="full">含附表 PDF</button></div>':'')+
  (extension?'<p>展延案件與事件依工程彙整。報表的時程對照採最新資料月份的有效版，案件保留各次分析基準。</p>':'')+
  (hasReports()?'<h3>標準報表</h3>'+items.map(p=>standardReports(p,types)).join(''):''));
 for(const b of $('#drawer').querySelectorAll('[data-print-view]'))b.onclick=()=>{
  A.closeDrawer();window.ManagementPrint.build(b.dataset.printView==='full');window.print();
 };
}
function tools(){
 if(state.view!=='extensions'||!hasReports())return;
 const b=document.createElement('button');
 b.id='page-reports';b.className='btn';b.textContent='匯出';
 if(!state.snapshot?.selected_ref){b.disabled=true;b.title='無法取得對照時程，暫時無法匯出'}
 $('.top-tools').prepend(b);b.onclick=openReports;
}
window.SiteMonthly={tools,reportPanel,openReports};
async function readFile(file,xml){
 if(!file?.size)throw Error('請選擇來源檔案');
 if(file.size>24000000)throw Error('檔案超過 24 MB，請檢查上傳來源');
 if(xml){
  const bytes=new Uint8Array(await file.arrayBuffer());
  return new TextDecoder(bytes[0]===255?'utf-16le':bytes[0]===254?'utf-16be':'utf-8',{fatal:true}).decode(bytes);
 }
 return new Promise((resolve,reject)=>{
  const reader=new FileReader();
  reader.onload=()=>resolve(reader.result.split(',')[1]);
  reader.onerror=()=>reject(Error('讀取檔案失敗，請重新選取'));
  reader.readAsDataURL(file);
 });
}
function siteForm(action,p={}){
 draft=null;
 const upgrade=action==='upgrade',creating=action==='create', onFile=action!=='settings';
 const title={upgrade:'升級為網圖管理',create:'建立工程',baseline:'更換獨立基準',revise:'修訂工作網圖',settings:'編輯工程設定'}[action];
 const hint={upgrade:'手動指定新管理點或保留歷史，切換後不可降級。',create:'里程碑管理免上傳網圖。Project 初次上傳 XML，P6 上傳獨立 0 版 XER。',baseline:'請上傳本工程核定的獨立網圖，核對工程與檔案後確認更換。已發布月版保留原基準。關閉視窗即取消。',revise:'增刪工項、調整日曆或前置關係時上傳修訂 XML。原基準維持不變。',settings:'管理里程碑按作業代碼識別。'}[action];
 A.openDrawer(A.drawerTop('工程設定')+`<h2 id="drawer-title">${title}</h2><p class="note">${hint}</p>
 <form id="site-setup" class="form-grid drawer-form" data-kind="${action}">
 <label class="field">工程代碼<input name="project_id" required value="${esc(p.id)}" ${creating?'':'readonly'}></label>
 <label class="field">原合約金額（未稅元）<input name="original" inputmode="decimal" value="${esc(p.original??'')}"></label>
 <label class="field">工程名稱<input name="name" required value="${esc(p.name)}"></label>
 ${!creating&&can('manage')?'<label class="field">Current 來源代碼<input name="current_project" required value="'+esc(p.current_project)+'"></label><label class="field">狀態<select name="active">'+options(['啟用','停用'],p.active?'啟用':'停用')+'</select></label>':''}
 <label class="field">負責人<input name="responsible" value="${esc(p.responsible)}"></label>
 <label class="field">管理模式<select name="mode">${options(creating?['platform','external','milestone']:upgrade?['platform','external']:[p.mode],p.mode,m=>m==='platform'?'Project XML':m==='milestone'?'里程碑管理':'P6 XER')}</select></label>
 ${onFile?'<label class="field span-all">來源檔案<input required name="upload" type="file" accept=".xml,.xer"></label>':''}
 ${upgrade?'<label class="field">生效月份<input type="month" required name="switch"></label>':''}
 <div class="span-all" id="point-list"></div>
 <div class="span-all" id="site-options"></div><div class="span-all"><button class="btn primary" type="submit">檢查設定與工項</button></div></form>`);
 const form=$('#site-setup');
 const points=$('#point-list');
 const addPoint=(m={})=>{
  const row=document.createElement('div');
  row.className='point-entry';
  row.innerHTML=`<input placeholder="代碼" required aria-label="里程碑代碼" value="${esc(m.id)}" ${m.id?'readonly':''}>
  <input placeholder="里程碑名稱" required aria-label="里程碑名稱" value="${esc(m.label)}">
  <input type="date" required aria-label="核定日期" value="${esc(m.approved)}" ${m.id?'readonly':''}>
  <button type="button" class="btn small" title="上移">↑</button>${m.id?'':'<button type="button" class="btn small" title="移除">×</button>'}`;
  row.querySelector('button').onclick=()=>{if(row.previousElementSibling?.classList.contains('point-entry'))row.previousElementSibling.before(row);form.dispatchEvent(new Event('input'))};
  if(!m.id)row.lastChild.onclick=()=>{row.remove();form.dispatchEvent(new Event('input'))};
  points.append(row);
 };
 const drawPoints=()=>{
  points.replaceChildren();
  if(form.elements.mode.value!=='milestone')return;
  points.innerHTML='<h3>核定里程碑</h3><p class="note">依序輸入代碼、名稱、核定日期。既有日期由展延核定更新。</p><button type="button" class="btn">＋ 新增里程碑</button>';
  points.querySelector('button').onclick=()=>{addPoint();form.dispatchEvent(new Event('input'))};
  (p.points||[{}]).forEach(addPoint);
 };
 drawPoints();
 if(onFile){
  const field=form.elements.upload;
  const hint=document.createElement('small');
  field.after(hint);
  const show=()=>{
   drawPoints();
   const manual=form.elements.mode.value==='milestone';
   field.disabled=manual;field.closest('label').hidden=manual;
   field.closest('label').style.display=manual?'none':'';
   const xml=form.elements.mode.value==='platform';
   field.value='';field.accept=xml?'.xml':'.xer';
   hint.textContent=xml?'Project XML · 單一等長週曆、整工作日，不支援例外日或資源指派':'P6 XER · 請選擇本工程的獨立 0 版';
  };
  form.elements.mode.onchange=show;show();
 }
 form.oninput=e=>{
  if($('#site-options').contains(e.target))return;
  draft=null; $('#site-options').replaceChildren();
  form.querySelector('[type=submit]').textContent='檢查設定與工項';
 };
 if(!onFile)form.requestSubmit();
}
async function saveSetup(e,form){
 if(form.id!=='site-setup')return;
 const btn=form.querySelector('[type=submit]');
 btn.disabled=true;
 try{
  const {project_id,name,responsible,mode}=Object.fromEntries(new FormData(form));
  const upload=form.elements.upload?.files[0];
  const action=form.dataset.kind;
  if(!draft){
   const v={action,project_id,name,responsible,mode,original:form.elements.original.value};
   if(action==='upgrade')v.switch=form.elements.switch.value;
   if(mode==='milestone')v.points=[...form.querySelectorAll('.point-entry')].map(row=>{
    const [id,label,approved]=[...row.querySelectorAll('input')].map(x=>x.value.trim());
    return {id,label,approved};
   });
   if(upload){
    if(!upload.name.toLowerCase().endsWith(mode==='platform'?'.xml':'.xer'))throw Error('請選擇符合網圖來源的副檔名');
    v.content=await readFile(upload,mode==='platform');v.file=upload.name;
   }
   const r=await post('/api/site/setup',v);
   if(!form.isConnected||project_id!==form.elements.project_id.value||mode!==form.elements.mode.value||
      (upload&&upload!==form.elements.upload.files[0]))return;
   const c=r.changes;
   const lines=[['新增',c.added],['移除',c.removed],['內容或關係變更',c.changed],['新增工項／無基準對應',c.unmatched]];
   $('#site-options').innerHTML=`<div class="note">${action==='baseline'?'待確認　'+esc(project_id)+' ／ '+esc(upload.name)+'<br>':''}共 ${Object.keys(r.activities).length} 筆工項 ${c.calendar_changed?'・日曆變更':''}
    ${lines.filter(x=>x[1].length).map(([k,ids])=>`<details><summary>${k} ${ids.length} 筆</summary>${esc(ids.join('、'))}</details>`).join('')}</div>`+
    window.Onboarding.fields({depth:2,department:mode==='platform'?'建築':'土木',...r.settings},mode);
   const upgrading=action==='upgrade';
   window.Onboarding.picker(upgrading?{}:r.settings,r.activities);
   if(mode==='milestone'){
    form.elements.depth.disabled=true;form.elements.depth.closest('label').remove();
   }
   if(upgrading){
    const area=$('#site-options');
    area.insertAdjacentHTML('beforeend','<h3>手動對應至新管理清單</h3>'+r.settings.points.map(m=>
     `<label class="field">${esc(m.id)} ${esc(m.label)}<select required data-old="${esc(m.id)}"></select></label>`).join(''));
    const refresh=()=>area.querySelectorAll('[data-old]').forEach(s=>{
     const old=s.value;
     s.innerHTML='<option value="">請指定</option><option value=":history:">只保留歷史</option>'+options($('#milestone-picker').selected,old,id=>id+' '+r.activities[id]);
     s.value=old;
    });
    $('#milestone-picker').addEventListener('change',refresh);refresh();
   }
   draft={...v,confirmation:r.confirmation};
   btn.textContent={upgrade:'確認升級',create:'確認建立工程',baseline:'確認更換基準',revise:'確認套用網圖修訂',settings:'保存設定'}[action];
  }else{
   const v=window.Onboarding.selection(form,mode);
   delete v.upload;
   if(action==='upgrade')v.mapping=Object.fromEntries([...form.querySelectorAll('[data-old]')].map(s=>[s.dataset.old,s.value===':history:'?null:s.value]));
   if(v.active)v.active=v.active==="啟用";
   const r=await post('/api/site/setup',{...v,...draft});
   activeSite=r.id;A.closeDrawer();draft=null;
   notice('已保存 '+r.id+'，可至月度資料更新上傳月報。',false,5500);await A.load();
  }
 }finally{btn.disabled=false}
}
function settings(d){
 const projects=editable()?d.sites:d.projects;
 const last=p=>d.publications.filter(v=>v.project_id===p.id&&v.is_effective).sort((a,b)=>b.month.localeCompare(a.month))[0];
 const lastLabel=p=>last(p)?esc(last(p).month)+' · v'+last(p).version:'<span class="badge">尚未發布</span>';
 const actions=p=>editable()?(p.active?'<button class="btn primary small" data-action="go-month" data-pid="'+esc(p.id)+'">填報月報</button> ':'')+['settings',p.mode==='milestone'?'upgrade':'baseline',...(p.mode==='platform'?['revise']:[])].map((kind,i)=>
  `<button class="btn small" data-action="setup" data-kind="${kind}" data-pid="${esc(p.id)}">${kind==='upgrade'?'升級網圖':['設定','換基準','修訂 XML'][i]}</button>`).join(' '):'唯讀';
 content.innerHTML=heading('工程管理','工程設定',editable()?'維護所屬工程、工作網圖及獨立基準。':'目前可查閱已發布工程。',editable()?button('create','＋ 建立工程',true):'')+
 (editable()?'<div class="site-guide"><strong>新工程</strong><span>① 選擇管理模式及基準</span><span>② 選擇里程碑</span><span>③ 按月填報及發布</span></div>':'')+
 panel('工程清單',table(['工程','工程處','來源與月報','最終里程碑','負責人','最近發布','狀態','操作'],projects.map(p=>[
  `<b>${esc(p.id)}</b><small class="block">${esc(p.name)}</small>`,esc(p.department),label(p),esc(p.final||'待指定'),esc(p.responsible||'—'),lastLabel(p),p.active?'啟用':'停用',actions(p)]),'尚無所屬工程，請先建立工程'))+
 (editable()?'<p class="note">月報請至月度資料更新。換基準只影響之後的比較，修訂 XML 只更新工作網圖。</p>':'')+
 (can('manage')&&!window.OfflineSchedule?`<details class="site-admin"><summary>平台管理　／　發行離線查閱版、備份與操作紀錄</summary>
 ${window.DemoExport?.panel()||''}${window.PlatformBackup.panel(d)}
 ${panel('平台操作紀錄',table(['時間','操作','工程','操作人','內容'],d.audit.slice(0,100).map(l=>[timestamp(l.created_at),esc(l.action),esc(l.project_id),esc(l.operator),`<details><summary>檢視</summary>${window.PlatformBackup.describe(l.detail)}</details>`])))} </details>`:'');
}
A.register('management',{
 load:async()=>({publications:(await api('/api/sources')).publications,...((can('manage')&&!window.OfflineSchedule)?await api('/api/management'):{projects:state.context.projects}),sites:await list()}),
 render:settings,submit:saveSetup,click:async(e,b,action)=>{
  if(action==='go-month'){dataTab='schedule';activeSite=b.dataset.pid; A.navigate('data');return;}
  if(action==='create')return siteForm('create');
  if(action==='setup')return siteForm(b.dataset.kind,state.pageData.sites.find(p=>p.id===b.dataset.pid));
  await window.PlatformBackup.click(e,b,action);
  if($('.site-admin'))$('.site-admin').open=true;
 }
});
function historyTable(d){
 const render=()=>{
  const pid=$('#history-site').value;
  $('#site-history').innerHTML=table(['工程／月份','版本','工項','發布時間／操作人','當期來源／基準','查閱與下載'],d.publications.filter(p=>!pid||p.project_id===pid).map(p=>[
    `<b>${esc(p.project_id)}</b><small class="block">${esc(p.month)}</small>`,
    `v${p.version} <span class="badge ${p.is_effective?'teal':''}">${p.is_effective?'有效':'歷史'}</span>`,A.num(p.activity_count),
    `${timestamp(p.published_at)}<small class="block">${esc(p.published_by||'—')}</small>`,
    `${esc(p.source_file)}<small class="block">基準　${esc(p.baseline_file||'—')} ${esc(p.baseline_id?.slice(0,8))}</small><small class="block">${esc(p.publish_note)}</small>`,
    `<button class="btn small" data-action="open-version" data-project="${esc(p.project_id)}" data-month="${esc(p.month)}" data-version="${p.version}">開啟</button> ${download(p)}`
  ]));
 };
 $('#history-site').onchange=render;render();
}
function resetPreview(){
 preview=null;$('#month-check').replaceChildren();
}
function gridKeys(node){
 const cells=()=>[...node.querySelectorAll('tbody tr')].filter(r=>r.getClientRects().length).map(r=>[...r.querySelectorAll('input:not([readonly])')]);
 node.onkeydown=e=>{
  if(!e.target.matches('input'))return;
  const delta={ArrowDown:[1,0],Enter:[1,0],ArrowUp:[-1,0],ArrowLeft:[0,-1],ArrowRight:[0,1]}[e.key];
  if(!delta||e.altKey||e.ctrlKey)return;
  const rows=cells(),i=rows.findIndex(r=>r.includes(e.target));
  if(i<0)return;
  e.preventDefault(); rows[i+delta[0]]?.[rows[i].indexOf(e.target)+delta[1]]?.focus();
 };
 node.onpaste=e=>{
  const rows=cells(),i=rows.findIndex(r=>r.includes(e.target));
  if(i<0)return;
  e.preventDefault();
  const j=rows[i].indexOf(e.target),changes=[];
  for(const [y,line] of e.clipboardData.getData('text/plain').replace(/\r/g,'').replace(/\n$/,'').split('\n').entries()){
   for(const [x,value] of line.split('\t').entries()){
    const c=rows[i+y]?.[j+x];
    if(!c||c.hasAttribute("data-confirm"))return notice('貼上範圍超出可編輯欄位');
    let v=value.trim();
    if(c.type==='date'&&v){
     v=v.split(/[\/.-]/).map(s=>s.padStart(2,'0')).join('-');
     const trial=c.cloneNode();trial.value=v;if(!trial.value)return notice('請使用年/月/日');
    }
    if(c.type==='checkbox'&&!['是','否','1','0',''].includes(v))return notice('完成欄請輸入是或否');
    changes.push([c,v]);
   }
  }
  for(const [c,v] of changes){
   if(c.type==='checkbox')c.checked=['是','1'].includes(v);else c.value=v;
   c.dispatchEvent(new Event('input',{bubbles:true}));
  }
 };
}
function manualForm(f,p,month,d){
 const holder=$('#site-fields');
 holder.innerHTML=`<label class="field">月份<input name="month" type="month" value="${esc(month)}"></label><div id="manual-editor"></div>`;
 const slot=$('#manual-editor');
 $('#site-status').textContent=p.name+'　里程碑填報';
 $('#site-help').textContent='按日期、完成、備註貼上。已完成請填實際日期，未完成請填預估日期。';
 f.oninput=null; resetPreview();
 let seq=0;
 const read=async()=>{
  const id=++seq,key={project_id:p.id,month:f.elements.month.value};
  if(p.switch&&key.month>=p.switch)return monthForm(d,key.month);
  slot.textContent='讀取中…';
  try{
   const d=await post('/api/site/points',{...key,action:'read'});
   if(!slot.isConnected||seq!==id)return;
   const row=(r,i)=>[esc(r.id+' '+r.label),esc(r.approved),esc(r.prior||'—'),
    `<input type="date" data-row="${i}" value="${esc(r.finish)}">`,
    `<input type="checkbox" aria-label="完成" ${r.done?'checked':''}>`,
    `<input aria-label="備註" value="${esc(r.note)}">`];
   const block=b=>table(['里程碑','核定日','上月日期','預估／實際完成','完成','備註'],d.rows.flatMap((r,i)=>r.done===b?[row(r,i)]:[]),'無項目');
   slot.innerHTML=`<label>截止日 <input type="date" value="${d.cutoff}" id="point-cut"></label>
    ${d.stale?'舊草稿依據已改變，請重新核對。':''}${block(false)}
    <details><summary>已完成 ${d.rows.filter(r=>r.done).length} 項</summary>${block(true)}</details>
    <div class="site-line"><button type="button" class="btn" id="point-draft">儲存草稿</button>
    <button type="button" class="btn primary" id="point-check">檢核與預覽</button></div><div id="point-result" aria-live="polite"></div>`;
   gridKeys(slot);
   const result=$('#point-result');
   let edit=0;
   slot.oninput=()=>{edit++;result.replaceChildren()};
   async function save(action,confirmation){
    const stamp=edit;
    const rows=d.rows.map((r,i)=>{
     const [date,done,note]=slot.querySelector('[data-row="'+i+'"]').closest('tr').querySelectorAll('input');
     return {...r,finish:date.value,done:done.checked,note:note.value};
    });
    try{
     const data=await post('/api/site/points',{...key,token:d.token,cutoff:$('#point-cut').value,rows,action,confirmation});
     if(!slot.isConnected||seq!==id)return;
     if(action==='publish'){notice('已發布 v'+data.version,false);await A.load();return}
     if(action==='draft'){d.token=data.token;result.textContent=stamp===edit?'草稿已儲存':'仍有異動未儲存';return}
     if(stamp!==edit)return;
     result.innerHTML=table(['里程碑','完成日期','偏差（日）','月變（日）'],data.rows.map(x=>[esc(x.label),esc(x.finish),x.variance??'—',x.change??'—']))+'<button type="button" class="btn primary">確認發布</button>';
     result.querySelector('button').onclick=()=>save('publish',data.confirmation);
    }catch(err){result.textContent=err.message}
   }
   $('#point-draft').onclick=()=>save('draft');
   $('#point-check').onclick=()=>save('preview');
  }catch(err){if(seq===id)slot.textContent=err.message}
 };
 f.elements.month.onchange=read;read();
}
function monthForm(d,selected){
 const f=$('#site-month');
 const project=f.elements.project_id.value;
 activeSite=project;
 const p=d.sites.find(p=>p.id===project);
 const platform=p.mode==='platform';
 const published=d.publications.filter(x=>x.project_id===project&&x.is_effective).sort((a,b)=>b.month.localeCompare(a.month));
 const latest=selected||published[0]?.month;
 tracking(latest||state.month||new Date().toISOString().slice(0,7));
 f.oninput=resetPreview;
 const picker=$('#history-site');
 picker.value=published.length?project:'';picker.onchange();
 if(p.mode==='milestone'||p.switch&&trackMonth<p.switch)return manualForm(f,p,trackMonth,d);
 $('#site-fields').innerHTML=`<label class="field">月份<input type="month" required name="month" value="${esc(latest||state.month)}"></label>
 <label class="field">截止日<input type="date" name="cutoff" aria-label="截止日"></label>
 ${platform?button('template','下載 Excel 範本'):''}
 <label class="field">上傳${platform?' Excel 月報':' P6 XER'}<input type="file" name="upload" accept="${platform?'.xlsx':'.xer'}" required></label>
 <label class="field">發布備註<input name="note" maxlength="2000" placeholder="選填"></label>
 <button type="submit" class="btn primary">${platform?'檢核與試排':'檢核與預覽'}</button>`;
 $('#site-help').textContent=platform?'先選月份及截止日，再下載本工程範本。預定日期唯讀，回傳後可預覽里程碑。':'採用 P6 原排程。請選擇同案、同月份 XER，資料日期以原檔為準。';
 f.elements.month.onchange=()=>{
  const m=f.elements.month.value;
  if(m&&p.switch&&m<p.switch)return monthForm(d,m);
  const active=published.find(x=>x.month===m);
  const mode=active?'重發 · 現行 v'+active.version:latest&&m<latest?'歷史補報 · 須核對前後期':'首次發布';
  $('#site-status').textContent=p.id+'　'+p.name+'　／　'+mode;
  f.elements.upload.value='';resetPreview();
  if(m)f.elements.cutoff.value=new Date(Date.parse(m+'-01T00:00:00Z')+32*86400000).toISOString().slice(0,7)+'-01';
  if(m)f.elements.cutoff.value=new Date(Date.parse(f.elements.cutoff.value)-86400000).toISOString().slice(0,10);
 };
 f.elements.month.onchange();
 resetPreview();
}
let trackMonth='';
async function tracking(month){
 const slot=$('#tracking-body');
 if(!slot||!month)return;
 const ticket=slot.dataset.ticket=String(Number(slot.dataset.ticket||0)+1);
 trackMonth=month;$('#tracking-month').value=month;
 slot.textContent='查詢中…';
 try{
  const rows=await post('/api/site/tracking',{action:'read',month});
  if(!slot.isConnected||slot.dataset.ticket!==ticket)return;
  const receipt=r=>r?`<b>已發布 v${r.version}</b><small class="block">${esc(r.operator||'未記錄')} ${timestamp(r.at)}</small>`:'待更新';
  function sources(raw){
   return raw.map(source=>{
    const flagged=source.issues.map(r=>r[2]+' '+r[3]).join('、');
    const corrections=source.corrections.map(r=>r[2]+' 核定日依展延統計 H 欄由 '+r[3]+' 校正為 '+r[4]).join('、');
    return `<details><summary>原表 ${source.rows.length} 列 ${flagged?'· 待核':''}</summary>${esc(source.file)}<p>${esc(flagged||corrections)}</p>
    ${source.rows.map(r=>`<details><summary>${esc(r.sheet)} · ${r.row} ${esc(r.group||'')}</summary>
     ${r.values.map((value,i)=>value==null?'':`<div>${String.fromCharCode(65+i)}${r.row}　${esc(value)}</div>`).join('')}</details>`).join('')}</details>`;
   }).join('')||'—';
  }
  slot.innerHTML=table(['工程','時程','基本資料','追蹤備註','舊表依據'],rows.map((r,i)=>[
   esc(r.id)+(r.unassigned?' · 待選版':''),receipt(r.schedule),receipt(r.figures),r.unassigned?'—':
   `<input aria-label="${esc(r.id)} 備註" value="${esc(r.notes[0]?.note||'')}"><button class="btn" data-note="${i}">儲存</button><span role="status"></span>
    <details><summary>紀錄 ${r.notes.length}</summary>${r.notes.map(n=>`<p>${timestamp(n.at)} ${esc(n.operator)}　${esc(n.note)}</p>`).join('')}</details>`,sources(r.sources)]));
  for(const button of slot.querySelectorAll('[data-note]'))button.onclick=async()=>{
   const cell=button.closest('td'),r=rows[button.dataset.note],note=cell.querySelector('input').value;
   button.disabled=true;
   try{
    const saved=await post('/api/site/tracking',{action:'note',month,id:r.id,revision:r.notes[0]?.revision||0,note});
    r.notes.unshift(saved);
    cell.querySelector('span').textContent='已儲存';
    cell.querySelector('details').insertAdjacentHTML('beforeend',`<p>${timestamp(saved.at)} ${esc(saved.operator)}　${esc(note)}</p>`);
    cell.querySelector('summary').textContent='紀錄 '+r.notes.length;
   }catch(e){cell.querySelector('span').textContent=e.message}finally{button.disabled=false}
  };
 }catch(e){if(slot.dataset.ticket===ticket)slot.textContent=e.message}
}
let dataTab='schedule',figureMonth='';
const fields=['edition','original','adjustment','amount','construction','cost'];
function figures(d){
 const slot=$('#figure-body'),input=$('#figure-month');
 const key={month:input.value};
 figureMonth=input.value;tracking(figureMonth);
 slot.textContent='載入中…';
 post('/api/site/figures',{...key,action:'read'}).then(data=>{
  if(!slot.isConnected||input.value!==key.month)return;
  const history=data.flatMap(r=>r.versions.map(h=>[esc(r.id),h.month,'v'+h.version,...fields.map(k=>esc(h[k]??'—')),esc(h.total??'—'),esc(h.remaining??'—'),esc(h.source||'平台彙整'),esc(h.operator),timestamp(h.at)]));
  const columns=['版次','原合約（元）','物調（元）','合約金額（元）','施工 %','成本 %'];
  slot.innerHTML=table(['確認','工程','狀態',...columns,'合計（元）','未執行（元）'],data.map((r,i)=>[
    `<input type="checkbox" aria-label="確認 ${esc(r.id)}" data-confirm="${i}">`,esc(r.id),r.draft?'草稿':r.published?'已發布':r.source.month?'沿用 '+r.source.month:'待更新',
    ...fields.map(k=>`<input class="figure-cell" ${k==="original"?"readonly":""} aria-label="${esc(r.id)} ${k}" value="${esc(r.source[k]??'')}">`),'<output>—</output>','<output>—</output>']))+
    '<div class="site-line"><button class="btn" id="fig-draft">儲存勾選草稿</button><button class="btn primary" id="fig-publish">確認發布勾選列</button><span id="fig-msg" role="status"></span></div>'+
    '<details><summary>歷史版本及來源</summary>'+table(['工程','月份','發布版',...columns,'合計','未執行','來源','更新人','時間'],history)+'</details>';
  gridKeys(slot);
  const rows=[...slot.querySelectorAll('[data-confirm]')].map((c,i)=>{
   const row=c.closest('tr'),cells=[...row.querySelectorAll('.figure-cell')];
   const calc=()=>{
    const [a,b,p]=cells.slice(2,5).map(el=>el.value.trim()?Number(el.value.replace(/[,％%]/g,'')):NaN);
    const [total,remaining]=row.querySelectorAll('output');
    total.value=Number.isFinite(a+b)?(a+b).toLocaleString('zh-TW',{maximumFractionDigits:2}):'—';
    remaining.value=Number.isFinite(b*p)?(b*(1-p/100)).toLocaleString('zh-TW',{maximumFractionDigits:2}):'—';
   };
   calc();
   cells.forEach(x=>x.oninput=()=>{x.classList.toggle('changed',x.value!==x.defaultValue);c.checked=true;calc()});
   return {c,values:()=>({id:data[i].id,token:data[i].token,...Object.fromEntries(fields.map((k,j)=>[k,cells[j].value]))})};
  });
  for(const action of ['draft','publish'])$('#fig-'+action).onclick=async e=>{
   if(rows.some(r=>!r.c.checked&&r.c.closest('tr').querySelector('.changed'))&&!confirm('未勾選的異動將捨棄，繼續嗎？'))return;
   const selected=rows.filter(r=>r.c.checked).map(r=>r.values());
   if(!selected.length)return notice('請勾選工程');
   if(action==='publish'&&!confirm(key.month+' 確認發布 '+selected.map(r=>r.id).join('、')+'？'))return;
   const button=e.currentTarget;button.disabled=true;
   try{await post('/api/site/figures',{...key,action,rows:selected});if(slot.isConnected){notice(action==='draft'?'已存草稿':'已發布基本資料',false);figures(d)}}
   catch(err){slot.querySelector('#fig-msg').textContent=err.message}
   finally{button.disabled=false}
  };
 }).catch(err=>slot.textContent=err.message);
}
function monthly(d){
 preview=null;
 const writable=editable()&&d.sites.length;
 if(!editable())dataTab='schedule';
 const tabs=editable()?`<div class="site-line update-tabs"><button type="button" class="btn ${dataTab==='schedule'?'primary':''}" id="tab-schedule">時程更新</button><button type="button" class="btn ${dataTab==='figures'?'primary':''}" id="tab-figures">基本資料更新</button></div>
 <details class="monthly-tracking"><summary>逐標更新狀態與備註</summary><label>查閱月份 <input type="month" id="tracking-month"></label><div id="tracking-body"></div></details>`:'';
 const bind=()=>{
  if(!editable())return;
  $('#tracking-month').onchange=e=>tracking(e.target.value);
  for(const k of ['schedule','figures'])$('#tab-'+k).onclick=()=>{dataTab=k;monthly(d)};
 };
 if(dataTab==='figures'){
  content.innerHTML=heading('月報管理','月度資料更新','按標案確認後發布，金額不含營業稅。')+tabs+
   panel('全處基本資料',`<label>月份 <input type="month" id="figure-month" value="${esc(figureMonth||state.month||new Date().toISOString().slice(0,7))}"></label>
   <p class="note">合約金額採施工進度計算分母，不含物調。百分比請填 82.12 或 82.12%。</p><div id="figure-body"></div>`);
  bind();$('#figure-month').onchange=()=>figures(d);figures(d);return;
 }
 const chosen=d.sites.find(p=>p.id===activeSite)?.id||state.project;
 content.innerHTML=heading('月報管理','月度資料更新',writable?'選擇工程及月份，上傳後先檢查里程碑。確認發布才會更新總覽。':editable()?'請先在工程設定建立工程。':'查閱已發布的月份與歷史版本。')+
 tabs+(writable?panel('① 選擇工程及上傳資料','<div id="site-status" class="site-status"></div>'+`<form id="site-month" class="site-line"><label class="field">工程<select name="project_id">${options(d.sites,chosen,p=>p.id+' · '+label(p))}</select></label><div id="site-fields"></div></form><p id="site-help" class="note"></p><div id="month-check" aria-live="polite"></div>`):'')+
 '<div id="publication-history">'+panel('發布紀錄','<div id="site-history"></div>',`<select id="history-site" aria-label="篩選發布工程"><option value="">全部工程</option>${options(d.projects,'',p=>p.id+'　'+p.name)}</select>`)+'</div>';
 historyTable(d);bind();
 if(writable){
  const slot=document.createElement('div');
  slot.id='pending-result';
  content.prepend(slot);
  const saved=readPending();
  if(saved)pendingMessage(saved);
 }
 if(!writable)return;
 const f=$('#site-month');
 f.addEventListener('change',e=>{if(e.target.name==='month')tracking(e.target.value)});
 f.elements.project_id.onchange=()=>monthForm(d);
 f.oninput=resetPreview;
 monthForm(d);
}
const receiptKey=()=> 'site-receipt-'+state.role;
function readPending(){
 try{return JSON.parse(sessionStorage.getItem(receiptKey()))}catch{return null}
}
function pendingMessage(v){
 const el=$('#pending-result');
 if(!el)return;
 el.innerHTML='<div class="site-receipt">'+esc(v.project_id+' '+v.month)+'　發布結果待確認，請先查詢，避免重複送出。 '+button('receipt','查詢發布結果')+'</div>';
}
async function checkReceipt(v){
 const target=$('#pending-result');
 if(!target)return;
 try{
  const r=await post('/api/site/receipt',v);
  if(!target.isConnected)return;
  if(r.found){
   sessionStorage.removeItem(receiptKey());
   notice(v.project_id+' '+v.month+' 已發布 v'+r.version+(r.active?'（有效）':'（已被新版取代）'),false,9000);
   await A.load();
  }else{
   target.innerHTML='<div class="site-receipt">'+esc(v.project_id+' '+v.month)+'　尚未查到提交紀錄。請稍後重查，或重新檢核檔案。 '+button('receipt','重新查詢')+'</div>';
  }
 }catch{pendingMessage(v)}
}
function uploadError(error){
 $('#month-check').innerHTML=`<p class="error" role="alert">${esc(error.message)}</p>`;
}
async function checkMonth(e,f){
 if(!f.elements.upload)return;
 const btn=f.querySelector('[type=submit]');
 resetPreview();btn.disabled=true;
 try{
  const body=Object.fromEntries(new FormData(f)),file=f.elements.upload.files[0];
  $('#month-check').textContent='正在核對來源及里程碑…';
  delete body.upload;
  body.file=file.name;body.content=await readFile(file,false);
  const r=await post('/api/site/month',body);
  if(!f.isConnected||body.project_id!==f.elements.project_id.value||body.note!==f.elements.note.value||file!==f.elements.upload.files[0]||body.month!==f.elements.month.value||body.cutoff!==f.elements.cutoff.value)return;
  preview={...body,confirmation:r.confirmation};
  $('#month-check').innerHTML=`<div class="site-check"><h3>${esc(r.project_id)}　${esc(r.month)}　${r.version===1?'首次發布':'重新發布'} v${r.version} · 尚未生效</h3>
   <p class="site-version">${r.active_version?'現行 v'+r.active_version:'尚無有效版'} → 預計 v${r.version}　${r.active_version?'新增 '+r.added+' 筆 · 移除 '+r.removed+' 筆':''}</p>
   ${r.gap_basis.length?'<p class="site-receipt">歷史補報依據　'+r.gap_basis.map(x=>esc(x.month)+' v'+x.version).join(' ／ ')+'。後續月報及工作網圖維持原狀。</p>':''}
   <p>截止日 ${esc(body.cutoff)}　／　${esc(r.file)}　／　資料日 ${fmt(r.data_date)}　／　基準 ${esc(r.baseline)} · ${esc(r.baseline_id.slice(0,8))}</p>
   <p>${r.quality.summary.activity_count} 筆工項　／　${r.milestones.length} 個里程碑　／　新增工項（無基準對應） ${r.new_count} 筆</p>
   ${table(['里程碑','獨立基準','現行版','本次預覽','較現行（日）','較上月（日）','較基準（日）'],r.milestones.map(m=>[esc(m.id+' '+m.name),fmt(m.reference_date),fmt(m.previous_date),fmt(m.current_date),A.num(m.monthly_change_days),A.num(m.prior_change_days),A.num(m.schedule_variance_days)]))}
   <details><summary>WBS 完成日比較 · ${r.prior_ref?esc(r.prior_ref.month)+' v'+r.prior_ref.version:'上月無正式版'} · ${r.wbs_changes.length} 組</summary>
   ${table(['WBS','上月完成','本次完成','較上月（日）'],r.wbs_changes.map(w=>[esc(w.path),fmt(w.prior_finish),fmt(w.finish),w.reason?esc(w.reason):A.num(w.change_days)]))}
   </details>
   <p>正值為提前，負值為落後。確認後才會生效。</p><details><summary>品質檢查 · ${r.quality.summary.warnings} 項警告</summary>${A.quality(r.quality)}</details>
   <p>${r.version>1?'只替換該月有效版，保留原版紀錄。':'發布後總公司即可查閱。'}</p>
   ${button('cancel-month','取消')} ${button('publish-month','確認發布',true)}</div>`;
 }catch(err){uploadError(err)}finally{btn.disabled=false}
}
async function act(e,b,action){
 if(action==='receipt'&&readPending())return checkReceipt(readPending());
 if(action==='cancel-month')return resetPreview();
 if(!['template','publish-month'].includes(action))return;
 b.disabled=true;
 try{
  if(action==='template'){
   const {project_id,month,cutoff}=Object.fromEntries(new FormData($('#site-month')));
   const r=await fetch('/api/site/template',{method:'POST',headers:{'X-Demo-Role':state.role,'Content-Type':'application/json'},body:JSON.stringify({project_id,month,cutoff})});
   if(!r.ok)throw Error((await r.json()).error);
   const a=document.createElement('a');a.href=URL.createObjectURL(await r.blob());
   a.download=project_id+'-'+month+'-月度填報.xlsx';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),60000);
   resetPreview();return;
  }
  if(!preview)return;
  const v=preview;preview=null;
  const key=receiptKey();
  const ref={project_id:v.project_id,month:v.month,confirmation:v.confirmation};
  sessionStorage.setItem(key,JSON.stringify(ref));
  $('#month-check').textContent='正在確認發布，請勿重複送出…';
  let r;
  try{r=await post('/api/site/month',v)}
  catch(error){
   if(!$('#month-check')||key!==receiptKey())return;
   uploadError(error);pendingMessage(ref);await checkReceipt(ref);return;
  }
  sessionStorage.removeItem(key);
  if(key!==receiptKey())return;
  notice(v.project_id+' '+v.month+' v'+r.version+' 已發布，已保留歷史版本。',false,6000);
  await A.load();
 }catch(err){uploadError(err)}finally{b.disabled=false}
}
A.register('data',{load:async()=>({...await api('/api/sources'),sites:await list()}),render:monthly,submit:checkMonth,click:act});
})();
