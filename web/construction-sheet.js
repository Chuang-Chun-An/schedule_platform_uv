// The host provides project-scoped data and API calls. All sheet events stay in the frame.
window.mountConstructionSheet=function mountConstructionSheet(host,xlsx){
"use strict";
const $=id=>document.getElementById(id),esc=v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const ScheduleApp={esc},clone=structuredClone,DAY=86400000,iso=n=>new Date(n).toISOString().slice(0,10),date=s=>Date.parse(s),span=(s,e)=>s&&e?(date(e)-date(s))/DAY+1:'',uid=()=>crypto.randomUUID();
const paths={logo:'M2 18h20M3 15V9l9-5 9 5v6M8 7v8M16 7v8M3 11h18',plus:'M12 4v16M4 12h16',edit:'M4 20l4-1L21 6l-3-3L5 16zM14 7l3 3',down:'M5 9l7 7 7-7',left:'M15 5l-7 7 7 7',right:'M9 5l7 7-7 7',up:'M5 15l7-7 7 7',save:'M4 3h13l4 4v14H3V3h1M8 3v6h8V3M7 21v-8h10v8',out:'M12 2v13m-5-5 5 5 5-5M4 15v6h16v-6',chart:'M3 3v18h18M7 6h9M11 11h10M7 16h6',undo:'M9 5L3 11l6 6M4 11h9q7 0 7 8',redo:'M15 5l6 6-6 6M20 11h-9q-7 0-7 8',indent:'M3 5h18M3 19h18M12 10h9M12 14h9M4 9l3 3-3 3',outdent:'M3 5h18M3 19h18M12 10h9M12 14h9M7 9l-3 3 3 3',full:'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6',help:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M9 9a3 3 0 1 1 4 3l-1 2M12 17h.1',remove:'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',minus:'M4 12h16',eye:'M2 12Q12-3 22 12Q12 27 2 12M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',more:'M5 12h.3M12 12h.3M19 12h.3'};
const ico=k=>k?`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[k]}"/></svg>`:'';
const btn=(a,t='',ic='',cl='',title=t)=>`<button type="button" data-a="${a}" class="${cl}" aria-label="${esc(title)}" title="${esc(title)}">${ico(ic)}${esc(t)}</button>`;
const opt=(v,t,sel)=>`<option value="${esc(v)}" ${String(v)===String(sel)?'selected':''}>${esc(t)}</option>`,sep='<i class="sep"></i>',grow='<div class="grow"></div>';
const mini=(a,ic,t)=>btn(a,'',ic,'mini',t);
const columns=[['name','工作名稱',245],['start','施工開始',110],['end','施工完成',110],['pct','進度 %',78],['firm','施工廠商',145],['pre','前置工作',180],['note','施工說明',250],['bs','預定開始',110],['be','預定完成',110],['days','工期',70]];
const blank=(level=0,name='')=>({name,level,start:'',end:'',bs:'',be:'',firm:'',pct:'',note:'',pre:'',fold:false});
function copyPart(p,level=1){return {...blank(level),...p}}
function initial(title,day,rows=[]){return {title,day,id:uid(),rows,period:'6',base:true,offset:0,start:'',end:'',widths:columns.map(c=>c[2]),split:56,chart:true}}
const {editable,pid,options:sources}=host;
window.ScheduleApp={esc};
let reports=clone(host.reports),active,editing=false,preview=false,dirty=false,busy=false,
 historyStack=[],future=[],focus=0,col=0,tail=0,lastCol=0,group=-1,filter='',clock,visible=[],computed=[];
function fallback(){
 const d=host.example;
 if(!d)return initial('尚無施工報告',iso(Date.now()),[]);
 const zone=d.zones.find(z=>z.groups.some(g=>g.items.some(p=>p.pct>0&&p.pct<100)))||d.zones[0];
 const rows=[];
 const groups=zone.groups.filter(g=>g.items.some(p=>p.pct>0&&p.pct<100));
 for(const g of (groups.length?groups:zone.groups).slice(0,3)){
  rows.push(blank(0,g.name),...g.items.map(p=>copyPart(p)))
 }
 const doc=initial(zone.name+' 施工進度',d.date,rows);
 doc.example=true;return doc
}
const empty=!reports.length?fallback():null;
function toast(t){$('toast').textContent=t;$('toast').hidden=false;clearTimeout(clock);clock=setTimeout(()=>$('toast').hidden=true,4800)}
async function save(){
 if(!editable||busy||!commit())return;
 if(!active.rows.some(r=>r.name.trim()))return toast('請至少填寫一項工作名稱');
 const copy=clone(active);
 while(copy.rows.length&&isBlank(copy.rows.at(-1)))copy.rows.pop();
 try{
  document.body.inert=busy=true;
  const result=await host.write(copy.revision?'update':'create',copy);
  reports=[Object.assign(copy,result),...reports.filter(r=>r.id!==result.id)];
  switchTo(copy,false,focus);
  toast('已儲存 '+copy.day+' 的報告')
 }catch(ex){toast(ex.message)}
 finally{document.body.inert=busy=false}
}
window.canLeaveReport=()=>{
 if(busy){toast('正在儲存，請稍候');return false}
 if(!commit())return false;
 return !dirty||confirm('離開會放棄尚未儲存的報告變更，確定離開？')
};
function switchTo(r,edit=false,f=0){
 if(!r)r=empty||fallback();
 if(r.example&&!f)f=Math.max(0,r.rows.findIndex(p=>p.pct>0&&p.pct<100));
 active=clone(r);editing=edit;preview=false;dirty=false;historyStack=[];future=[];group=-1;filter='';focus=tail=f;col=lastCol=0;
 $('area').scrollTop=0;$('grid').scrollLeft=0;paint()
}
function setMode(edit){editing=edit;group=-1;filter='';tail=focus;lastCol=col;paint()}
function endOf(rows,i){let j=i+1;while(j<rows.length&&rows[j].level>rows[i].level)j++;return j}
function aggregate(rows){
 const result=rows.map(r=>({...r,days:span(r.start,r.end),group:false}));
 const stack=[];
 for(let i=result.length-1;i>=0;i--){
  const row=result[i];
  while(stack.length&&stack.at(-1).level>row.level){
   const child=stack.pop();
   if(!row.group)Object.assign(row,{group:true,bs:'',be:'',start:'',end:'',pct:''});
   for(const k of ['bs','be','start','end'])if(child[k]&&(!row[k]||(['bs','start'].includes(k)?child[k]<row[k]:child[k]>row[k])))row[k]=child[k]
  }
  row.days=span(row.start,row.end);stack.push(row)
 }
 return result
}
function selectedRows(){
 const rows=active.rows,shown=new Set();let skip=0;
 for(let i=0;i<rows.length;i++){
  if(i<skip)continue;
  if(group>=0&&(i<group||i>=endOf(rows,group)))continue;
  const r=computed[i];
  if(r.group){if(r.fold)skip=endOf(rows,i);if(!filter||r.fold)shown.add(i)}
  else if(!filter||(filter==='open'?r.pct!==100:r.pct>0&&r.pct<100)){
   shown.add(i);let lvl=r.level;
   for(let j=i-1;j>=0&&lvl>0;j--)if(rows[j].level<lvl){shown.add(j);lvl=rows[j].level}
  }
 }
 return [...shown].sort((a,b)=>a-b)
}
function range(){
 if(active.period==='custom')return [date(active.start),date(active.end)+DAY];
 if(active.period==='all'){
  const days=computed.flatMap(r=>[r.start,r.end,...(active.base?[r.bs,r.be]:[])]).filter(Boolean).sort();
  if(days.length)return [date(days[0])-4*DAY,date(days.at(-1))+5*DAY]
 }
 const d=new Date(active.day),months=active.period==='all'?6:+active.period;
 const first=d.getUTCMonth()+active.offset-(months>=6?1:0);
 return [Date.UTC(d.getUTCFullYear(),first,1),Date.UTC(d.getUTCFullYear(),first+months,1)]
}
function heading(){
 document.body.classList.toggle('editing',editing);
 $('top').innerHTML=`<b>${esc(pid)}　施工進度報告</b>${active.example?'<em class="tag">網圖範例 · 尚未建立報告</em>':''}${grow}<small>${dirty?'有尚未儲存的修改':host.offline?'離線查閱':editable?'':'唯讀'}</small>${btn('help','操作說明','help')}${btn('full','全螢幕','full')}`;
 const titles=[...new Set(reports.map(r=>r.title))];
 const dates=reports.filter(r=>r.title===active.title).sort((a,b)=>b.day.localeCompare(a.day));
 const pick=!reports.length?`<h1>${active.example?'<span class="print-example">網圖範例 · </span>':''}${esc(active.title)}</h1> <b>${active.day}</b>`:`<select class="title" id="title" aria-label="報告名稱">${titles.map(n=>opt(n,n,active.title)).join('')}</select>
 <select id="dates" aria-label="報告日期">${dates.map(r=>opt(r.id,r.day.replaceAll('-',' / '),active.id)).join('')}</select>`;
 $('heading').innerHTML=editing||preview?
 `<h1>${esc(active.title)}</h1><b>${active.day}</b>${editing?btn('rename','名稱與日期','edit','plain'):''}${grow}${editing?btn('leave','取消編輯')+btn('copy','另存新報告')+btn('preview','預覽','eye'):btn('back','返回編輯','left')+btn('export','匯出','out')}${btn('save','儲存','save','primary')}`:
 pick+grow+(editable?btn('new','新增報告','plus')+(active.rows.length?btn('copy','沿用建立'):'')+(active.revision?btn('manage','','remove','','刪除本期報告'):'')+sep:'')+
 (active.rows.length?btn('export','匯出','out'):'')+(editable&&active.revision?btn('edit','編輯報告','edit','primary'):'');
}
const fmt=d=>d?d.replaceAll('-','/'):'—',periodLabel=(a,b)=>!a&&!b?'—':fmt(a)+' – '+fmt(b);
function detail(){
 const r=computed[focus];
 if(editing||!r||!visible.includes(focus)){$('detail').innerHTML='';return}
 const pct=r.pct===''?'—':r.pct+'%',state=r.group?'群組':r.pct===''?'未填進度':r.pct===100?'已完成':r.pct>0?'施工中':'未開始';
 $('detail').innerHTML=`<article class="info"><div class="row"><h2>${esc(r.name||'未命名工作')}</h2><span class="pill ${r.pct>0?'':'gray'}">${state}</span></div>
 <div><small>施工廠商</small>${esc(r.firm||'未填寫')}　<small>工期</small>${r.days?r.days+' 天':'—'}</div>
 <div class="dates"><small>施工起訖</small><b>${periodLabel(r.start,r.end)}</b><small>預定起訖</small><span>${periodLabel(r.bs,r.be)}</span></div>
 ${r.group?'':`<div class="ring" style="--pct:${r.pct||0}%"><b>${pct}</b></div>`}</article>
 ${[['note','施工說明'],['pre','前置工作']].map(([k,t])=>`<article><h3>${t}</h3><p>${esc(r[k])||'<small>尚未填寫</small>'}</p></article>`).join('')}`
}
function tools(){
 const roots=computed.map((r,i)=>r.group&&!r.level?btn('group:'+i,r.name||'群組 '+(i+1),'',group===i?'active':''):'').join('');
 const [a,b]=range();
 const check=(id,t,val)=>`<label><input type="checkbox" id="${id}" ${val?'checked':''}> ${t}</label>`;
 const timeline=`${check('base','預定橫條',active.base)}
 ${mini('prev','left','前移時間軸')}<select id="period" aria-label="時間範圍">${[['all','全部工期'],['3','三個月'],['6','六個月'],['12','一年'],['custom','自訂期間']].map(([k,t])=>opt(k,t,active.period)).join('')}</select>${mini('next','right','後移時間軸')}
 <span class="range">${iso(a).slice(0,7)} – ${iso(b-DAY).slice(0,7)}</span>${mini('zoomIn','plus','放大時間軸')}${mini('zoomOut','minus','縮小時間軸')}`;
 $('tools').innerHTML=editing?
 `<div class="tools">${mini('undo','undo','復原 Ctrl+Z')}${mini('redo','redo','重做 Ctrl+Y')}${sep}${btn('insert','插入列','plus')}${btn('drop','刪除列','remove')}${mini('up','up','上移')}${mini('down','down','下移')}${mini('outdent','outdent','減少縮排')}${mini('indent','indent','增加縮排')}${sep}${btn('network','從網圖帶入')}${btn('other','從其他報告帶入')}${grow}${check('chart','甘特圖',active.chart)}</div>
 <div class="tools">${btn('unfold','全部展開','down','plain')}${btn('fold','全部收合','right','plain')}${grow}${active.chart?timeline:''}</div>`:
 `<div class="tools"><h3>施工排程</h3><div class="tabs">${btn('group:-1','全部工序','',group<0?'active':'')}${roots}</div>${grow}
 <select id="filter" aria-label="施工狀態">${[['','全部狀態'],['working','僅施工中'],['open','隱藏已完成']].map(([v,t])=>opt(v,t,filter)).join('')}</select>${btn('expand','展開／收合','down')}</div><div class="tools">${timeline}${grow}${btn('reset','回到報告日','','plain')}</div>`;
 $('formula').innerHTML=editing?`<b id="coord"></b>${sep}<span id="field" class="muted"></span><textarea id="fx" rows="1" aria-label="儲存格內容"></textarea>${btn('long','施工說明','','plain')}${mini('tall','down','展開編輯列')}`:'';
}
function axis(a,b){
 let d=new Date(a);d.setUTCDate(1);
 const years=(b-a)/DAY>1250,step=years?12:(b-a)/DAY>525?3:1;
 d.setUTCMonth(Math.floor(d.getUTCMonth()/step)*step);
 let labels='',ticks='';
 const pos=n=>(n-a)*100/(b-a),marker=pos(date(active.day));
 while(+d<b){
  const n=+d,x=Math.max(0,pos(n));d.setUTCMonth(d.getUTCMonth()+step);
  const w=Math.min(100,pos(+d))-x;
  if(w<0.01)continue;
  const title=years?iso(n).slice(0,4):step===3?iso(n).slice(0,4)+' Q'+Math.ceil(+iso(n).slice(5,7)/3):iso(n).slice(0,7).replace('-',' / ');
  labels+=`<span style="left:${x}%;width:${w}%" class="${marker>=x&&marker<x+w?'now':''}">${w>5?title:''}</span>`;
  ticks+=`<i class="tick" style="left:${x}%"></i>`
 }
 const stamp=marker>=0&&marker<100?`<i class="stamp" style="left:${marker}%"></i>`:'';
 return {labels:labels+stamp.replace('</i>',active.day.slice(5).replace('-','/')+'</i>'),ticks:ticks+stamp}
}
function plot(r,a,b){
 function bar(s,e,type){
  if(!s||!e||date(e)+DAY<=a||date(s)>=b)return '';
  const left=(date(s)-a)*100/(b-a),w=span(s,e)*DAY*100/(b-a);
  return `<div class="${type}" style="left:${left}%;width:max(3px,${w}%)" title="${periodLabel(s,e)}">${type.startsWith('bar')?`<i style="width:${r.pct||0}%"></i>`:''}</div>`
 }
 return bar(r.start,r.end,r.group?'summary':r.pct===100?'bar done':'bar')+(active.base?bar(r.bs,r.be,'base'):'')
}
function paint(){
 computed=aggregate(active.rows);visible=selectedRows();
 if(!visible.includes(focus))focus=tail=visible[0]??0;
 heading();detail();tools();sheet();
}
const pop=$('pop');
function modal(title,html,submit,ok='確定',wide=false){
 pop.className=wide?'wide':'';
 pop.innerHTML=`<form><div class="body"><div class="row"><h2>${esc(title)}</h2>${grow}${btn('close','×','','plain','關閉')}</div>${html}<div id="err" class="bad" role="alert"></div></div><div class="actions">${btn('close',submit?'取消':'關閉')}${submit?`<button class="primary" type="submit">${ok}</button>`:''}</div></form>`;
 pop.querySelector('form').onsubmit=async e=>{
  e.preventDefault();if(busy)return;
  try{if(submit&&await submit()!==false)pop.close()}catch(err){$('err').textContent=err.message}
 };
 if(!pop.open)pop.showModal()
}
function create(mode){
 const rename=mode==='rename',empty=mode==='new';
 const title=empty?'':active.title,day=rename?active.day:iso(Date.now()-new Date().getTimezoneOffset()*60000);
 modal(rename?'修改報告資料':empty?'新增報告':'沿用建立報告',`<label class="field">報告名稱<input id="newTitle" required maxlength="100" placeholder="例　工事一組－Y2A 文山公園站" value="${esc(title)}"></label>
 <label class="field">報告日期<input id="newDay" required type="date" value="${day}" min="1900-01-01" max="2199-12-31"></label>
 ${empty?'<label class="field">建立方式<select id="newSource"><option value="network">從時間路徑圖挑選工序</option><option value="blank">空白表格</option>'+(reports.length?'<option value="other">複製其他施工報告的工作</option>':'')+'</select></label>':rename?'':'<p>複製 '+active.day+' 的工作、日期、編排和檢視設定，保留原報告。</p>'}`,()=>{
  const n=$('newTitle').value.trim(),d=$('newDay').value;
  if(!n||!d)throw Error('請輸入名稱和日期');
  if(reports.some(r=>r.day===d&&r.title===n&&(!rename||r.id!==active.id)))throw Error('同名報告在這一天已存在，請調整名稱或日期。');
  if(rename){change(()=>{active.title=n;active.day=d},true);return}
  const next=empty?initial(n,d):{...clone(active),title:n,day:d,id:uid()};
  delete next.example;delete next.revision;
  if(!empty&&next.period==='custom'){
   const delta=date(d)-date(active.day);
   next.start=iso(date(next.start)+delta);next.end=iso(date(next.end)+delta)
  }
  const how=$('newSource')?.value;
  if(empty)next.rows=Array.from({length:10},()=>blank());
  pop.close();switchTo(next,true);dirty=true;heading();
  if(how==='network'||how==='other')picker(how);
  return false
 },rename?'套用':'開始編輯')
}
function picker(mode){
 const net=mode==='network',other=reports.filter(r=>r.id!==active.id);
 if(!net&&!other.length)return toast('目前沒有其他報告');
 if(net&&!sources.length)return toast('尚無網圖，請直接輸入工作');
 const options=net?sources.map((s,i)=>opt(i,s.label,0)):other.map((r,i)=>opt(i,r.title+'　'+r.day,0));
 let rows=[];
 modal(net?'從時間路徑圖帶入':'從其他報告帶入',`<p>勾選群組或個別工序，複製到本報告末端。修改後不會回寫來源。</p>
 <div class="row"><select id="origin" aria-label="資料來源">${options.join('')}</select>${net?'<select id="zone" aria-label="工區"></select>':''}${grow}<input id="query" type="search" placeholder="搜尋工作名稱" style="max-width:190px"></div>
 <div id="pick"></div><div class="row"><label><input id="pickAll" type="checkbox">全選搜尋結果</label>${grow}<small id="picked"></small></div>
 ${net?'<small>'+esc(host.basis)+'施工日期與進度取選定月版。</small>':''}`,()=>{
  const add=[],parents=[];
  rows.forEach((r,i)=>{
   while(parents.length&&parents.at(-1)>=r.level)parents.pop();
   if(!box(i).checked)return;
   add.push({...clone(r),level:parents.length,fold:false});parents.push(r.level)
  });
  if(!add.length)throw Error('請選取工作');
  change(()=>{
   while(active.rows.length&&isBlank(active.rows.at(-1)))active.rows.pop();
   focus=tail=active.rows.length;col=lastCol=0;active.rows.push(...add)
  });highlight(true);toast('已複製 '+add.length+' 列')
 },'帶入選取項目',true);
 const box=i=>$('p'+i);
 function count(){
  const checked=rows.filter((_,i)=>box(i).checked).length;
  $('picked').textContent='已選 '+checked+' 列';
  $('pickAll').checked=rows.length>0&&rows.every((_,i)=>box(i).parentNode.hidden||box(i).checked)
 }
 function list(){
  const idx=+$('origin').value;
  rows=net?sources[idx].zones[+$('zone').value].groups.flatMap(g=>[blank(0,g.name),...g.items.map(p=>copyPart(p))]):other[idx].rows;
  $('query').value='';
  $('pick').innerHTML=aggregate(rows).map((r,i)=>`<label class="item ${r.group?'g':''}" style="padding-left:${10+r.level*22}px"><input type="checkbox" id="p${i}" data-row="${i}">${esc(r.name||'未命名工作')}<small>${periodLabel(r.start,r.end)}</small></label>`).join('');
  count()
 }
 async function source(){
  if(!net)return list();
  const origin=$('origin'),idx=+origin.value;
  rows=[];$('pick').textContent='讀取時間路徑圖…';$('zone').innerHTML='';$('picked').textContent='';
  try{
   const result=await host.source(idx);
   if(!origin.isConnected||idx!==+origin.value)return;
   sources[idx]=result;origin.options[idx].textContent=result.label;
   $('zone').innerHTML=result.zones.map((z,i)=>opt(i,z.name,0)).join('');list()
  }catch(error){
   if(origin.isConnected&&idx===+origin.value)$('pick').textContent=error.message+'。可另選月版或自行輸入。'
  }
 }
 $('origin').onchange=source;
 if(net)$('zone').onchange=list;
 $('pick').onchange=e=>{
  const i=+e.target.dataset.row;
  for(let j=i+1;j<endOf(rows,i);j++)box(j).checked=e.target.checked;
  count()
 };
 $('pickAll').onchange=e=>{rows.forEach((_,i)=>{if(!box(i).parentNode.hidden)box(i).checked=e.target.checked});count()};
 $('query').oninput=e=>{const q=e.target.value.trim().toLowerCase();rows.forEach((r,i)=>box(i).parentNode.hidden=!r.name.toLowerCase().includes(q));count()};
 source()
}
function isBlank(r){return columns.every(([k])=>r[k]==null||r[k]==='')}
function exportData(){
 modal('匯出施工報告',`<p>${esc(active.title)}　${active.day}</p><label class="field">格式<select id="format"><option value="excel">Excel 工作表（全部工作）</option><option value="pdf">PDF／列印（目前檢視）</option></select></label><small>列印會保留目前選取的施工資訊、日期區間和收合狀態。可在瀏覽器選擇另存 PDF。</small>`,()=>{
  if($('format').value==='pdf'){pop.close();setTimeout(()=>window.print(),100);return false}
  const table=[['層級',...columns.map(c=>c[1])],...computed.map(r=>[r.level+1,...columns.map(([k])=>r[k])])];
  const blob=xlsx([['施工排程',table],['報告資訊',[['工程','報告名稱','報告日期','預定日期參考來源'],[pid,(active.example?'網圖範例 · ':'')+active.title,active.day,basisLabel()]]]]);
  const link=document.createElement('a');link.href=URL.createObjectURL(blob);link.download=pid+'-'+active.title+'-'+active.day+'.xlsx';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),20000)
 },'匯出')
}
window.onbeforeprint=()=>{
 if(editing)return;
 const table=document.createElement('table');
 table.id='printRows';table.style.width='100%';
 const line=(l,r)=>'<tr><td><div class="print-row">'+l.outerHTML+r.outerHTML+'</div></td></tr>';
 const left=$('grid').children,right=$('timeline').children;
 table.innerHTML='<thead>'+line(left[0],right[0])+'</thead><tbody>'+visible.map((_,i)=>line(left[i+1],right[i+1])).join('')+'</tbody>';
 $('area').before(table)
};
window.onafterprint=()=>$('printRows')?.remove();
function setWindow(a,b){
 if(!Number.isFinite(a)||!Number.isFinite(b)||b-a<DAY||new Date(a).getUTCFullYear()<1800||new Date(b).getUTCFullYear()>2300)throw Error('請確認時間範圍');
 active.period='custom';active.start=iso(a);active.end=iso(b-DAY);active.offset=0
}
function shift(n){
 if(active.period==='all'||active.period==='custom'){
  const [a,b]=range(),delta=Math.round((b-a)/DAY/4)*DAY*n;setWindow(a+delta,b+delta)
 }else active.offset+=n
}
async function removeCurrent(){
 const key=active.id;
 try{
  busy=true;
  await host.write('delete',active);
  reports=reports.filter(r=>r.id!==key);
  switchTo(reports[0]);toast('已刪除選定的報告')
 }finally{busy=false}
}
function basisLabel(){
 const names=[...new Set(active.rows.map(r=>r.basis).filter(Boolean))];
 return names.length?names.join('、'):'自行填寫'
}
function action(a){
 const [cmd,id]=a.split(':'),i=+id;
 if(['up','down','outdent','indent','insert','after','drop','duplicate'].includes(cmd))return rowAction(cmd);
 if(['new','copy','rename'].includes(cmd))return create(cmd);
 if(['network','other'].includes(cmd))return picker(cmd);
 if(['prev','next','zoomIn','zoomOut','reset'].includes(cmd))return change(()=>{
  if(cmd==='reset'){active.offset=0;if(['all','custom'].includes(active.period))active.period='6'}
  else if(cmd==='prev'||cmd==='next')shift(cmd==='prev'?-1:1);
  else{const [a,b]=range(),w=Math.min(20000,Math.max(7,Math.round((b-a)/DAY*(cmd==='zoomIn'?.7:1.45)))),x=Math.round(((a+b)/DAY-w)/2)*DAY;setWindow(x,x+w*DAY)}
 },true);
 switch(cmd){
  case 'close':pop.close();break;
  case 'edit':if(editable)setMode(true);break;
  case 'save':save();break;
  case 'leave':
   if(dirty&&!confirm('放棄未儲存的變更並結束編輯？'))return;
   switchTo(reports.find(r=>r.id===active.id)||reports[0]);break;
  case 'preview':preview=true;setMode(false);break;
  case 'back':preview=false;setMode(true);break;
  case 'export':exportData();break;
  case 'full':(document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen()).catch(()=>toast('請以 F11 切換全螢幕'));break;
  case 'manage':modal('刪除這份報告？',`<p>${esc(active.title)}　${active.day}</p><small>只刪除此日期的報告，其他日期與複製的報告不受影響。刪除後無法復原。</small>`,()=>{
   if(!editable||busy)return false;
   return removeCurrent()
  },'確認刪除');break;
  case 'help':modal('施工進度報告',`<p>${esc(host.basis)} 編輯時按儲存才會更新正式報告。檢視時的縮放與收合只影響本次畫面。</p><p>檢視時點選工作，拖曳時間軸平移。從「沿用建立」複製目前報告，或新增空白報告。從網圖或其他報告帶入的工作不會連動。</p><p>選取儲存格後按 F2、雙擊或打字。可從 Excel 貼上多列，前三欄依序為名稱、開始、完成。輸入 12/9 沿用報告年份。Alt+Enter 換行，Ctrl+Z 復原、Ctrl+Y 重做、Ctrl+S 儲存。可拖曳欄線及圖表分隔線調整寬度。</p><p>選取下層列按「增加縮排」，上一列自動成為群組，工期含起訖日。群組原本的日期與進度保留於底層，恢復為工作後顯示。</p><p>編輯權限依工程所身分。離線展示版只開放檢視和下載。</p>`);break;
  case 'undo':case 'redo':undo(cmd==='redo');break;
  case 'group':group=i;if(i>=0){active.rows[i].fold=false;focus=tail=i}paint();break;
  case 'expand':modal('調整群組顯示',`<p class="row">${btn('unfold','全部展開','down')}${btn('fold','全部收合','right')}</p>`);break;
  case 'fold':case 'unfold':
   pop.close();change(()=>{if(id!==undefined){active.rows[i].fold=!active.rows[i].fold;focus=tail=i}
   else active.rows.forEach(r=>r.fold=cmd==='fold')},true);break;
  case 'long':if(computed[focus]){choose(focus,6);fxTall=true;highlight();$('fx').focus()}break;
  case 'tall':fxTall=!fxTall;highlight();break;
 }
}

