"use strict";
window.PeriodRegister=(()=>{
 const A=window.ScheduleApp,{esc,$,state}=A;
 const titles={evidence:'文件與初估',cut:'截止處置',analysis:'確認整體 P6 分析',submit:'計畫書送審',approve:'登錄核定'};
 function render(d){
  const rows=d.register||[],cuts=rows.filter(r=>r.kind==='cut'),done=new Set(cuts.filter(r=>r.action!=='續列').map(r=>r.event));
  const active=d.events.filter(e=>e.workflow!=='註銷'&&!done.has(e.id)),dates=[...new Set(cuts.map(r=>r.date))];
  const last=rows.filter(r=>r.kind==='analysis').at(-1);
  const head=`<div class="period-head">本期整理中　${active.length} 件　最近截止 ${esc(dates.at(-1)||'未提供')}　上期 ${esc(dates.at(-2)||'未提供')}</div>`;
  const options=(items,key)=>items.map(x=>`<option value="${esc(x[key])}">${esc(x.title||x[key])}</option>`).join('');
  const details=(r)=>`<details><summary>${titles[r.kind]} · ${esc(r.label||r.plan||r.original?.title)} · ${esc(r.date)} ${esc(r.action||'')}</summary><p>${esc(r.source)}　${esc(r.description||'')} ${esc(r.location||'')}</p>
   ${r.estimate!=null?'初估 '+r.estimate+' 天':''}${r.kind==='analysis'?'基準 '+esc(r.baseline)+'　適用自 '+esc(r.effective):''}
   ${r.events?.map(id=>esc(d.events.find(e=>e.id===id)?.title||id)).join('、')||''}
   ${r.kind==='submit'?'引用 '+esc(r.analysis)+' · 申請天數':''}
   ${r.kind==='approve'?esc(r.milestone)+' 核定 '+r.days+' 天':''}
   ${['analysis','submit'].includes(r.kind)?A.table(['里程碑','完成日期','天數'],Object.entries(r.claims||r.days).map(([id,n])=>[esc(id),esc(r.dates?.[id]||'—'),n??'未知'])):''}</details>`;
  const side=`<aside class="period-side"><b>最近整體 P6 分析</b><p>${last?esc(last.date+' '+last.label):'未提供'}</p>
   ${Object.keys(titles).map(k=>`<button class="btn small" data-period="${k}" ${A.disabled('edit_extensions')}>${titles[k]}</button>`).join(' ')}
   <div id="period-editor"></div><h3>分析、計畫書與核定</h3>${[...rows].reverse().filter(r=>!r.event).map(details).join('')||'無登錄紀錄'}
   <details><summary>文件、截止與歷史事件</summary>${cuts.length||rows.length?rows.filter(r=>r.event).map(details).join(''):'未提供'}</details></aside>`;
  return {head,side,done};
 }
 function edit(kind){
  const d=state.extensions,records=d.register||[],done=render(d).done;
  const select=(label,k,items)=>`<label>${label}<select name="${k}" required>${items.map(([id,title])=>`<option value="${esc(id)}">${esc(title)}</option>`).join('')}</select></label>`;
  const field=(label,k,type='text')=>`<label>${label}<input type="${type}" name="${k}" ${k==='estimate'?'':'required'} ${type==='number'?'min="0"':''}></label>`;
  const versions=k=>records.filter(r=>r.kind===k).map(r=>[r.label,r.label]);
  const batch=['analysis','submit'].includes(kind);
  const editor=$('#period-editor');
  editor.innerHTML=`<form id="period-form"><strong>${titles[kind]}</strong>
   ${batch?field('版次','label')+d.events.filter(e=>e.workflow!=='註銷').map(e=>`<label><input type="checkbox" name="events" value="${esc(e.id)}">${esc(e.title)}</label>`).join(''):''}
   ${kind==='approve'?select('送審版','plan',versions('submit'))+select('里程碑','milestone',d.snapshot.milestones.map(m=>[m.id,m.label]))+field('核定天數','days','number'):''}
   ${['cut','evidence'].includes(kind)?select('事件','event',d.events.filter(e=>e.workflow!=='註銷'&&!done.has(e.id)).map(e=>[e.id,e.title]))+field('摘要或處置原因','description'):''}
   ${kind==='cut'?select('處置','action',['納入','放棄','續列'].map(t=>[t,t])):''}
   ${kind==='evidence'?field('文件位置或附件引用','location')+field('初估天數（選填）','estimate','number'):''}
   ${field(({analysis:'分析完成',cut:'本期截止',submit:'提送',approve:'核定',evidence:'文件'})[kind]+'日期','date','date')+field('P6 網圖來源或文號','source')}
   ${kind==='analysis'?`<label>匯入 P6 里程碑完成日期 JSON<input type="file" id="analysis-file" accept=".json"></label><label>里程碑完成日期<textarea name="dates" required placeholder='{"MS.6":"YYYY-MM-DD"}'></textarea></label><label><input type="checkbox" name="confirmed" required>確認採用分析 · 尚未吸收 · ${esc(d.snapshot.baseline_file)}</label>`:''}
   ${kind==='submit'?select('引用分析','analysis',versions('analysis'))+'<label>各里程碑申請天數 JSON<textarea name="claims" required placeholder=\'{"MS.6":0}\'></textarea></label>':''}
   <button class="btn primary">保存</button> <button type="button" class="btn" id="period-cancel">取消</button></form>`;
  const form=$('#period-form');
  $('#period-cancel').onclick=()=>editor.replaceChildren();
  if(kind==='analysis')$('#analysis-file').onchange=async e=>form.elements.dates.value=await e.target.files[0].text();
  form.onsubmit=async e=>{
   e.preventDefault();e.stopPropagation();
   try{
    const fd=new FormData(form),v=Object.fromEntries(fd);
    if(batch)v.events=fd.getAll('events');
    for(const k of ['days','estimate'])if(k in v)v[k]=v[k]===''?null:Number(v[k]);
    for(const k of ['dates','claims'])if(k in v)v[k]=JSON.parse(v[k]);
    await A.post('/api/eot-register',{...v,kind,...d.snapshot.selected_ref,baseline:d.snapshot.baseline_file,confirmed:fd.has('confirmed')});
    await A.load();A.notice('已登錄 '+titles[kind]);
   }catch(error){A.notice(error.message,true);}
  };
 }
 A.content.addEventListener('click',e=>{if(e.target.dataset.period)edit(e.target.dataset.period);});
 return {render};
})();
