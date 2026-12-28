(()=>{
'use strict';
const reader=document.documentElement.hasAttribute('data-reader');
const fail=reader?'離線查閱版不提供資料修改。':'單檔展示版可查閱及預覽，正式寫入請使用完整平台。';
const focus=new Map(),memo=new Map();
async function raw(key){
 const node=document.getElementById('zip-'+key);
 if(!node)throw Error('此版本未收錄該資料，請另選工程或月份。');
 if(!window.DecompressionStream)throw Error('請使用新版 Edge 或 Chrome 開啟此 HTML。');
 const str=atob(node.textContent),data=new Uint8Array(str.length);
 for(let i=0;i<data.length;i++)data[i]=str.charCodeAt(i);
 return new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip')));
}
const monthly=reader&&window.offlineMonthReader(async key=>(await raw(key)).json());
async function read(key){
 if(monthly&&/^(project|time-path)-/.test(key))return monthly(key);
 if(['sources','context','management'].includes(key)||key.startsWith('project-')){
  if(!memo.has(key)){
   if(memo.size>=8)memo.delete(memo.keys().next().value);
   memo.set(key,raw(key).then(x=>x.text()));
  }
  return JSON.parse(await memo.get(key));
 }
 return (await raw(key)).json();
}
async function get(url,opts,role){
 const [path,query]=url.split('?'),route=path.slice(5),q=Object.fromEntries(new URLSearchParams(query||''));
 const p=q.project_id||q.id,m=q.month,body=opts.body?JSON.parse(opts.body):{};
 if(reader&&opts.method&&opts.method!=='GET')throw Error(fail);
 if(opts.method==='POST'){
  const id=body.project_id;
  if(route==='focus'){
   const d=await read('project-'+id+'-'+body.month+'-'+body.version);

    const set=new Set(focus.get(id)||d.focus);
    if(body.mark)set.add(body.path);else set.delete(body.path);
    focus.set(id,[...set]);return {focus:[...set]};
  }
  throw Error(fail);
 }
 if(route==='context'){
  const c=await read(route);
  if(reader)return c;
  c.role=role;c.permissions=c.profiles[role];return c;
 }
 if(route==='management'||route==='sources')return read(route);
 if(route==='overview')return read(route+(m?'-'+m:''));
 if(route==='extensions'||route==='construction-reports')return read(route+'-'+p);
 if(route==='reports'||route==='publish-preview')return read(route+'-'+p+'-'+m);
 const refs=(await read('sources')).publications.filter(e=>e.project_id===p);
 if(route==='versions')return {versions:refs.filter(e=>e.month===m)};
 const key=(month,version)=>p+'-'+month+'-'+(version||refs.find(r=>r.month===month&&r.is_effective)?.version);
 if(route==='activity-history'){
  const history=[];
  for(const r of refs.sort((a,b)=>a.month.localeCompare(b.month)||a.version-b.version)){
   const d=await read('project-'+key(r.month,r.version)),a=d.activities.find(a=>a.id===q.activity_id);
   if(a)history.push({...a,month:r.month,version:r.version,is_effective:r.is_effective,published_at:r.published_at});
  }
  return {project_id:p,activity_id:q.activity_id,history};
 }
 const k=key(m,q.version),d=await read(route+'-'+k);
 if(route==='project'||route==='project-overview'){
  if(focus.has(p))d.focus=[...focus.get(p)];
  delete d.notes;
 }
 if(d.unavailable)throw Error(d.unavailable);
 if(route==='analysis'){
  const month=q.previous_month||d.previous_month;
  if(month&&refs.some(r=>r.month===month)){
   const prior=key(month,q.previous_month?q.previous_version:d.previous_version);
   const [prev,now,context]=await Promise.all([read('project-'+prior),read('project-'+k),read('context')]);
   return compareOffline(d,now,prev,context.compare_fields);
  }
 }
 return d;
}
function download(name,blob){
 const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;a.click();
 setTimeout(()=>URL.revokeObjectURL(a.href),60000);
}
function exportRows(activities,fields,summary,filename){
 const names={id:'作業 ID',name:'工項',wbs:'WBS',status:'狀態',baseline_start:'基準開始',baseline_finish:'基準完成',start:'開始',finish:'完成',actual_start:'實際開始',actual_finish:'實際完成',original_duration:'原訂工期',remaining_duration:'剩餘工期',schedule_variance_days:'超前／落後（天）',monthly_change_days:'月變（天）',total_float:'總浮時',percent:'進度 (%)',crew:'工班',predecessors:'前置作業',successors:'後續作業',milestone_tags:'里程碑'};
 const keys=[...new Set([...(fields||Object.keys(names)).filter(k=>k!=='note'),'id','name'])];

 const rows=activities.map(a=>[a.ref.project_id,a.ref.month,a.ref.version,a.sourceFile,...keys.map(k=>{
  const v=a[k]??a.display?.[k];return Array.isArray(v)?v.join('、'):v;
 })]);
 const detail=[['工程','月份','版本','來源',...keys.map(k=>names[k]||k)],...rows];
 download(filename,xlsx(summary?[['工序彙整',summary],['作業明細',detail]]:[['工程時程',detail]]));
}
document.addEventListener('click',async e=>{
 const a=e.target.closest('a[href^="/api/"]');if(!a)return;
 e.preventDefault();e.stopImmediatePropagation();
 const uri=a.getAttribute('href'),q=Object.fromEntries(new URLSearchParams(uri.split('?')[1])),r=uri.startsWith('/api/report?');
 const k=[r?'report':'export',q.project_id,q.month,...(r?[q.id,q.format]:[q.version])].join('-');
 const w=q.format==='html'?window.open('about:blank','_blank'):null;
 try{
  const file=await raw(k);
  if(q.format==='html'){
   const url=URL.createObjectURL(new Blob([await file.arrayBuffer()],{type:'text/html;charset=utf-8'}));
   if(w){w.opener=null;w.location.replace(url)}else location.assign(url);
   setTimeout(()=>URL.revokeObjectURL(url),180000);
  }else download(k+'.csv',await file.blob());
 }catch(err){w?.close();ScheduleApp.notice(err.message,true)}
},true);
function mark(){
 for(const b of document.querySelectorAll('[data-action="create-backup"]:not(:disabled),[data-action="restore-backup"]:not(:disabled),[data-action="confirm-publish"]:not(:disabled),#tp-open:not(:disabled),#drawer form:not(#prefs) button[type="submit"]:not(:disabled),#scenario-form button[type="submit"]:not(:disabled),#period-form button[type="submit"]:not(:disabled)')){
  b.disabled=true;b.title=fail;b.textContent+='（展示）';
 }
}
document.addEventListener('DOMContentLoaded',async()=>{
 if(reader){
  document.querySelector('.brand').onclick=e=>{e.preventDefault();ScheduleApp.navigate('overview')};
  document.querySelector('.sidebar footer b').textContent='查閱版';
  document.querySelector('.footnote').textContent='離線查閱版 · 各工程依發行時的有效月版及獨立基準比較，日期差採日曆天。';
  const {release:r}=await read('context');
  const label=`${r.month} · R${r.revision}`;
  document.title='工程時程資訊平台｜'+label;
  document.querySelector('.sidebar-note').textContent=label+'　查閱版';
  const issued=document.createElement('div');issued.style.marginTop='6px';issued.textContent='發行日期　'+r.issued;
  document.querySelector('.sidebar-note').append(issued);
  const badge=document.createElement('strong');
  badge.style.cssText='color:#09685f;background:#e5f5f1;padding:4px 8px;border-radius:4px;font-size:12px;white-space:nowrap;margin-right:8px';
  badge.textContent='離線查閱　'+label;
  badge.title='發行日期　'+r.issued;
  document.querySelector('.breadcrumb').prepend(badge);
  return;
 }
 document.title='工程時程資訊平台｜單檔展示';
 document.querySelector('.sidebar-note').textContent='離線展示版 · 記事本草稿僅存此瀏覽器，重點限本次使用。';
 document.querySelector('.sidebar footer b').textContent='展示版';
 document.querySelector('.footnote').textContent='離線展示 · 採匯出時的已發布版本，檢查來源僅預覽已保存資料，不會重新發布或同步。';
 document.querySelector('.breadcrumb').insertAdjacentHTML('afterbegin','<strong style="color:#09685f;background:#e5f5f1;padding:3px 7px;border-radius:4px;font-size:12px;white-space:nowrap;margin-right:8px">離線展示</strong>');
 new MutationObserver(mark).observe(document.body,{childList:true,subtree:true});
 document.querySelector('.brand').onclick=e=>{e.preventDefault();ScheduleApp.navigate('overview')};
});
async function figure(key){
 const response=await raw('eot-figure-'+key);
 return new Blob([await response.arrayBuffer()],{type:'image/png'});
}
window.OfflineSchedule={get,exportRows,reader,figure};
})();
