"use strict";
window.ManagementPrint=(()=>{
 const A=window.ScheduleApp,{esc}=A;
 const grid=(headers,rows)=>`<table><thead><tr>${headers.map(h=>`<th>${esc(h)}</th>`).join('')}</tr></thead>
  <tbody>${rows.map(row=>`<tr>${row.map(v=>`<td>${esc(v??'—')}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
 const panel=(title,body)=>`<section><h2>${esc(title)}</h2>${body}</section>`;
 const count=(list,total)=>`　${list.length} / ${total}`;
 const excerpt=s=>s?.length>20?s.slice(0,19)+'…':s;
 function build(full=document.querySelector('#pdf-kind')?.value==='full'){
  const B=Board,{signed,rate}=B,a1=A.state.view==='overview';
  const report=a1?window.Dashboard.ui.model:window.ProjectOverview.ui.model;
  const ps=a1?report.sorted:report.points,d=A.state.pageData;
  const scope=a1?(window.Dashboard.ui.department||'全部工程處')+' · '+ps.map(p=>p.pid+' '+p.month+' v'+p.version).slice(0,3).join(' ／ '):
   d.id+' · '+d.selected_ref.month+' v'+d.selected_ref.version;
  const pages=[],title=a1?'工程總覽':'專案概覽';
  const points=ps.map(p=>[p.pid,p.id,p.m.label,p.display.reference_date,p.display.current_date,
   signed(p.raw),p.c,signed(p.net),p.done?'—':p.d,rate(p),signed(p.change),p.level,p.m.total_float]);
  const pointHeaders=['工程','節點','名稱','基準日','預測／實際','原始','EOT','淨值','距目標','追趕/月','月變','狀態','Float'];
  const events=ps.map(p=>[p.pid,p.baseline,p.events.pending,p.events.assessed,p.events.sent,p.c,B.cutoff(p)]);
  const eventHeaders=['工程','基準','未評','已評','送審件','EOT','截止日'];
  const tree=(d.wbs||[]).map(n=>{
   const pt=n.history.at(-1),x=pt.display;
   return [n.id,n.id===n.label?'缺名稱':n.label,x.partial_base?'部分 '+x.partial_base:x.reference_date,
    x.partial_finish?'部分 '+x.partial_finish:x.current_date,signed(x.schedule_variance_days),signed(x.monthly_change_days),pt.flags.join('、')];
  });
  const treeHeaders=['WBS','施工範圍','基準完成','當期完成','偏差','月變','資料狀態'];
  const range=report.range;
  const period=range?' · '+range.start+' ～ '+range.end:'';
  const sourceKey=(series,forecast=false)=>{
   const pdf=window.TrendRange.sources(series,forecast).map(p=>esc(p.key));
   return (forecast?'':'　＊ 基準或分析變更')+(pdf.length?'　○ 里程碑表 PDF '+pdf.join('、'):'');
  };
  let body;
  if(a1){
   const brief=ps.slice(0,6),list=brief.map(p=>[p.rank,p.pid,p.id,signed(p.raw),signed(p.net),p.done?'—':p.d,rate(p),signed(p.change),p.level]);
   const kpis=report.kpis.replaceAll(/<button[^>]*>|<\/button>| ↗/g,'');
   const matrix=B.matrix(ps).replaceAll(/<button[^>]*>|<\/button>| ↗/g,'');
   body=kpis+`<div class="paper-row">${panel('工期風險矩陣 · '+B.matrixKey(),matrix)}
    ${panel('歷史趨勢 · '+B.mode()+period,'<div class="chart-key">'+report.legend+sourceKey(report.series)+'</div>'+B.plot(report.series,false,null,range))}</div>
    <div class="paper-row">${panel('工程時程總覽'+count(brief,ps.length),grid(['排名','工程','完工里程碑','原始','淨值','距目標','追趕/月','月變','狀態'],list)+
    (brief.length<=2?grid(['工程','基準目標','當期完成','資料日','Float'],brief.map(p=>[p.pid,p.display.reference_date,p.display.current_date,p.date,p.m.total_float])):''))}
    ${panel('目前列管展延概況'+count(brief,ps.length),grid(eventHeaders,events.slice(0,6))+
    (brief.length<=2?grid(['工程','目前列管','送審批次','評估來源','送審／核定'],brief.map(p=>[p.pid,p.events.items.length,p.events.batches,p.plan?'計畫書 §'+p.plan.section:p.analysis,p.source.status])):''))}</div>`;
  }else{
   const {active,selected,target,label,metric}=report;
   const shown=ps.slice(0,8);
   if(selected&&!shown.includes(selected))shown[shown.length-1]=selected;
   if(active&&!shown.includes(active))shown[shown.length-2]=active;
   const milestones=shown.map(p=>[p.id+' '+excerpt(p.m.label),p.display.reference_date,p.display.current_date,signed(p.raw),p.c,signed(p.net),signed(p.change),p.level]);
   const roots=tree.filter((r,i)=>d.wbs[i].depth<=(d.depth||1)),main=roots.slice(0,6);
   const e=d.currentEvents;
   const assessment=selected?.plan?'計畫書 §'+selected.plan.section+' 試算':selected?.analysis;
   const {progress,bars}=window.ProjectOverview.ui,forecast=window.ProjectOverview.ui.metric==='forecast';
   const caption=progress?(bars?'月增量（百分點）':'累計（%）'):metric;
   const key=progress?'● 施工　◆ 成本':esc(label)+sourceKey(target?[target]:[],forecast);
   const trend=progress?report.progressChart:forecast&&target?
    window.PortfolioView.chart(target.trend||target.history,'forecast',range):target?B.plot([target],true,null,range):'無分析對象';
   body=window.ProjectOverview.summary(active)+`<div class="paper-row">
    ${panel('重要里程碑'+count(shown,ps.length),grid(['里程碑','基準日','預測／實際','原始','EOT','淨值','月變','狀態'],milestones))}
    ${panel('歷史趨勢 · '+caption+period,'<div class="chart-key">'+key+'</div>'+trend)}</div>
    <div class="paper-row">${panel('主要 WBS · 管理層級樹序'+count(main,tree.length),grid(treeHeaders,main.map(r=>r.map(excerptSafe))))}
    ${panel('目前列管 '+e.items.length+' 件　未評 '+e.pending+'　已評 '+e.assessed+'　送審 '+e.sent+' 件',
    grid(['事件摘要','處理狀態'],e.items.slice(0,3).map(x=>[excerpt(x.title),x.workflow||'未設定']))+
     `<p>${esc(assessment||'無整體分析')}　檢討截止 ${selected?esc(B.cutoff(selected)):'—'}<br>${esc(selected?.id||'—')} 評估 ${selected?.c??'—'} 天　送審／核定 ${esc(selected?.source.status||'未提供')}</p>`)}</div>`;
  }
  function excerptSafe(v){return typeof v==='string'?excerpt(v):v;}
  pages.push({name:title,body});
  function details(name,headers,items){
   let start=0;
   while(start<items.length){
    let lines=0,end=start;
    while(end<items.length){
     const height=Math.max(1,...items[end].map(v=>Math.ceil(String(v??'').length/(headers.length>9?6:12))));
     if(end>start&&(lines+height>28||end-start>=14))break;
     lines+=height;end++;
    }
    pages.push({name:name+'　'+(start+1)+'–'+end+' / '+items.length,body:grid(headers,items.slice(start,end))});
    start=end;
   }
  }
  if(full){
   const rows=a1?ps:ps.slice(0,1);
   details('來源及版本',['工程','月版','資料日期','來源工作簿','獨立基準','發布時間'],rows.map(p=>[p.pid,p.month+' v'+p.version,
    (p.date||'未提供')+(p.demoDate?' 展示':''),p.row.source_file,p.baseline,p.row.published_at]));
   details('里程碑與追趕壓力',pointHeaders,points);
   details('展延評估',['工程','點','來源與版本','檢討截止','天數','送審／核定','送審事件／批次'],ps.map(p=>[p.pid,p.id,
    p.plan?p.plan.file+' §'+p.plan.section:p.analysis,B.cutoff(p),p.c,p.source.status,p.events.sent+' / '+p.events.batches]));
   details('目前列管事件',['工程','事件','處理狀態'],rows.flatMap(p=>p.events.items.map(e=>[p.pid,e.title,e.workflow||'未設定'])));
   details('歷史與分析來源',['工程','點','月份','原始','淨值','評估來源','基準'],ps.flatMap(p=>(p.trend||p.history).map(h=>[p.pid,p.id,h.pdf?h.pdf.label:h.month+' v'+h.version,h.raw,h.net,h.analysis,h.baseline])));
   details('WBS 明細',treeHeaders,tree);
  }
  let root=document.getElementById('management-print');
  if(!root){root=document.createElement('div');root.id='management-print';document.body.append(root);}
  root.innerHTML=pages.map(({name,body},i)=>`<article class="${a1?'paper-a1':'paper-a2'} ${i?'appendix':'front'}">
   <header><b>${esc(name)}</b><span>${esc(scope)}　｜　${B.mode()} · 日曆天</span></header>
   <div class="notice-line">${esc(B.note(ps))}　｜　追趕天數按 30 日折算，非工程生產力</div>
   <main>${body}</main><footer>負值代表延後或惡化　·　— 未提供或不適用　·　* 基準或分析變更　·　依畫面範圍與順序摘要，詳見完整版<span>${i+1} / ${pages.length}</span></footer></article>`).join('');
  return pages.length;
 }
 A.content.addEventListener('click',e=>{if(e.target.closest('[data-management-pdf]')){if(window.SiteMonthly)return window.SiteMonthly.openReports();build();window.print();}});
 return {button:'<select id="pdf-kind" aria-label="PDF 範圍"><option value="brief">管理摘要</option><option value="full">完整明細</option></select><button class="btn" data-management-pdf>匯出 PDF</button>',build};
})();
