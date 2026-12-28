"use strict";
(()=>{
 const A=window.ScheduleApp,{esc,api,post,drawerTop,openDrawer,closeDrawer,mutation}=A;
 function fields(p,mode){
  return `<div class="field"><label>工程處<select name="department">${A.options(['土木','建築'],p.department)}</select></label></div>
   <div class="field"><label>時程維護模式<input readonly value="${mode==='milestone'?'里程碑管理':mode==='platform'?'平台排程':'外部排程 · P6 XER'}"></label></div>
   <label class="field">契約開工日<input type="date" name="contract_start" value="${esc(p.contract_start)}"></label>
   <label class="field">契約完工日<input type="date" name="contract_finish" value="${esc(p.contract_finish)}"></label>
   <label class="field">WBS 管理層級<input name="depth" required min="1" type="number" value="${esc(p.depth)}"></label>
   <div class="span-all" id="milestone-picker"></div>`;
 }
 function picker(p,activities){
  const target=A.$('#milestone-picker');
  const selected=new Set((p.milestones||[]).map(m=>m.id));
  let final=p.final;
  target.innerHTML='<h3>管理里程碑</h3><p>勾選重要工項，再指定唯一最終節點。</p><input type="search" placeholder="工項代碼或名稱" aria-label="搜尋工項"><div class="choices"></div><label class="field">最終里程碑<select name="final" required></select></label>';
  const input=target.querySelector('input'),choices=target.querySelector('.choices'),list=target.querySelector('select');
  const label=id=>id+'　'+(activities[id]||'缺對應，待確認');
  const refresh=()=>{
   list.innerHTML='<option value="">請選擇</option>'+A.options([...selected],final,label);
   list.value=selected.has(final)?final:'';
   target.selected=[...selected];
  };
  const show=()=>{
   const term=input.value.trim().toLowerCase();
   const ids=[...new Set([...selected,...Object.keys(activities)])].filter(i=>label(i).toLowerCase().includes(term));
   choices.innerHTML=ids.map(i=>`<label><input type="checkbox" value="${esc(i)}" ${selected.has(i)?'checked':''}> ${esc(label(i))}</label>`).join('')||'無符合工項';
  };
  list.onchange=()=>final=list.value;
  choices.onchange=e=>{const x=e.target;if(x.checked)selected.add(x.value);else selected.delete(x.value);refresh()};
  input.oninput=show;refresh();show();
 }
 function selection(form,mode){
  const data=Object.fromEntries(new FormData(form));
  return {...data,mode,selected:form.querySelector('#milestone-picker').selected,depth:Number(data.depth)};
 }
 async function loadOptions(p){
  const node=A.$('#milestone-picker');
  node.textContent='讀取工程工項…';
  const d=await api('/api/project?'+A.params({id:p.id,month:p.snapshots.at(-1).month}));
  if(node.isConnected)picker(p,Object.fromEntries(d.activities.map(a=>[a.id,a.name])));
 }
 function create(){
  openDrawer(drawerTop('平台排程')+`<h2 id="drawer-title">初次納管工作網圖</h2>
   <p>讀取 Microsoft Project 匯出的 XML。原生 MPP、資源平衡、手動排程和特殊限制尚未驗證，不能發布。</p>
   <form class="form-grid drawer-form" id="new-building">
   <label class="field">工程代碼<input required name="project_id"></label><label class="field">工程名稱<input required name="name"></label>
   <label class="field span-all">獨立基準 XML<input type="file" accept=".xml" required id="baseline"></label>
   <label class="field span-all">施工中工作網圖 XML（未指定時複製基準）<input type="file" accept=".xml" id="working"></label>
   <button type="button" class="btn span-all" id="inspect-network">解析工項</button>
   ${fields({department:'建築'},'platform')}
   <button type="submit" class="btn primary span-all" disabled>確認初次納管</button></form>`);
  const form=A.$('#new-building'),save=form.querySelector('[type=submit]');
  const clear=()=>{save.disabled=true;form.sources=null;A.$('#milestone-picker').replaceChildren()};
  for(const file of form.querySelectorAll('[type=file]'))file.onchange=clear;
  A.$('#inspect-network').onclick=async e=>{
   clear();
   const button=e.currentTarget;
   try{
    await mutation(button,async()=>{
     const files=[A.$('#baseline').files[0],A.$('#working').files[0]];
     if(!files[0])throw Error('請先選擇基準 XML');
     const [baseline_xml,working_xml]=await Promise.all(files.map(f=>f?.text()));
     const result=await post('/api/buildings/import',{...selection(form,'platform'),baseline_xml,working_xml,preview:true});
     if(!form.isConnected||files.some((f,i)=>f!==form.querySelectorAll('[type=file]')[i].files[0]))return;
     form.sources={baseline_xml,working_xml};picker({},result.activities);save.disabled=false;
    },'已解析工項，尚未保存');
   }catch{return}
  };
  form.onsubmit=async e=>{
   e.preventDefault();e.stopPropagation();
   if(!form.sources)return;
   try{await mutation(save,()=>post('/api/buildings/import',{...selection(form,'platform'),...form.sources}),'工作網圖已保存，尚未發布');closeDrawer();await A.load()}catch{return}
  };
 }
 function panel(d){
  return A.panel('平台排程工程',A.table(['代碼','工程','工程處','最終里程碑','WBS 層級','狀態'],(d.buildings||[]).map(b=>[esc(b.id),esc(b.name),esc(b.department),esc(b.final),b.depth,'工作網圖 · 未發布']),'尚未納管平台排程工程'),'<button class="btn" data-action="new-building" '+A.disabled('manage')+'>初次納管 Project XML</button>');
 }
 window.Onboarding={fields,picker,loadOptions,selection,create,panel};
})();
