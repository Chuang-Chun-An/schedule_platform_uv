"use strict";
(() => {
 const A=window.ScheduleApp,{state,esc,fmt,num,delta,amount,params,api,heading,options,table,content}=A;
 const ui=state.ui.projectOverview={milestone:'',metric:'variance',project:''};
 const R=ScheduleRisk,B=Board,T=window.TrendRange,{signed,box}=B;
 const shortDate=v=>v?v.slice(2,10):'—';
 function wbsCell(edge){
  if(!edge)return '—';
  if(!edge.applicable)return '<span title="沒有適用此端的作業">—</span>';
  return edge.missing?`<span title="缺 ${edge.missing} 筆，僅列已知日期">${edge.partial?'部分 '+shortDate(edge.partial):'缺日期'}</span>`:shortDate(edge.date);
 }
 function tree(d){
  const nodes=d.wbs||[], focus=new Set(d.focus||[]), q=ui.search.toLowerCase();
  const parents=new Set(nodes.map(n=>n.id.split('.').slice(0,-1).join('.')));
  const visible=n=>{
   if(ui.only&&!focus.has(n.id))return false;
   if(q)return (n.id+' '+n.label).toLowerCase().includes(q);
   return ui.only||n.id.split('.').slice(1).every((_,i)=>ui.expanded.has(n.id.split('.').slice(0,i+1).join('.')));
  };
  const rows=nodes.filter(visible).map(n=>{
   const pt=n.history.at(-1), x=pt.display, id=esc(n.id);
   const flags=esc(pt.flags.join('、')),cause=flags.includes('範圍')?'範圍異動':flags.includes('無基準')?'無基準':pt.period?.finish.applicable===false?'—':'缺日期';
   const flat=ui.only||q;
   return [`<div class="tree-name" style="margin-left:${flat?0:(n.depth-1)*9}px">
    ${A.focusButton(d,n.id)}
    ${parents.has(n.id)&&!flat?`<button class="text-btn" data-action="a2-expand" data-id="${id}" aria-expanded="${ui.expanded.has(n.id)}">${ui.expanded.has(n.id)?'▾':'▸'}</button>`:''}
    <button class="text-btn wbs-name" data-action="a2-wbs" data-id="${id}" title="${esc(n.label)} · ${pt.count} 項　${flags}">${id} ${n.label===n.id?'':esc(n.label)}</button></div>`,
    wbsCell(n.baseline?.start),wbsCell(n.baseline?.finish),wbsCell(pt.period?.start),wbsCell(pt.period?.finish),
    x.schedule_variance_days==null?cause:signed(x.schedule_variance_days),signed(x.monthly_change_days),
    `<button class="text-btn" data-action="a2-open-wbs" data-id="${id}">A5 ↗</button>`];
  });
  if(ui.only)for(const path of focus){
   if(!nodes.some(n=>n.id===path)&&path.toLowerCase().includes(q))rows.push([A.focusButton(d,path)+esc(path)+' 本版無對應','','','','','','','']);
  }
  return table(['施工範圍','基準開始','基準完成','當期開始','當期完成','偏差','月變','工項'],rows,ui.only&&!focus.size?'到 A5 點星號加入專案重點':'查無相符 WBS');
 }
 function timeline(p){
  if(!p)return '<div class="ms-timeline">此工程尚未指定完工里程碑</div>';
  const base=p.display.reference_date,end=p.display.current_date;
  const trial=base&&Number.isFinite(p.c)?A.iso(new Date(Date.parse(base)+p.c*86400000)):null;
  const dates=[base,end,trial].filter(Boolean).map(Date.parse);
  const lo=Math.min(...dates),span=Math.max(...dates)-lo;
  const pos=s=>s&&span?(Date.parse(s)-lo)*100/span:0;
  const x=pos(base),y=pos(end),z=pos(trial);
  const isFinal=p.id===p.row.final;
  const result=p.done?(p.display.comparison_endpoint==='start'?'實際開始':'實際完成'):isFinal?'預測完工':'預測日期';
  const kind=(p.plan||p.c==null)?'展延試算':'整體評估';
  const stamp=(s,t,u,cls)=>`<span class="ms-stamp ${cls}" style="left:${u}%;--align:-${u<35?0:u>68?100:50}%">${t}<b>${esc(fmt(s))}</b></span>`;
  const lane=(cl,u,valid)=>`<div class="ms-track ms-${cl}">
   ${valid?`<i class="ms-bar" style="left:${Math.min(x,u)}%;width:${Math.abs(u-x)}%"></i>`:''}
   ${base?`<i class="ms-start" style="left:${x}%"></i>`:''}
   ${valid?`<i class="ms-dot" style="left:${u}%"></i>`:''}</div>`;
  const raw=p.raw==null?'未提供':p.raw===0?'準時':`${p.raw<0?'落後':'提前'} <b>${Math.abs(p.raw)}</b> 天`;
  const note=p.plan?'尚未核定':p.source?.status;
  const distance=p.done?'已完成　'+esc(fmt(end)):p.d==null?'距基準目標 —':`${p.d<0?'超過':'距'}基準目標 <b>${num(Math.abs(p.d))}</b> 天`;
  return `<section class="ms-timeline" aria-label="所選里程碑時程">
   <div class="ms-lead"><div class="ms-key">${isFinal?'完工里程碑':'選取里程碑'}<b>${esc(p.id)}</b></div>
    <strong>${esc(p.m.label||'未命名')}</strong><small>${distance}</small></div>
   <div class="ms-axis">
    <div class="ms-pair ms-types"><span>原始工期</span><span>${kind}</span></div>
    <div class="ms-scale">
     ${base?`<i class="ms-guide ms-base" style="left:${x}%"></i>`:''}
     ${end&&base?`<i class="ms-guide" style="left:${y}%"></i>`:''}
     ${trial?`<i class="ms-guide" style="left:${z}%"></i>`:''}
     ${lane('orig',y,end&&base)}${lane('trial',z,trial)}
     ${stamp(base,'基準目標',x,Math.abs(x-y)<48?'ms-mid':'')}
     ${stamp(end,result,y,'ms-end')}
     ${trial?stamp(trial,p.plan?'試算目標':'評估目標',z,'ms-low'):''}
    </div>
    <div class="ms-pair ms-results"><span class="ms-orig">${raw}</span>
     <span class="ms-trial">${p.c==null?'未提供':`展延 <b>${p.c}</b> 天<small>${esc(note||'')}</small>`}</span></div>
   </div>
   <div class="ms-metrics">
    <div><span>每月需追趕</span><div><b>${p.speed==null?'—':B.rate(p)}</b>${p.speed==null?'':' 天'} ${B.badge(p)}</div></div>
    <div><span>較上月</span><div>${p.change==null?'—':`<b>${Math.abs(p.change)}</b> 天 <span class="grade g${p.change<0?3:p.change>0?4:5}">${p.change<0?'惡化':p.change>0?'改善':'持平'}</span>`}</div></div>
   </div></section>`;
 }
 function summary(p){
  if(!p)return '<section class="band"><div><strong>尚未指定最終里程碑</strong></div></section>';
  const metric=B.metric;
  return `<section class="band a2-band" aria-label="四項核心資訊與追趕壓力">
   ${metric('選取里程碑 · '+esc(p.id),esc(p.m.label),'預測 '+esc(p.display.current_date),'lead')}
   ${metric('每月需追趕',B.rate(p),p.speed==null?'無法換算':B.badge(p)+'　天／月',p.speed==null?'long':'primary')}
   ${metric('原始偏差',signed(p.raw),'日曆天','primary')}
   ${metric('內部淨偏差',signed(p.net),p.net==null?'缺適用評估':'日曆天','primary')}
   ${metric('距離目標日',p.d??'—',esc(p.display.reference_date||'缺基準日'))}
   ${metric('EOT 天數',p.c??'—',p.plan?'計畫書試算':'整體評估')}
   ${metric('本月變化',signed(p.change),p.change==null?'不可比較':p.change<0?'惡化':p.change>0?'改善':'持平')}
  </section>`;
 }
 function render(d){
  const next=d.milestones.find(m=>m.id===d.final);
  if(ui.data!==d){
   ui.choice=null;ui.data=d;ui.progress='';ui.bars=false;
   ui.node='';ui.metric='variance';
   ui.milestone=next?.id||'';ui.search='';ui.only=!!d.focus?.length;
   ui.expanded=new Set((d.wbs||[]).filter(n=>n.depth<d.depth).map(n=>n.id));
  }
  const points=d.milestones.map(m=>({...R.project(d,m,B.settings.mode,true),events:d.currentEvents}));
  const active=points.find(p=>p.id===ui.milestone);
  const dates=points.flatMap(p=>p.trend.map(h=>h.month)).concat((d.progress||[]).map(h=>h.month),
   (d.wbs||[]).flatMap(n=>(n.history||[]).map(h=>h.month)));
  ui.model={points,active,dates,range:T.period(d.selected_ref.month,dates,ui.choice)};
  const manual=d.management_mode==='milestone';
  const done=points.filter(p=>p.m.status==='Completed'),open=points.filter(p=>p.m.status!=='Completed');
  const list=items=>table(['里程碑','基準日','預測／實際','原始','展延','淨值','月變','狀態',...(manual?[]:['工項'])],items.map(p=>{
   const m=p.m,id=esc(m.id);
   return [`<button class="text-btn milename" data-action="a2-select" data-id="${id}" title="${esc(m.label)}${manual?esc(m.note||""):" · 浮時 "+esc(m.total_float??"—")}">${id} ${esc(m.label)}${m.id===d.final?' ◆':''}</button>`,
    p.display.reference_date||'—',p.display.current_date||'—',signed(p.raw),p.c??'—',signed(p.net),signed(p.change),B.badge(p),
    ...(manual?[]:[`<button class="text-btn" data-action="a2-drill" data-id="${id}" ${m.available===false?'disabled':''} title="${m.available===false?'本版沒有對應的里程碑作業':'查看此里程碑要徑'}">A5 ↗</button>`])];
  }));
  const milestones='<div class="civil-points">'+(open.length?list(open):'')+(done.length?`<details><summary>已完成 ${done.length} 項</summary>${list(done)}</details>`:'')+'</div>';
  const controls=B.select('a2-metric','趨勢口徑',[['variance','工期偏差'],['forecast','預測與基準日']],ui.metric);
  const buttons=B.controls();
  content.innerHTML=`<div class="board a2-overview" aria-label="專案概覽" aria-description="展示版 Prototype，來源檔日期非 Data Date 倒數依據，缺少數值時顯示未提供">
   ${heading('A2','專案概覽','',B.figures(d,true)+buttons)}
   <div class="a2-panels">
   <div id="a2-summary" aria-label="四項核心資訊與追趕壓力" aria-live="polite">${timeline(active)}</div>
   ${box('重要里程碑狀態',milestones,`<small>${points.length} 項　◆ 完工　·　點選切換時間軸　·　單位為天</small>`,'milestones')}
   ${box('歷史趨勢'+T.infoButton,'<div id="a2-trend"></div>',`${T.button(ui.model.range)}<span id="time-controls">${controls}</span><span id="progress-controls" hidden><button class="text-btn" data-action="a2-toggle-chart">切換月增量</button></span>`,'trend-panel')}
   ${manual?"":box('動態 WBS',`<div id="a2-tree">${tree(d)}</div>`,`<div class="tree-tools"><button class="text-btn" data-action="focus-only" aria-pressed="${ui.only}">★ 專案重點 ${d.focus?.length||0}</button><button class="text-btn" data-action="focus-all" aria-pressed="${!ui.only}">全部 WBS</button><input id="treeSearch" type="search" aria-label="搜尋 WBS" placeholder="代號或名稱" value="${esc(ui.search)}"></div>`)}
   ${box('工期展延概況','<div class="a2-eot-body" id="a2-eot-info">有效整體分析未提供</div>','<button class="text-btn" data-action="a2-eot">展延管理 ↗</button>')}
   </div></div>`;
  renderTrend(d);
 }
 function progressChart(data,range){
  const el=A.$('#a2-trend'), keys=['construction','cost'],labels=['施工','成本'],colors=['#006964','#af4c14'];
  const metric=ui.bars?'delta':'value', unit=ui.bars?'百分點':'%';
  const values=data.flatMap(r=>keys.map(k=>r[k][metric])).filter(x=>x!=null).map(Number);
  const legend=keys.map((k,i)=>`<button class="text-btn" style="color:${colors[i]}" data-action="a2-progress" data-id="${k}" aria-pressed="${ui.progress===k}">${i?'◆':'●'} ${labels[i]}${ui.progress===k?' ✓':''}</button>`).join(' ');
  el.innerHTML=`<div class="chart-key">${legend}　${ui.bars?'當月增量（百分點）':'累計（%）'}</div>`;
  if(!data.length){el.insertAdjacentHTML('beforeend','所選區間尚無正式進度資料');return}
  const low=Math.min(0,...values), high=Math.max(ui.bars?0:100,...values), span=high-low||1;
  const index=m=>Number(m.slice(0,4))*12+Number(m.slice(5));
  const months=range.months,start=index(range.start),n=months.length;
  const x=r=>46+536*(index(r.month)-start+.5)/n,y=v=>119-105*(v-low)/span;
  const bw=Math.min(17,185/n), fmt=v=>v==null?'—':String(+Number(v).toFixed(4));
  let svg='';
  for(const v of new Set([low,0,high])){
   svg+=`<path stroke="${v?'#cfdee3':'#69808b'}" d="M45 ${y(v)}h538"/><text x="41" y="${y(v)+4}" text-anchor="end">${fmt(v)}</text>`;
  }
  for(const [i,k] of keys.entries()){
   const color=colors[i],strong=k===ui.progress;
   let before;
   for(const row of data){
    const v=row[k][metric],cx=x(row),cy=y(Number(v));
    if(v==null){before=null;continue}
    if(ui.bars)svg+=`<rect x="${cx+(i?1:-bw-1)}" y="${Math.min(y(0),cy)}" width="${bw}" height="${Math.max(1,Math.abs(y(0)-cy))}" fill="${color}" opacity="${strong?1:.54}"/>`;
    else{
     if(before&&row.continuous)svg+=`<path d="M${before}L${cx} ${cy}" stroke="${color}" stroke-width="${strong?3:1.5}" ${i?'stroke-dasharray="5 2"':''}/>`;
     svg+=i?`<path fill="${color}" d="M${cx} ${cy-4}l4 4 -4 4 -4 -4Z"/>`:`<circle fill="${color}" cx="${cx}" cy="${cy}" r="3"/>`;
     before=cx+' '+cy;
    }
   }
  }
  const detail=data.map(r=>`${r.month} v${r.version} · ${r.source}　`+keys.map((k,i)=>{
   const z=r[k];return `${labels[i]} ${fmt(z.value)}%　增量 ${fmt(z.delta)}　較上月增量差 ${fmt(z.change)}`;
  }).join(' ｜ ')+'（百分點）');
  months.forEach((month,i)=>{
   if(i===n-1||i%Math.ceil(n/6)===0&&n-1-i>=Math.ceil(n/10))svg+=`<text x="${x({month})}" y="136" text-anchor="middle">${month.slice(2)}</text>`;
  });
  data.forEach((r,i)=>{
   svg+=`<rect tabindex="0" role="img" data-period="${i}" aria-label="${esc(detail[i])}" x="${x(r)-268/n}" y="2" width="${536/n}" height="122" fill="transparent"><title>${esc(detail[i])}</title></rect>`;
  });
  el.insertAdjacentHTML('beforeend',`<svg class="progress-svg" viewBox="0 0 610 142" font-size="12" aria-label="施工與成本進度 ${unit}">${svg}</svg>${values.length?'':'尚無可比較的進度'}<small aria-live="polite"></small>`);
  const show=i=>el.querySelector('small').textContent=detail[i];
  show(data.length-1);
  el.querySelectorAll('[data-period]').forEach(r=>r.onfocus=r.onmouseenter=()=>show(r.dataset.period));
 }
 function renderTrend(d=state.pageData){
  const {range}=ui.model,panel=A.$('#a2-trend').closest('.trend-panel');
  T.bindRange(panel,range,choice=>{
   ui.choice=choice;
   ui.model.range=T.period(d.selected_ref.month,ui.model.dates,choice);
   renderTrend(d);
  });
  const controls=A.$('#progress-controls');
  if(controls){
   A.$('#time-controls').hidden=!!ui.progress;controls.hidden=!ui.progress;
   if(ui.progress){
    controls.querySelector('button').textContent=ui.bars?'切換累計':'切換月增量';
    T.bindInfo(panel,[],{progress:true});
    progressChart((d.progress||[]).filter(r=>T.contains(range,r.month)),range);
    ui.model.progressChart=A.$('#a2-trend').querySelector('.progress-svg')?.outerHTML||'所選區間尚無正式進度資料';
    return;
   }
  }
  const selected=ui.model.points.find(p=>p.id===ui.milestone);
  const node=ui.node&&d.wbs.find(n=>n.id===ui.node);
  const source=node?{pid:d.id,id:node.id,history:node.history.map(h=>({...h,value:h.display.schedule_variance_days}))}:selected;
  const target=source&&T.slice(source,range);
  const label=node?'WBS '+node.id+' '+(node.id===node.label?'':node.label):selected?selected.id+' '+selected.m.label:'未選取里程碑';
  const metric=ui.metric==='forecast'?'當期／基準日期':node?'完成偏差 · 不分攤 EOT':B.mode();
  Object.assign(ui.model,{target,label,metric,selected});
  T.bindInfo(panel,target?[target]:[],{forecast:ui.metric==='forecast'});
  const chart=!target?'請點選里程碑或 WBS':ui.metric==='forecast'?
   window.PortfolioView.chart(target.trend,ui.metric,range).replace('<svg ','<svg class="board-svg" '):B.plot([target],true,null,range);
  A.$('#a2-trend').innerHTML=`<div class="chart-key">${esc(label)}　｜　${metric}</div>${chart}
    <small>${!node&&ui.metric==="variance"&&B.settings.mode==="net"&&target?.trend.some(h=>h.plan)?"計畫書展延追溯試算（未核定）　·　":""}${range.end===d.selected_ref.month?'末點':'查閱'} ${esc(d.id)}／${d.selected_ref.month} v${d.selected_ref.version}（${d.is_effective?'正式':'歷史'}）</small>`;
  for(const el of content.querySelectorAll?.('[data-action="a2-select"],[data-action="a2-wbs"]')||[]){
    el.closest('tr').classList.toggle('selected',el.dataset.id===(ui.node||ui.milestone));
  }
  const e=d.currentEvents;
  if(!e)return;
  const ev=e.items.slice(0,3).map(x=>`<div class="event-line"><span title="${esc(x.title)}">${esc(x.title)}</span><small>${esc(x.stage||x.workflow||'粗估')}</small></div>`).join('');
  const assessment=selected?.plan?'計畫書 §'+selected.plan.section+' 試算':esc(selected?.analysis||'未提供');
  A.$('#a2-eot-info').innerHTML=`<b>目前列管 ${e.items.length} 件　未評 ${e.pending}　已評 ${e.assessed}　送審 ${e.sent} 件／${e.batches} 批</b>
   <div>${ev}${e.items.length>3?'另有 '+(e.items.length-3)+' 件，詳見 A6':''}</div>
   <div class="analysis-note">${assessment}　檢討截止 ${selected?esc(B.cutoff(selected)):'—'}<br>
   ${esc(selected?.id||'未選里程碑')} 評估 ${selected?.c??'—'} 天　·　核定／送審 ${esc(selected?.source.status||'未提供')}${node?'　WBS 不分攤':''}</div>`;
 }
 function change(e){
  if(B.change(e.target)){
   render(state.pageData);
   A.$('[name="a2-mode"]:checked').focus();
   return;
  }
  if(e.target.id==='a2-metric'){ui.metric=e.target.value;renderTrend();}
 }
 function click(e,b,action){
  const d=state.pageData;
  if(action==='risk-source')return B.info(ui.model.points,{
   project:true,snapshot:state.snapshot,scope:'當期里程碑',
   actions:d.management_mode==="milestone"?"":`<button class="btn" data-action="a2-three" title="查看三個月時程">三個月時程 ↗</button>
    ${window.ManagementPrint?'<button class="btn" data-action="a2-full-pdf">匯出含附表 PDF</button>':''}`
  });
  if(action==='a2-full-pdf'){window.ManagementPrint.build(true);window.print();return;}
  if(action==='a2-eot')return A.navigate('extensions',d.id,String(d.selected_ref.version));
  if(action==='a2-three'){state.threeIntent=true;Object.assign(state.filters,{range:'three',search:'',status:'',crew:'',risk:'',wbs:''});
   state.ui.reading.axisMode='query';state.zoom='month';return A.navigate('project',d.id,String(d.selected_ref.version));}
  const id=b.dataset.id;
  if(action==='a2-progress'||action==='a2-toggle-chart'){
   if(action==='a2-progress')ui.progress=id;else ui.bars=!ui.bars;
   renderTrend();return;
  }
  if(action==='focus-only'||action==='focus-all'){
   ui.only=action==='focus-only';ui.search='';ui.node='';render(d);return;
  }
  if(action==='a2-expand'){
   ui.expanded.has(id)?ui.expanded.delete(id):ui.expanded.add(id);
   const el=A.$('#a2-tree'),scroll=el.querySelector('.table-scroll')?.scrollTop;
   el.innerHTML=tree(d);renderTrend();if(scroll)el.querySelector('.table-scroll').scrollTop=scroll;return;
  }
  if(action==='a2-wbs'||action==='a2-select'){
   ui.progress='';ui.node=action==='a2-wbs'?id:'';
   if(!ui.node){
    ui.milestone=id;
    ui.model.active=ui.model.points.find(x=>x.id===id);
    A.$('#a2-summary').innerHTML=timeline(ui.model.active);
   }
   renderTrend();return;
  }
  if(action==='a2-open-wbs'){
   ui.node=id;state.wbsIntent=id;
   return A.navigate('project',d.id,String(d.version),'',{returnTo:'project-overview'});
  }
  if(action==='a2-drill'){
   const m=d.milestones.find(m=>m.id===b.dataset.id);
   if(!m||m.available===false){A.notice('本版沒有對應的里程碑作業',true);return;}
   ui.node='';ui.milestone=m.id;
   A.navigate('project',d.id,String(d.selected_ref.version),'',{target:m.id,returnTo:'project-overview'});
  }
 }
 content.addEventListener('input',e=>{
  if(e.target.id==='treeSearch'){ui.search=e.target.value.trim();A.$('#a2-tree').innerHTML=tree(state.pageData);renderTrend();}
 });
 content.addEventListener('click',async e=>{
  const el=e.target.closest('#a2-tree [data-focus]');
  if(!el)return;
  const d=state.pageData;
  if(await A.markFocus(d,el)&&state.pageData===d){
   if(ui.only&&!d.focus.includes(ui.node))ui.node='';
   if(!d.focus.length)ui.only=false;
   render(d);
  }
 });
 A.register('project-overview',{load:()=>api('/api/project-overview?'+params({project_id:state.project,month:state.month,version:state.snapshot?.selected_ref.version??state.version})).then(d=>window.ManagementPrint?B.load(d):d),render,change,click});
 window.ProjectOverview={render,renderTrend,change,click,ui,summary};
})();
