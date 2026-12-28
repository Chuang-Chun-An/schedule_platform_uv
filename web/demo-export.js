"use strict";
window.DemoExport=(()=>{
 const A=window.ScheduleApp;
 function panel(){
  if(!A.can('manage')||A.state.context.mode!=='local-excel')return '';
  const options=A.state.context.projects.map(p=>
   '<label><input type="checkbox" name="project" '+(p.snapshots.length?'checked':'disabled')+' value="'+A.esc(p.id)+'"> '+A.esc(p.name.startsWith(p.id)?p.name:p.id+' '+p.name)+(p.snapshots.length?'':'（尚未發布）')+'</label>').join('');
  return A.panel('發行離線查閱版',`<form id="demo-export" style="padding:12px 18px">
   <style>#demo-export label{display:inline-flex;align-items:center;gap:6px;margin:0}#demo-export input[type=checkbox]{margin:0;width:16px;height:16px;accent-color:#09685f}#demo-export summary{cursor:pointer;color:#12675f}</style>
   <div style="display:flex;gap:15px;align-items:center;flex-wrap:wrap">${options}
   <button class="btn primary" type="submit">產生查閱版 HTML</button></div>
   <p class="small muted">收錄所選工程歷月有效版、時間路徑圖、展延與報表。以最新資料月份命名，同月重發會自動增加版次。</p>
   <p class="small muted">檔案含完整作業明細，請限授權人員使用。收件者可離線查閱、下載及列印，無須登入。不含施工報告。</p>
   <output role="status"></output></form>`);
 }
 async function submit(form){
  const detail=new FormData(form),projects=detail.getAll('project');
  const button=form.querySelector('button'),out=form.querySelector('output');
  if(!projects.length){out.textContent='請至少勾選一個工程。';return}
  button.disabled=true;
  out.textContent='正在整理已發布版本與圖表，請保持頁面開啟…';
  try{
   const response=await fetch('/api/reader.html',{method:'POST',
    headers:{'Content-Type':'application/json','X-Demo-Role':A.state.role},
    body:JSON.stringify({projects})});
   if(!response.ok)throw Error((await response.json()).error||'無法匯出');
   const blob=await response.blob(),link=document.createElement('a');
   link.href=URL.createObjectURL(blob);link.download=decodeURIComponent(response.headers.get('Content-Disposition').split("UTF-8''")[1]);link.click();
   setTimeout(()=>URL.revokeObjectURL(link.href),60000);
   out.textContent='已產生 '+link.download+'（'+(blob.size/1e6).toFixed(1)+' MB），請以 Edge 或 Chrome 開啟。';
  }catch(e){out.textContent='匯出失敗，'+e.message}
  finally{button.disabled=false}
 }
 document.addEventListener('submit',e=>{
  if(e.target.id!=='demo-export')return;
  e.preventDefault();e.stopImmediatePropagation();submit(e.target);
 },true);
 return {panel};
})();
