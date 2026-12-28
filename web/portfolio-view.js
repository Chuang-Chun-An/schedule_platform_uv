"use strict";
(() => {
 const A=window.ScheduleApp,R=window.ScheduleReading;
 const {state,$,esc,fmt,num,month,amount,delta,params,api,heading,options,table,content,openDrawer,drawerTop}=A;
 const ui=state.ui.portfolio={project:'',milestone:'',metric:'forecast'};
 const labels={attention:'需關注',pending:'待確認',normal:'正常'};
 const fieldLabel={comparable_dates:'BL／Current可比較日期',total_float:'來源Float',missing_milestone:'重要里程碑未提供',missing_milestones:'重要里程碑未提供',source_date:'來源檔日期'};
 const sourceRef=r=>r?`${r.project_id}／${r.month} v${r.version}`:'未提供';
 const status=r=>`<span class="portfolio-status ${r.status}">${labels[r.status]||'待確認'}</span>`;
 const reason=r=>`${r.label||r.milestone_id}：${r.field==='total_float'?'Float '+amount(r.value):'日期延後 '+num(Math.abs(r.value))+' 天'}`;
 const unknown=r=>`${r.label||r.milestone_id||'工程'}：${fieldLabel[r.field]||r.field}未提供`;
 const rows=()=>state.pageData?.portfolio?.rows||[];
 const lookup=id=>(state.pageData?.projects||[]).find(p=>p.id===id);
 const jump=r=>{state.month=r.selected_ref.month;A.navigate(A.projectLanding(),r.project_id,String(r.selected_ref.version));};
 function attentionPanel(items){
  return A.panel('工程關注依據',table(['工程','管理狀態','重要里程碑判斷依據','來源'],items.map(r=>{
   const facts=r.reasons.map(reason).concat(r.unknowns.map(unknown));
   return [`<strong>${esc(r.project_id)}</strong>`,status(r),
    facts.slice(0,3).map(x=>`<div>${esc(x)}</div>`).join('')||'已知日期及 Float 無警訊',
    `<button class="text-btn" data-action="portfolio-reasons" data-project="${esc(r.project_id)}">全部依據 ↗</button>`];
  }),'目前沒有啟用的工程'),'<span>日期延後或負 Float</span>');
 }
 function extensionPanel(items){
  return A.panel('工期展延概況',table(['工程／時程月版','有效整體分析','案件'],items.map(r=>[
   `<strong>${esc(r.project_id)}</strong><small class="block">${esc(r.selected_ref.month)} v${r.selected_ref.version}</small>`,
   '未提供',`<button class="text-btn" data-action="portfolio-eot" data-project="${esc(r.project_id)}">展延管理 ↗</button>`
  ]),'目前沒有啟用的工程')+'<p class="report-note">個別事件及情境不作為整體評估天數。</p>');
 }
 function render(d){
  state.pageData=d;
  if(!d.portfolio)throw Error('A1管理資料尚未載入，請重新啟動本機服務後重試');
  if(window.Dashboard)return window.Dashboard.render(d);
  const p=d.portfolio,s=p.summary;
  content.innerHTML=`<div class="portfolio-reader">${heading('A1 / PORTFOLIO','工程總覽',`${month(d.month)} · ${p.rows.length}案 · 各案當月有效版 · 偏差為負表示延後，月變化為負表示惡化`)}
   <div class="portfolio-summary" aria-label="三項管理摘要"><section class="attention"><span>需關注工程</span><strong>${num(s.attention_projects)} <small>案</small></strong><p>日期延後或負Float · 待確認 ${num(s.pending_projects)} 案</p><button class="text-btn" data-action="portfolio-summary" data-kind="attention">查看判準與原因 ↗</button></section><section><span>近期六個月未完成重要里程碑</span><strong>${num(s.recent_milestones)} <small>項／${num(s.recent_projects)} 案</small></strong><p>各案來源檔日期起算，含起訖邊界</p><button class="text-btn" data-action="portfolio-summary" data-kind="recent">查看日期窗與里程碑 ↗</button></section><section class="worsening"><span>本月預測惡化工程</span><strong>${num(s.worsening_projects)} <small>案</small></strong><p>同一里程碑V2月變化為負 · ${num(s.monthly_unknown_projects)} 案有前期缺值</p><button class="text-btn" data-action="portfolio-summary" data-kind="worsening">查看惡化里程碑 ↗</button></section></div>
   ${attentionPanel(p.rows)}
   <section class="panel portfolio-panel"><div class="panel-head"><h2>工程時程總覽</h2><span>點選工程進入專案概覽</span></div><div class="table-scroll"><table class="portfolio-table"><thead><tr>${['工程／版本','Data Date','下一里程碑','獨立基準／預測','V2日期偏差','來源Float','月變化','開啟'].map(h=>`<th>${h}</th>`).join('')}</tr></thead><tbody>${p.rows.map(r=>{
    const m=r.next_milestone,c=m?.display,entry=A.projectLanding()==='project'?'直達A5':'開啟A2';
    return `<tr class="portfolio-project" tabindex="0" data-action="portfolio-open" data-project="${esc(r.project_id)}" aria-label="${esc(r.project_id)} ${entry}"><td><strong>${esc(r.project_id)}</strong><span class="block">${esc(r.name)}</span><small>${esc(r.selected_ref.month)} v${r.selected_ref.version}</small></td><td>${r.data_date?fmt(r.data_date):'未提供'}</td><td>${m?`<button class="text-btn milestone-select" data-action="portfolio-select" data-project="${esc(r.project_id)}" data-milestone="${esc(m.id)}">${esc(m.label||m.name)}</button><small>${esc(m.id)} · ${c.comparison_endpoint==='start'?'起點':'完成'}比較</small>`:'無符合的下一里程碑'}</td><td>${m?fmt(c.reference_date):'未提供'}<br>${m?fmt(c.current_date):'未提供'}</td><td>${m?delta(c.schedule_variance_days):'不可比較'}</td><td>${m?A.floatDelta(m.total_float):'未提供'}</td><td>${m?delta(c.monthly_change_days):'不可比較'}</td><td><button class="btn small" data-action="portfolio-open" data-project="${esc(r.project_id)}">${entry} ↗</button>${entry==='開啟A2'?`<button class="text-btn" data-action="portfolio-a5" data-project="${esc(r.project_id)}">A5快捷</button>`:''}</td></tr>`;
   }).join('')||'<tr><td colspan="8" class="table-empty">目前沒有啟用的工程</td></tr>'}</tbody></table></div></section>
   <section class="panel portfolio-trend-panel"><div class="panel-head"><div><h2>里程碑歷史趨勢</h2></div><div class="portfolio-trend-controls"><div class="field"><label for="trend-project">工程</label><select id="trend-project"></select></div><div class="field"><label for="trend-milestone">重要里程碑</label><select id="trend-milestone"></select></div><div class="field"><label for="trend-metric">圖表內容</label><select id="trend-metric">${options([{id:'forecast',label:'Forecast日期'},{id:'variance',label:'V2日期偏差'}],ui.metric,x=>x.label)}</select></div></div></div><div id="portfolio-trend"></div></section>${extensionPanel(p.rows)}</div>`;
  renderTrend();
 }
 function chart(points,metric,range=null){
  const value=h=>metric==='variance'?h.display?.schedule_variance_days:R.time(h.display?.current_date),base=h=>metric==='variance'?null:R.time(h.display?.reference_date);
  const values=points.flatMap(h=>[value(h),base(h)]).filter(v=>v!==null&&v!==undefined);
  if(!values.length)return '<div class="portfolio-empty">'+(range?'所選區間無可比較的日期／偏差':'未提供可繪製的日期／偏差，請查看下方來源明細。')+'</div>';
  const lo=Math.min(...values),hi=Math.max(...values),padding=Math.max((hi-lo)*.25,metric==='variance'?1:7*R.DAY),bottom=lo-padding,top=hi+padding;
  const monthIndex=h=>Number(h.month.slice(0,4))*12+Number(h.month.slice(5))-1;
  const ticks=range?range.months.map(month=>({month})):points;
  const first=monthIndex(ticks[0]),last=monthIndex(ticks.at(-1));
  const x=h=>last===first?360:150+(monthIndex(h)-first)/(last-first)*440,y=v=>190-(v-bottom)/(top-bottom)*140;
  const text=v=>metric==='variance'?`${v>0?'+':''}${num(v)}`:fmt(R.iso(v));
  const lines=(accessor,cls)=>points.slice(1).map((h,i)=>{const a=accessor(points[i]),b=accessor(h);return a==null||b==null||monthIndex(h)-monthIndex(points[i])!==1?'':`<line class="${cls}" x1="${x(points[i])}" y1="${y(a)}" x2="${x(h)}" y2="${y(b)}"/>`;}).join('');
  return `<svg viewBox="0 0 650 245" role="img" aria-label="${metric==='variance'?'V2日期偏差，負值較晚':'Forecast及獨立基準日期'}，${points.length}個月份"><title>${esc(points.map(h=>`${h.month} ${h.pdf?.file||sourceRef(h.source_ref)}`).join('；'))}</title>${[0,1,2,3].map(i=>{const v=bottom+(top-bottom)*i/3;return `<line class="trend-grid" x1="100" x2="625" y1="${y(v)}" y2="${y(v)}"/><text x="90" y="${y(v)+4}" text-anchor="end">${text(metric==='variance'?Math.round(v):v)}</text>`;}).join('')}${lines(value,'trend-forecast')}${lines(base,'trend-baseline')}${ticks.map((h,i)=>range&&ticks.length>6&&i!==ticks.length-1&&(i%Math.ceil(ticks.length/6)||i>ticks.length-1-Math.ceil(ticks.length/6))?'':`<text x="${x(h)}" y="225" text-anchor="middle">${esc(h.month)}</text>`).join('')}${points.map(h=>{const v=value(h),b=base(h);return `${b==null?'':`<circle class="trend-baseline-dot" cx="${x(h)}" cy="${y(b)}" r="4"/>`}${v==null?'':`<circle class="trend-forecast-dot" cx="${x(h)}" cy="${y(v)}" r="5" ${h.pdf?'data-source="pdf" style="fill:white;stroke:#086c72;stroke-width:2.5"':''}><title>${esc(h.pdf?.label||sourceRef(h.source_ref))} · ${esc(text(v))}</title></circle>${h.pdf&&!range?'<text x="'+x(h)+'" y="241" text-anchor="middle">PDF</text>':''}${range&&ticks.length>6&&h!==points.at(-1)?'':`<text class="trend-value" x="${x(h)}" y="${y(v)-12}" text-anchor="middle">${esc(text(v))}${metric==='variance'?'天':''}</text>`}`}`;}).join('')}</svg>`;
 }
 function renderTrend(){
  const projects=state.pageData.projects||[];
  if(!projects.some(p=>p.id===ui.project))ui.project=projects.some(p=>p.id===state.project)?state.project:projects[0]?.id||'';
  const p=lookup(ui.project),ms=p?.milestones||[];
  if(!ms.some(m=>m.id===ui.milestone))ui.milestone=p?.next_milestone?.id||ms[0]?.id||'';
  const selected=ms.find(m=>m.id===ui.milestone),history=selected?.history||[];
  $('#trend-project').innerHTML=options(projects,ui.project,p=>p.id+' '+p.name);
  $('#trend-milestone').innerHTML=options(ms,ui.milestone,m=>(m.label||m.name)+' '+m.id);
  $('#trend-metric').value=ui.metric;
  $('#portfolio-trend').innerHTML=selected?`<div class="portfolio-trend-title"><strong>${esc(p.id)} · ${esc(selected.label||selected.name)} <small>${esc(selected.id)}</small></strong><span>${history.length}個實存月份 · ${ui.metric==='forecast'?'實線為當期預測，虛線為獨立基準，向上較晚':'V2負值較晚，向下為惡化'}</span></div><div class="portfolio-chart">${chart(history,ui.metric)}</div><details class="portfolio-history history-rows"><summary>各月數值與來源</summary>${table(['保存月份／版本','獨立基準日期','Forecast日期','V2日期偏差','來源Float','較前月變化','來源'],history.map(h=>[`<a href="?${params({view:'project',project:p.id,month:h.month,version:h.source_ref?.version})}">${esc(h.month)} v${h.source_ref?.version??'未提供'}</a>`,fmt(h.display?.reference_date),fmt(h.display?.current_date),delta(h.display?.schedule_variance_days),A.floatDelta(h.total_float),delta(h.display?.monthly_change_days),`<details><summary>來源與引用</summary><p>${esc(sourceRef(h.source_ref))}<br>Data Date：${h.data_date?fmt(h.data_date):'未提供'}<br>來源檔日期：${fmt(h.source_date)}<br>發布：${esc(A.timestamp(h.published_at))}<br>${esc(h.source_file||'未提供')}</p></details>`]))}</details>`:'<div class="portfolio-empty">沒有可選的已保存重要里程碑。</div>';
 }
 function detail(id){
  const r=rows().find(r=>r.project_id===id),p=lookup(id);if(!r||!p)return;
  openDrawer(drawerTop('PROJECT SCHEDULE')+`<h2 id="drawer-title">${esc(r.project_id)} · ${esc(r.name)}</h2><p>${status(r)}</p><h3>管理判準與原因</h3><p>${r.final_id?"指定最終里程碑":"任一重要里程碑"}日期延後或Float為負即需關注；無已知警訊但必要日期／Float缺漏則待確認。</p>${r.reasons.length?`<ul>${r.reasons.map(x=>`<li>${esc(reason(x))}</li>`).join('')}</ul>`:'<p>沒有已知警訊</p>'}${r.unknowns.length?`<h3>待確認欄位</h3><ul>${r.unknowns.map(x=>`<li>${esc(unknown(x))}</li>`).join('')}</ul>`:''}<h3>全部重要里程碑</h3>${table(['里程碑','狀態','BL','Current','V2日期差','Float','月變化'],p.milestones.map(m=>[`${esc(m.label||m.name)}<small class="block">${esc(m.id)} · ${m.display.comparison_endpoint==='start'?'起點':'完成'}比較</small>`,esc(A.status(m.status)),fmt(m.display.reference_date),fmt(m.display.current_date),delta(m.display.schedule_variance_days),A.floatDelta(m.total_float),delta(m.display.monthly_change_days)]))}<h3>所選保存來源</h3><p class="source-reference">${esc(sourceRef(r.selected_ref))}<br>Data Date：${r.data_date?fmt(r.data_date):'未提供'}<br>來源檔日期：${fmt(r.source_date)}<br>發布：${esc(A.timestamp(r.published_at))}<br>更新檔：${esc(r.source_file||'未提供')}<br>獨立基準：${esc(r.baseline_file||'未提供')}<br>近期窗：${fmt(r.recent_window.start)}～${fmt(r.recent_window.end)}（來源日＋六曆月，含邊界）</p>`);
 }
 function summary(kind){
  const list=rows(),recent=kind==='recent',worse=kind==='worsening',title=recent?'近期六個月未完成重要里程碑':worse?'本月預測惡化工程':'需關注／待確認工程';
  const body=recent?table(['工程','來源日～六曆月','重要里程碑／Current'],list.map(r=>[esc(r.project_id),`${fmt(r.recent_window.start)}～${fmt(r.recent_window.end)}`,r.recent_milestones.map(m=>`${esc(m.label)} · ${esc(m.milestone_id)} · ${fmt(m.current_date)}`).join('<br>')||'無已知符合點'])):list.filter(r=>worse?r.worsening_milestones.length:r.status!=='normal').map(r=>`<section class="portfolio-summary-detail"><h3>${esc(r.project_id)} ${status(r)}</h3><ul>${(worse?r.worsening_milestones.map(m=>`${m.label} · ${m.milestone_id}：月變化 ${m.monthly_change_days} 天`):[...r.reasons.map(reason),...r.unknowns.map(unknown)]).map(t=>`<li>${esc(t)}</li>`).join('')}</ul><button class="btn" data-action="portfolio-reasons" data-project="${esc(r.project_id)}">全部重要里程碑與來源</button></section>`).join('')||'<p>無已知符合工程；未知月變化不當改善或惡化。</p>';
  openDrawer(drawerTop('PORTFOLIO SUMMARY')+`<h2 id="drawer-title">${title}</h2>${recent?'<p>各案來源檔日期起算六個曆月，含邊界；月末無同日取目標月末。不是Data Date。單位為里程碑項數，另列涉及案數。</p>':''}${body}`);
 }
 function change(e){if(window.Dashboard?.change(e))return;if(e.target.id==='trend-project'){ui.project=e.target.value;ui.milestone='';renderTrend();}if(e.target.id==='trend-milestone'){ui.milestone=e.target.value;renderTrend();}if(e.target.id==='trend-metric'){ui.metric=e.target.value;renderTrend();}}
 function click(e,b,action){if(window.Dashboard?.click(action))return;const r=rows().find(r=>r.project_id===b.dataset.project);if(action==='portfolio-eot'&&r){state.month=r.selected_ref.month;A.navigate('extensions',r.project_id,String(r.selected_ref.version));return;}if(action==='portfolio-open'&&r)jump(r);if(action==='portfolio-a5'&&r){state.month=r.selected_ref.month;A.navigate('project',r.project_id,String(r.selected_ref.version));}if(action==='portfolio-reasons')detail(b.dataset.project);if(action==='portfolio-summary')summary(b.dataset.kind);if(action==='portfolio-select'){ui.project=b.dataset.project;ui.milestone=b.dataset.milestone;renderTrend();$('#portfolio-trend').scrollIntoView({block:'nearest'});}}
 content.addEventListener('keydown',e=>{const row=e.target.closest?.('tr.portfolio-project');if(row&&e.target===row&&['Enter',' '].includes(e.key)){e.preventDefault();const r=rows().find(r=>r.project_id===row.dataset.project);if(r)jump(r);}});
 A.register('overview',{load:()=>api('/api/overview?'+params({month:state.explicitMonth?state.month:''})).then(d=>window.Dashboard?Board.load(d):d),render,change,click});
 window.PortfolioView={render,renderTrend,detail,summary,chart,change,click};
})();
