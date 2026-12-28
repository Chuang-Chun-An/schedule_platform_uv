"use strict";
window.Reschedule=(()=>{
 const A=window.ScheduleApp,{$,esc,fmt,delta}=A;
 function review(rows){
  return '<details open><summary>結果確認 · 上月與當期完成日期</summary><div style="max-height:245px;overflow:auto">'+A.table(['里程碑／WBS','上月','當期','月變化'],(rows||[]).map(([id,a,b,n])=>[esc(id),fmt(a),fmt(b),n==null?'不可比較':delta(n)]))+'</div></details>';
 }
 function show(d,r){
  $('#work-state').textContent='試算 · 未經原 Project 對照，禁止正式發布';
  const lookup=new Map(d.rows.map(x=>[x.uid,x]));
  $('#work-result').innerHTML=`<h2>${esc(d.project_id)} · ${esc(r.cutoff)} · 工作版 ${r.revision} · ${r.rows.length} 項</h2><p>僅限單一等長工作日曆、整工作日。截止日視為當日工作已結束，保留未開工原定最早開始日。獨立基準取自首次匯入 XML。</p>`+
   review(r.rows.map(x=>[x.uid+' '+lookup.get(x.uid).name,null,x.finish,null]))+
   A.table(['工項','工作網圖開始／完成','計算開始','計算完成','計算剩餘工時','輸入預計完成','可行日差（晚為正）'],r.rows.map(x=>{
    const t=lookup.get(x.uid);
    return [esc(x.uid),fmt(t.start?.slice(0,10))+' ～ '+fmt(t.finish?.slice(0,10)),fmt(x.start),fmt(x.finish),x.hours,fmt(x.expected),x.difference??'—'];
   }));
 }
 async function compute(d){
  const r=await A.post('/api/buildings/compute',{project_id:d.project_id,revision:d.revision});
  if(r.revision===d.revision&&$('#work-result'))show(d,r);
 }
 return {review,compute,show};
})();