let input=null,drag=null,resize=null,anchor=null,fxTall=false;
const readOnly=(r,k)=>k==='days'||(r.group&&['start','end','pct','bs','be'].includes(k));
const keyAt=c=>columns[c][0],coords=(i,j)=>String.fromCharCode(65+j)+(i+1);
const bounds=()=>[Math.min(focus,tail),Math.max(focus,tail),Math.min(col,lastCol),Math.max(col,lastCol)];
function sheet(){
 const [a,b]=range(),{labels,ticks}=axis(a,b),chart=!editing||active.chart;
 const root=$('area'),grid=$('grid'),timeline=$('timeline'),savedY=root.scrollTop,savedX=grid.scrollLeft;
 grid.style.width=editing?(chart?active.split+'%':'100%'):'34%';
 $('split').hidden=timeline.hidden=!chart;
 const width=i=>`style="width:${active.widths[i]}px"`;
 grid.innerHTML=`<div class="hd"><div class="cell num">#</div>${editing?columns.map(([k,n],c)=>`<div class="cell ${c?'center':'name'}" ${width(c)}><small>${String.fromCharCode(c+65)}　</small>${n}<i class="grip" data-grip="${c}"></i></div>`).join(''):'<div class="cell name">工作名稱</div><div class="cell center" style="width:75px">進度</div>'}</div>`+visible.map(i=>{
  const r=computed[i];
  const tree=`<span style="width:${r.level*19}px;flex:none"></span>${r.group?btn('fold:'+i,'','down','plain '+(r.fold?'turn':''),'展開或收合'):'<span style="width:26px;flex:none"></span>'}`;
  const cells=(editing?columns:[columns[0],columns[3]]).map(([k],j)=>{
   const v=r[k],t=k==='pct'&&v!==''?v+'%':v;
   return `<div data-c="${j}" class="cell ${j?(j<4||k==='days'?'center':''):'name'} ${readOnly(r,k)?'calc':''}" ${editing?width(j):j?'style="width:75px"':''} title="${esc(t)}">${j?'':tree}<span class="value">${esc(t)}</span></div>`
  }).join('');
  return `<div data-i="${i}" class="tr ${r.group?'group':''}"><div class="cell num">${i+1}</div>${cells}</div>`
 }).join('')+(visible.length?'':`<div class="empty">${editing?btn('insert','插入第一列','plus'):active.rows.length?'目前沒有符合條件的工作':esc(host.message||'目前沒有工作')}</div>`);
 timeline.innerHTML=!chart?'':`<div class="months">${labels}</div>`+visible.map(i=>`<div class="track ${computed[i].group?'group':''}" data-i="${i}">${ticks}${plot(computed[i],a,b)}</div>`).join('');
 $('foot').innerHTML=`<span>${visible.length} / ${active.rows.length} 列</span>${sep}<i class="key"></i>進度<i class="key left"></i>施工區間${active.base?'<i class="key plan"></i>預定':''}<i class="key date"></i>報告日 ${active.day}${grow}${editing?'<span id="xScroll"><input type="range" min="0" value="0" aria-label="左右捲動欄位" id="horiz"></span>　雙擊或 F2 編輯 · 可貼上 Excel':'工期含起訖日 · 預定參考來源　'+esc(basisLabel())}`;
 grid.scrollLeft=savedX;root.scrollTop=savedY;syncScroll();highlight()
}
function syncScroll(){
 const g=$('grid'),hd=g.firstElementChild;
 if(hd)hd.style.transform=editing?'translateY('+$('area').scrollTop+'px)':'';
 if($('horiz')){$('horiz').max=g.scrollWidth-g.clientWidth;$('horiz').value=g.scrollLeft;$('horiz').oninput=e=>g.scrollLeft=+e.target.value}
}
$('area').onscroll=syncScroll;$('grid').onscroll=syncScroll;
function highlight(reveal=false){
 const [a,b,c,d]=bounds();
 document.querySelectorAll('#area .chosen,#area .sel,#area .focus').forEach(n=>n.classList.remove('chosen','sel','focus'));
 for(const n of document.querySelectorAll('#area [data-i]')){
  const i=+n.dataset.i;
  if(!editing&&i===focus)n.classList.add('chosen');
  if(editing&&i>=a&&i<=b)for(const cell of n.querySelectorAll('[data-c]')){
   const j=+cell.dataset.c;if(j>=c&&j<=d)cell.classList.add('sel');
   if(i===focus&&j===col)cell.classList.add('focus')
  }
 }
 if(!editing){detail();return}
 const r=computed[focus],key=keyAt(col);
 $('coord').textContent=r?coords(focus,col):'—';$('field').textContent=columns[col][1];
 const fx=$('fx');fx.value=r?.[key]??'';fx.readOnly=!r||readOnly(r,key);fx.style.height=fxTall?'92px':'34px';
 for(const k of ['undo','redo'])document.querySelector('[data-a="'+k+'"]').disabled=!(k==='undo'?historyStack:future).length;
 const el=$('grid').querySelector('.focus');
 if(reveal&&el){
  const g=$('grid'),box=g.getBoundingClientRect(),ar=$('area').getBoundingClientRect(),p=el.getBoundingClientRect();
  if(!col)g.scrollLeft=0;
  else if(p.right>box.right)g.scrollLeft+=p.right-box.right+4;
  else if(p.left<box.left+active.widths[0]+44)g.scrollLeft-=box.left+active.widths[0]+44-p.left;
  if(p.top<ar.top+49)$('area').scrollTop-=ar.top+49-p.top;
  if(p.bottom>ar.bottom)$('area').scrollTop+=p.bottom-ar.bottom;
 }
}
function choose(i,c=col,extend=false,reveal=false){
 if(extend){tail=i;lastCol=c}else{focus=tail=i;col=lastCol=c}
 highlight(reveal)
}
function snapshot(){return clone({active,focus,col,tail,lastCol})}
function change(fn,full=false){
 const old=snapshot();
 try{
  fn();
  if(editing||preview){
   historyStack.push(old);if(historyStack.length>75)historyStack.shift();future=[];dirty=true
  }
 }catch(ex){restore(old);toast(ex.message);return false}
 if(full)paint();
 else{computed=aggregate(active.rows);visible=selectedRows();if(!visible.includes(focus))focus=tail=visible[0]??0;const note=$('top').querySelector('small');if(note&&dirty)note.textContent='有尚未儲存的修改';sheet()}
 return true
}
function restore(s){({active,focus,col,tail,lastCol}=s);paint()}
function undo(redo=false){
 const from=redo?future:historyStack,to=redo?historyStack:future;
 if(from.length){to.push(snapshot());dirty=true;restore(from.pop());highlight(true)}
}
function parseDate(t){
 if(!t)return '';
 const match=/^(?:(\d{2,4})[./-])?(\d{1,2})[./-](\d{1,2})$/.exec(t);
 if(!match)throw Error('日期請輸入 2026/12/9 或 12/9');
 const [,year,m,d]=match,y=!year?+active.day.slice(0,4):year.length===2?2000+(+year):year.length===3?1911+(+year):+year;
 const value=iso(Date.UTC(y,+m-1,+d));
 if(value.slice(0,10)!==[y,m.padStart(2,'0'),d.padStart(2,'0')].join('-'))throw Error('日期不存在');
 return value
}
function convert(k,v){
 const t=String(v).trim();
 if(['start','end','bs','be'].includes(k))return parseDate(t);
 if(k==='pct'&&t){
  const num=Number(t.replace(/[%％]$/,''));
  if(!Number.isFinite(num)||num<0||num>100||!/[0-9]/.test(t))throw Error('進度請填 0 至 100');
  return num
 }
 return t
}
function validate(r,i){
 if((r.start&&r.end&&r.start>r.end)||(r.bs&&r.be&&r.bs>r.be))throw Error('第 '+(i+1)+' 列的完成日期早於開始日期，請同時貼上起訖日期')
}
function commit(){
 const el=input||($('fx')?.dataset.edit==='yes'?$('fx'):null);
 if(!el)return true;
 const k=keyAt(col),value=el.value;delete el.dataset.edit;
 if(input){input=null;el.remove()}
 if(!computed[focus]||readOnly(computed[focus],k)||value===String(active.rows[focus][k]))return true;
 return change(()=>{const r=active.rows[focus];r[k]=convert(k,value);validate(r,focus)})
}
function begin(seed){
 const cell=$('grid').querySelector('.focus');
 if(!cell||input)return;
 if(readOnly(computed[focus],keyAt(col)))return toast('此欄自動彙整，請編輯下層工作');
 input=document.createElement('textarea');input.id='inCell';input.value=seed??active.rows[focus][keyAt(col)];cell.append(input);input.focus();
 input.setSelectionRange(input.value.length,input.value.length);
 input.onblur=()=>{if(input)commit()}
}
function step(y,x,extend=false){
 let i=visible.indexOf(extend?tail:focus)+y,c=(extend?lastCol:col)+x;
 if(c>=columns.length){c=0;i++}if(c<0){c=columns.length-1;i--}
 if(i===visible.length&&editing&&y>0){
  change(()=>{active.rows.push(blank(active.rows.at(-1)?.level));focus=tail=active.rows.length-1});i=visible.length-1
 }
 if(visible.length)choose(visible[Math.max(0,Math.min(i,visible.length-1))],c,extend,true)
}
function rowAction(action){
 const rows=active.rows,[a,b]=bounds(),level=rows[a]?.level||0;
 let end=rows.length?endOf(rows,b):0;
 for(let j=a;j<=b&&j<rows.length;j++)end=Math.max(end,endOf(rows,j));
 if(!rows.length&&!['insert','after'].includes(action))return;
 if(action==='drop'&&!confirm('刪除所選的 '+(end-a)+' 列（含子項目）？可以使用復原。'))return;
 change(()=>{
  let pos=a;
  if(action==='insert'||action==='after'){pos=action==='after'?end:a;rows.splice(pos,0,blank(level))}
  else if(action==='drop'){rows.splice(a,end-a);pos=Math.min(a,rows.length-1)}
  else if(action==='duplicate'){pos=end;rows.splice(end,0,...clone(rows.slice(a,end)))}
  else{
   const delta=action==='indent'?1:-1;
   if(rows.slice(a,end).some(r=>r.level<level))throw Error('請選取同層的工作或群組');
   if(['indent','outdent'].includes(action)){
    if(delta===1&&(!a||rows[a-1].level<level))throw Error('上方需要一列同層工作才能縮排');
    if(delta===-1&&!level)throw Error('已是最外層');
    if(delta===1){let parent=a-1;while(rows[parent].level>level)parent--;rows[parent].fold=false}
    if(delta===-1){
     let parent=a-1;while(rows[parent].level>=level)parent--;
     pos=endOf(rows,parent)-(end-a);
     const moved=rows.splice(a,end-a);moved.forEach(r=>r.level--);rows.splice(pos,0,...moved)
    }else for(let j=a;j<end;j++)rows[j].level++
   }else{
    if(action==='up'){pos=a-1;while(pos>=0&&rows[pos].level>level)pos--}
    else if(rows[end]?.level===level)pos=endOf(rows,end)-(end-a);else pos=-1;
    if(pos<0||action==='up'&&rows[pos].level!==level)throw Error('已到同層邊界');
    rows.splice(pos,0,...rows.splice(a,end-a))
   }
  }
  focus=tail=Math.max(0,pos);col=lastCol=0
 });highlight(true)
}
function parseTSV(t){
 const rows=[[]];let v='',quoted=false;
 t=t.replace(/\r\n?/g,'\n').replace(/\n$/,'');
 for(let i=0;i<t.length;i++){
  const c=t[i];
  if(c==='"'&&quoted&&t[i+1]==='"'){v+='"';i++}
  else if(c==='"'&&(quoted||!v))quoted=!quoted;
  else if(!quoted&&(c==='\t'||c==='\n')){rows.at(-1).push(v);v='';if(c==='\n')rows.push([])}
  else v+=c
 }
 rows.at(-1).push(v);return rows
}
function writeGrid(block){
 const [a,b,c,d]=bounds(),single=block.length===1&&block[0].length===1;
 const indexes=visible.filter(i=>i>=a);
 if(!single&&block.some(line=>line.length+c>columns.length))return toast('貼上範圍超過欄數，請從左側欄位開始');
 if(single)block=indexes.filter(i=>i<=b).map(()=>Array(d-c+1).fill(block[0][0]));
 change(()=>{
  block.forEach((line,y)=>{
   let i=indexes[y];if(i==null){i=active.rows.length;active.rows.push(blank(active.rows.at(-1)?.level))}
   line.forEach((v,x)=>{
    const k=keyAt(c+x);if(readOnly(computed[i]||{},k))return;
    try{active.rows[i][k]=convert(k,v)}catch(ex){throw Error(coords(i,c+x)+' '+ex.message)}
   });
   validate(active.rows[i],i);tail=i
  });lastCol=c+block[0].length-1
 })
}
function entry(e){return e.target.matches('input,textarea,select,[contenteditable]')}
for(const event of ['copy','cut','paste'])document.addEventListener(event,e=>{
 if(!editing||entry(e)||$('pop').open||!active.rows.length)return;
 e.preventDefault();
 if(event==='paste')return writeGrid(parseTSV(e.clipboardData.getData('text/plain')));
 const [a,b,c,d]=bounds();
 const quote=t=>/[\n"\t]/.test(t)?'"'+String(t).replaceAll('"','""')+'"':t;
 e.clipboardData.setData('text/plain',visible.filter(i=>i>=a&&i<=b).map(i=>columns.slice(c,d+1).map(([k])=>quote(computed[i][k])).join('\t')).join('\r\n'));
 if(event==='cut')writeGrid([['']])
});
document.addEventListener('keydown',e=>{
 if($('pop').open||e.isComposing)return;
 if(e.key==='Escape')$('context').hidden=true;
 if(!editing)return;
 const ctrl=e.ctrlKey||e.metaKey,key=e.key.toLowerCase();
 if(ctrl&&key==='s'){e.preventDefault();save();return}
 if(entry(e)){
  if(e.target!==input&&e.target!==$('fx'))return;
  if(e.key==='Escape'){if(input){const t=input;input=null;t.remove()}else delete e.target.dataset.edit;highlight();$('area').focus();return}
  if(e.altKey&&e.key==='Enter'){e.preventDefault();e.target.setRangeText('\n',e.target.selectionStart,e.target.selectionEnd,'end');return}
  if(!['Tab','Enter'].includes(e.key))return;
  e.preventDefault();if(!commit())return;$('area').focus()
 }
 if(!active.rows.length)return;
 if(ctrl){
  if(key==='z'||key==='y'){e.preventDefault();undo(key==='y'||e.shiftKey)}
  if(key==='a'){e.preventDefault();choose(0,0);choose(active.rows.length-1,columns.length-1,true)}
  return
 }
 const dir={ArrowUp:[-1,0],ArrowDown:[1,0],ArrowLeft:[0,-1],ArrowRight:[0,1],Tab:[0,e.shiftKey?-1:1],Enter:[e.shiftKey?-1:1,0]}[e.key];
 if(dir){e.preventDefault();step(...dir,e.shiftKey&&key.startsWith('arrow'));return}
 if(e.key==='Delete'||e.key==='Backspace'){e.preventDefault();writeGrid([['']]);return}
 if(e.key==='Process'||e.key==='Unidentified'){begin('');return}
 if(e.key==='F2'||(e.key.length===1&&!e.altKey)){e.preventDefault();begin(e.key==='F2'?undefined:e.key)}
});
document.addEventListener('click',e=>{
 const b=e.target.closest('[data-a]');
 if(b){$('context').hidden=true;action(b.dataset.a)}
});
document.addEventListener('change',e=>{
 const {id,value,checked}=e.target;
 if(id==='title'||id==='dates'){
  const r=id==='title'?reports.filter(r=>r.title===value).sort((a,b)=>b.day.localeCompare(a.day))[0]:reports.find(r=>r.id===value);
  switchTo(r)
 }
 if(id==='filter'){filter=value;paint()}
 if(id==='base'||id==='chart')change(()=>active[id]=checked,true);
 if(id==='period'){
  if(value==='custom'){
   const [a,b]=range();e.target.value=active.period;
   modal('自訂時間範圍',`<label class="field">開始日期<input type="date" id="from" required value="${iso(a)}"></label><label class="field">結束日期<input type="date" id="to" required value="${iso(b-DAY)}"></label>`,()=>{
    const x=$('from').valueAsNumber,y=$('to').valueAsNumber+DAY;
    if(!(x<y))throw Error('日期範圍無效');
    return change(()=>setWindow(x,y),true)
   })
  }else change(()=>{active.period=value;active.offset=0},true)
 }
});
$('formula').addEventListener('focusin',e=>{if(e.target.id==='fx')e.target.dataset.edit='yes'});
$('formula').addEventListener('focusout',e=>{if(e.target.id==='fx')commit()});
$('area').addEventListener('dblclick',e=>{if(editing&&e.target.closest('[data-c]')&&!entry(e))begin()});
$('area').addEventListener('contextmenu',e=>{
 if(!editing||entry(e))return;
 const row=e.target.closest('[data-i]');if(!row)return;
 e.preventDefault();const i=+row.dataset.i,[a,b]=bounds();
 if(i<a||i>b)choose(i,0);
 const menu=$('context');menu.innerHTML=[['insert','在上方插入列'],['after','在下方插入列'],['duplicate','複製所選列'],['indent','增加縮排'],['outdent','減少縮排'],['drop','刪除所選列']].map(([k,v])=>btn(k,v,'','plain')).join('');
 menu.hidden=false;menu.style.left=Math.min(e.clientX,innerWidth-menu.offsetWidth-5)+'px';menu.style.top=Math.min(e.clientY,innerHeight-menu.offsetHeight-5)+'px'
});
document.addEventListener('pointerdown',e=>{
 if(!e.target.closest('#context'))$('context').hidden=true;
 if(e.button||entry(e)||$('pop').open)return;
 if(e.target.closest('button')&&(input||$('fx')?.dataset.edit==='yes')){
  e.preventDefault();const b=e.target.closest('button');if(commit())$('area').focus({preventScroll:true});else{b.disabled=true;setTimeout(()=>b.disabled=false,300)}return
 }
 const grip=e.target.closest('[data-grip]');
 if(grip||e.target.id==='split'){
  if(!editing)return;
  e.preventDefault();const i=grip?+grip.dataset.grip:-1;resize={x:e.clientX,i,start:i<0?active.split:active.widths[i]};return
 }
 if(!e.target.closest('#area')||e.target.closest('button'))return;
 const row=e.target.closest('[data-i]'),cell=e.target.closest('[data-c]');
 if(e.target.closest('#timeline')){
  e.preventDefault();drag={x:e.clientX,i:row?+row.dataset.i:null};return
 }
 if(!row)return;
 e.preventDefault();if(!commit())return;
 $('area').focus({preventScroll:true});
 const i=+row.dataset.i,c=+(cell?.dataset.c||0);
 choose(i,c,e.shiftKey);
 if(editing){anchor=!!cell;if(!cell)choose(i,columns.length-1,true)}
});
document.addEventListener('pointermove',e=>{
 if(resize){
  const {x,i,start}=resize,dx=e.clientX-x;
  resize.value=i<0?Math.max(30,Math.min(81,start+100*dx/$('area').clientWidth)):Math.max(i?65:140,Math.min(610,start+dx));
  if(i<0)$('grid').style.width=resize.value+'%';
  else for(const r of $('grid').children)if(r.children[i+1])r.children[i+1].style.width=resize.value+'px';
 }
 if(anchor!=null&&e.buttons){
  const row=e.target.closest('.tr'),cell=e.target.closest('[data-c]');
  if(row&&(cell||!anchor))choose(+row.dataset.i,anchor?+cell.dataset.c:columns.length-1,true)
 }
});
document.addEventListener('pointerup',e=>{
 anchor=null;
 if(resize){const {i,value}=resize;resize=null;if(value)change(()=>{if(i<0)active.split=value;else active.widths[i]=value});return}
 if(drag){
  const {i,x}=drag;drag=null;
  if(Math.abs(x-e.clientX)<5){if(i!=null)choose(i,0);return}
  const [a,b]=range(),delta=Math.round((x-e.clientX)/$('timeline').clientWidth*(b-a)/DAY)*DAY;
  change(()=>setWindow(a+delta,b+delta),true)
 }
});
window.addEventListener('blur',()=>{anchor=null;resize=drag=null});
window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue=''}});
switchTo(reports[0]);
};
