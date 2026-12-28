"use strict";
(function platformChart(){
 const {FRAME,tracePaths,timePathChart,pathLayout}=window.TimePathView;
 const app=window.ScheduleApp,{state,esc,params,api,post,content,can,notice}=app;
 const q=new URLSearchParams(location.search);
 let savedProject='',view=null,manual=q.get('template')||'',play=false,token=0,owner='',lastFrame;
 const reports=window.ConstructionReports;
 const get=id=>document.getElementById(id);
 const cleanState=()=>({mode:'baseline',detail:0,query:'',filter:null});
 const safeJSON=obj=>JSON.stringify(obj).replaceAll('<','\\u003c').replaceAll('\u2028','\\u2028').replaceAll('\u2029','\\u2029');
 // Carry query-only predicates as matches, never export the whole notes table.
 function inherited(snapshot){
  const result={};
  if(!snapshot)return result;
  const labels={wbs:'WBS',search:'搜尋',status:'狀態',risk:'浮時',crew:'工班'};
  for(const [key,value] of Object.entries(view.extra||{})){
   if(key==='note')continue;
   const rows=snapshot.activities;
   const matches=window.ScheduleReading.select(rows,{range:'all',[key]:value}).items;
   const label=key==='risk'?(value==='negative'?'負浮時':'0～30 天'):key==='status'?app.status(value):value;
   result[key]={label:labels[key]+' '+label,ids:matches.map(a=>a.id)};
  }
  return result;
 }
 function markup(d){
  const {ref,index,zones,template,engine,revision}=d;
  let selected={...index};
  if(d.snapshot)delete d.snapshot.notes;
  for(const row of d.snapshot?.activities||[]){
   if(!Object.hasOwn(selected,row.id))continue;
   const {actual_start,actual_finish,remaining_duration}=row;
   const remaining=window.ScheduleReading.remaining(row,ref.data_date);
   const reading=window.ScheduleReading;
   const queryRange=reading.current(row);
   const inQueryWindow=d.snapshot.window&&reading.overlap(queryRange,d.snapshot.window);
   selected[row.id]={...selected[row.id],crew:row.crew,total_float:row.total_float,is_milestone:row.is_milestone,inQueryWindow,queryRange,actual_start,actual_finish,remaining_duration,remaining}
  }
  const graph=d.snapshot&&window.ScheduleReading.relations(d.snapshot.activities);
  const side=(point,key)=>point?(point.side==='完成'?'finish':'start'):(key==='F'?'finish':'start');
  const relations=graph?[...graph.parents.values()].flatMap(list=>list.map(e=>[
   e.before.id,e.after.id,e.type,e.lag,side(e.from,e.type[0]),side(e.to,e.type[1])
  ])):null;
  const activities=d.snapshot?.activities.map(({id,name,start,finish,actual_start,actual_finish,
    is_milestone,original_duration,task_type,predecessors,successors,relationship_source,display})=>({
    id,name,start,finish,actual_start,actual_finish,is_milestone,original_duration,task_type,
    predecessors,successors,relationship_source,display
  }));
  const pathTools='('+window.ScheduleReading.createScheduleReading.toString()+')(window);window.SchedulePathPanel='+window.SchedulePathPanel.toString()+';';
  const model={ref,contracts:d.snapshot?.milestones?.map(m=>({id:m.id,name:m.label}))||[],inherited:inherited(d.snapshot),activities,wbsNodes:d.snapshot?.wbs_nodes?.map(({path,name,scope_note})=>({path,name,scope_note})),targets:d.targets,final:d.snapshot?.registry?.final,relations,damage:graph?.damaged.size,window:d.snapshot?.window,hasRemaining:Object.values(selected).some(r=>r.remaining),index:selected,zones,template:{milestones:template.milestones,interfaces:template.interfaces},engine,revision,preview:!!d.token};
  const notes=window.ScheduleReading.dateNotes(d.snapshot?.activities,esc);
  const layouts=window.ScheduleLayouts?'window.ScheduleLayouts='+window.ScheduleLayouts.toString()+';':'';
  return FRAME.replace('</footer>',()=>'</footer>'+notes)+'<script>'+pathTools+layouts+'('+timePathChart.toString()+')('+safeJSON(model)+','+safeJSON(view)+',('+pathLayout.toString()+')(),'+tracePaths.toString()+')</script></html>'
 }
 function download(name,value){
  let a=document.createElement('a');a.download=name;
  a.href=URL.createObjectURL(new Blob([JSON.stringify(value,null,2)],{type:'application/json;charset=utf-8'}));
  a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000)
 }
 function remember(){
  const s=lastFrame?.contentWindow?.chartState;
  if(s)view={...s}
 }
 function stop(){
  play=false;token++;if(get('tp-play'))get('tp-play').textContent='▶ 播放'
 }
 function schedule(){
  const expected=++token;
  setTimeout(()=>{
   if(!play||token!==expected||state.view!=='time-path'||!get('tp-play')||owner!==state.project){stop();return}
   const i=state.context.months.indexOf(state.month);
   if(i===state.context.months.length-1){stop();return}
   go(i+1,true)
  },2100)
 }
 function go(i,keep=false){
  if(!keep)stop();
  const month=state.context.months[i];if(!month)return;
  remember();state.month=month;state.version='';app.load()
 }
 function captureReading(){
  remember();
  if(!view||savedProject!==state.project)return null;
  const context=window.ScheduleFacets.fromChart(savedProject,view);
  if(state.view!=='time-path'||reports?.inReport()){savedProject='';lastFrame=null;manual='';stop()}
  return context;
 }
 async function load(){
  if(reports?.inReport()){stop();return reports.load()}
  if(state.snapshot?.management_mode==='milestone'){
   stop();lastFrame=null;savedProject='';manual='';view=null;
   return {milestoneOnly:true,ref:state.snapshot.selected_ref};
  }
  if(savedProject!==state.project){
   if(savedProject){manual='';stop()}
   view=cleanState();savedProject=state.project
  }
  const ref=state.snapshot.selected_ref;
  const shared=state.readingContext;
  if(view.month&&shared?.project===savedProject)
   view=window.ScheduleFacets.toChart(shared,view,ref.month);
  const [result,snap]=await Promise.all([
   api('/api/time-path?'+params({...ref,revision:manual})).catch(error=>{
    if(reports&&/尚未建立時間路徑圖模板|不支援此工程代碼/.test(error.message))return {unavailable:error.message};
    throw error
   }),
   api('/api/project?'+params({id:ref.project_id,month:ref.month,version:ref.version})).catch(()=>null)
  ]);
  if(result.unavailable)return result;
  if(snap&&snap.id===result.ref.id&&snap.month===result.ref.month&&snap.version===result.ref.version)result.snapshot=snap;
  return result
 }
 function render(d){
  if(reports?.inReport())return reports.render(d);
  if(d.milestoneOnly)return app.renderMilestoneEmpty('時間路徑圖',d.ref);
  if(d.unavailable){
   content.innerHTML=reports.tabs()+'<div class="panel">'+esc(d.unavailable)+'。仍可至施工報告編輯及查閱。</div>';return
  }
  const {ref,revision,engine,template,versions,issues}=d;
  if(!view.month&&engine==='2.0')Object.assign(view,{mode:'current',detail:-1});
  view.month=ref.month;
  d.targets=d.snapshot?.milestones?.map(m=>({id:m.id,name:m.label}))??template.milestones;
  if(view.target&&!d.targets.some(m=>m.id===view.target)){
   notice('本版沒有原要徑終點，請重新選擇。',true,6000);
   view.target='';view.only=false
  }
  if(view.three&&!d.snapshot){
   notice('缺少同版網圖，無法套用查詢日期。',true,6000);
   view.three=false;view.dates=null
  }
  const preview=!!d.token;
  const months=state.context.months,idx=months.indexOf(ref.month);
  const name=ref.id+'-'+ref.month+'-v'+ref.version+'-T'+revision;
  const reader=window.OfflineSchedule?.reader;
  const info=Object.entries(issues).map(([label,ids])=>({label,rows:ids.map(id=>({id,old:template.reference[id],current:d.index[id]}))}));
  const missing=['成員缺漏','尚未分類','日期待核對','未提供百分比'].reduce((n,k)=>n+(issues[k]?.length||0),0);
  const title=template.zones.filter(z=>z.kind==='station').map(z=>z.name.endsWith(' 車站')?z.name:z.name.split(' ').slice(1).join('')||z.name).join(' ・ ');
  content.innerHTML=(reports?.tabs()||"")+`<section class="tp">
  <div class="tp-head"><div><div class="tp-tools"><h1>時間路徑圖 <small>${esc(ref.id)}</small></h1><div id="tp-reading"></div></div><div class="tp-sub">${esc(title)}　／　${esc(ref.month)}${reader?'':' v'+ref.version+(ref.is_effective?' 正式版':' 歷史版')}</div></div>
  <div class="tp-tools"><button id="tp-back" aria-label="上一期" ${idx<=0?'disabled':''}>‹</button>
  <select id="tp-month" aria-label="圖面月份">${months.map((m,i)=>`<option value="${i}" ${idx===i?'selected':''}>${esc(m)}</option>`).join('')}</select>
  <button id="tp-next" aria-label="下一期" ${idx>=months.length-1?'disabled':''}>›</button>
  <button id="tp-play">${play?'Ⅱ 暫停':'▶ 播放'}</button>
  ${reader?'':`<button id="tp-config" class="tp-green">模板 V${revision} ・ ${missing?'待核對 '+missing:'對應檢查'}</button>`}</div></div>
  ${preview?`<div class="tp-alert">匯入預覽，尚未儲存　${esc(ref.month)} 起生效　${d.changes.length} 個群組異動　${missing} 個待核對項目
    <button id="tp-abort">取消</button><button id="tp-save" class="tp-green" ${d.identical?'disabled':''}>${d.identical?'模板內容相同':'確認儲存 V'+revision}</button></div>`:''}
  <div class="tp-board"><iframe id="tp-frame" title="互動時間路徑圖"></iframe></div>
  <div class="tp-sub tp-under"><span>${reader?'':`模板 V${revision} ${preview?'預覽':revision===d.active?'生效中':'指定比較'}　／　`}已對應 ${d.mapped.toLocaleString()} 筆，省略 ${d.omitted.toLocaleString()} 筆　／　${esc(ref.source_file)}</span><span>按色帶核對工項　·　水環進度為工期加權推估</span></div>
  ${reader?'':`<dialog id="tp-dialog"><button id="tp-close" style="float:right">關閉</button>
  <h2>時間路徑圖模板　${esc(ref.id)}</h2>
  <p>${esc(ref.month)} v${ref.version}　／　引擎 ${esc(engine)}　／　基準 ${esc(ref.baseline_file)}</p>
  <div class="tp-tools"><select id="tp-revision" aria-label="套用模板版本">
  <option value="">依生效月自動套用 V${d.active}</option>${versions.map(v=>`<option value="${v.revision}" ${Number(manual)===v.revision?'selected':''}>V${v.revision}　${v.revision===1?'內建':esc(v.effective+' 起 · '+v.author)}</option>`).join('')}</select>
  <button id="tp-download">下載模板</button><button id="tp-issues">下載異動清單</button>
  ${!window.OfflineSchedule&&can('publish')&&!preview&&ref.is_effective?'<input type="file" id="tp-input" accept=".json" hidden><button id="tp-open" class="tp-green">匯入並預覽</button>':''}</div>
  <p id="tp-msg" role="status">${preview?'本次群組異動　'+esc(d.changes.join('、')||'無'):'指定舊版可重新比較，不會更動已發布的時程。模板匯入請使用本機平台正式月版。'}</p>
  <div class="tp-stat">當期共 ${Object.keys(d.index).length} 筆　·　對應 ${d.mapped} 筆　·　模板省略 ${d.omitted} 筆　·　未分類 ${issues['尚未分類']?.length||0} 筆</div>
  ${info.map(({label,rows})=>`<details><summary>${esc(label)}　${rows.length} 筆</summary>${rows.map(r=>`<p><b>${esc(r.id)}</b>　${esc(r.current?.wbs||r.old?.[0])}　${esc(r.current?.name||r.old?.[1])}${r.old&&r.current?'<br><small>模板　'+esc(r.old.join('　'))+'</small>':''}</p>`).join('')}</details>`).join('')||'<p>本月沒有異動。</p>'}
  <details><summary>模板省略清單　${template.omitted.length} 筆</summary><div id="tp-skip"></div></details></dialog>`}</section>`;
  const frame=lastFrame=get('tp-frame'),dialog=get('tp-dialog');
  frame.onload=()=>{
   if(!frame.isConnected)return;
   const body=frame.contentDocument.body;
   if(frame.contentWindow.chartState?.missingSelection)
    notice('本版缺少部分篩選或高亮選項，已移除無法對應的條件。',true,6000);
   const button=frame.contentDocument.getElementById('print');
   if(button)button.onclick=()=>{
    stop();
    if(!d.snapshot)return notice('無法取得同版網圖，請重新載入。',true);
    window.ScheduleExport.open(d.snapshot,frame.contentWindow.chartExport)
   };
   const modes=frame.contentDocument.getElementById('pathModes');
   if(modes)get('tp-reading').replaceChildren(modes);
   frame.contentDocument.getElementById('saved-views')?.addEventListener('click',stop);
   const resize=()=>{if(frame.isConnected)frame.style.height=(Math.ceil(body.getBoundingClientRect().height)+2)+'px'};
   const observer=new ResizeObserver(resize);observer.observe(body);resize()
  };
  frame.srcdoc=markup(d);
  if(dialog)get('tp-skip').parentNode.ontoggle=()=>{if(!get('tp-skip').textContent)get('tp-skip').innerHTML=template.omitted.map(id=>`<p>${esc(id+'　'+template.reference[id].join('　'))}</p>`).join('')};
  get('tp-back').onclick=()=>go(idx-1);get('tp-next').onclick=()=>go(idx+1);
  get('tp-month').onchange=e=>go(+e.target.value);
  get('tp-play').onclick=()=>{
   if(play)return stop();play=true;owner=ref.id;
   if(idx===months.length-1)go(0,true);else{get('tp-play').textContent='Ⅱ 暫停';schedule()}
  };
  if(reader){if(play)schedule();return}
  get('tp-config').onclick=()=>{stop();dialog.showModal()};get('tp-close').onclick=()=>dialog.close();
  get('tp-revision').onchange=e=>{remember();manual=e.target.value;app.load()};
  get('tp-download').onclick=()=>download(name+'.json',template);
  get('tp-issues').onclick=()=>download(name+'-changes.json',{ref,revision,issues:info});
  const request={project_id:ref.id,month:ref.month,version:ref.version};
  if(get('tp-open')){
   get('tp-open').onclick=()=>get('tp-input').click();
   get('tp-input').onchange=async e=>{
    const file=e.target.files[0];e.target.value='';if(!file)return;
    try{
     if(file.size>2090000)throw Error('模板檔案過大');
     const proposed=JSON.parse((await file.text()).replace(/^\uFEFF/,''));
     const result=await post('/api/time-path/preview',{...request,template:proposed});
     if(dialog.isConnected&&dialog.open){remember();dialog.close();result.snapshot=d.snapshot;render(result)}
    }catch(err){if(dialog.isConnected)get('tp-msg').textContent='無法預覽　'+err.message}
   }
  }
  if(preview){
   get('tp-abort').onclick=()=>{remember();app.load()};
   get('tp-save').onclick=async e=>{
    e.target.disabled=true;
    try{
     await post('/api/time-path/import',{...request,template,token:d.token});
     if(!frame.isConnected)return;
     remember();manual='';notice('已儲存模板 V'+revision+'，從 '+ref.month+' 起套用',false,4000);app.load()
    }catch(err){notice(err.message,true);e.target.disabled=false}
   }
  }
  if(play)schedule()
 }
 app.register('time-path',{load,render,click:reports?.click,captureReading,url:()=>({template:manual})});
})();
