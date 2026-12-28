"use strict";
window.IntegratedSchedule=(()=>{
 const start=new URLSearchParams(location.search);
 let initial=true;
 const app=()=>window.ScheduleApp;
 function prepare(d){
  const s=app().state;
  d.focusSources={[d.id]:{focus:d.focus,selected_ref:d.selected_ref}};d.groups=[d.selected_ref];d.loadedVersions={[d.id]:d.effective_ref?.version};d.unmapped=[];
  decorate(d);
  if(initial&&start.get('view')==='inquiry'){
   if(start.get('q_classification'))throw Error('工項分類未設定，請解除該條件');
   Object.assign(s.filters,{search:start.get('q_keyword')||'',status:start.get('q_status')||'',wbs:start.get('q_wbs')||'',range:'all'});
   if(start.get('q_start')||start.get('q_end'))Object.assign(s.filters,{range:'custom',start:start.get('q_start'),end:start.get('q_end')});
   s.ui.reading.filtersOpen=true;
  }
  initial=false;
 }
 function decorate(d){
  delete d.notes;
  for(const a of d.activities){
   a.ref=d.selected_ref;
   a.sourceDate=d.data_date;a.sourceFile=d.source_file;
  }
 }
 async function exportRows(d,selected,fields,summary,all){
  const s=app().state;
  const activities=selected.map(a=>({...a,ref:d.selected_ref,sourceFile:d.source_file}));
  const groups=(summary?[d.selected_ref]:d.groups).map(ref=>{
   const rows=activities.filter(a=>a.ref.project_id===ref.project_id);
   return {ref,loaded_version:d.loadedVersions?.[ref.project_id]??d.effective_ref?.version,ids:rows.map(a=>a.id)};
  });
  const filename=summary?'時間路徑圖.xlsx':'符合工項.xlsx';
  if(window.OfflineSchedule)return window.OfflineSchedule.exportRows(activities,fields,summary,filename);
  const filters=all?{scope:'all'}:{...s.filters,note:undefined};
  const response=await fetch('/api/results.xlsx',{method:'POST',headers:{'Content-Type':'application/json','X-Demo-Role':s.role},body:JSON.stringify({groups,fields,filters,summary})});
  if(!response.ok)throw Error('匯出失敗，請核對版本');
  if(summary&&!response.headers.get('Content-Disposition')?.includes('time-path.xlsx'))
   throw Error('本機服務仍使用舊版匯出功能，請重新啟動平台後再試。');
  const a=document.createElement('a');a.href=URL.createObjectURL(await response.blob());a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
 }
 async function click(action,b){
  const s=app().state;
  if(action==='matches')return window.ScheduleExport.open(s.data);
 }
 return {prepare,click,exportRows};
})();
