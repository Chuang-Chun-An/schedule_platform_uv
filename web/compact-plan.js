"use strict";
window.CompactPlan=(()=>{
const A=window.ScheduleApp,{esc,state}=A,$=id=>document.getElementById(id)
const icons={plan:'M3 4h18M3 9h7v2H3zM9 14h9v2H9zM15 19h6v2h-6z',file:'M5 3h10l4 4v14H5z M14 3v5h5M9 12h6M9 16h4',grid:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',chart:'M3 20h18 M5 16v-4 M12 16V5 M19 16V9',calendar:'M3 5h18v16H3z M7 3v4 M17 3v4 M3 10h18',arrow:'M5 12h14 M13 6l6 6-6 6',back:'M19 12H5 M11 6l-6 6 6 6',info:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0 M12 11v6 M12 7v.1',close:'M5 5l14 14 M19 5L5 19',alert:'M12 3L1.5 21h21z M12 9v5 M12 17v.1',right:'M9 6l6 6-6 6',down:'M6 9l6 6 6-6'}
const icon=k=>`<svg aria-hidden="true" viewBox="0 0 24 24" class="icon"><path d="${icons[k]}"/></svg>`
const fmt=n=>n==null?'—':(n>0?'+':'')+String(n).replace('-','−')
const delta=n=>n==null?'無可比資料':!n?'持平':(n>0?'改善 ':'惡化 ')+Math.abs(n)+' 天'
const label=n=>n==null?'待確認':!n?'持平':(n>0?'提前 ':'落後 ')+Math.abs(n)+' 天'
const opts=(list,val)=>list.map(([k,n])=>`<option value="${k}" ${k===val?'selected':''}>${n}</option>`).join('')
let model,sourceRows,pid,refKey
const p=()=>model
function viewDrawer(title,html){A.openDrawer(A.drawerTop(title)+'<div class="review-ui">'+html+'</div>')}
function groupSource(path){
 const d=state.data,project=d.groups.length>1?path.split('.')[0]:d.id
 return [d.focusSources?.[project]||d,d.groups.length>1?path.slice(project.length+1):path]
}
function star(id){
 const [data,key]=groupSource(id)
 return key?A.focusButton(data,key).replace('data-focus=', 'data-node="'+esc(id)+'" data-focus='):''
}
let facets,projectKey
function clearFacets(){facets=null;refKey=null}
function refreshFacets(reset){
 if(reset){depth='all';folded.clear();axisState=null}
 paintSchedule(!reset)
}
function onlySearch(){
 depth='all';folded.clear();axisState=null
 window.ScheduleView.onlySearch()
}
function fromView(view){
 const prior={...view.facets,query:view.needle},pick=[...prior.pick||[]]
 if(view.scope)pick.push(JSON.stringify(['WBS',view.scope]))
 if(view.tab!=='all')pick.push(JSON.stringify(['工項狀態',stateNames[view.tab]]))
 return {...prior,pick}
}
function mount(d,selected,network,view,shared){
 const ids=JSON.stringify(d.groups.map(g=>g.project_id).sort())
 const previous=ids===projectKey?facets?.save():null
 const prior=view?fromView(view):shared??previous
 if(shared&&[...shared.pick,...shared.glow].some(t=>!window.ScheduleFacets.catalog(d).valid(t)))
  A.notice('本版缺少部分篩選或高亮選項，已移除無法對應的條件。',true,6000)
 facets=window.ScheduleFacets.create(d,prior,refreshFacets,onlySearch)
 projectKey=ids
 // Changing advanced filters must not clear the visible toolbar filters.
 const {range,start,end,target,search,wbs,status}=state.filters
 const period=range==='custom'||range==='three'?[start,end]:null
 const next=JSON.stringify([d.groups,range,period,range==='critical'?target:null,search||'',wbs||'',status||''])
 if(refKey!==next){depth='all';folded.clear();refKey=next;axisState=null}
 const nodes=new Map()
 const names=new Map(d.wbs_nodes.map(w=>[w.path,w.name||w.scope_note||'']))
 const previousTask=sourceRows?.[chosenTask]
 sourceRows=selected
 const selectedIndex=previousTask?sourceRows.indexOf(previousTask):-1
 chosenTask=selectedIndex<0?'':String(selectedIndex)
 pid=d.id
 const activities=selected.map((a,index)=>{
  const wbs=a.wbs||'未分類'
  const parts=wbs.split('.')
  for(let i=1;i<=parts.length;i++){
   const id=parts.slice(0,i).join('.')
   if(!nodes.has(id))nodes.set(id,{id,depth:i,name:names.get(id)||''})
  }
  const mark=a===network?.endpoint?'終點':null
  return {index,mark,id:a.id,name:a.name,wbs,status:a.status,ms:a.is_milestone,bs:a.baseline_start,bf:a.baseline_finish,
    start:a.actual_start||a.start,end:a.actual_finish||a.finish,remainingOnly:!!a.source_actual_start,pct:a.percent,float:a.total_float,has:a.has_baseline,
    diff:a.display?.schedule_variance_days,change:a.display?.monthly_change_days,endpoint:a.display?.comparison_endpoint}
 })
 model={activities,wbs:[...nodes.values()].sort((a,b)=>sorter.compare(a.id,b.id))}
 if(view){
  folded=new Set(view.folded);depth=view.depth;grouping=view.grouping;indent=view.indent
  gridOnly=view.gridOnly;roomy=view.roomy
  order=view.order?.slice()||defaultOrder();sortKey=view.sortKey||'wbs';sortDir=view.sortDir||'asc'
  sizes=view.sizes.concat(widths.slice(view.sizes.length))
  hidden=new Set([...view.hidden,...defaultOrder().slice(view.sizes.length)]);axisState=null
  chartWidth=view.chartWidth
 }
 if(view)theme=readTheme(view)
 palette=paletteFor(theme.scheme,theme.custom,levelCount())
 pathMain=network?.main||new Set()
 render()
 if(view?.axis&&axisState&&!gridOnly){
  const {left,range}=view.axis
  const shift=state.filters.range==='three'?Date.parse(state.filters.start)-view.anchor:0
  adjustAxis(left+shift,range)
 }
}
function saveView(){
 const a=axisState
 const axis=!gridOnly&&a&&(a.left!==a.initial||a.range!==a.initialRange)?{left:a.left,range:a.range}:null
 const {query,...selection}=facets.save()
 return {tab:'all',scope:'',needle:query,facets:selection,focusSummary:facets.description(),depth,folded:[...folded],grouping,indent,gridOnly,roomy,bands:palette.bands,...structuredClone(theme),sizes,order:[...order],sortKey,sortDir,hidden:[...hidden],
  chartWidth,axis,anchor:Date.parse(state.filters.start)}
}
function validateView(v){
 if(!v||typeof v.needle!=='string'||typeof v.scope!=='string'||!(v.tab in stateNames)||
    (v.order!==undefined&&(!Array.isArray(v.order)||v.order.length!==widths.length||new Set(v.order).size!==widths.length||!v.order.every(i=>Number.isInteger(i)&&i>=0&&i<columns.length)))||
    !['wbs','id','name','start','end','diff','float'].includes(v.sortKey??'wbs')||!['asc','desc'].includes(v.sortDir??'asc')||
    !Array.isArray(v.folded)||!Array.isArray(v.hidden)||!Array.isArray(v.sizes)||![originalCount,widths.length].includes(v.sizes.length)||
    !v.sizes.every(x=>Number.isFinite(x)&&x>0)||!Number.isFinite(v.chartWidth)||
    (v.scheme!==undefined&&(!schemes.some(([id])=>id===v.scheme)||((v.scheme==='custom'||v.custom!=null)&&!validCustom(v.custom))))||
    !Array.isArray(v.bands)||!v.bands.every(hex)||
    v.axis&&(!Number.isFinite(v.axis.left)||!Number.isFinite(v.axis.range)||v.axis.range<=0))
  throw Error('無法還原表格設定。')
 window.ScheduleFacets.selection(window.ScheduleFacets.catalog(state.data),fromView(v))
}
function render(){
 $('gantt').innerHTML=`<div class="review-ui compact-plan">${schedule()}</div>`
 facets.bind()
 paintSchedule()
}
let gridOnly=false
const shortDate=x=>x?x.slice(2):'—'
const stateNames={'In Progress':'進行中','Not Started':'未開始',Completed:'已完成',ms:'重要里程碑',all:'全部工項'}

let depth='all',folded=new Set(),indent=true,roomy=false,grouping=true,chosenTask=''
const colors=['#194d70','#c2e6e3','#f5e7ae','#d6e3fa','#e4def8','#cde8f3','#f5dfce','#dce6eb']
const schemes=[['classic','P6 經典'],['platform','平台預設'],['custom','自訂']]
const barLabels={progress:'完成比例',remaining:'一般剩餘',critical:'所選要徑剩餘',base:'基準',milestone:'里程碑',summary:'WBS 摘要'}
const classicBands=['#0000ff','#80ff80','#ffff00','#0000ff','#ff0000','#80ffff','#ff80ff']
const classicInk=['#ffff00','#000000','#0000ff','#ffffff','#ffffff','#000000','#000000']
const colorText=c=>parseInt(c.slice(1,3),16)*.3+parseInt(c.slice(3,5),16)*.59+parseInt(c.slice(5,7),16)*.11>145?'#143248':'#ffffff'
const palettes={
 classic:{bands:classicBands,ink:classicInk,bars:{progress:'#0000ff',remaining:'#80ff80',critical:'#ff0000',base:'#ffff00',milestone:'#000000',summary:'#000000'}},
 platform:{bands:colors,ink:colors.map(colorText),bars:{progress:'#047366',remaining:'#7accc1',critical:'#e68024',base:'#aabccc',milestone:'#00796e',summary:'#17394a'}}
}
const hex=c=>typeof c==='string'&&/^#[a-f0-9]{6}$/i.test(c)
const families=[
 ['Arial','Arial'],['MS Sans Serif','MS Sans Serif'],['Microsoft JhengHei','微軟正黑體'],
 ['PMingLiU','新細明體'],['Segoe UI','Segoe UI'],['platform','平台字型']
]
const points=Array.from({length:18},(_,i)=>[i+7,String(i+7)])
function defaultType(origin,i){
 return origin==='classic'?{face:'Arial',pt:[12,11,9][i]||8,bold:true}:{face:'platform',pt:0,bold:true}
}
function validType(t){
 return t&&families.some(([name])=>t.face===name)&&typeof t.bold==='boolean'&&
  (t.pt===0||points.some(([n])=>n===t.pt))
}
function bandHeight(t,wide){
 return Math.max(wide?32:18,t.pt?Math.ceil(t.pt*1.6)+4:23)
}
function typeStyle(t,wide=false){
 const face=t.face==='platform'?`Inter,'Segoe UI','Microsoft JhengHei',sans-serif`:
  `'${t.face}','Microsoft Sans Serif',Arial,PMingLiU,'Microsoft JhengHei',sans-serif`
 const height=bandHeight(t,wide)
 return `--band-face:${face};--band-size:${t.pt?t.pt+'pt':'12.5px'};--band-weight:${t.bold?t.face==='platform'?650:700:400};--height:${height}px`
}
function typeFields(t,i,label){
 const attr=(field,name)=>`data-font="${field}" data-key="${i}" aria-label="${label}${name}"`
 return `<select ${attr('face','字型')}>${opts(families,t.face)}</select>
 <select ${attr('pt','字級')}>${opts([[0,'平台'],...points],t.pt)}</select>
 <input type="checkbox" ${attr('bold','粗體')} ${t.bold?'checked':''}>`
}
function validCustom(c){
 return c && ['classic','platform'].includes(c.origin)&&Array.isArray(c.bands)&&c.bands.every(hex)&&
  (c.types===undefined||(Array.isArray(c.types)&&c.types.length===c.bands.length&&c.types.every(validType)))&&
  Array.isArray(c.ink)&&c.ink.length===c.bands.length&&c.ink.every(hex)&&Object.keys(barLabels).every(k=>hex(c.bars?.[k]))
}
function paletteFor(scheme,custom,levels){
 const origin=scheme==='custom'?custom.origin:scheme,base=palettes[origin]
 const src=scheme==='custom'?custom:base
 const expand=key=>Array.from({length:Math.max(levels,src[key].length)},(_,i)=>src[key][i]||base[key][i%base[key].length])
 const bands=expand('bands')
 const types=bands.map((_,i)=>src.types?.[i]?{...src.types[i]}:defaultType(origin,i))
 return {origin,bands,types,ink:expand('ink'),bars:{...src.bars}}
}
function readTheme(view){
 if(view.scheme)return {scheme:view.scheme,custom:view.custom||null}
 const bands=view.bands
 if(bands.every((c,i)=>c===colors[i%colors.length]))return {scheme:'platform',custom:null}
 return {scheme:'custom',custom:{origin:'platform',bands:bands.slice(),ink:bands.map(colorText),bars:{...palettes.platform.bars}}}
}
let theme={scheme:'classic',custom:null},palette=paletteFor('classic',null,1)
let pathMain=new Set()
const levelCount=()=>Math.max(1,...p().wbs.map(w=>w.depth))
const countText=n=>n.toLocaleString('en-US')
function swatchEditor(form){
 let active=theme.scheme,custom=theme.custom&&paletteFor('custom',theme.custom,levelCount())
 const picker=$('colorScheme')
 function draw(){
  const draft=paletteFor(active,custom,levelCount())
  const input=(key,id,label)=>`<input type="color" data-tone="${key}" data-key="${id}" aria-label="${label}" title="${label}" value="${draft[key][id]}">`
  $('wbsTones').innerHTML='<div class="tone-row tone-title"><span>階層預覽</span><span>字型</span><span>pt</span><span>粗體</span><span>底色</span><span>字色</span></div>'+draft.bands.slice(0,levelCount()).map((c,i)=>{
   const label='第 '+(i+1)+' 層',type=draft.types[i]
   return `<div class="tone-row"><span class="tone-sample" style="${typeStyle(type)};background:${c};color:${draft.ink[i]};padding-left:${10+Math.min(i,7)*12}px">${label}　${esc(p().wbs.find(w=>w.depth===i+1)?.name||'')}</span>${typeFields(type,i,label)}${input('bands',i,label+'底色')}${input('ink',i,label+'字色')}</div>`
  }).join('')
  $('barTones').innerHTML=Object.entries(barLabels).map(([k,label])=>
   `<div class="tone-row bar-tone"><span>${label}</span><span class="tone-track"><i class="tone-${k}" style="background:${draft.bars[k]}"></i></span>${input('bars',k,label+'顏色')}</div>`
  ).join('')
 }
 picker.onchange=()=>{
  if(picker.value==='custom'&&!custom)custom=paletteFor(active,null,levelCount())
  active=picker.value;draw()
 }
 form.oninput=({target:t})=>{
  if(!t.dataset.tone&&!t.dataset.font)return
  if(active!=='custom')custom=paletteFor(active,null,levelCount())
  active=picker.value='custom'
  const key=t.dataset.tone
  const row=t.closest('.tone-row')
  if(t.dataset.font){
   const type=custom.types[t.dataset.key],field=t.dataset.font
   type[field]=field==='bold'?t.checked:field==='pt'?Number(t.value):t.value
   const sample=row.querySelector('.tone-sample')
   sample.style.cssText=typeStyle(type)+';background:'+custom.bands[t.dataset.key]+';color:'+custom.ink[t.dataset.key]
   return
  }
  custom[key][t.dataset.key]=t.value
  if(key==='bars')row.querySelector('i').style.background=t.value
  else row.querySelector('.tone-sample').style[key==='ink'?'color':'background']=t.value
 }
 draw()
 form.readTheme=()=>({scheme:active,custom})
}
function legend(){
 return Object.entries(barLabels).filter(([k])=>k!=='summary'&&(k!=='critical'||pathMain.size)).map(([k,name])=>
  `<span><i class="tone-${k}" style="background:${palette.bars[k]}"></i>${name}</span>`).join('')
}
const columns=['WBS','作業 ID','作業名稱','進度','基準開始','基準完成','開始','完成','超前/落後(天)','月變','浮時','狀態','實際開始','實際完成','原始工期','剩餘工期','前置作業','後續作業']
const widths=[83,135,234,47,66,66,66,66,94,44,46,84,82,82,78,78,160,160]
const originalCount=11
const defaultOrder=()=>columns.map((_,i)=>i)
const defaultHidden=()=>new Set([0,...defaultOrder().slice(originalCount)])
let order=defaultOrder(),sortKey='wbs',sortDir='asc'
let sizes=widths.slice(),hidden=defaultHidden(),chartWidth=0
function schedule(){
 return `<section class="panel workPanel">
 <div class="plan-tools">
 <div class="line plan-search">
 ${facets.button()}
 </div>
 <div class="line plan-group">
 <select id="groupDepth" aria-label="展開層級">${opts([['all','全部展開'],...Array.from({length:levelCount()},(_,i)=>[String(i+1),i?'展開至第 '+(i+1)+' 層':'全部收合']),['custom','自訂展開']],depth)}</select>
 <button class="control" id="detailToggle">作業明細</button>
 <button class="control" id="styleWbs">${icon('grid')} 顯示設定</button>
 </div>
 ${gridOnly?'<button class="control" data-chart="show">顯示甘特圖</button>':`<div class="line zoom-tools">${window.ScheduleReading.usesWindow(state.filters)?(state.ui.reading.axisMode==='comparison'?'<button class="control" data-action="query-axis">返回查詢窗</button>':'<button class="control" data-action="compare-axis">展開比較範圍</button>'):''}<span id="periodLabel"></span>
 <button class="control" data-zoom="out" aria-label="縮小">−</button><button class="control" data-zoom="fit" title="符合視窗">符合視窗</button><button class="control" data-zoom="in" aria-label="放大">＋</button></div>`}
 </div>
 ${facets.panel()}
 <div id="workBody"></div></section>`
}
function setDepth(v){
 if(v==='custom')return
 depth=v;grouping=true
 folded=new Set(p().wbs.filter(w=>w.depth===Number(v)).map(w=>w.id))
 paintSchedule()
}
function styleMenu(){
 const tabs=[['cols','欄位設定'],['group','分組與排序'],['chart','甘特圖設定']]
 const fields=[['wbs','WBS'],['id','作業 ID'],['name','作業名稱'],['start','開始'],['end','完成'],['diff','超前／落後'],['float','浮時']]
 viewDrawer('顯示設定',`<form id="prefs">
 <label class="scheme-select">配色方案 <select id="colorScheme">${opts(schemes,theme.scheme)}</select><small>調整字型或顏色會切換為自訂</small></label>
 <div class="pref-tabs">${tabs.map(([key,text],i)=>`<button type="button" data-pref="${key}" aria-pressed="${i===0}">${text}</button>`).join('')}</div>
 <section data-sheet="cols"><p>勾選要顯示的欄位，拖曳或用箭頭排序。欄寬單位為像素。</p>
 <div class="pref-list">${order.map(i=>`<div data-column="${i}" draggable="true">
 <span aria-hidden="true">⠿</span><label><input type="checkbox" ${hidden.has(i)?'':'checked'}>${columns[i]}</label>
 <input aria-label="${columns[i]}欄寬" type="number" min="36" max="3000" required value="${sizes[i]}">
 <button type="button" data-step="-1" aria-label="上移${columns[i]}">↑</button><button type="button" data-step="1" aria-label="下移${columns[i]}">↓</button></div>`).join('')}</div></section>
 <section data-sheet="group" hidden>
 <div class="line wrap"><label><input type="checkbox" id="byWbs" ${grouping?'checked':''}> 依 WBS 分組</label>
 <label><input type="checkbox" id="doIndent" ${indent?'checked':''}> 階層縮排</label></div>
 <div class="line wrap"><label>作業排序 <select id="sortKey">${opts(fields,sortKey)}</select></label>
 <select aria-label="排序方向" id="sortDir">${opts([['asc','升冪'],['desc','降冪']],sortDir)}</select></div>
 <p>分組時僅調整同一 WBS 下的作業順序。</p>
 <div id="wbsTones"></div></section>
 <section data-sheet="chart" hidden><div class="line wrap"><label><input type="checkbox" id="showGantt" ${gridOnly?'':'checked'}> 顯示甘特圖</label><label>列高 <select id="rowSize">${opts([['tight','緊湊'],['normal','寬鬆']],roomy?'normal':'tight')}</select></label></div>
 <div id="barTones"></div><p>進度色按完成比例顯示。要徑色僅套用至所選要徑的剩餘工作。</p></section>
 <div class="pref-actions"><button type="button" class="control" id="defaults">還原預設</button><button type="button" class="control" id="cancelPrefs">取消</button><button class="control primary" type="submit">套用設定</button></div></form>`)
 const form=$('prefs'),list=form.querySelector('.pref-list')
 swatchEditor(form)
 const switchTab=key=>{
  for(const tab of form.querySelectorAll('[data-pref]'))tab.setAttribute('aria-pressed',String(key===tab.dataset.pref))
  for(const pane of form.querySelectorAll('[data-sheet]'))pane.hidden=key!==pane.dataset.sheet
 }
 form.addEventListener('invalid',()=>switchTab('cols'),true)
 $('cancelPrefs').onclick=()=>A.closeDrawer()
 form.onclick=e=>{
  const b=e.target.closest('button')
  if(!b)return
  if(b.dataset.pref)switchTab(b.dataset.pref)
  if(!b.dataset.step)return
  const row=b.closest('[data-column]')
  if(b.dataset.step==='1')row.nextElementSibling?.after(row)
  else row.previousElementSibling?.before(row)
  b.focus()
 }
 let drag
 list.ondragstart=e=>{
  if(e.target.matches('input,button')){e.preventDefault();return}
  drag=e.target.closest('[data-column]')
  e.dataTransfer.setData('text/plain',drag.dataset.column)
 }
 list.ondragover=e=>{if(drag)e.preventDefault()}
 list.ondrop=e=>{
  if(!drag)return
  e.preventDefault()
  const target=e.target.closest('[data-column]')
  if(!target||target===drag)return
  if(drag.compareDocumentPosition(target)&Node.DOCUMENT_POSITION_FOLLOWING)target.after(drag)
  else target.before(drag)
 }
 list.ondragend=()=>{drag=null}
}
function compareTasks(a,b){
 const left=a[sortKey],right=b[sortKey]
 if(left==null||right==null)return Number(left==null)-Number(right==null)||sorter.compare(a.id,b.id)
 const diff=typeof left==='number'?left-right:sorter.compare(left,right)
 return (sortDir==='desc'?-diff:diff)||sorter.compare(a.id,b.id)
}

const tick=i=>Date.UTC(Math.floor(i/12),i%12,1)
const monthAt=ms=>{const d=new Date(ms);return d.getUTCFullYear()*12+d.getUTCMonth()}
const day=86400000
let axisState=null,scaleFrame=0
function scaleFor(rows){
 const days=rows.flatMap(r=>[r.bs,r.bf,r.start,r.end]).filter(Boolean).sort()
 const first=monthAt(Date.parse(days[0]||state.month+'-01')),last=monthAt(Date.parse(days.at(-1)||state.data.data_date||state.month+'-01'))
 const f=state.filters,inWindow=window.ScheduleReading.usesWindow(f)
 const start=Math.min(tick(first),inWindow?Date.parse(f.start):Infinity),finish=Math.max(tick(Math.max(last+1,first+3)),inWindow?Date.parse(f.end)+day:0),span=finish-start
 const query=inWindow&&state.ui.reading.axisMode!=='comparison'
 const initial=query?Date.parse(f.start):start,range=query?Date.parse(f.end)+day-initial:span
 const key=[pid,facets.query,start,finish,initial,range].join('|')
 if(axisState?.key!==key)axisState={key,start,finish,span,initial,initialRange:range,left:initial,range}
 const pos=t=>100*(t-start)/span
 const ruler=`<div class="timeRows"><div data-axis="year" tabindex="0" role="group" aria-label="年度，左右拖曳平移" title="年度 · 左右拖曳平移，方向鍵可移動一年"></div><div data-axis="month" tabindex="0" role="group" aria-label="月份，左右拖曳縮放" title="月份 · 向右拖放大，向左拖縮小"></div></div>`
 const today=pos(Date.parse(state.data.data_date||state.month+'-01'))
 function bar(a,b,base,r){
  if(!a&&!b)return ''
  const left=pos(Date.parse(a||b)),right=pos(Date.parse(b||a)+day)
  const point=!a||!b||r.ms
  const main=pathMain.has(sourceRows[r.index])
  const key=base?'base':r.depth?'summary':point?'milestone':main?'critical':'remaining'
  const pct=r.remainingOnly?0:Math.min(100,Math.max(0,r.pct||0))
  const progress=!base&&!point&&!r.depth?`<em style="width:${pct}%;background:${palette.bars.progress}"></em>`:''
  return `<span class="taskBar ${base?'baseBar':'nowBar'} ${point?'diamond':''}" data-tone="${key}" title="${barLabels[key]} ${[a,b].filter(Boolean).join(' 至 ')}" style="left:${left}%;width:${right-left}%;background:${palette.bars[key]}">${progress}</span>`
 }
 return {ruler,draw:r=>`<div class="lane">${state.data.data_date&&state.data.groups.length===1?`<i class="asOf" style="left:${today}%" title="資料日 ${esc(state.data.data_date)}"></i>`:''}${bar(r.bs,r.bf,true,r)+bar(r.start,r.end,false,r)}</div>`}
}
function drawAxis(){
 const a=axisState,head=document.querySelector('.axisHead'),table=document.querySelector('.gantt')
 if(!head||!a)return
 const pixels=head.clientWidth
 const pos=t=>100*(t-a.left)/a.range
 const lo=monthAt(a.left),hi=monthAt(a.left+a.range-1)
 const monthPx=30.44*day*pixels/a.range
 const step=[1,2,3,4,6,12].find(i=>i*monthPx>=15)||12
 const tickText=(l,r,label,tip)=>`<span title="${tip}" style="left:${l}%;width:${r-l}%">${label}</span>`
 let yrs='',months='',stops=[]
 for(let y=Math.floor(lo/12);y<=Math.floor(hi/12);y++){
  const l=Math.max(0,pos(tick(y*12))),r=Math.min(100,pos(tick((y+1)*12)))
  const w=(r-l)*pixels/100
  yrs+=tickText(l,r,w>=25?y:w>=15?String(y).slice(-2):'',y+' 年 · 拖曳平移')
 }
 for(let m=lo;m<=hi;m++){
  const x=pos(tick(m)),r=pos(tick(m+1))
  const l=Math.max(0,x)
  if(x>=0&&(monthPx>7||m%step===0)){
    const c=m%12===0?'#94aabb77':'#94aabb26'
    stops.push(`transparent ${x}%,${c} ${x}%,${c} calc(${x}% + 1px),transparent calc(${x}% + 1px)`)
  }
  if(m%step===0||m===lo){
   const end=Math.min(100,pos(tick(m+step-m%step)))
   const w=(end-l)*pixels/100
   const label=w<12?'':String(m%12+1)+(w>=31?'月':'')
   months+=tickText(l,end,label,Math.floor(m/12)+' 年 '+(m%12+1)+' 月起 · 拖曳縮放')
  }
 }
 head.querySelector('[data-axis=year]').innerHTML=yrs
 head.querySelector('[data-axis=month]').innerHTML=months
 head.dataset.from=String(a.left);head.dataset.span=String(a.range)
 table.style.setProperty('--gridlines',stops.length?'linear-gradient(to right,'+stops.join(',')+')':'none')
 table.style.setProperty('--lane-left',pos(a.start)+'%')
 table.style.setProperty('--lane-span',a.span*100/a.range+'%')
 const fmtMonth=t=>new Date(t).toISOString().slice(0,7).replace('-','/')
 $('periodLabel').textContent=fmtMonth(a.left)+' – '+fmtMonth(a.left+a.range-1)
 facets.draw(sourceRows)
}
function adjustAxis(left,range){
 const a=axisState
 if(range!==undefined)a.range=Math.max(28*day,Math.min(range,a.span*1.5))
 a.left=Math.max(a.start-.8*a.range,Math.min(left,a.finish-.2*a.range))
 cancelAnimationFrame(scaleFrame);scaleFrame=requestAnimationFrame(drawAxis)
}
function zoomAxis(by,focus=.5){
 if(!axisState)return
 const a=axisState,range=Math.max(28*day,Math.min(a.range*by,a.span*1.5))
 adjustAxis(a.left+focus*(a.range-range),range)
}
function fitAxis(){if(axisState){axisState.left=axisState.initial;axisState.range=axisState.initialRange;drawAxis()}}
function startTimeDrag(el,e){
 const rect=el.getBoundingClientRect(),x=e.clientX,focus=(x-rect.left)/rect.width
 const {left,range,span}=axisState
 el.setPointerCapture(e.pointerId)
 el.onpointermove=ev=>{
  const dx=ev.clientX-x
  if(el.dataset.axis==='year')adjustAxis(left-dx*range/rect.width,range)
  else{
   const value=Math.max(28*day,Math.min(range*Math.pow(2,-dx/90),span*1.5))
   adjustAxis(left+focus*(range-value),value)
  }
 }
 el.onlostpointercapture=()=>{el.onpointermove=null}
}
document.addEventListener('keydown',e=>{
 const axis=e.target.dataset.axis
 if(!axis||!axisState)return
 if(e.key==='Home'){e.preventDefault();return fitAxis()}
 if(!['ArrowLeft','ArrowRight'].includes(e.key))return
 e.preventDefault()
 const dir=e.key==='ArrowRight'?1:-1
 if(axis==='month')zoomAxis(dir>0?.75:4/3)
 else adjustAxis(axisState.left+dir*365*day,axisState.range)
})
const sorter=new Intl.Collator('en',{numeric:true})
function structure(list){
 const nodes=new Map(),roots=[]
 for(const w of p().wbs){
   const n={...w,children:[],tasks:[],count:0}
   nodes.set(w.id,n)
   if(w.depth===1)roots.push(n)
   else nodes.get(w.id.slice(0,w.id.lastIndexOf('.'))).children.push(n)
 }
 for(const r of list){
  nodes.get(r.wbs).tasks.push(r)
  let k=r.wbs
  while(k){const n=nodes.get(k);n.count++
   // Only the summary bar spans all dated work, including point milestones.
   for(const stamp of [r.start,r.end]){
    if(!stamp)continue
    if(!n.start||stamp<n.start)n.start=stamp
    if(!n.end||stamp>n.end)n.end=stamp
   }
   k=k.split('.').slice(0,-1).join('.')
  }
 }
 const walk=items=>{
  for(const w of items){
   if(!w.count)continue
   groupRows.push({w})
   if(folded.has(w.id))continue
   for(const r of w.tasks)groupRows.push({r})
   walk(w.children)
  }
 }
 const groupRows=[]
 if(grouping)walk(roots)
 else list.forEach(r=>groupRows.push({r}))
 return groupRows
}
function revealBar(r){
 if(gridOnly||!axisState)return
 const [start,end]=r.start||r.end?[r.start,r.end]:[r.bs,r.bf]
 const from=Date.parse(start||end)
 if(!Number.isFinite(from))return
 const point=!start||!end||r.ms
 const to=point?from:Date.parse(end)+day
 const {left,range}=axisState
 const sheet=$('workBody').querySelector('.sheet'),head=sheet.querySelector('.axisHead')
 const width=head.clientWidth
 const margin=point&&width?6*range/width:0
 // Pan the time scale independently of table overflow and keep the current zoom.
 if(from-margin<left||to+margin>left+range){
  adjustAxis(to-from>range?from-.08*range:(from+to-range)/2)
 }
 if(sheet.scrollWidth>sheet.clientWidth){
  const x=head.getBoundingClientRect().left-sheet.getBoundingClientRect().left
  const target=x+width*(from-axisState.left)/range
  const right=x+width*(to-axisState.left)/range
  if(target<0||right>sheet.clientWidth-6)sheet.scrollLeft+=x+width-sheet.clientWidth
 }
}
function chooseTask(index){
 const task=sourceRows[index]
 if(!task)return
 if($('activity-details').hidden)selectRow(task)
 else window.ActivityDetails.open(task.id)
 revealBar(p().activities[index])
}
function selectRow(a){
 const index=a?sourceRows.indexOf(a):-1
 chosenTask=index<0?'':String(index)
 const sheet=$('workBody')?.querySelector('.sheet')
 if(!sheet)return
 if(a&&index>=0&&state.filtered.includes(a)){
  if(!sheet.viewport?.positions.has(index)){
   const parts=p().activities[index].wbs.split('.')
   for(let n=1;n<=parts.length;n++)folded.delete(parts.slice(0,n).join('.'))
   if(depth!=='all')depth='custom'
   return paintSchedule(true,index)
  }
  sheet.viewport.show(index)
 }
 sheet.querySelectorAll('.taskRow').forEach(r=>r.classList.toggle('chosen',r.dataset.task===chosenTask))
}
function attachWindow(sheet,tree,view,renderRow,cols,scroll,locate){
 const table=sheet.querySelector('table'),tbody=sheet.querySelector('tbody')
 // Keep overlap on each side, so a wheel tick does not replace the rows under the pointer.
 const height=()=>Math.max(1,sheet.clientHeight-table.tHead.offsetHeight)
 const gap=h=>h?`<tr aria-hidden="true" class="virtual-gap"><td colspan="${cols}" style="height:${h}px"></td></tr>`:''
 let mounted,frame
 function update(){
  const next=view.range(sheet.scrollTop,height())
  if(mounted&&(mounted.from===0||next.first>=mounted.from+7)&&
     (mounted.to===tree.length||next.last<=mounted.to-7))return
  mounted=next
  const focus=tbody.contains(document.activeElement)
  tbody.innerHTML=gap(next.before)+tree.slice(next.from,next.to).map(renderRow).join('')+gap(next.after)
  if(focus)sheet.focus({preventScroll:true})
  if(!gridOnly)facets.draw(sourceRows)
 }
 function show(index){
  sheet.scrollTop=view.reveal(index,sheet.scrollTop,height())
  update()
 }
 sheet.viewport={positions:view.positions,total:view.total,show}
 sheet.onkeydown=e=>{
  if(!['ArrowUp','ArrowDown'].includes(e.key)||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey)return
  if(e.target!==sheet&&!e.target.closest('.taskRow'))return
  e.preventDefault()
  const key=e.target.closest('.taskRow')?.dataset.task??chosenTask
  const next=view.adjacent(key===''?-1:Number(key),e.key==='ArrowDown'?1:-1,sheet.scrollTop,height())
  if(next===undefined)return
  sheet.focus({preventScroll:true})
  chooseTask(next)
 }
 sheet.onscroll=()=>{
  if(frame)return
  frame=requestAnimationFrame(()=>{frame=0;if(sheet.isConnected)update()})
 }
 tbody.innerHTML=gap(view.total)
 sheet.scrollTo(...scroll)
 if(locate>=0)show(locate);else update()
 let width=sheet.clientWidth
 const observer=new ResizeObserver(()=>{
  if(!sheet.isConnected){observer.disconnect();return}
  if(width!==sheet.clientWidth){
   width=sheet.clientWidth
   table.style.width='100%'
   if(!gridOnly)drawAxis()
  }
  update()
 })
 observer.observe(sheet)
 sheet.dispose=()=>{observer.disconnect();cancelAnimationFrame(frame)}
}
function paintSchedule(keep=false,locate=-1){
 const filtered=p().activities.filter(r=>facets.accept(sourceRows[r.index]))
 $('groupDepth').value=depth
 $('groupDepth').querySelector('[value="custom"]').disabled=true
 const list=filtered.sort((a,b)=>(grouping?sorter.compare(a.wbs,b.wbs):0)||compareTasks(a,b))
 state.filtered=list.map(r=>sourceRows[r.index])
 if(chosenTask!==''&&!state.filtered.includes(sourceRows[chosenTask]))chosenTask=''
 facets.summary(state.filtered,gridOnly)

 for(const button of $('gantt').querySelectorAll('[data-zoom]'))button.disabled=!list.length
 if(!list.length)axisState=null
 const body=$('workBody'),old=body.querySelector('.sheet'),scroll=keep&&old?[old.scrollLeft,old.scrollTop]:[0,0]
 old?.dispose?.()
 const footer=$('schedule-footer')
 footer.innerHTML=`<small>符合 ${countText(list.length)} 筆作業</small>${gridOnly||!list.length?'':'<small class="palette-legend" title="拖曳年度平移，拖曳月份縮放">'+legend()+'</small>'}`
 if(!list.length){body.innerHTML=`<div class="empty">沒有符合條件的作業。<button class="link" id="clearSearch">清除篩選</button></div>`;return}

 const tree=structure(list)
 const taskHeight=roomy?32:palette.origin==='classic'?18:23
 const view=window.ScheduleWindow(tree,({w})=>w?bandHeight(palette.types[w.depth-1],roomy):taskHeight)
 const scale=scaleFor(list)
 const colIds=order.filter(i=>!hidden.has(i))
 const placeholder=!colIds.length
 const px=i=>sizes[i]+'px'
 const tableMin=colIds.reduce((x,i)=>x+sizes[i],0)+(gridOnly?0:Math.max(chartWidth||0,270))+(placeholder?88:0)
 const sticky=colIds.filter((i,j)=>i<2&&i===j+(hidden.has(0)?1:0)).map(i=>`.gantt .c${i}{position:sticky;left:${i===1&&!hidden.has(0)?'var(--wbs-width)':'0'};z-index:2}.gantt th.c${i}{z-index:5}`).join('')
 const col=colIds.map(i=>`<col data-col="${i}" style="width:${px(i)}">`).join('')+(placeholder?'<col style="width:88px">':'')
 const header=colIds.map((i,n)=>`<th class="c${i}" title="${columns[i]}">${columns[i]}${n<colIds.length-1||!gridOnly?`<span data-grip="${i}" title="拖曳調整相鄰兩欄"></span>`:''}</th>`).join('')+(placeholder?'<th>列號</th>':'')
 const axis=gridOnly?'':`<th class="axisHead">${scale.ruler}</th>`
 const bar=r=>gridOnly?'':`<td class="gCell"><div>${scale.draw(r)}</div></td>`
 function rails(n){
  if(!indent||!grouping)return ''
  return `<span class="rails" aria-hidden="true">${palette.bands.slice(0,n).map(c=>`<i style="background:${c}"></i>`).join('')}</span>`
 }
 function group(w){
  const shade=palette.bands[w.depth-1],open=!folded.has(w.id)
  const title=esc(w.id+'　'+w.name)
  const label=`<td class="bandCell" colspan="${Math.max(1,colIds.length)}"><div class="groupTitle">${rails(w.depth-1)}<button class="foldGroup" data-fold="${esc(w.id)}" aria-expanded="${open}" title="${title}"><b class="foldMark">${open?'−':'+'}</b></button>${star(w.id)}<button class="nameGroup" data-fold="${esc(w.id)}" aria-expanded="${open}" title="${title}"><span class="bandText">${title}</span><span class="groupCount">${countText(w.count)} 筆</span></button></div></td>`
  return `<tr class="groupRow" data-fold="${esc(w.id)}" style="--band:${shade};--inkBand:${palette.ink[w.depth-1]};${typeStyle(palette.types[w.depth-1],roomy)}">${label}${bar(w.start===w.end?{start:w.start,depth:w.depth}:w)}</tr>`
 }
 function activity(r,n){
  const date=x=>shortDate(x)
  const task=sourceRows[r.index]
  const optional=[stateNames[r.status]||r.status,date(task.actual_start),date(task.actual_finish),
   task.original_duration,task.remaining_duration,task.predecessors,task.successors].map(x=>Array.isArray(x)?x.join('、'):x)
  const cells=[esc(r.wbs),esc(r.id),`${r.mark?`<span class="path-chip">${r.mark}</span>`:''}${r.has?'':'<em>新增</em>'}${esc(r.name)}`,r.pct==null?'—':Number(r.pct.toFixed(1))+'%',date(r.bs),date(r.bf),date(r.start),date(r.end),fmt(r.diff),fmt(r.change),fmt(r.float),...optional.map(x=>esc(String(x??'—')))]
  const tips=[r.wbs,r.id,r.name,stateNames[r.status],r.bs,r.bf,r.start,r.end,r.has?(r.endpoint==='start'?'開始':'完成')+'偏差 '+label(r.diff):'新增工項／無基準對應',delta(r.change),'來源浮時',...optional]
  const lead=r.wbs.split('.').length
  const renderCell=(i,j)=>{
    const hasButton=i===2||(!j&&hidden.has(2))
    const value=hasButton?`<button data-task="${r.index}" title="${esc(r.name)}">${cells[i]}</button>`:cells[i]
    return `<td class="c${i} ${i===8&&r.diff<0?'warn':i===8&&r.diff>0?'teal':''}" title="${esc(tips[i]||'—')}">${j===0&&i<=2?`<div class="taskLead">${rails(lead)}<span>${value}</span></div>`:value}</td>`
  }
  const labels=placeholder?`<td><button data-task="${r.index}">${n}</button></td>`:colIds.map(renderCell).join('')
  const glow=facets.hasGlow()?(facets.glows(sourceRows[r.index])?'is-glow':'is-context'):''
  return `<tr class="taskRow ${glow} ${chosenTask===String(r.index)?'chosen':''}" data-task="${r.index}">${labels}${bar(r)}</tr>`
 }
 body.innerHTML=`<style>${sticky}</style><div tabindex="0" role="region" aria-label="排程表，按上下鍵切換工項" class="tablewrap sheet ${roomy?'roomy':''}"><table class="gantt" data-style="${palette.origin}" style="--wbs-width:${px(0)};min-width:${tableMin}px">
 <colgroup>${col}${gridOnly?'':'<col data-col="chart">'}</colgroup><thead><tr>${header}${axis}</tr></thead>
 <tbody></tbody></table></div>`
 const sheet=body.querySelector('.sheet'),table=sheet.querySelector('table')
 const fill=gridOnly?(colIds.includes(2)?2:colIds.at(-1)):'chart'
 const spacer=table.querySelector('col[data-col="'+fill+'"]')
 if(spacer)spacer.style.width='auto'
 table.style.width='100%'
 if(!gridOnly)drawAxis()
 window.ActivityDetails?.resize()
 attachWindow(sheet,tree,view,({w,r,number})=>w?group(w):activity(r,number),
  Math.max(colIds.length,1)+(gridOnly?0:1),scroll,locate)
}

document.addEventListener('click',e=>{
 const el=e.target.closest('button,tr')
 if(!el)return
 const d=el.dataset
 if(!el.closest('.compact-plan,#prefs'))return
 if(d.node){
  const [data]=groupSource(d.node)
  A.markFocus(data,el).then(ok=>{if(ok&&el.isConnected)paintSchedule(true)})
  return
 }
 if(d.zoom){if(d.zoom==='fit')fitAxis();else zoomAxis(d.zoom==='in'?.5:2);return}
 if(d.chart){gridOnly=d.chart==='hide';return render()}
 if(d.task){
  el.closest('.sheet').focus({preventScroll:true})
  return chooseTask(Number(d.task))
 }
 if(d.fold){
  const k=d.fold
  if(folded.has(k))folded.delete(k);else folded.add(k)
  depth=folded.size?'custom':'all';return paintSchedule(true)
 }
 if(el.id==='detailToggle')return window.ActivityDetails.toggle(sourceRows[chosenTask]?.id)
 if(el.id==='styleWbs')return styleMenu()
 if(el.id==='defaults'){
  order=defaultOrder();sortKey='wbs';sortDir='asc'
  sizes=widths.slice();hidden=defaultHidden();chartWidth=0;gridOnly=false;roomy=false;indent=grouping=true;theme={scheme:'classic',custom:null};palette=paletteFor('classic',null,levelCount());depth='all';folded.clear()
  A.closeDrawer();render();return
 }
 if(el.id==='clearSearch'){
  depth='all';folded.clear();axisState=null
  facets=window.ScheduleFacets.create(state.data,{...facets.save(),query:'',pick:[],isolate:false},refreshFacets,onlySearch)
  return render()
 }
})
document.addEventListener('change',({target:t})=>{

 if(t.id==='groupDepth')setDepth(t.value)
})
document.addEventListener('submit',e=>{
 if(e.target.id!=='prefs')return
 e.preventDefault()
 const form=e.target
 if(!form.querySelector('[data-column] input:checked')){
  form.querySelector('[data-pref=cols]').click()
  A.notice('請至少勾選一個欄位。',true);return
 }
 sortKey=$('sortKey').value;sortDir=$('sortDir').value
 order=Array.from(form.querySelectorAll('[data-column]'),row=>Number(row.dataset.column))
 gridOnly=!$('showGantt').checked;grouping=$('byWbs').checked;indent=$('doIndent').checked;roomy=$('rowSize').value==='normal'
 theme=form.readTheme();palette=paletteFor(theme.scheme,theme.custom,levelCount())
 form.querySelectorAll('[data-column]').forEach(el=>{
  const i=Number(el.dataset.column)
  const [toggle,size]=el.querySelectorAll('input')
  if(toggle.checked)hidden.delete(i);else hidden.add(i)
  sizes[i]=Number(size.value)
 })
 if(!grouping){folded.clear();depth='all'}
 A.closeDrawer();render()
})

document.addEventListener('pointerdown',e=>{
 if(e.button!==0)return
 if(!e.target.closest('.compact-plan'))return
 const axis=e.target.closest('[data-axis]')
 if(axis){e.preventDefault();startTimeDrag(axis,e);return}
 const el=e.target.closest('[data-grip]')
 if(!el)return
 e.preventDefault()
 const table=el.closest('table'),headers=[...table.tHead.rows[0].cells]
 const pos=el.closest('th').cellIndex,cols=[...table.querySelectorAll('col')]
 const current=headers.map(h=>h.getBoundingClientRect().width)
 const a=Number(cols[pos].dataset.col),b=cols[pos+1].dataset.col
 const x=e.clientX,minR=b==='chart'?220:36
 const start=current[pos],next=current[pos+1]
 cols.forEach((col,i)=>col.style.width=current[i]+'px')
 el.setPointerCapture(e.pointerId)
 el.onpointermove=ev=>{
  const amount=Math.min(next-minR,Math.max(36-start,Math.round(ev.clientX-x)))
  const l=start+amount,r=next-amount
  cols[pos].style.width=l+'px'
  cols[pos+1].style.width=r+'px'
  sizes[a]=Math.round(l)
  if(b!=='chart')sizes[Number(b)]=Math.round(r)
  else{chartWidth=220;cancelAnimationFrame(scaleFrame);scaleFrame=requestAnimationFrame(drawAxis)}
  table.style.setProperty('--wbs-width',sizes[0]+'px')
 }
 el.onlostpointercapture=()=>{el.onpointermove=null}
})

window.addEventListener('resize',()=>{if(document.querySelector('.compact-plan'))drawAxis()})
const fieldKeys=['wbs','id','name','percent','baseline_start','baseline_finish','start','finish','schedule_variance_days','monthly_change_days','total_float','status','actual_start','actual_finish','original_duration','remaining_duration','predecessors','successors']
const fields=()=>order.filter(i=>!hidden.has(i)).map(i=>fieldKeys[i])
function exportView(){
 const axis=axisState
 return {classic:palette.origin==='classic',bars:palette.bars,legend:legend(),pathMain,range:axis&&[axis.left,axis.left+axis.range-day],links:facets.save().links,
  glow:facets.hasGlow(),glows:a=>facets.glows(a),edges:facets.edges}
}
return {mount,selectRow,fields,exportView,saveView,validateView,clearFacets,captureSelection:()=>facets?.save()}
})()
