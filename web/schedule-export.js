"use strict";
window.ScheduleExport=(()=>{
 const day=86400000,iso=n=>new Date(n).toISOString().slice(0,10);
 const esc=v=>window.ScheduleApp.esc(String(v??''));
 const paper={A4:[210,297],A3:[297,420],A2:[420,594],A1:[594,841],A0:[841,1189]};
 function extent(rows,month){
  let a=Infinity,b=-Infinity;
  for(const row of rows)for(const key of ['baseline_start','baseline_finish','actual_start','actual_finish','start','finish']){
   const n=Date.parse(row[key]);
   if(Number.isFinite(n)){a=Math.min(n,a);b=Math.max(n,b)}
  }
  return b>=a?[a,b]:[Date.parse(month+'-01'),Date.parse(month+'-01')+30*day]
 }
 function open(d,path){
  const {state}=window.ScheduleApp;
  const title=path?'時間路徑圖':'工程時程查詢';
  const groups=path?[d.selected_ref]:d.groups;
  const projects=groups.map(g=>{
   const p=state.context.projects.find(p=>p.id===g.project_id);
   const date=(groups.length>1?d.focusSources[g.project_id]:d).data_date;
   return [p?.name?.startsWith(g.project_id)?p.name:[g.project_id,p?.name].filter(Boolean).join(' '),g.month+' v'+g.version,'資料日期 '+(date||'未提供')].filter(Boolean).join('　')
  });
  const view=path?path.info():window.CompactPlan.exportView();
  const full=view.full||extent(d.activities,d.month),current=view.range||full;
  const result=path?d.activities.filter(a=>view.ids.has(a.id)):state.filtered;
  const dialog=document.createElement('dialog');
  dialog.className='schedule-export';
  dialog.setAttribute('aria-labelledby','export-heading');
  const reports=window.SiteMonthly?.reportPanel?.(d)||'';
  const csv=!path&&document.getElementById('plan-csv');
  dialog.innerHTML=`<form novalidate>
   <div class="ex-head"><h2 id="export-heading">匯出<span>${title}</span></h2><button type="button" aria-label="關閉" data-close>×</button></div>
   ${reports?'<div class="ex-tabs"><button type="button" data-purpose="view" aria-pressed="true">目前畫面</button><button type="button" data-purpose="reports" aria-pressed="false">標準報表</button></div><section data-standard hidden>'+reports+'</section>':''}
   <div class="ex-tabs ex-formats"><button type="button" data-format="xlsx">Excel</button><button type="button" data-format="pdf">PDF／列印</button></div>
   <div class="ex-main"><div class="ex-settings">
   <div class="ex-info">${projects.map(esc).join('<br>')}</div>
   <label>輸出範圍<select name="scope"><option value="filtered">目前篩選結果（${result.length.toLocaleString()} 筆）</option><option value="all">全部作業（${d.activities.length.toLocaleString()} 筆）</option></select></label>
   <div data-panel="xlsx">
    ${path?'<p>包含「工序彙整」及「作業明細」。彙整依圖面工序列示，同一作業在明細中只列一次。</p>':'<label>作業明細<select name="fields" id="export-fields"><option value="all">全部欄位</option><option value="visible">顯示欄位</option></select></label>'}

    ${csv?csv.innerHTML:''}
   </div>
   <div data-panel="pdf" hidden>
    <div class="ex-paper"><label>紙張大小<select name="paper">${Object.keys(paper).map(k=>'<option '+(k==='A3'?'selected':'')+'>'+k+'</option>').join('')}</select></label>
    <label>方向<select name="direction"><option value="landscape">橫式</option><option value="portrait">直式</option></select></label></div>
    <label>時間範圍<select name="range"><option value="current">目前檢視範圍</option><option value="full">全部工期</option><option value="custom">自訂日期</option></select></label>
    <div class="ex-dates"><input type="date" aria-label="開始日期" name="start"><span>至</span><input type="date" aria-label="結束日期" name="end"></div>
    <label>分頁方式<select name="pages"><option value="auto">垂直自動分頁</option><option value="fit">指定頁數上限</option><option value="single" ${path?'selected':''}>單頁完整呈現</option></select></label>
    <label>縮放比例<span class="ex-num"><input type="number" name="scale" min="10" max="150" value="${path?100:75}">%　橫向固定一頁</span></label>
    <label hidden>頁數上限<span class="ex-num">1 頁寬 × <input type="number" name="targetPages" min="1" max="9999" value="10"> 頁高</span></label>
    <div class="ex-flags">${[['glow','高亮',view.glow],['links','作業連線',view.links],['legend','圖例',true]].map(([key,v,on])=>`<label><input type="checkbox" name="${key}" ${on?'checked':''}>顯示${v}</label>`).join('')}</div>
    <p>在列印預覽選擇「另存為 PDF」或印表機。建議關閉瀏覽器的頁首及頁尾。</p>
   </div>
   <div role="alert"></div></div>
   <div class="ex-preview">
    <div><strong></strong><small></small></div>
    <div class="ex-stage"><iframe title="列印版面預覽" sandbox></iframe></div>
    <div><button type="button" class="btn" name="prev">上一頁</button><input type="number" name="page" aria-label="預覽頁碼" min="1"><button type="button" class="btn" name="next">下一頁</button></div>
   </div></div>
   <div class="ex-actions"><button type="button" class="btn" data-close>取消</button><button class="btn primary" type="submit"></button></div>
  </form>`;
  document.body.append(dialog);

  dialog.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>dialog.close());
  const form=dialog.querySelector('form'),c=form.elements,send=form.querySelector('[type=submit]'),error=form.querySelector('[role=alert]');
  let pdf=false,standard=false;
  for(const b of form.querySelectorAll('[data-purpose]'))b.onclick=()=>{
   standard=b.dataset.purpose==='reports';
   for(const item of form.querySelectorAll('[data-purpose]'))item.setAttribute('aria-pressed',String(item===b));
   form.querySelector('[data-standard]').hidden=!standard;
   for(const section of form.querySelectorAll('.ex-formats,.ex-main,.ex-actions'))section.hidden=standard;
   if(standard){clearTimeout(timer);dialog.classList.remove('is-pdf')}
   else queue()
  };
  c.glow.disabled=!view.glow;
  function select(format){
   pdf=format==='pdf';
   for(const b of form.querySelectorAll('[data-format]'))b.setAttribute('aria-pressed',String(b.dataset.format===format));
   for(const p of form.querySelectorAll('[data-panel]'))p.hidden=p.dataset.panel!==format;
   send.textContent=pdf?'列印／另存 PDF':'匯出 Excel';
   error.textContent='';queue()
  }
  for(const b of form.querySelectorAll('[data-format]'))b.onclick=()=>select(b.dataset.format);
  c.range.onchange=()=>{
   const custom=c.range.value==='custom';
   c.start.disabled=c.end.disabled=!custom;
   if(!custom)[c.start.value,c.end.value]=(c.range.value==='full'?full:current).map(iso)
  };
  const preview=form.querySelector('.ex-preview'),status=preview.querySelector('strong'),sheet=preview.querySelector('iframe');
  let index=0,output=null,timer,cacheKey,cacheImage;
  const stage=preview.querySelector('.ex-stage');
  function fit(){
   if(!output)return;
   const {w,h}=output.plan;
   const px=96/25.4,width=(w+18)*px,height=(h+18)*px;
   const ratio=Math.min((stage.clientWidth-16)/width,(stage.clientHeight-16)/height);
   Object.assign(sheet.style,{width:width+'px',height:height+'px',transform:'translate(-50%,-50%) scale('+Math.max(0,ratio)+')'})
  }
  const observer=new ResizeObserver(fit);observer.observe(stage);
  dialog.onclose=()=>{clearTimeout(timer);observer.disconnect();dialog.remove()};
  function showPage(i){
   if(!output)return;
   const {plan:p}=output,n=p.pages.length;
   index=Math.max(0,Math.min(i,n-1));
   c.page.value=index+1;c.page.max=n;
   c.prev.disabled=index===0;c.next.disabled=index===n-1;
   sheet.srcdoc=layout(title,projects,output,index);
   fit()
  }
  c.prev.onclick=()=>showPage(index-1);c.next.onclick=()=>showPage(index+1);
  c.page.onchange=()=>showPage(c.page.valueAsNumber-1||0);
  c.page.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();c.page.onchange()}};
  function build(){
   const all=c.scope.value==='all',rows=all?d.activities:result;
   if(!rows.length)throw Error('目前無符合條件的作業，請調整輸出範圍。');
   const start=c.start.valueAsNumber,end=c.end.valueAsNumber;
   if(!(start<=end)||c.start.value.length!==10||c.end.value.length!==10)throw Error('請確認起訖日期，結束日期須等於或晚於開始日期。');
   const mode=c.pages.value,scale=c.scale.valueAsNumber,target=mode==='single'?1:c.targetPages.valueAsNumber;
   if(mode==='auto'&&!(scale>=10&&scale<=150))throw Error('縮放比例請輸入 10 至 150%。');
   if(mode==='fit'&&(!Number.isInteger(target)||target<1||target>9999))throw Error('請輸入 1 至 9,999 頁。');
   const o={start,end,all,glow:c.glow.checked,links:c.links.checked,legend:c.legend.checked,
    mode,scale,target,size:c.paper.value,landscape:c.direction.value==='landscape'};
   const key=JSON.stringify([start,end,all,o.glow,o.links]);
   if(path&&key!==cacheKey){cacheImage=path.print(o);cacheKey=key}
   const cuts=path?cacheImage.cuts:rows.map((_,i)=>(i+1)*rowHeight);
   const p=plan(projects,cuts,path,o,path?cacheImage.axisHeight:50);
   const image=path?cacheImage:gantt(rows,view,o,d,p.width);
   return {plan:p,image,o}
  }
  function refresh(){
   clearTimeout(timer);
   if(!pdf)return;
   try{
    output=build();
    const {percent,pages}=output.plan;
    status.textContent='預估 '+pages.length+' 頁';
    preview.querySelector('small').textContent='實際比例 '+Number(percent.toFixed(2))+'%'+(percent<50?' · 字體較小':'');
    sheet.hidden=false;error.textContent='';
    showPage(index)
   }catch(ex){
    output=null;sheet.hidden=true;error.textContent=ex.message;status.textContent='無法預覽';preview.querySelector('small').textContent=''
   }
  }
  function queue(){
   clearTimeout(timer);output=null;
   dialog.classList.toggle('is-pdf',pdf);
   c.scale.closest('label').hidden=c.pages.value!=='auto';
   c.targetPages.closest('label').hidden=c.pages.value!=='fit';
   if(pdf){status.textContent='準備預覽…';timer=setTimeout(refresh,160)}
  }
  form.oninput=e=>{if(e.target!==c.page)queue()};
  form.onchange=e=>{if(e.target!==c.page)queue()};
  c.range.onchange();select('xlsx');
  form.onsubmit=async e=>{
   e.preventDefault();e.stopPropagation();if(standard)return;send.disabled=true;error.textContent='';
   try{
    const all=c.scope.value==='all',rows=all?d.activities:result;
    if(!rows.length)throw Error('目前無符合條件的作業，請調整輸出範圍。');
    if(pdf){
     clearTimeout(timer);
     if(!output)output=build();
     await printDocument(title,projects,output)
    }else{
     const summary=path?path.summary(all):null;
     const fields=c.fields?.value==='visible'?window.CompactPlan.fields():null;
     await window.IntegratedSchedule.exportRows(d,rows,fields,summary,all)
    }
    dialog.close()
   }catch(ex){error.textContent=ex.message}
   finally{send.disabled=false}
  };
  dialog.showModal()
 }
 // Logical coordinates stay constant across paper sizes. Every break is a row edge.
 function gantt(rows,view,o,d,width){
  const tones=view.bars,classic=view.classic;
  const chartFont=classic?'"MS Sans Serif","Microsoft Sans Serif",Arial,PMingLiU,"Microsoft JhengHei",sans-serif':'"Microsoft JhengHei",sans-serif';
  const L=840,R=width-4,h=rowHeight,span=o.end-o.start+day;
  const x=n=>L+(n-o.start)/span*(R-L);
  const text=(x,y,t,size=15,color='#17394a')=>`<text x="${x}" y="${y}" font-family="${esc(chartFont)}" font-size="${size}" fill="${color}">${esc(t)}</text>`;
  const box=(x,y,w,h,fill,outline=false)=>`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}"${outline?' stroke="#203040" stroke-width=".8"':''}/>`;
  const cuts=[],cells=new Map(),height=rows.length*h;
  const heads=[[9,'作業 ID'],[175,'作業名稱'],[550,'進度'],[623,'開始'],[730,'完成']];
  let axis=heads.map(([x,v])=>text(x,30,v,17)).join(''),grid='';
  const bands=[],lines=[];
  const tick=span/day/8,months=tick>100?Math.ceil(tick/365)*12:tick>32?3:tick>14?1:0;
  const cursor=new Date(o.start);
  if(months)cursor.setUTCMonth(Math.floor(cursor.getUTCMonth()/months)*months,1);
  while(+cursor<=o.end){
   const n=+cursor;
   if(months)cursor.setUTCMonth(cursor.getUTCMonth()+months);
   else cursor.setUTCDate(cursor.getUTCDate()+Math.ceil(tick));
   const a=Math.max(L,x(n)),b=Math.min(R,x(+cursor));
   const label=months>=12?iso(n).slice(0,4):months?iso(n).slice(0,7):iso(n).slice(5);
   grid+=box(a,0,1,height,'#d5e2e8');
   if(b-a>label.length*9)axis+=text(a+5,31,label)
  }
  if(d.data_date&&x(Date.parse(d.data_date))>=L&&x(Date.parse(d.data_date))<=R)
   grid+=`<path stroke="#365267" stroke-dasharray="6 5" d="M${x(Date.parse(d.data_date))} 0v${height}"/>`;
  const ctx=document.createElement('canvas').getContext('2d');
  ctx.font='15px '+chartFont;
  function label(t,x,y,w){
   let str=String(t||''),first='';
   if(ctx.measureText(str).width>w){
    let i=1;while(i<str.length&&ctx.measureText(str.slice(0,i+1)).width<w)i++;
    first=text(x,y+17,str.slice(0,i));str=str.slice(i);
    if(ctx.measureText(str).width>w){
     str=str.slice(0,Math.ceil(w/4));
     while(str.length&&ctx.measureText(str+'…').width>w)str=str.slice(0,-1);
     str+='…'
    }
   }
   return first+text(x,y+(first?34:26),str)
  }
  rows.forEach((a,i)=>{
   const y=i*h,start=a.actual_start||a.start,finish=a.actual_finish||a.finish;
   let body='';
   const glow=o.glow&&view.glows(a);
   cuts.push(y+h);
   if(glow||i%2)body+=box(0,y,width,h,glow?'#fff0ad':'#f3f7f9');
   body+=label((d.groups.length>1?a.ref.project_id+' / ':'')+a.id,9,y,158)+label((a.has_baseline===false?'[新增] ':'')+a.name,175,y,365);
   body+=text(550,y+26,a.percent==null?'—':+a.percent.toFixed(1)+'%')+text(623,y+26,start||'—')+text(730,y+26,finish||'—');
   function bar(lo,hi,base){
    if(!lo&&!hi)return;
    const left=x(Date.parse(lo||hi)),right=x(Date.parse(hi||lo)+day);
    if(!base)cells.set(a,{left,right,y:y+16});
    const u=Math.max(L,left),v=Math.min(R,right);
    if(v<=u)return;
    const color=base?tones.base:tones.milestone;
    if(!lo||!hi||a.is_milestone){
     const cx=(u+v)/2,cy=y+(base?31:15);
     body+=`<path fill="${color}" stroke="#203040" stroke-width=".8" d="M${cx} ${cy-6}l6 6-6 6-6-6Z"/>`
    }else if(base)body+=box(u,y+28,Math.max(2,v-u),6,color,true);
    else{
     const barWidth=Math.max(2,v-u);
     body+=box(u,y+10,barWidth,12,view.pathMain.has(a)?tones.critical:tones.remaining);
     const progress=left+(right-left)*(a.source_actual_start?0:(a.percent||0)/100);
     if(progress>u)body+=box(u,y+10,Math.min(v,progress)-u,12,tones.progress);
     if(classic)body+=`<rect x="${u}" y="${y+10}" width="${barWidth}" height="12" fill="none" stroke="#000"/>`
    }
   }
   bar(a.baseline_start,a.baseline_finish,true);bar(start,finish,false);bands.push(body)
  });
  if(o.links)for(const e of view.edges(rows)){
   const a=cells.get(e.before),b=cells.get(e.after);
   if(!a||!b||!e.from||!e.to)continue;
   const u=e.from.side==='完成'?a.right:a.left,v=e.to.side==='完成'?b.right:b.left;
   if(Math.min(u,v)<L||Math.max(u,v)>R)continue;
   lines.push({min:Math.min(a.y,b.y),max:Math.max(a.y,b.y),svg:`<path d="M${u} ${a.y}H${(u+v)/2}V${b.y}H${v}" fill="none" stroke="#30445a"/><circle cx="${v}" cy="${b.y}" r="3" fill="#30445a"/>`})
  }
  function slice(start,end){
   const edges=lines.filter(edge=>edge.max>=start&&edge.min<end).map(edge=>edge.svg);
   return bands.slice(start/h,end/h).join('')+grid+edges.join('')
  }
  return {width,axis,slice,cuts,note:rows.length.toLocaleString()+' 筆作業',
   legend:view.legend}
 }
 function paginate(cuts,limit){
  const pages=[];
  let top=0,last=0;
  for(const edge of cuts){
   if(edge-top>limit&&last>top){pages.push([top,last]);top=last}
   last=edge
  }
  if(last>top)pages.push([top,last]);
  return pages
 }
 const rowHeight=42;
 // 100% corresponds to the native A3 landscape table. Keep the time axis on one sheet.
 function plan(projects,cuts,path,o,axisHeight=50){
  const [short,long]=paper[o.size],w=(o.landscape?long:short)-18,h=(o.landscape?short:long)-18;
  const header=18+projects.length*5,footer=o.legend?16:10;
  const space=h-header-footer-2;
  const native=path?1540:1700,unit=402/native;
  let mm=Math.min(w/(path?native:1120),unit*o.scale/100);
  if(o.mode!=='auto'){
   // Find the smallest row budget that fits the requested number of pages.
   let lo=cuts.reduce((max,v,i)=>Math.max(max,v-(cuts[i-1]||0)),1),hi=cuts.at(-1);
   while(lo<hi){
    const mid=Math.floor((lo+hi)/2);
    if(paginate(cuts,mid).length<=o.target)hi=mid;else lo=mid+1
   }
   mm=Math.min(w/native,space/(axisHeight+lo))
  }
  const width=path||o.mode==='single'?native:Math.floor(w/mm+1e-7);
  const pages=paginate(cuts,Math.floor(space/mm+1e-7)-axisHeight);
  return {w,h,width,header,footer,space,pages,size:width*mm,percent:mm/unit*100}
 }
 function layout(title,projects,output,only){
  const {plan:p,image,o}=output;
  const {width,axis,body,legend,note,axisHeight=50}=image;
  const {w,h,header,footer,space,pages}=p;
  const sections=pages.map(([start,end],i)=>{
   if(only!=null&&i!==only)return '';
   const size=Math.min(w,p.size,space*width/(axisHeight+end-start));
   return `<section>
    <header><strong>${esc(title)}</strong><b>${iso(o.start)} — ${iso(o.end)}</b></header>
    <div class="meta">${projects.map(esc).join('<br>')}</div>
    <div class="chart">
     <svg width="${size}mm" height="${size*(axisHeight+end-start)/width}mm" viewBox="0 0 ${width} ${axisHeight+end-start}">
      <rect width="100%" height="${axisHeight}" fill="#e1eef1"/>${axis}
      <svg y="${axisHeight}" width="${width}" height="${end-start}" viewBox="0 ${start} ${width} ${end-start}" overflow="hidden">${image.slice?image.slice(start,end):'<use href="#chart-body"/>'}</svg>
     </svg>
    </div>
    <footer><div>${esc(note)}${o.legend?'<div class="legend">'+legend+'</div>':''}</div><b>${i+1} / ${pages.length}</b></footer>
   </section>`
  }).join('');
  return `<!doctype html><html lang="zh-Hant"><meta charset="utf-8"><title>${esc(title)}</title><style>
   @page{size:${w+18}mm ${h+18}mm;margin:8mm}
   *{box-sizing:border-box;print-color-adjust:exact;-webkit-print-color-adjust:exact}
   body{margin:0;color:#163548;font:10pt/1.35 "Microsoft JhengHei",sans-serif}
   section{width:${w}mm;height:${h}mm;display:flex;flex-direction:column;break-inside:avoid}
   section+section{break-before:page}
   header,footer{display:flex;align-items:center;justify-content:space-between}
   header{height:11mm;border-bottom:2px solid #126e68}
   header strong{font-size:16pt}
   .meta{line-height:5mm;height:${header-11}mm;padding-top:2mm}
   .chart{flex:1;display:flex;justify-content:center;align-items:flex-start}
   footer{height:${footer}mm;border-top:1px solid #acc1cb;font-size:9pt}
   @media screen{body{padding:9mm}section{overflow:hidden}}
   .legend{margin-top:1mm}.legend span{margin-right:3mm}
   .legend i{display:inline-block;width:4mm;height:2.5mm;margin-right:1mm;border:.2mm solid #203040}.legend .tone-milestone{width:2mm;height:2mm;transform:rotate(45deg)}
  </style><body><svg width="0" height="0" style="position:absolute"><defs><g id="chart-body">${body||''}</g></defs></svg>${sections}</body></html>`
 }
 async function printDocument(title,projects,output){
  const html=layout(title,projects,output);
  document.getElementById('schedule-print')?.remove();
  const frame=document.createElement('iframe');
  frame.id='schedule-print';frame.title='列印預覽';
  frame.style.cssText='position:fixed;left:-200vw;top:0;width:100vw;height:100vh;border:0';
  const loaded=new Promise(resolve=>frame.onload=resolve);
  frame.srcdoc=html;document.body.append(frame);
  await loaded;
  await frame.contentDocument.fonts.ready;
  frame.contentWindow.onafterprint=()=>setTimeout(()=>frame.remove(),500);
  frame.contentWindow.print()
 }
 return {open,plan}
})();
