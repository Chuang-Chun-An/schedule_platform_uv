"use strict";
function workfaceSelection(rows){
 const byId=new Map(rows.map(a=>[a.id,a])),groups=new Map();
 for(const row of rows){
  const parts=(row.wbs||'未提供').split('.');
  let parent='';
  for(let i=1;i<=parts.length;i++){
   const path=parts.slice(0,i).join('.');
   if(!groups.has(path))groups.set(path,{path,parent,children:[],items:[],all:[]});
   const node=groups.get(path);
   if(parent&&!groups.get(parent).children.includes(node))groups.get(parent).children.push(node);
   node.all.push(row);
   if(i===parts.length)node.items.push(row);
   parent=path;
  }
 }
 function selection(ids,confirmed){
  const members=[...ids].map(id=>byId.get(id)||{id,missing:true});
  const last=members.reduce((date,a)=>a.finish>date?a.finish:date,'');
  return {members,candidates:members.filter(a=>last&&a.finish===last),completion:ids.has(confirmed)?confirmed:''};
 }
 return {byId,groups,selection};
}
if(typeof module!=='undefined')module.exports=workfaceSelection;
else (()=>{
 const A=window.ScheduleApp,{state,$,esc,fmt,options,panel,content}=A;
 const query=new URLSearchParams(location.search);
 let current=query.get('view')==='definitions'?query.get('face')||'':'',item,tree,ids,confirmed,serial=0;
 A.startGap=(d,f)=>{
  if(!f?.missing_start)return '';
  const start=f.missing_start;
  const url=A.params({view:'definitions',project:d.project_id,month:start,face:f.id});
  const here=state.view==='definitions'&&d.month===start;
  const action=here?'請核對成員、完工工項與生效月，再預覽及保存。':
    (A.can('workfaces')?'<a class="btn small" href="?'+esc(url)+'">前往 '+esc(start)+' 補建定義</a>':'請由時程管理人員補建。');
  return '<div class="note" role="status">起始月 '+esc(start)+' 缺少生效定義，補建後才能凍結。 '+action+'</div>';
 };
 const label=a=>a.id+' · '+(a.name||'來源缺漏');
 function render(d){
  item=d.items.find(f=>String(f.id)===current);
  if(!item)current='';
  A.syncURL();
  const def=item?.definition||item?.definitions.at(-1);
  tree=workfaceSelection(d.activities);
  ids=new Set(def?.members||[]);confirmed=def?.completion||'';
  const months=state.context.months;
  content.innerHTML=A.heading('A4 / WORKFACE','工作面定義','以所選月版確認成員。另存新定義只影響後續採用，既有起始值與追蹤點保持原樣。')+A.scopeFilters()+A.startGap(d,item)+
   `<div class="wf-layout">${panel('工作面設定',`<div class="wf-fields">
    <label>選擇工作面<select id="wf-edit"><option value="">＋ 新增工作面</option>${options(d.items,current,f=>(f.definition||f.definitions.at(-1)).name+' · #'+f.id)}</select></label>
    <label>名稱<input id="wf-name" maxlength="120" value="${esc(def?.name)}"></label>
    <div class="wf-months"><label>追蹤起始月<select id="wf-start" ${item?'disabled':''}>${options(months,item?.start_month||d.month)}</select></label>
    <label>生效月<select id="wf-effective">${options(months,d.month)}</select></label></div>
    <label>說明<input id="wf-note" maxlength="2000" value="${esc(def?.note)}"></label>
    <div id="wf-suggestions"></div><label>人工確認完工 Activity<select id="wf-confirm"></select></label>
    <div id="wf-diff"></div><div id="wf-preview" role="status"></div>
    <div class="actions"><button class="btn" data-action="cancel-wf">取消</button><button class="btn" data-action="preview-wf" ${A.disabled('workfaces')}>預覽衝突</button>
    <button class="btn primary" data-action="save-wf" disabled>保存新定義</button></div></div>`)}
    ${panel('WBS 與工項',`<div class="wf-tools"><input id="wf-find" type="search" placeholder="搜尋 Activity ID 或名稱" aria-label="搜尋工項"><button class="btn small" data-action="clear-wf">清除選取</button></div>
    <details class="wf-picked"><summary id="wf-total"></summary><div id="wf-list"></div></details>
    <div id="wf-tree"></div>`)}</div>`;
  drawTree();refresh();
 }
 function drawTree(){
  const q=$('#wf-find').value.trim().toLowerCase();
  const visible=a=>!q||label(a).toLowerCase().includes(q);
  function branch(g){
   if(!g.all.some(visible))return '';
   return `<details ${q?'open':''}><summary>${esc(g.path)} <button class="btn small" data-action="all-wf" data-path="${esc(g.path)}">全選完整子樹 ${g.all.length} 筆</button></summary>
   ${g.children.map(branch).join('')}${g.items.filter(visible).map(a=>`<label><input type="checkbox" data-member="${esc(a.id)}" ${ids.has(a.id)?'checked':''}><span>${esc(label(a))}</span><small>${fmt(a.finish)}</small></label>`).join('')}</details>`;
  }
  $('#wf-tree').innerHTML=[...tree.groups.values()].filter(g=>!g.parent).map(branch).join('')||'查無工項';
 }
 function invalidate(){
  serial++;$('#wf-preview').textContent='';$('[data-action=save-wf]').disabled=true;
 }
 function refresh(){
  invalidate();
  const {members,candidates,completion}=tree.selection(ids,confirmed);
  confirmed=completion;
  $('#wf-total').textContent='已選 '+ids.size+' 筆 · 展開成員清單';
  $('#wf-list').innerHTML=members.map(a=>`<button class="text-btn" data-action="remove-wf" data-id="${esc(a.id)}">移除 ×　${esc(label(a))}</button>`).join('');
  $('#wf-suggestions').innerHTML='<b>系統建議 · 最晚已知完成日</b><p>'+ (candidates.length?fmt(candidates[0].finish)+' ／ '+candidates.map(a=>esc(a.id)).join('、'):'尚無已知日期')+'</p>';
  $('#wf-confirm').innerHTML='<option value="">請人工確認</option>'+options(members,confirmed,label);
  const m=$('#wf-effective').value,p=item?.history.filter(x=>x.month===m).at(-1);
  const def=item?.definitions.filter(x=>x.effective<=m).sort((a,b)=>a.effective.localeCompare(b.effective)||a.revision-b.revision).at(-1);
  $('#wf-diff').textContent='生效月原定義 '+(def?'#'+def.id:'無')+' ／ 已採用 '+(p?'#'+p.definition_ref+' v'+p.version+' · '+p.completion:'無')+
   (p&&p.definition_ref!==def?.id?' · 目前定義待採用':'')+' ／ 草稿新增 '+members.filter(a=>!def?.members.includes(a.id)).length+'、移除 '+(def?.members.filter(id=>!ids.has(id)).length||0)+' 筆'+(members.some(a=>a.missing)?' · 來源缺漏，請檢查成員清單':'');
 }
 function payload(){
  const d=state.pageData;
  if(!confirmed)throw Error('請選擇一筆成員並人工確認完工 Activity');
  return {project_id:d.project_id,month:d.month,version:d.version,face:item?.id,revision:item?.revision||0,
   name:$('#wf-name').value,note:$('#wf-note').value,members:[...ids],completion:confirmed,
   start_month:$('#wf-start').value,effective:$('#wf-effective').value};
 }
 async function click(e,b,action){
  if(action==='cancel-wf'){render(state.pageData);return;}
  if(['clear-wf','all-wf','remove-wf'].includes(action)){
   e.preventDefault();
   if(action==='all-wf')tree.groups.get(b.dataset.path).all.forEach(a=>ids.add(a.id));
   if(action==='clear-wf')ids.clear();
   if(action==='remove-wf')ids.delete(b.dataset.id);
   A.$$('[data-member]').forEach(el=>el.checked=ids.has(el.dataset.member));refresh();return;
  }
  if(!['preview-wf','save-wf'].includes(action))return;
  const token=serial,preview=action==='preview-wf';
  try{
   const v=payload();
   b.disabled=true;
   const result=await A.post('/api/workfaces/'+(preview?'preview':'define'),v);
   if(token!==serial||state.view!=='definitions')return;
   if(preview){
    $('#wf-preview').textContent='無衝突 · 生效範圍 '+result.affected.join('、')+'。保存時重新檢查。'+
     (result.missing_start?'起始月 '+result.missing_start+' 缺少生效定義，保存後請補建該月定義才能凍結。':'');
    $('[data-action=save-wf]').disabled=false;
   }else{current=String(result.face);A.notice('已另存定義 #'+result.definition_ref+'，原採用點不變。');await A.load();}
  }catch(err){if(token===serial){invalidate();$('#wf-preview').textContent=err.message;}}
  finally{if(preview)b.disabled=false;}
 }
 A.register('definitions',{url:()=>({face:current}),load:()=>A.api('/api/workfaces?'+A.params(state.snapshot.selected_ref)),render,click,
  input:e=>{if(e.target.id==='wf-find')drawTree();else invalidate();},
  change:e=>{
   const el=e.target,id=el.dataset.member;
   if(el.id==='wf-edit'){current=el.value;render(state.pageData);return;}
   if(id)el.checked?ids.add(id):ids.delete(id);
   if(el.id==='wf-confirm')confirmed=el.value;
   if(el.id!=='wf-find')refresh();
  }});
})();
