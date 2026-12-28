"use strict";
window.ProgressEditor=(()=>{
 const A=window.ScheduleApp,{$,esc,state}=A,R=window.ScheduleReading;
 const short=d=>d?.slice(0,10)||'未提供';
 function period(date){
  const m=new Date(date+'T00:00:00Z'),first=i=>Date.UTC(m.getUTCFullYear(),m.getUTCMonth()+i,1);
  return [R.iso(first(-1)),R.iso(first(3)-R.DAY)];
 }
 function include(r,left,right,cutoff,mode){
  const v=r.values;
  if(mode==='all')return true;
  if(mode==='done')return !!v.actual_finish;
  if(v.actual_finish)return false;
  return !!v.actual_start||!r.start||short(r.start)<cutoff||!r.finish||short(r.start)<=right&&short(r.finish)>=left;
 }
 function entry(list){
  return list.length?A.panel('建築工程 · 工作網圖',list.map(b=>`<button class="btn" data-build="${esc(b.id)}">${esc(b.id)} · ${esc(b.name)}　進入進度編輯</button>`).join(' ')):'';
 }
 function render(d){
  A.content.innerHTML=A.heading('建築工程 · 未發布工作網圖',d.name,'先設定截止日，再更新未完工項，重新排程後確認結果。','<button class="btn" data-action="retry">回月度更新</button>')+
   `<section id="progress"><div class="toolbar"><label>進度截止日 <input id="cutoff" type="date" required value="${esc(d.cutoff)}"></label>
   <select id="work-mode"><option value="active">四個月及逾期、施工中</option><option value="all">完整網圖</option><option value="done">已完成</option></select>
   <b id="work-window"></b><button class="btn" id="save-work">保存未發布資料</button>
   <button class="btn primary" id="compute-work">重新排程</button></div>
   <p id="work-state" role="status"></p><div id="work-table"></div><div id="work-result"></div></section>`;
  const message=t=>$('#work-state').textContent=t;
  const stale=()=>{message('資料已修改 · 尚未重新排程');$('#work-result').innerHTML='';};
  const rows=()=>{
   const cutoff=$('#cutoff').value;
   if(!cutoff){$('#work-table').innerHTML='請先設定截止日';return;}
   const [left,right]=period(cutoff);$('#work-window').textContent=left+' ～ '+right;
   $('#work-table').innerHTML=A.table(['WBS／工項','獨立基準','上月預測','工作網圖','實際開始','實際完成','剩餘工時','預計完成','甘特 · 工作日期'],d.rows.filter(r=>include(r,left,right,cutoff,$('#work-mode').value)).map(r=>{
    const input=k=>`<input aria-label="${esc(r.uid+' '+k)}" data-uid="${esc(r.uid)}" data-field="${k}" type="${k==='remaining'?'number" min="0':'date'}" value="${esc(r.values[k])}">`;
    const g=R.geometry(R.interval(short(r.start),short(r.finish)),{start:left,end:right});
    return [esc(r.wbs||'—')+' · '+esc(r.uid)+'<br>'+esc(r.name),esc(short(r.baseline_start))+'<br>'+esc(short(r.baseline_finish)),'未提供',esc(short(r.start))+'<br>'+esc(short(r.finish)),input('actual_start'),input('actual_finish'),input('remaining')+'<small>來源 '+esc(r.duration||'未知')+'</small>',input('expected'),`<div class="work-lane">${g.kind==='visible'?`<i style="left:${g.left*100}%;width:${g.width*100}%"></i>`:'窗外或日期缺漏'}</div>`];
   }));
  };
  $('#cutoff').onchange=()=>{stale();rows();};$('#work-mode').onchange=rows;
  $('#work-table').oninput=e=>{
   const {uid,field}=e.target.dataset;
   d.rows.find(r=>r.uid===uid).values[field]=field==='remaining'&&e.target.value!==''?Number(e.target.value):e.target.value;
   stale();
  };
  async function save(compute){
   if(!$('#cutoff').reportValidity())return;
   try{
    const body={project_id:d.project_id,revision:d.revision,cutoff:$('#cutoff').value,changes:Object.fromEntries(d.rows.map(r=>[r.uid,r.values]))};
    const saved=await A.post('/api/buildings/save',body);d.revision=saved.revision;
    message('已保存 · 尚未重新排程');rows();
    if(compute){
     if(!window.Reschedule)throw Error('排程引擎尚未驗證，禁止正式發布');
     await window.Reschedule.compute(d);
    }
   }catch(e){message(e.message);}
  }
  $('#save-work').onclick=()=>save(false);$('#compute-work').onclick=()=>save(true);
  message('尚未重新排程 · 手動填寫預計完成或剩餘工作時數，計算值另列');rows();
  if(d.calculation)window.Reschedule?.show(d,d.calculation);
 }
 A.content.addEventListener('click',async e=>{
  if(!e.target.dataset.build)return;
  const token=state.request;
  try{const d=await A.api('/api/building?'+A.params({project_id:e.target.dataset.build}));if(token===state.request)render(d);}catch(err){A.notice(err.message,true);}
 });
 return {entry,period,include};
})();
