"use strict";
window.ActivityDetails=(()=>{
 const A=window.ScheduleApp,R=window.ScheduleReading;
 const {state,esc,fmt,num,amount,delta,table,params,api}=A;
 const tabs=['一般','狀態','關係','歷史紀錄','P6 記事本','團隊記事本'];
 if(window.OfflineSchedule?.reader)tabs.pop();
 let tab=1, height=264, bookHeight=430, expanded=false, current=null, project='', topic='', originalTopic='', sequence=0;
 const drafts=new Map();
 const host=()=>document.getElementById('activity-details');
 const pairs=items=>`<dl class="ad-pairs">${items.map(([k,v])=>`<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>`;
 function general(a,d){
  const w=d.wbs_nodes?.find(n=>n.path===a.wbs);
  const names=w?.name_source;
  const source=names?(names.sheet==='TASK'?names.file+' / TASK.wbs_name':names.kind==='hierarchy'?names.file+' / '+names.sheet+' 第 '+names.row+' 列':[names.month,names.file,names.sheet].filter(Boolean).join(' / ')):w?.scope_note?'依新增工項判讀':'未提供';
  return `<div class="ad-grid">${pairs([['作業 ID',esc(a.id)],['作業名稱',esc(a.name)],['作業類型',esc(a.task_type||'—')],['工班分配',esc(a.crew||'—')],['狀態',A.badge(a.status)]])}
  ${pairs([['WBS',esc(a.wbs)],['WBS 名稱',esc(w?.name||w?.scope_note||w?.name_reason||'—')],['名稱出處',esc(source)],['里程碑標籤',esc(a.milestone_tags?.join('、')||'—')]])}
  ${pairs([['工程',esc(d.id)],['月版',esc(d.month)+' v'+d.version],['資料日',fmt(d.data_date)],['來源檔',esc(d.source_file||'—')]])}</div>`
 }
 function status(a,d){
  const c=R.comparison(a),remaining=R.remaining(a,d.data_date);
  return `<div class="ad-grid ad-status">
   <section><h4>工期與進度</h4>${pairs([['原始工期',amount(a.original_duration)],['實際',amount(a.actual_duration)],['剩餘',amount(a.remaining_duration)],['進度',a.percent==null?'—':num(a.percent)+'%']])}</section>
   ${table(['日期','開始','完成'],[['當期',fmt(a.start),fmt(a.finish)],['實際',fmt(a.actual_start),fmt(a.actual_finish)],[a.baseline_issue?'原基準（異常）':'獨立基準',fmt(a.source_baseline_start||a.baseline_start),fmt(a.source_baseline_finish||a.baseline_finish)],['剩餘',fmt(remaining?.start),fmt(remaining?.end)]])}
   <section><h4>時程比較 <button class="ad-help" aria-expanded="false" aria-controls="ad-explanation" aria-label="時程判讀說明">?</button></h4>${pairs([[c.kind==='start'?'起點差':'完成差',c.days==null?'不可比較':delta(c.days)],['較前月',delta(a.display?.monthly_change_days)],['總浮時',A.floatDelta(a.total_float)],['基準',a.baseline_issue?esc(a.baseline_issue):a.has_baseline?'獨立基準':'新增工項／無基準對應']])}
   <div id="ad-explanation" hidden>日期差以日曆天計，負值代表落後基準或較前月延後。總浮時取自來源。缺少可靠的剩餘日期時顯示「—」。</div></section>
   </div><div class="ad-caption">
   ${R.usesWindow(state.filters)?'<button data-action="compare-from-detail" class="text-btn">展開此批工項比較範圍</button>':''}
   ${state.ui.reading.network?`<button class="text-btn" data-action="trace" data-id="${esc(a.id)}">逐層追溯</button>`:''}</div>`
 }
 function relations(a,d){
  const {parents,damaged}=R.relations(d.activities),edges=[];
  for(const group of parents.values())for(const link of group)if(link.before===a)edges.push(link);
  const side=(title,list,key)=>`<section><strong>${title}　${list.length}</strong>${table(['作業 ID','作業名稱','關係','時距','浮時'],list.map(e=>{
   const t=e[key];
   return [`<button class="text-btn" data-related="${esc(t.id)}">${esc(t.id)}</button>`,esc(t.name),esc(e.type),amount(e.lag),A.floatDelta(t.total_float)]
  }),'沒有可對應的作業')}</section>`;
  return `<div class="ad-rel">${side('前置作業',parents.get(a)||[],'before')}${side('後置作業',edges,'after')}</div>`+
   (damaged.has(a)?`<p>部分關係無法對應。原始前置 ${esc(a.predecessors||'—')}　後置 ${esc(a.successors||'—')}</p>`:'')
 }
 const topicSelect=(id,names,value)=>`<select id="${id}" aria-label="${id==='ad-p6'?'P6 原始主題':'團隊記事本主題'}">${A.options(names,value)}</select>`;
 const draftKey=(d,a,t)=>JSON.stringify([state.role,d.id,a.id,t]);
 const offline=()=>!!window.OfflineSchedule;
 function offlineData(pid){
  try{return JSON.parse(localStorage.getItem('schedule.notebooks.local.v1:'+pid)||'null')||{topics:[],team:[]}}
  catch{throw Error('無法讀取離線草稿，請確認瀏覽器儲存設定。')}
 }
 function offlineMerge(data,pid){
  const local=offlineData(pid);
  return {...data,topics:[...new Set([...data.topics,...local.topics])],team:[...local.team,...data.team]}
 }
 function localSave(d,v){
  const local=offlineData(d.id);
  if(v.action==='create'){
   if(local.topics.includes(v.topic))throw Error('已有同名記事本。');
   local.topics.push(v.topic)
  }else{
   const match=r=>r.activity===v.activity&&r.topic===v.topic;
   const last=local.team.find(match);
   if(last&&last.rev!==v.rev)throw Error('草稿已更新，請先複製內容，再重新載入。');
   local.team=local.team.filter(r=>!match(r));
   local.team.push({activity:v.activity,topic:v.topic,body:v.body,author:'離線草稿',updated:new Date().toISOString(),rev:v.rev+1})
  }
  localStorage.setItem('schedule.notebooks.local.v1:'+d.id,JSON.stringify(local))
 }
 // Build fresh elements from an inert fragment. Never attach pasted markup or external resources.
 function safe(content){
  const template=document.createElement('template'),out=document.createElement('div');
  template.innerHTML=content;
  const allowed=new Set('p div br b strong em i u s sup sub ul ol li table thead tbody tfoot tr th td pre'.split(' '));
  const walk=(source,target)=>{
   for(const n of source.childNodes){
    if(n.nodeType===3){target.append(n.data);continue}
    if(n.nodeType!==1||n.matches('script,style,iframe,template,object,head,svg,math'))continue;
    const tag=n.localName;
    if(!allowed.has(tag)){walk(n,target);continue}
    const child=document.createElement(tag);
    if(tag==='td'||tag==='th')for(const k of ['rowspan','colspan']){
     const val=n.getAttribute(k);if(/^[1-9]\d{0,2}$/.test(val))child.setAttribute(k,val)
    }
    target.append(child);walk(n,child)
   }
  };
  walk(template.content,out);
  return out.innerHTML
 }
 function paste(e,editor){
  e.preventDefault();
  const html=e.clipboardData.getData('text/html'),plain=e.clipboardData.getData('text/plain');
  const rows=plain.replace(/\r/g,'').trimEnd().split('\n');
  const text=plain.includes('\t')?'<table>'+rows.map(line=>'<tr>'+line.split('\t').map(cell=>'<td>'+esc(cell)+'</td>').join('')+'</tr>').join('')+'</table>':esc(plain).replace(/\r?\n/g,'<br>');
  const t=document.createElement('template');
  t.innerHTML=html?safe(html):text;
  const selection=window.getSelection();
  const r=selection.rangeCount&&editor.contains(selection.anchorNode)?selection.getRangeAt(0):document.createRange();
  if(!editor.contains(r.commonAncestorContainer)){r.selectNodeContents(editor);r.collapse(false)}
  r.deleteContents();
  const last=t.content.lastChild;
  r.insertNode(t.content);
  if(last){r.setStartAfter(last);r.collapse(true);selection.removeAllRanges();selection.addRange(r)}
  editor.dispatchEvent(new Event('input',{bubbles:true}))
 }
 function book(body,d,a,data){
  const tools=host().querySelector('.ad-book-tools');
  body.classList.add('ad-book');
  if(tab===4){
   const source=Object.hasOwn(data.source,a.id)?data.source[a.id]:[];
   const original=source.find(x=>x.topic===originalTopic)||source[0];
   tools.innerHTML=`${source.length?topicSelect('ad-p6',source.map(r=>r.topic),original.topic):''}
    <small>${esc(d.month)} v${d.version} · 唯讀 · ${esc(data.label)}</small>`;
   body.innerHTML=`${original?.damaged?'<div class="ad-warning">原檔部分字元無法解碼，已標示為 �。</div>':''}
    <div class="ad-rich ad-source">${original?safe(original.html)||'原文空白':'此工項沒有原始筆記'}</div>`;
   const selector=tools.querySelector('#ad-p6');
   if(selector)selector.onchange=()=>{originalTopic=selector.value;book(body,d,a,data)};
   return
  }
  const topics=data.topics,readOnly=window.OfflineSchedule?.reader||state.context?.mode==='readonly-preview';
  if(!topics.includes(topic))topic=topics[0]||'';
  const note=data.team.find(x=>x.activity===a.id&&x.topic===topic);
  const key=draftKey(d,a,topic),draft=drafts.get(key);
  const ref={project_id:d.id,month:d.month,version:d.version,activity:a.id};
  const revision=draft?.rev??note?.rev??0;
  const stamp=note?esc(note.author)+' · '+esc(A.timestamp(note.updated)):'';
  tools.innerHTML=`<div class="ad-team-actions">
   ${topics.length?topicSelect('ad-team',topics,topic):''}
   ${readOnly?'':`<button class="btn small" data-book="new">＋ 新增記事本</button>
   ${topic?`<button class="btn small" data-book="save">${offline()?'儲存離線草稿':'儲存團隊筆記'}</button>`:''}`}
   <button class="text-btn" data-book="reload">重新載入</button>
   <small>${readOnly?'唯讀試用':offline()?'僅存此瀏覽器，不同步':'同工程跨月共用'}</small>
   </div>
   ${readOnly?'':`<div id="ad-create" hidden>
    <input maxlength="80" placeholder="輸入記事本名稱" aria-label="記事本名稱">
    <button class="btn small" data-book="create">建立</button>
    <button class="text-btn" data-book="cancel">取消</button></div>`}`;
  body.innerHTML=`${topic?`<div class="ad-rich ad-editor" role="textbox" aria-label="團隊筆記" aria-multiline="true" contenteditable="${!readOnly}" data-placeholder="輸入內容，或貼上 Excel 表格">${safe(draft?.body??note?.body??'')}</div>`:'<small>此工程尚未建立團隊記事本。</small>'}
   <div class="ad-note-feedback"><span role="status" class="ad-message">${draft?'有尚未儲存的修改':''}</span><small>${stamp}</small></div>`;
  const get=q=>tools.querySelector(q),editor=body.querySelector('.ad-editor'),msg=body.querySelector('.ad-message');
  const form=get('#ad-create'),input=get('#ad-create input'),selector=get('#ad-team');
  if(input)input.onkeydown=e=>{
   if(e.isComposing)return;
   if(e.key==='Enter'||e.key==='Escape'){
    e.preventDefault();get(e.key==='Enter'?'[data-book=create]':'[data-book=cancel]').click()
   }
  };
  if(selector)selector.onchange=()=>{topic=selector.value;book(body,d,a,data)};
  if(editor&&!readOnly){
   editor.ondrop=e=>e.preventDefault();
   editor.onpaste=e=>paste(e,editor);
   editor.oninput=()=>{drafts.set(key,{rev:revision,body:editor.innerHTML});msg.textContent='有尚未儲存的修改'}
  }
  tools.onclick=async e=>{
   const b=e.target.closest('[data-book]');if(!b)return;
   const action=b.dataset.book;
   if(form&&(action==='new'||action==='cancel')){
    const creating=action==='new';
    form.hidden=!creating;
    get('.ad-team-actions').hidden=creating;
    if(creating)input.focus();
    else{
     msg.textContent=drafts.has(key)?'有尚未儲存的修改':'';
     get('[data-book=new]').focus()
    }
    return
   }
   if(action==='reload'){
    if(drafts.has(key)&&!confirm('放棄此主題尚未儲存的內容並載入最新版本？'))return;
    drafts.delete(key);return render()
   }
   if(readOnly)return;
   const target=action==='create'?input.value.trim():topic;
   if(!target||action==='create'&&topics.includes(target)){msg.textContent='請輸入尚未使用的記事本名稱。';return}
   const v={...ref,action,topic:target,rev:revision,body:action==='save'?safe(editor.innerHTML):''};
   const token=sequence;
   const pendingDraft=drafts.get(key);
   const disable=value=>tools.querySelectorAll('input,button,select').forEach(t=>t.disabled=value);
   disable(true);
   if(editor)editor.contentEditable='false';
   try{
    if(offline())localSave(d,v);else await A.post('/api/notebooks',v);
    if(action==='save'&&drafts.get(key)===pendingDraft)drafts.delete(key);
    if(token===sequence&&body.isConnected){
     topic=target;
     await render();
     if(action==='create')host()?.querySelector('.ad-editor')?.focus();
     A.notice(offline()?'已儲存至此瀏覽器，未同步':action==='save'?'團隊筆記已儲存':'已建立團隊記事本',false,2600)
    }
   }catch(error){
    disable(false);if(editor)editor.contentEditable='true';
    msg.textContent=error.message
   }
  }
 }
 function resize(){
  const h=host();if(!h||h.hidden)return;
  const reader=h.closest('.a5-reader'),sheet=reader?.querySelector('.sheet');
  if(!sheet)return;
  const avail=window.innerHeight-sheet.getBoundingClientRect().top-60;
  const size=Math.max(160,Math.min(expanded?avail-105:tab>=4?bookHeight:height,avail-105));
  h.style.height=size+'px';

  reader.style.setProperty('--ad-space',Math.max(105,avail-size)+'px');
  const row=sheet.querySelector('.chosen');
  if(row){
   const rect=row.getBoundingClientRect(),inner=sheet.getBoundingClientRect();
   const diff=rect.bottom-inner.bottom;
   if(diff>0)sheet.scrollTop+=diff+6;
   else if(rect.top<inner.top+46)sheet.scrollTop+=rect.top-inner.top-48
  }
 }
 function close(){
  const h=host();sequence++;current=null;expanded=false;
  if(h){h.hidden=true;h.innerHTML=''}
 }
 function position(h){
  const grip=h.querySelector('.ad-grip');
  function adjust(value){
   expanded=false;
   const target=Math.max(160,Math.min(window.innerHeight-180,value));
   if(tab>=4)bookHeight=target;else height=target;
   resize()
  }
  grip.onpointerdown=e=>{
   e.preventDefault();grip.setPointerCapture(e.pointerId);
   const y=e.clientY,start=h.offsetHeight;
   grip.onpointermove=m=>{
    adjust(start+y-m.clientY)
   };
   grip.onlostpointercapture=()=>{grip.onpointermove=null}
  };
  grip.onkeydown=e=>{
   if(!['ArrowUp','ArrowDown'].includes(e.key))return;
   e.preventDefault();adjust(h.offsetHeight+(e.key==='ArrowUp'?24:-24))
  }
 }
 async function render(){
  const h=host(),a=current,d=state.data,token=++sequence;
  if(!h||!a)return;
  const outside=!state.filtered.includes(a);
  h.hidden=false;
  h.setAttribute('aria-label',`作業明細 ${a.id} ${a.name}`);
  h.innerHTML=`<div class="ad-grip" tabindex="0" role="separator" aria-label="調整明細高度"></div>
   <div class="ad-toolbar">
    <div class="ad-strip">
     <div class="ad-tabs" role="group" aria-label="作業明細分頁">${tabs.map((label,i)=>`<button data-adtab="${i}" aria-pressed="${i===tab}">${label}</button>`).join('')}</div>
     ${outside?`<span class="ad-warning">查詢範圍外 · ${esc(a.id)}</span>`:''}
     <div class="ad-book-tools"></div>
    </div>
    <div class="ad-actions">
     <button data-ad="expand" aria-label="${expanded?'還原高度':'放大明細'}">${expanded?'↙':'↗'}</button>
     <button data-ad="close" aria-label="關閉作業明細">×</button>
    </div>
   </div>
   <div class="ad-body">讀取中…</div>`;
  position(h);
  const strip=h.querySelector('.ad-strip'),selected=h.querySelector('[data-adtab][aria-pressed=true]');
  if(selected.offsetLeft+selected.offsetWidth>strip.clientWidth)strip.scrollLeft=selected.offsetLeft;
  h.onclick=e=>{
   const t=e.target.closest('button');if(!t)return;
   if(t.classList.contains('ad-help')){
    const help=h.querySelector('#ad-explanation');
    help.hidden=!help.hidden;t.setAttribute('aria-expanded',String(!help.hidden));return
   }
   if(t.dataset.adtab!=null){
    if(tab===Number(t.dataset.adtab))return;
    tab=Number(t.dataset.adtab);
    const pending=render();
    if(e.detail===0)h.querySelector('[data-adtab][aria-pressed=true]').focus({preventScroll:true});
    return pending
   }
   if(t.dataset.related)return open(t.dataset.related);
   switch(t.dataset.ad){
    case 'close':return close();
    case 'expand':expanded=!expanded;return render();
   }
  };
  resize();
  const body=h.querySelector('.ad-body');
  try{
   if(tab<=2){body.innerHTML=[general,status,relations][tab](a,d);return}
   const args=params({project_id:d.id,month:d.month,version:d.version,activity_id:a.id});
   const data=await api('/api/'+(tab===3?'activity-history':'notebooks')+'?'+args);
   if(token!==sequence||!body.isConnected||state.data!==d)return;
   if(tab>=4)return book(body,d,a,offline()&&!window.OfflineSchedule?.reader?offlineMerge(data,d.id):data);
   body.innerHTML=table(['月份／版本','開始','完成','進度','浮時'],data.history.map(r=>[
    esc(r.month)+' v'+r.version+(r.is_effective?' · 有效':''),fmt(r.start),fmt(r.finish),r.percent==null?'—':num(r.percent)+'%',A.floatDelta(r.total_float)]))
  }catch(error){if(token===sequence)body.textContent=error.message}
 }
 function open(id){
  const d=state.data,a=d.activities.find(row=>row.id===id);
  if(!a)return;
  if(project!==d.id){project=d.id;topic=originalTopic=''}
  current=a;
  window.CompactPlan.selectRow(a);
  return render()
 }
 function sync(layout){
  if(layout){
   if(Number.isInteger(layout.tab)&&tabs[layout.tab])tab=layout.tab;
   if(Number.isFinite(layout.bookHeight))bookHeight=Math.max(160,Math.min(900,layout.bookHeight));
   if(Number.isFinite(layout.height))height=Math.max(160,Math.min(900,layout.height));
   expanded=false;
   if(layout.id&&state.data.activities.some(a=>a.id===layout.id))return open(layout.id);
   return close()
  }
  if(!current)return;
  if(project!==state.data.id||!state.data.activities.some(a=>a.id===current.id))return close();
  return open(current.id)
 }
 window.addEventListener('resize',resize);
 window.addEventListener('beforeunload',e=>{if(drafts.size){e.preventDefault();e.returnValue=''}});
 return {open,sync,resize,close,toggle:id=>host()?.hidden?open(id||state.filtered[0]?.id):close(),
  capture:()=>({tab,height,bookHeight,id:host()?.hidden?'':current?.id||''})}
})();
