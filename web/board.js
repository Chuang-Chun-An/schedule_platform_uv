"use strict";
const Board=(()=>{
 const A=window.ScheduleApp,{esc,options,api,params}=A,R=ScheduleRisk;
 const settings={mode:'net',demo:true};
 const signed=v=>v==null?'—':(v>0?'+':'')+v;
 const rate=p=>p.speed==null?p.level:p.speed.toFixed(1);
 const color=id=>R.settings(id).color||['#006e71','#ad521c','#5363ab','#88446b','#286e9c'][hash(id)%5];
 function hash(id){return Array.from(id).reduce((n,c)=>(n*31+c.charCodeAt(0))>>>0,0);}
 A.content.addEventListener('click',event=>{
  if(event.target.closest('button,a,select,[data-action]'))return;
  event.target.closest('tr')?.querySelector('[data-action="portfolio-open"],[data-action="a2-select"]')?.click();
 });
 const mode=()=>settings.mode==='net'?'淨偏差':'原始偏差';
 const select=(id,label,list,value)=>`<select id="${id}" aria-label="${label}">${options(list.map(([id,name])=>({id,name})),value,x=>x.name)}</select>`;
 const controls=()=>`<div class="a1-modes" role="group" aria-label="工期分析">
  ${[['net','淨工期'],['raw','原始工期']].map(([value,label])=>`<label><input type="radio" name="a2-mode" value="${value}" ${settings.mode===value?'checked':''}><span>${label}</span></label>`).join('')}
  </div><button class="btn" data-action="risk-source">資料依據</button>
  ${window.ManagementPrint?'<button class="btn" data-management-pdf title="匯出專案概覽及標準報表">匯出</button>':''}`;
 function change(el){
  if(el.name!=='a2-mode')return false;
  settings.mode=el.value;
  return true;
 }
 function note(ps){
  const all=ps.flatMap(p=>[p,...p.history]);
  const messages=[];
  if(ps.some(p=>p.trend?.some(h=>h.pdf)))messages.push('空心點為里程碑表 PDF 補充，僅用於趨勢');
  if(all.some(p=>p.demoDate))messages.push('展示用資料日');
  if(all.some(p=>p.plan))messages.push('計畫書展延追溯試算（未核定）');
  const conflicts=all.filter(p=>p.plan?.references?.[p.id]&&p.display.reference_date!==p.plan.references[p.id]);
  for(const id of new Set(conflicts.map(p=>p.pid)))messages.push(id+' 基準相容性待確認');
  return messages.join(' · ')||'僅用發布資料 · 未提供值不補零';
 }
 const badge=p=>`<span class="grade g${p.order}">${p.level}</span>`;
 const metric=(name,val,sub='',cls='')=>`<div class="${cls}"><label>${name}</label><strong>${val}</strong><small>${sub}</small></div>`;
 const box=(title,body,tools='',cls='')=>`<section class="panel-sheet board-box ${cls}"><header><h2>${title}</h2>${tools}</header>${body}</section>`;
 const link=(pid,type='open',name=esc(pid))=>`<button class="text-btn" data-action="portfolio-${type}" data-project="${esc(pid)}">${name} ↗</button>`;
 const grade=p=>p.speed==null?p.level:rate(p)+' 天/月';
 function cutoff(p){
  const actual=p.events?.analyses.find(a=>a.date+' '+a.label===p.analysis);
  if(p.plan)return p.plan.cut;
  return actual?.cutoff_date|| (p.events?.last?'上期 '+p.events.last:'—');
 }
 async function load(page){
  const rows=page.portfolio?.rows||[page];
  await Promise.all(rows.map(async row=>{
   const pid=row.project_id||row.id;
   const data=await api('/api/extensions?'+params({project_id:pid}));
   row.currentEvents=R.events(data);
   for(const e of row.currentEvents.items)e.stage=window.EventReview.eventStatus(data,e);
  }));
  // Read the previous publication for the actual cohort and completion state.
  if(page.portfolio&&rows.length){
   const previous=rows[0].previous_ref?.month;
   if(previous&&(!window.OfflineSchedule||A.state.context.months.includes(previous))&&rows.every(r=>r.previous_ref?.month===previous&&r.selected_ref.month===rows[0].selected_ref.month)){
    const past=await api('/api/overview?'+params({month:previous}));
    const old=new Map(past.portfolio.rows.map(r=>[r.project_id,r]));
    if(old.size===rows.length&&rows.every(r=>old.get(r.project_id)?.final_id===r.final_id)){
     for(const row of rows){
      const prior=old.get(row.project_id);
      const pt=row.final_milestone?.history.find(h=>h.month===previous);
      if(pt&&prior.selected_ref.version===pt.source_ref.version)row.previousStatus=prior.final_milestone?.status;
     }
    }
   }
  }
  return page;
 }
 function sourceFields(points){
  const entries=new Map();
  for(const p of points){
   const file=p.plan?.file||p.analysis;
   if(!file||file==='未提供')continue;
   const details=p.plan?
    [p.plan.section&&'§'+p.plan.section,p.plan.cut&&'檢討截止 '+p.plan.cut,'自首份月報追溯試算，生效日未確認']:
    [p.source?.status];
   const text=esc(file)+(details.some(Boolean)?'<small>'+esc(details.filter(Boolean).join(' · '))+'</small>':'');
   if(!entries.has(text))entries.set(text,[]);
   entries.get(text).push(p.id);
  }
  return [...entries].map(([text,ids])=>`<dt>展延依據</dt><dd>${text}${ids.length===points.length?'':'<small>適用 '+esc(ids.join('、'))+'</small>'}</dd>`).join('');
 }
 function sourceDates(points){
  const date=v=>v?esc(A.fmt(v)):'—';
  return `<div class="evidence-grid" role="table" aria-label="當期里程碑日期與偏差">
   <div role="row" class="evidence-head">${['里程碑','基準日','預測／實際','原始偏差','淨偏差'].map(t=>'<span role="columnheader">'+t+'</span>').join('')}</div>
   ${points.map(p=>`<div role="row">
    <span role="cell"><b>${esc(p.id)}</b> ${esc(p.m.label||'')}</span>
    <span role="cell">${date(p.display.reference_date)}</span><span role="cell">${date(p.display.current_date)}</span>
    <span role="cell">${signed(p.raw)}</span><span role="cell">${signed(p.net)}</span>
   </div>`).join('')}
  </div>`;
 }
 function sourceCard(points,snapshot){
  const p=points[0],row=p.row,snap=snapshot||row;
  const active=snap.is_effective??row.is_effective;
  const dataDate=p.date||snap.data_date,sourceDate=snap.source_date||row.source_date;
  const publish=snap.published_at||row.published_at;
  const field=(label,value)=>`<dt>${label}</dt><dd>${esc(value||'未提供')}</dd>`;
  const source=snap.source_file||row.source_file||p.sourceFile;
  const id=snap.baseline_id||p.baselineId;
  const baseline=(snap.baseline_file||p.baseline||'')+(id?' · '+id.slice(0,8):'');
  const other=points.filter(q=>q.m.tag||q.m.total_float!=null);
  const events=p.events;
  const reports=new Set(points.flatMap(q=>(q.trend||[]).filter(h=>h.pdf).map(h=>h.pdf.label)));
  return `<section class="evidence-project">
   <header><h3>${esc(p.pid)}</h3><span>${esc(p.month)} <b>v${esc(p.version)}</b></span><em>${active===false?'歷史版':'正式版'}</em></header>
   <dl class="evidence-dates">
    ${field('資料日'+(p.demoDate?'（展示假設）':''),dataDate&&A.fmt(dataDate))}
    ${sourceDate?field('來源檔日期',A.fmt(sourceDate)):''}
    ${field('發布時間',publish&&A.timestamp(publish))}
   </dl>
   <dl class="evidence-files">
    ${field('月報來源',source)}${field(points[0].row.management_mode==='milestone'?'日期依據':'獨立基準',baseline)}
    ${[...reports].map(text=>field('趨勢補充',text)).join('')}
    ${sourceFields(points)}
    ${events?.batches||events?.last?field('送審紀錄',[events.batches&&events.batches+' 批',events.last&&'前次截止處置 '+events.last].filter(Boolean).join(' · ')):''}
   </dl>
   ${sourceDates(points)}
   ${other.length?`<details class="evidence-tags"><summary>作業代碼與浮時</summary><dl class="evidence-files">${other.map(q=>field(esc(q.id),[q.m.tag&&'UDF '+q.m.tag,q.m.total_float!=null&&'Float '+A.signedFloat(q.m.total_float)].filter(Boolean).join('　'))).join('')}</dl></details>`:''}
  </section>`;
 }
 function figures(row,full=false){
  const f=row.figures||{};
  const pct=k=>f[k]==null?'—':Number(f[k]).toFixed(2)+'%';
  const amount=f.amount==null?'—':(Number(f.amount)/1e8).toFixed(2)+' 億';
  const progress=(k,label)=>`<button class="text-btn" data-action="a2-progress" data-id="${k}">${label} ${pct(k)}</button>`;
  const date=f.month?((row.selected_ref?.month!==f.month?'沿用 ':'')+esc(f.month)):'';
  return full?`<div class="civil-summary">合約 ${amount}　${progress('construction','施工')}　${progress('cost','成本')}　<small>${date}</small></div>`:
    `<small class="civil-mini">合約 ${amount}${f.month && f.month!==row.selected_ref?.month?' · '+date:''}</small>`;
 }
 function basis(row,full){
  const f=row.figures||{},amount=k=>esc(f[k]??'—');
  return `<details><summary>${esc(row.project_id||row.id)} 基本資料　${esc(f.month||'尚無正式資料')}</summary>
   <p>合約金額採施工分母 B，不含物調與營業稅。金額單位為元。</p>
   版次 ${amount('edition')} · 原合約 ${amount('original')} · 累計物調 A ${amount('adjustment')} · 分母 B ${amount('amount')}
   <br>合計 A＋B ${amount('total')} · 未執行 B ×（1−D） ${amount('remaining')}
   <br>公司填報累計施工 D（%） ${amount('construction')} ${full?' · 成本管制完比表（%） '+amount('cost'):''}
   <br>${esc(f.source||'平台月度基本資料')} ${f.version?'v'+f.version:''} ${amount('at')}</details>`;
 }

 function info(ps,{scope,snapshot,actions,project=false}){
  const groups=new Map();
  for(const p of ps){
   if(!groups.has(p.pid))groups.set(p.pid,[]);
   groups.get(p.pid).push(p);
  }
  A.openDrawer(A.drawerTop('資料依據')+`<div class="evidence-view">
   <header><h2 id="drawer-title">${project?'專案概覽':'工程總覽'}</h2><span>${mode()}</span><div>${actions}</div></header>
   <div class="evidence-caption">${esc(scope)}　·　偏差單位為天</div>
   <div class="evidence-note${ps.some(p=>p.plan||p.demoDate)?' is-trial':''}">${esc(note(ps))}</div>
   ${[...groups.values()].map(group=>basis(group[0].row,project)).join("")}
   ${[...groups.values()].map(group=>sourceCard(group,snapshot)).join('')||'<p>本期無里程碑資料</p>'}
   <details class="evidence-rules"><summary>計算方式與判讀</summary>
    <dl class="evidence-files">
     <dt>原始偏差</dt><dd>基準日 − 當期預測或實際完成日</dd>
     <dt>淨偏差</dt><dd>原始偏差 ＋ 尚未吸收的適用展延天數</dd>
     <dt>距目標日</dt><dd>基準日 − 資料日</dd>
     <dt>每月需追趕</dt><dd>落後天數 × 30 ÷ 距目標天數。僅計算未完成且尚未到期的項目。</dd>
     <dt>關注條件</dt><dd>每月需追趕超過 5 天（未四捨五入）、今日到期或逾期未完成。</dd>
     ${project?'<dt>圖線判讀</dt><dd>橘線對照基準日與當期日期，藍線從基準日加計展延天數。兩種工期均保留兩條線。</dd>':''}
    </dl>
    <small>30 天為管理換算，不能據此認定可追回天數或契約責任。— 表示未提供或不適用。</small>
   </details>
  </div>`);
 }
 const txt=(x,y,label,anchor='middle',fill='#526677')=>`<text x="${x}" y="${y}" text-anchor="${anchor}" fill="${fill}">${esc(label)}</text>`;
 const line=(x,y,a,b,c='#d7e0e5',dash='',w=1)=>`<line x1="${x}" y1="${y}" x2="${a}" y2="${b}" stroke="${c}" stroke-width="${w}" stroke-dasharray="${dash}"/>`;
 const svg=(title,body,width=540,height=205)=>`<svg class="board-svg" viewBox="0 0 ${width} ${height}" aria-label="${title}">${body}</svg>`;
 const areas={trend:{left:78,top:32,width:399,height:133},matrix:{left:45,top:33,width:555,height:202}};
 // Map data coordinates into a fixed frame. Axes, label sizes and hit areas stay in screen units.
 function projection(area,view){
  const {left,top}=area,{scale=1,x=0,y=0}=view||{};
  return {px:u=>left+(u-left-x)*scale,py:v=>top+(v-top-y)*scale};
 }
 function clipped(content,left,top,width,height){
  return `<svg x="${left}" y="${top}" width="${width}" height="${height}" viewBox="${left} ${top} ${width} ${height}" overflow="hidden">${content}</svg>`;
 }
 function zoomTick(step,view){
  if(!view)return step;
  const target=step/view.scale;
  const unit=10**Math.floor(Math.log10(target));
  const nearest=[1,1.5,2,2.5,3,4,5,6,8,10].reduce((a,b)=>Math.abs(a*unit-target)<Math.abs(b*unit-target)?a:b);
  return Math.max(1,Math.round(nearest*unit));
 }
 function trendLabels(dots){
  const taken=dots.map(({x,y})=>[x-6,y-6,x+6,y+6]);
  let labels='';
  const placed=new Set();
  for(const {key,x,y,text,c} of dots.slice().sort((a,b)=>b.priority-a.priority)){
   if(placed.has(key))continue;
   const w=text.length*4.6+2;
   for(const offset of [-16,16,-32,32]){
    const cy=y+offset;
    if(cy<26||cy>174||x-w<50||x+w>532)continue;
    if(taken.some(([l,t,r,b])=>x+w>l&&x-w<r&&cy+8>t&&cy-8<b))continue;
    placed.add(key);
    taken.push([x-w,cy-8,x+w,cy+8]);
    if(Math.abs(offset)>16)labels+=line(x,y,x,cy,c);
    labels+=txt(x,cy+4,text,'middle',c);
    break;
   }
  }
  return '<g class="trend-values" pointer-events="none">'+labels+'</g>';
 }
 function plot(rows,local=false,view=null,range=null){
  const all=rows.flatMap(p=>p.trend||p.history),points=all.filter(h=>h.value!=null);
  if(!points.length&&all.some(h=>h.pdf))return '<div class="no-chart">此里程碑未提供展延天數。切至「原始工期」或「預測與基準日」可查看含 PDF 補點的趨勢。</div>';
  if(!points.length)return '<div class="no-chart">'+(range?'所選區間無可比較的資料':'缺少可比較的已發布數值')+'</div>';
  const months=range?.months||[...new Set(all.map(p=>p.month))].sort(),start=R.index(months[0]);
  const span=R.index(months.at(-1))-start;
  const values=points.map(p=>p.value);
  if(!local)values.push(0);
  const low=Math.min(...values),high=Math.max(...values);
  const step=Math.max(1,Math.ceil((high-low)/(!local&&low<0&&high>0?3:4)));
  const bottom=low===high?low-step*2:!local&&low<0?(high===0?-4*step:Math.floor(low/step)*step):low;
  const {px,py}=projection(areas.trend,view);
  const X=m=>px(span?78+399*(R.index(m)-start)/span:280);
  const Y=v=>py(165-133*(v-bottom)/(4*step));
  let body=txt(9,14,'天','start');
  const reports=points.filter(h=>h.pdf),supplemental=reports[0];
  if(supplemental&&!range){
   const sources=reports.map(h=>h.pid+' '+h.month).join('、');
   body+=txt(520,14,'○ '+sources+' 里程碑表 PDF','end',reports.length===1?color(supplemental.pid):'#536775');
  }
  const tick=zoomTick(step,view);
  for(let v=view?Math.ceil(bottom/tick)*tick:bottom;v<=bottom+4*step;v+=tick){
   const y=Y(v);
   if(y<31.99||y>165.01)continue;
   body+=line(54,y,520,y)+txt(48,y+4,signed(v),'end');
  }
  if(Y(0)<=165&&Y(0)>=32)body+=line(54,Y(0),520,Y(0),'#667d8d','',1.5);
  const showAll=months.length<=6||!!supplemental&&months.length===7;
  if(view){
   let last=-Infinity;
   for(const m of months){
    const u=X(m);
    if(u<64||u>505||u-last<64)continue;
    body+=txt(u,193,m);last=u;
   }
  }else months.forEach((m,i)=>{if(showAll||i===months.length-1||(months.length-1-i>=Math.ceil(months.length/6)&&i%Math.ceil(months.length/6)===0))body+=txt(X(m),193,m);});
  let markers='',lines='';
  const dots=[],tips=new Map(),interactive=range&&!local;
  const series=(pid,markup)=>interactive?`<g data-series="${esc(pid)}">${markup}</g>`:markup;
  for(const p of rows){
   const c=color(p.pid),dash=!local&&hash(p.pid)%2?'6 3':'';
   const history=p.trend||p.history;
   let previousPublication;
   history.forEach((h,i)=>{
    const prior=previousPublication;
    if(!h.pdf)previousPublication=h;
    if(h.value==null)return;
    const prev=history[i-1],x=X(h.month),y=Y(h.value);
    const changed=h.changed??(!h.pdf&&prior&&(prior.analysis!==h.analysis||!R.sameBaseline(prior,h)));
    if(prev?.value!=null&&R.index(h.month)-R.index(prev.month)===1)lines+=series(p.pid,line(X(prev.month),Y(prev.value),x,y,c,dash,2.6));
    const ref=h.pdf?h.pdf.label+' · '+h.display.current_date+(settings.mode==='net'?' · 原始 '+signed(h.raw)+' 天':''):'v'+h.version;
    const mark=h.pdf?'data-source="pdf" r="5" fill="white" stroke="'+c+'" stroke-width="2.5"':'r="4.2" fill="'+c+'"';
    if(view&&(x<54||x>520||y<31.99||y>165.01))return;
    const key=x+','+y;
    if(!tips.has(key))tips.set(key,[]);
    tips.get(key).push(p.pid+(local?' '+p.id:'')+' '+h.month+' '+ref+' · '+mode()+' '+signed(h.value)+' 天');
    const priority=changed?4:h.pdf?3:i===history.length-1?2:1;
    dots.push({pid:p.pid,key,x,y,mark,c,priority,text:signed(h.value)+(changed?' *':''),below:(dash||supplemental&&x>303&&y<42)&&y<151});
   });
  }
  for(const {pid,key,x,y,mark,c,priority,text,below} of dots){
   markers+=series(pid,`<circle cx="${x}" cy="${y}" ${mark}><title>${esc(tips.get(key).join('\n'))}</title></circle>`);
   if(!view&&!interactive&&(showAll||priority>1))markers+=txt(x,y+(below?18:-10),text,'middle',c);
  }
  if(interactive){
   const keep=showAll||view?dots:dots.filter(d=>d.priority>1);
   markers+=trendLabels(keep);
   for(const p of rows)markers+=`<g class="focus-numbers" data-series="${esc(p.pid)}">${trendLabels(dots.filter(d=>d.pid===p.pid))}</g>`;
  }
  if(view)return body+clipped(lines,54,32,466,133)+markers+(interactive?'':trendLabels(dots));
  body+=lines;
  return svg(supplemental?'歷史趨勢，含里程碑表 PDF 補點':'已發布歷史趨勢',body+markers);
 }
 function matrixScale(points,view,width,screen){
  const {threshold,period}=R.catchUp;
  const ys=points.flatMap(p=>[p.forecast,p.trial??p.forecast]);
  const high=Math.max(6,...points.map(p=>p.d),...ys);
  const unit=10**Math.floor(Math.log10(high/6));
  const step=Math.ceil(high/(6*unit))*unit, max=step*6;
  const lastDay=Math.min(0,...points.map(p=>p.d));
  // Reserve enough space for the outer circle. Both sides of zero use the same units.
  const minX=screen?Math.min(-max*.055,lastDay-(max-lastDay)*10/(width-10))
   :Math.min(-max*.09,lastDay-max*.025);
  const minY=Math.min(0,...ys.map(y=>Math.floor(y/step)*step));
  const {left,top,height}=areas.matrix,right=left+width,bottom=top+height;
  const {px,py}=projection(areas.matrix,view);
  const X=d=>px(left+(max-d)*width/(max-minX));
  const Y=d=>py(top+(max-d)*height/(max-minY));
  const tick=zoomTick(step,view);
  // Keep the projection fixed and extend only the ticks into the extra pan space.
  const end=(size,offset,min)=>view?max-(offset+size/view.scale)*(max-min)/size:min;
  return {X,Y,left,right,top,bottom,screen,step:tick,max,minX:end(width,view?.x??0,minX),
   minY:end(height,view?.y??0,minY),ratio:1+threshold/period,view};
 }
 function matrixZones({X,Y,left,right,top,bottom,screen,step,max,minX,minY,ratio,view}){
  const zero=X(0),base=Y(0),cut=X(max/ratio),mid=(zero+right)/2;
  const x0=X(max),y0=Y(max);
  const label=(x,y,t,c,size=12)=>`<text x="${x}" y="${y}" fill="${c}" font-size="${size}" text-anchor="middle" font-weight="600">${t}</text>`;
  let body=txt(3,14,'距預測完成日（天）','start','#193e55')+(screen?
   `<text class="matrix-readout" x="${right}" y="12" font-size="12" text-anchor="end" fill="#284f65" pointer-events="none"></text>`
   :txt(right,14,'↓ 越靠下，剩餘天數越少','end'));
  const zones=`<path fill="#fbe5e2" d="M${x0} ${y0}H${zero}V${base}Z"/>
   <path fill="#fff0bd" d="M${x0} ${y0}H${cut}L${zero} ${base}Z"/>
   <path fill="#dcf2ec" d="M${x0} ${y0}L${zero} ${base}V${bottom}H${x0}Z"/>
   <rect x="${zero}" y="${top}" width="${Math.max(0,right-zero)}" height="${bottom-top}" fill="#efd5dc"/>`;
  const frame=content=>view?clipped(content,left,top,right-left,bottom-top):content;
  body+=frame(zones);
  const first=Math.floor(max/step)*step;
  const fmt=n=>n.toLocaleString('en-US');
  for(let n=first;n>=minY;n-=step){
   if(Y(n)<top||Y(n)>bottom)continue;
   body+=line(left,Y(n),right,Y(n),'#294c611d')+txt(left-6,Y(n)+4,fmt(n),'end');
  }
  let last=-Infinity;
  for(let n=first;n>=minX;n-=step){
   if(X(n)<left||X(n)>right-14)continue;
   const x=X(n);
   if((x-last<40&&n!==0)||(n>0&&zero-x<40)||(n<0&&x>right-15))continue;
   body+=line(x,top,x,bottom,'#294c611d')+txt(x,bottom+16,fmt(n));
   last=x;
  }
  const angle=Math.atan2(base-top,zero-left)*180/Math.PI;
  const ax=X(max*.38),ay=Y(max*.38*(1+ratio)/2);
  const amber='#8c500e',red='#b73829',green='#006e69',due='#982140';
  const call=X(max*.25),cy=Y(max*.58);
  body+=line(left,top,left,bottom,'#8a9ca5')+line(left,bottom,right,bottom,'#8a9ca5')+
   frame(line(x0,y0,zero,base,'#168f7d','',1.8)+line(cut,y0,zero,base,'#bf661b','5 4',1.8)+
    line(zero,top,zero,bottom,'#b62e4e','',1.6))+
   txt(view?right:zero,273,'距原目標日（天）　時間推進 →','end','#193e55');
  if(zero>=left&&zero<=right)body+=txt(Math.min(zero,right-28),top-5,'今日到期','middle',due);
  if(view)return body+label(84,273,'正常',green)+label(149,273,'落後',amber)+
   label(220,273,'明顯落後',red)+label(292,273,'逾期',due);
  body+=
   label(mid,132,'逾期',due,13)+label(mid,149,'未完成',due,11)+
   label(X(max*.77),Y(max*.24),'正常',green,15)+label(X(max*.77),Y(max*.24)+17,'提前或如期',green,11)+
   label(X(max*.25),Y(max*.78),'明顯落後',red,15)+label(X(max*.25),Y(max*.78)+17,'每月需追趕超過 '+R.catchUp.threshold+' 天',red,11)+
   `<g transform="translate(${ax} ${ay}) rotate(${angle})">${label(0,4,'落後',amber,12)}</g>`+
   line(X(max*.47),Y(max*.47*(1+ratio)/2),call-74,cy,'#b7781a')+
   `<rect x="${call-71}" y="${cy-10}" width="142" height="20" rx="4" fill="#fff0bd"/>`+
   label(call,cy+4,'0 ＜ 每月需追趕 ≤ '+R.catchUp.threshold+' 天',amber,11);
  return body;
 }
 function matrixMarks(points,{X,Y,left,right,top,bottom,max,view,screen}){
  const visible=y=>y!=null&&y>=top-.01&&y<=bottom+.01;
  const spots=points.map(p=>({p,x:X(p.d),y:Y(p.forecast),ty:p.trial==null?null:Y(p.trial)}))
   .filter(({x,y,ty})=>!view||x>=left-.01&&x<=right+.01&&(visible(y)||visible(ty)));
  const occupied=spots.flatMap(({x,y,ty})=>[y,ty].filter(t=>t!=null).map(t=>[x-7,t-7,x+7,t+7]));
  if(!view)for(const [u,v,w,h] of [[.25,.78,65,22],[.25,.58,74,12],[.77,.24,40,22],[.38,.41,16,11]]){
   occupied.push([X(max*u)-w,Y(max*v)-12,X(max*u)+w,Y(max*v)+h]);
  }
  if(!view)occupied.push([X(0),118,right,155]);
  let lines='',marks='';
  for(const {p,x,y,ty} of spots.sort((a,b)=>a.x-b.x)){
   const c=({DEMO01:'#125e99',DEMO01A:'#713e9d',DEMO02B:'#00766e'})[p.pid]||color(p.pid);
   const half=Math.max(33,p.pid.length*4.5+6),side=((x>left+2*half+12&&p.d>max*.8)||x>right-2*half-12)?-1:1;
   const offsets=p.forecast===p.d?[21,0,-21]:p.forecast>p.d*1.1?[-21,0,21]:[0,-21,21];
   const anchor=visible(y)?y:ty;
   let lx=x,ly=anchor;
   // Keep markers on their actual dates. Move only labels when projects overlap.
   const shifts=[...offsets,-43,43,-65,65,-87,87,-109,109,-131,131,-153,153,-175,175];
   const candidates=screen?shifts.flatMap(dy=>(Math.abs(dy)>=21?[13,-half/2,-half,half+13,2*half+20,4*half+27]:[13,half+13,2*half+20,4*half+27]).map(reach=>[reach,dy]))
    .sort(([r1,y1],[r2,y2])=>Math.hypot(half+r1,y1)-Math.hypot(half+r2,y2))
    :[13,2*half+20,4*half+27].flatMap(reach=>shifts.map(dy=>[reach,dy]));
   place:for(const [reach,dy] of candidates)for(const sign of [side,-side]){
    const a=x+sign*(half+reach),b=anchor+dy;
    if(a-half<left||a+half>right||b<top+9||b>bottom-9)continue;
    lx=a;ly=b;
    if(!occupied.some(([l,t,r,d])=>a+half+2>l&&a-half-2<r&&b+10>t&&b-10<d))break place;
   }
   occupied.push([lx-half,ly-10,lx+half,ly+10]);
   const title=esc([p.pid,p.id,p.month+' v'+p.version,'資料日 '+p.date,
    '原目標 '+p.display.reference_date+'（剩 '+p.d+' 天）','預測完成 '+p.display.current_date+'（剩 '+p.forecast+' 天）',
    '原始偏差 '+signed(p.raw)+' 天',ty!=null?'展延試算後剩 '+p.trial+' 天':null,
    settings.mode==='net'&&ty==null?'無適用試算':null,p.level,p.speed!=null?'每月需追趕 '+rate(p)+' 天':null,p.analysis].filter(Boolean).join(' · '));
   const highlight=R.risk(p.d,p.d-p.forecast).level==='明顯落後';
   lines+=`<g class="risk-guide" data-guide="${esc(p.pid)}">`+
    line(x,anchor,lx,ly,c)+(ty==null?'':line(x,Math.max(top,Math.min(bottom,y)),x,Math.max(top,Math.min(bottom,ty)),c,'3 2',1.5))+'</g>';
   marks+=`<g role="button" tabindex="0" aria-pressed="false" data-project="${esc(p.pid)}" aria-label="${title}" class="risk-marker" data-days="${p.d}" data-finish="${p.forecast}" font-weight="700">
    <title>${title}</title>
    ${highlight&&visible(y)?`<circle cx="${x}" cy="${y}" r="9" fill="${c}" opacity=".17"/>`:''}
    ${!visible(ty)?'':`<circle data-trial="${p.trial}" cx="${x}" cy="${ty}" r="${ty===y?8:4.5}" fill="white" stroke="${c}" stroke-width="2"/>`}
    ${visible(y)?`<circle data-target="${p.d}" data-forecast="${p.forecast}" cx="${x}" cy="${y}" r="5.5" stroke="white" stroke-width="2" fill="${c}"/>`:''}
    <rect x="${lx-half}" y="${ly-10}" width="${half*2}" height="20" rx="4" fill="${highlight?c:'white'}" fill-opacity=".96"/>
    ${txt(lx,ly+4,p.pid,'middle',highlight?'white':c)}</g>`;
  }
  return lines+marks;
 }
 function matrix(ps,view=null,plotWidth=null){
  const points=[],missing=[];
  for(const p of ps){
   if(p.done)continue;
   const forecast=R.delta(p.display.current_date,p.date);
   if(p.d==null||forecast==null){
    missing.push(link(p.pid)+' 缺'+(!p.date?'資料日':p.d==null?'目標日':'預測完成日'));
    continue;
   }
   const trial=settings.mode==='net'&&p.net!=null&&Number.isFinite(p.c)?forecast-p.c:null;
   points.push({...p,forecast,trial});
  }
  const scale=matrixScale(points,view,plotWidth??areas.matrix.width,plotWidth!==null);
  const body=points.length?matrixZones(scale)+matrixMarks(points,scale):txt((scale.left+scale.right)/2,136,missing.length?'無可定位工程':'無未完成工程');
  if(view||plotWidth!==null)return body;
  return svg('工期風險矩陣',body,606,280)+(missing.length?'<div class="chart-key">未定位　'+missing.join('　')+'</div>':'');
 }
 const matrixKey=()=>settings.mode==='net'?'● 原始預測　○ 展延試算（如有）':'原始工期';
 return {areas,figures,styleKey:id=>hash(id)%2?"┄":"━",settings,controls,change,mode,note,signed,select,box,badge,link,rate,grade,load,metric,info,plot,matrix,matrixKey,color,cutoff};
})();
