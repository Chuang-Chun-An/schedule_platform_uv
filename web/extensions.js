"use strict";
(() => {
const A=window.ScheduleApp
const load=()=>A.api('/api/extensions?'+A.params({project_id:A.state.project}))
A.register('extensions',{load,render:mount,unmount(){
 document.getElementById('eot-heading')?.remove()
 document.getElementById('eot-source')?.remove()
}})

function mount(data){
 if(!data.workspace)throw Error('此服務仍為舊版，請重新啟動本機平台後再開啟工期展延。')
 const host=document.createElement('div')
 host.id='eot-workspace'
 A.content.replaceChildren(host)
 const root=host.attachShadow({mode:'open'})
 root.append(document.querySelector('#eot-style').content.cloneNode(true))
 const layout=document.createElement('div')
 layout.innerHTML='<main><div id="page"></div></main><dialog id="modal" aria-labelledby="title"></dialog>'
 root.append(layout)
 const $=s=>root.querySelector(s), dialog=$('#modal'),page=$('#page')
 const write=A.can('edit_extensions')&&!window.OfflineSchedule
 const mutations=new Set(['opening','new','edit','newcase','editcase','choose','analysis','send','reply','approve','net'])
 const project=data.workspace.project
 let ms,base,ev,cases,token
 let view=0,ei=0,ci=0,et=0,query='',filter=''
 function adopt(source){
  data=source
  const w=data.workspace
  token=w.token
  ms=w.milestones.map(m=>m.id+(m.label&&m.id!==m.label?'　'+m.label:''))
  base=w.base
  cases=w.cases
  ev=w.events
  const indices=new Map(ev.map((e,i)=>[e.id,i]))
  for(const c of cases)for(const item of c.items)item.i=indices.get(item.id)
  for(const e of ev){
   e.allLetters=[...e.originals.map(([out,no,inc,ref,subject,info])=>[out||inc,no||ref,subject,'','',null,info,out,no,inc,ref]),...e.letters]
  }
 }
 adopt(data)
 ci=Math.max(cases.length-1,0)
 const currentVersion=()=>A.state.view==='extensions'&&host.isConnected&&A.state.project===project
 const attachment=f=>!f?'':window.OfflineSchedule||A.state.context.mode==='readonly-preview'?esc(f.name):
  `<a download href="/api/eot-file?${esc(A.params({project_id:project,id:f.id}))}">${esc(f.name)}</a>`
 function encodeFile(f){
  if(!f?.name)return Promise.resolve(null)
  return new Promise((resolve,reject)=>{
   const reader=new FileReader()
   reader.onerror=()=>reject(Error('無法讀取附件'))
   reader.onload=()=>resolve({name:f.name,data:reader.result.split(',')[1]})
   reader.readAsDataURL(f)
  })
 }
 async function commit(action,values,caseId=curr()?.id){
  if(!write||!currentVersion())throw Error('目前無法編輯，請重新載入')
  const result=await A.post('/api/eot-workspace',{project_id:project,action,case:caseId,token,data:values})
  if(!currentVersion())return
  let next
  try{next=await load()}catch{throw Error('資料已保存，請重新載入頁面取得最新內容')}
  if(!currentVersion())return
  adopt(next)
  if(action==='event'){
   ei=ev.findIndex(e=>e.id===result.id)
   query=filter=''
  }else ci=cases.findIndex(c=>c.id===result.id)
 }
const esc=x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;').replaceAll('>','&gt;')
const today=new Intl.DateTimeFormat('sv-SE').format(new Date())
const date=x=>x||'—', num=x=>x===''||x==null?null:Number(x), days=x=>num(x)===null?'—':`${x} 天`
const diff=(a,b)=>a&&b?(Date.parse(b)-Date.parse(a))/86400000:null
const plus=(a,n)=>a&&num(n)!=null?new Date(Date.parse(a)+n*86400000).toISOString().slice(0,10):''
const statuses=['尚未分析','初步評估','網圖已計算'], eTabs=['基本資料','案由','時程分析','往來公文']
const blank=()=>ms.map(()=>null)
const offset=()=>Number(data.workspace.opening?.revision||0)+(data.workspace.archived||[]).length
function currentNetwork(){
 if(data.workspace.manual)return {basis:'核定里程碑清單',base}
 const i=cases.findLastIndex(c=>c.net)
 if(i<0)return {basis:'獨立 0 版網圖',base}
 const net=cases[i].net
 return {basis:`EOT${offset()+i+1} 核定修正網圖 · ${net.label}`,base:net.dates}
}
function nextCase(){
 const network=currentNetwork()
 return {title:`第 ${offset()+cases.length+1} 次工期展延申請`,cut:'',basis:network.basis,base:network.base.slice(),items:[],vals:blank(),history:[],desc:'',at:''}
}
const curr=()=>cases[ci], latest=c=>c.history.at(-1), editable=c=>!latest(c)||latest(c).result==='退回修正'
const phase=c=>c.synced||c.net?'已完成':c.approval?'展延已核定':!latest(c)?c.document_status||'編製中':latest(c).result==='退回修正'?'修正中':latest(c).result?'待登錄核定結果':'送審中'
const changed=s=>JSON.stringify([s.vals,s.before])!==JSON.stringify([ev[s.i].vals,currentNetwork().base])
const btn=(a,t,k='',more='')=>!write&&mutations.has(a)?'':`<button type="button" data-act="${a}" class="${k}" ${more}>${esc(t)}</button>`
const tabs=(id,labels,on)=>`<div class="tabs">${labels.map((t,i)=>btn(id+':'+i,t,'',`aria-pressed="${i===on}"`)).join('')}</div>`
const pill=(text,k='')=>`<span class="pill ${k}">${esc(text)}</span>`, status=e=>pill(e.withdrawn?'註銷':statuses[e.status],['','warm','good'][e.status])
const tbl=(cols,rows)=>`<div class="scroll"><table><thead><tr>${cols.map(x=>`<th>${x}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`
const tr=(items,attrs='')=>`<tr ${attrs}>${items.map(x=>`<td>${x}</td>`).join('')}</tr>`
const head=(name,act='',info='')=>`<div class="head"><h2>${esc(name)}<small>${esc(info)}</small></h2>${act}</div>`
const text=x=>`<p class="prose">${esc(x||'尚未填寫')}</p>`
const options=(arr,n)=>arr.map((x,i)=>`<option value="${i}" ${n==i?'selected':''}>${esc(x)}</option>`).join('')
const links=i=>cases.map((c,j)=>c.items.some(s=>s.i===i)?btn('goto:'+j,'EOT'+(j+1),'mini link'):'').join('')||'—'
function figureLinks(id){
 const book=data.evidence[id]
 if(!book?.figures?.length)return ''
 return '<div class="figure-links">'+book.figures.map((f,i)=>
  btn('figure:'+i,f.caption,'mini',`data-owner="${esc(id)}" title="${esc(f.caption)}"`)).join('')+'</div>'
}
function showFigure(owner,i,opener){
 const book=data.evidence[owner], plan=data.evidence[book.case]
 const viewer=document.createElement('dialog')
 viewer.className='plan-viewer'
 viewer.setAttribute('aria-label','計畫書圖件')
 viewer.innerHTML=`<div class="row"><b></b><button type="button" aria-label="上一張">‹</button><button type="button" aria-label="下一張">›</button>
 <button type="button" aria-label="縮小">−</button><button type="button">符合視窗</button><button type="button" aria-label="放大">＋</button>
 <button type="button" class="push">關閉</button></div><div class="canvas" tabindex="0"></div><div class="origin"></div>`
 root.append(viewer)
 const canvas=viewer.querySelector('.canvas'), origin=viewer.querySelector('.origin')
 const [prev,next,minus,fit,plus,close]=viewer.querySelectorAll('button')
 let scale=1,drag,url
 function release(){if(url)URL.revokeObjectURL(url);url=null}
 function zoom(value){
  const image=canvas.querySelector('img')
  if(!image)return
  const factor=Math.max(1,Math.min(10,value))
  const x=(canvas.scrollLeft+canvas.clientWidth/2)/canvas.scrollWidth
  const y=(canvas.scrollTop+canvas.clientHeight/2)/canvas.scrollHeight
  scale=factor
  image.style.width=image.style.height=scale*100+'%'
  canvas.scrollTo(x*canvas.scrollWidth-canvas.clientWidth/2,y*canvas.scrollHeight-canvas.clientHeight/2)
  minus.disabled=scale===1
  plus.disabled=scale===10
 }
 function draw(){
  const f=book.figures[i],img=new Image()
  viewer.querySelector('b').textContent=(i+1)+' / '+book.figures.length
  prev.disabled=i===0
  next.disabled=i===book.figures.length-1
  origin.textContent=[f.caption,plan.document,'§'+f.chapter, f.chapter==='1'?'工期展延概述':book.section,'正文位置 '+f.position,f.source,book.warning].filter(Boolean).join('　·　')
  release()
  canvas.replaceChildren(img)
  img.alt=f.caption
  img.draggable=false
  const fail=()=>{if(img.isConnected)canvas.textContent='圖件無法載入，請依下方出處核對原稿。'}
  img.onerror=fail
  zoom(1)
  if(window.OfflineSchedule){
   window.OfflineSchedule.figure(f.asset).then(blob=>{
    if(img.isConnected&&viewer.open)img.src=url=URL.createObjectURL(blob)
   }).catch(fail)
  }else img.src='/api/eot-figure?'+A.params({project_id:project,id:f.asset})
 }
 canvas.onpointerdown=e=>{
  if(scale===1)return
  canvas.setPointerCapture(e.pointerId)
  drag=[e.clientX+canvas.scrollLeft,e.clientY+canvas.scrollTop]
 }
 canvas.onpointermove=e=>{if(drag)canvas.scrollTo(drag[0]-e.clientX,drag[1]-e.clientY)}
 canvas.onlostpointercapture=()=>{drag=null}
 prev.onclick=()=>{i--;draw()}
 next.onclick=()=>{i++;draw()}
 minus.onclick=()=>zoom(scale/1.5)
 plus.onclick=()=>zoom(scale*1.5)
 fit.onclick=()=>zoom(1)
 close.onclick=()=>viewer.close()
 viewer.onclose=()=>{release();viewer.remove();opener.focus({preventScroll:true})}
 viewer.showModal()
 draw()
}
function documentDetail(id){
 const b=data.evidence[id]
 if(!b?.case)return ''
 const plan=data.evidence[b.case], summary=b===plan
 const rows=data.workspace.milestones.map(({id})=>{
  const m=b.impacts[id]
  return tr([esc(id),esc(m?.before||'—'),esc(m?.after||'—'),m?days(m.days):'未列'])
 })
 const nativeTable=t=>head('原表 T'+t.number)+tbl(t.rows[0].map(esc),t.rows.slice(1).map(r=>tr(r.map(esc))))
 return '<div class="plan-doc">'+head((summary?'全案綜整':b.section)+' · §'+b.chapter)+
  '<p class="muted">'+esc(plan.document)+'　原稿唯讀</p>'+
  (b.warning?'<p class="hint">'+esc(b.warning)+'</p>':'')+figureLinks(id)+
  (summary?'<details><summary>第 1 章　工程、契約及檢討依據</summary>'+text(b.intro.join('\n'))+b.tables.map(nativeTable).join('')+'</details>':'')+
  (rows.length&&Object.keys(b.impacts).length?head('文件表列影響（天）')+tbl(['里程碑','原表影響前','原表影響後','原表天數'],rows):'')+
  head('案由')+text(b.why.join('\n'))+head('時程分析')+text(b.analysis.join('\n'))+
  (b.letters.length?head('往來公文')+text(b.letter_source)+tbl(['發文日','發文字號','收文日','收文字號','主旨','說明'],
    b.letters.map((r,i)=>(b.letter_groups?.[i]?'<tr><th colspan="6">'+esc(b.letter_groups[i])+'</th></tr>':'')+tr(r.map(x=>esc(x||'—'))))):'')+
  (!summary?b.tables.map(nativeTable).join(''):'')+'</div>'
}
function sourceDetails(e){
 if(data.evidence[e.id]?.case)return modal('計畫書原文',documentDetail(e.id))
 const b=data.evidence[e.id]||{}
 modal('事件原文',head(b.section||e.name)+text(e.source)+
  text([...(b.why||[]),...(b.analysis||[])].join('\n'))+
  tbl(['里程碑','原表影響前','原表影響後','原表天數'],Object.entries(b.impacts||{}).map(([id,m])=>
   tr([esc(id),esc(date(m.before)),esc(date(m.after)),days(m.days)]))))
}
function records(c){
 const row=data.cases.find(x=>x.id===c.id)
 const history=data.submissions.filter(x=>x.case_id===c.id)
 const card=r=>'<p class="hint">'+esc([r.date,r.kind,r.label,r.plan,r.action,r.source,r.description,r.location].filter(Boolean).join('　'))+'</p>'
 modal('文件與歷史紀錄',documentDetail(c.id)+head('原始申請文件')+
  text([row.document,...row.source_refs].join('\n')||'尚無原始文件')+
  tbl(['里程碑','原主張','原文定位'],row.claimed_milestones.map(m=>tr([esc(m.milestone_id),days(m.claimed_days),esc(m.source_ref)])))+
  (row.source_notes.length?head('待確認事項')+row.source_notes.map(text).join(''):'')+
  (history.length?head('既有送審紀錄')+history.map(v=>text([v.business_version,v.submitted_date,v.source_ref,...v.history.map(h=>h.status+' '+h.source_ref)].join('　'))+
    tbl(['里程碑','原送審天數'],v.claims.map(m=>tr([esc(m.tag),days(m.claimed_days)])))).join(''):'')+
  (data.register.length?head('工程既有分期紀錄')+data.register.map(card).join(''):''))
}
const heading=document.createElement('div')
heading.id='eot-heading'
heading.innerHTML='<h1>工期展延管理</h1><div class="eot-modes mode-buttons" role="group" aria-label="展延檢視">'+
 ['事件列管','展延申請 EOT'].map((text,i)=>`<button type="button" data-mode="${i}">${text}</button>`).join('')+'</div>'
const sourceButton=document.createElement('button')
sourceButton.id='eot-source'
sourceButton.className='btn'
sourceButton.textContent='資料依據'
sourceButton.onclick=()=>{
 const snapshot=A.state.snapshot
 const projectName=A.state.context.projects.find(p=>p.id===project)?.name
 const c=curr()
 const reference=snapshot?A.snapshotInfo():'<p>無可用的對照月版。</p>'
 A.openDrawer(A.drawerTop('資料依據')+`<div class="eot-evidence">
  <h2 id="drawer-title">${esc(project)}｜${esc(projectName)}</h2>
  <h3>事件列管</h3><p>目前分析基準　${esc(currentNetwork().basis)}</p>
  <h3>展延申請 EOT</h3>
  ${c?`<p>EOT${offset()+ci+1}　${esc(c.title)}<br>案件分析基準　${esc(c.basis||'未提供')}</p>`:'<p>尚無展延案件。</p>'}
  <p>事件依目前${data.workspace.manual?"核定里程碑清單":"核定網圖"}分析。各次申請保留當次快照，可至「展延申請 EOT」查閱文件與歷史紀錄。</p>
  <h3>工程時程對照</h3>
  <p>${window.OfflineSchedule?'離線檔產生時':'頁面載入時'}最新資料月份的有效版，僅供對照。事件與案件涵蓋整個工程。</p>
  ${reference}
 </div>`)
}
document.querySelector('.topbar').prepend(heading)
document.getElementById('project-label').before(sourceButton)
const modes=heading.querySelectorAll('[data-mode]')
modes.forEach((button,i)=>button.onclick=()=>{
 if(view!==i){view=i;render()}
})
function render(){
 modes.forEach((button,i)=>button.setAttribute('aria-pressed',String(i===view)))
 if(view){
  renderCase()
  const w=data.workspace,h=w.opening,t=w.totals
  if(t)page.insertAdjacentHTML('afterbegin',`<section class="box">
    ${head('展延統計　'+esc(w.final||''),!h&&!cases.length&&!offset()?btn('opening','登錄歷史累計'):'')}
    <p>累計核定　${days(t.approved)}　　申請中　${days(t.applied)}　　未來預計申請　${days(t.future)}</p>
    ${h?`<small>導入時 EOT${h.revision}　累計 ${days(h.days)}　原合約 ${date(h.original)}　核定 ${date(h.approved)}</small>`:''}
    ${w.legacy?.length?`<details><summary>舊表各竣工點與歷次估計（${w.legacy.length} 筆）</summary>
     ${tbl(['資料日','類型','原竣工','核定天','核定日','申請中','含申請','預計','含預計','現況','差異','備註','原列'],w.legacy.map(r=>tr([15,3,5,6,7,8,9,10,11,12,13,14].map(i=>esc(r.values[i]??'—')).concat([esc(r.sheet)+' '+r.row]))))}</details>`:''}
    ${(w.archived||[]).map(c=>`<details><summary>${esc(c.title)}　切換前核定</summary>${tbl(['點位','原基準','核定日','天數'],c.ids.map((k,i)=>tr([esc(k),c.base[i],c.approved_dates[i],days(c.approval.vals[i])])))}</details>`).join('')}
  </section>`)
  return
 }
 page.innerHTML=`<section class="box">${head('展延事件',`<select id="filter" aria-label="篩選分析狀態"><option value="">全部分析狀態</option>${options(statuses,filter===''?-1:filter)}</select><input type="search" id="search" value="${esc(query)}" placeholder="搜尋事件或公文" aria-label="搜尋事件">${btn('new','＋ 新增事件','main')}`)}<div id="list"></div><div class="note">期間含起訖日，不能直接加總為展延天數。</div></section><div id="detail"></div>`
 $('#search').oninput=e=>{query=e.target.value;paint()}
 $('#filter').onchange=e=>{filter=e.target.value;paint()}
 paint()
}
function paint(){
 const ids=ev.map((_,i)=>i).filter(i=>{let e=ev[i];return (filter===''||filter==e.status)&&[e.name,...e.allLetters.flat()].join(' ').toLowerCase().includes(query.trim().toLowerCase())})
 if(ids.length&&!ids.includes(ei)){ei=ids[0];et=0}
 $('.head small').textContent=`${ids.length} / ${ev.length} 件`
 $('#list').innerHTML=ids.length?tbl(['事件名稱','影響起日','影響迄日','期間','分析狀態','關聯 EOT','往來公文'],ids.map(i=>{
 const e=ev[i],d=diff(e.start,e.end)
 return tr([`<span class="number">${String(i+1).padStart(2,'0')}</span>`+btn('pick:'+i,e.name,'link name',`aria-pressed="${ei===i}"`),date(e.start),date(e.end),`<b>${days(d==null?null:d+1)}</b>`,status(e),links(i),btn('mail:'+i,e.allLetters.length+' 份','link')],`data-pick="${i}" class="${i===ei?'selected':''}"`)
 })):`<div class="empty">查無符合事件　${btn('clear','清除篩選')}</div>`
 $('#detail').innerHTML=ids.length?details(ev[ei]):''
}
function details(e){
 const content=[text(e.reason)+(e.note?`<strong>備註</strong>${text(e.note)}`:''),`<div class="muted">分析日期　${date(e.at)}</div>${text(e.desc)}`,e.allLetters.length?tbl(['主旨','日期','文號'],e.allLetters.map((l,i)=>tr([btn('letter:'+i,l[2],'link name'),esc(l[0]),esc(l[1])]))):'<div class="empty">尚無往來公文</div>'][et]
 return `<div class="pair"><section class="box">${head('事件明細',(data.evidence[e.id]||e.source?btn('source','計畫書原文與圖件','link'):'')+btn('edit','編輯事件'),String(ei+1).padStart(2,'0'))}
 <h3>${esc(e.name)}</h3><div class="row" style="margin-top:10px">${status(e)}<span class="muted">${date(e.start)} 至 ${date(e.end)}</span></div>
 ${tabs('et',['案由','時程分析','往來公文 '+e.allLetters.length,...(data.evidence[e.id]?.figures?.length?['圖件 '+data.evidence[e.id].figures.length]:[])],et)}
 ${et===3?figureLinks(e.id):content}
 ${et===1?figureLinks(e.id):''}</section>
 <section class="box">${data.evidence[e.id]?.case?head('計畫書表列影響',btn('source','查閱原文','link'))+
 (data.evidence[e.id].warning?'<p class="hint">'+esc(data.evidence[e.id].warning)+'</p>':'')+
 '<div class="plan-values">'+data.workspace.milestones.map(({id})=>{
 const m=data.evidence[e.id].impacts[id]
 return '<span>'+esc(id)+' <b>'+(m?days(m.days):'未列')+'</b></span>'
 }).join('')+'</div>':''}
 ${head('本事件影響 · 人工評估',`<span class="muted">延期 ${e.vals.filter(v=>v>0).length} 項　待確認 ${e.vals.filter(v=>v==null).length} 項</span>`,'共 '+ms.length+' 項')}
 <p class="muted" style="margin-bottom:10px">影響前日期取自 ${esc(currentNetwork().basis)}</p>
 ${e.guidance?'<p class="hint">'+esc(e.guidance)+'</p>':''}
 ${impact(currentNetwork().base,e.vals)}</section></div>`
}
const impact=(b,v)=>tbl(['里程碑','影響前','影響後','影響天數'],ms.map((m,i)=>tr([m,date(b[i]),date(plus(b[i],v[i])),`<b class="${v[i]>0?'accent':''}">${days(v[i])}</b>`])))
function renderCase(){
 if(!cases.length){
 page.innerHTML='<section class="box">'+head('展延申請',btn('newcase','＋ 新增 EOT','main'))+'<p class="empty">尚無展延案件，可先在「事件列管」建立事件。</p></section>'
 return
 }
 const c=curr(),canNew=cases.every(item=>item.net||item.synced),ver=latest(c)
 page.innerHTML=`<section class="box"><div class="row"><label for="case">案件</label><select id="case" style="flex:1;max-width:560px">${options(cases.map((x,i)=>`EOT${offset()+i+1}　${x.title}`),ci)}</select>
 ${(editable(c)?btn('editcase','編輯案件'):'')+btn('records',data.evidence[c.id]?'計畫書綜整、圖件與歷史紀錄':'文件與歷史紀錄','link')}<span class="push muted">${canNew?'':`EOT${offset()+cases.length} 完成核定程序後可新增`}</span>${btn('newcase','＋ 新增 EOT',canNew?'main':'',canNew?'':'disabled')}</div>
 <div class="metrics">${[['分析基準',c.basis],['檢討截止日',date(c.cut)],['納入事件',c.items.length+' 件','jump'],['最新送審版次',ver?.label||c.previous_version||c.document_status||'尚未送審'],['案件狀態',phase(c)]].map(([k,v,action])=>`<div><small>${k}</small><b>${action?btn(action,v,'link jump','aria-label="前往納入事件與里程碑影響"'):esc(v)}</b></div>`).join('')}</div></section>
 <section aria-label="展延總覽" class="box" style="margin-top:14px">${overview(c)}<section id="included" tabindex="-1">${included(c)}</section></section>`
 $('#case').onchange=e=>{ci=+e.target.value;render()}
}
function jumpToEvents(){
 const section=$('#included')
 section.focus({preventScroll:true})
 section.scrollIntoView({block:'start'})
}
function overview(c){
 return '<div class="summary"><div>'+head('里程碑展延彙整',editable(c)?btn('analysis','編輯分析'):'','分析日期　'+date(c.at))+
 (c.desc?`<p class="hint">${esc(c.desc)}</p>`:'')+
 tbl(['里程碑','基準完成日','分析後完成日','分析天數','核定天數','核定後完成日'],ms.map((m,i)=>{
 const v=c.vals[i],a=c.approval?.vals[i]
 return tr([m,date(c.base[i]),date(plus(c.base[i],v)),`<b class="accent">${days(v)}</b>`,days(a),date(plus(c.base[i],a))])
 }))+`<div class="note">分析天數取自本次整體時程分析。未登錄顯示「—」，明確無影響顯示「0 天」。</div>`+
 (c.note?'<br>'+head('案件說明及待確認事項')+text(c.note):'')+'</div>'+historyPanel(c)+'</div>'
}
function included(c){
 const title=head('納入事件與里程碑影響',editable(c)?btn('choose','選擇事件','main'):'',`${c.items.length} 件`)
 if(!c.items.length)return title+'<div class="empty">尚未選擇事件</div>'
 const rows=c.items.map(s=>{
  const state=changed(s)?pill('已有更新','warm'):pill('與目前相同','good')
  const action=btn('compare:'+s.i,'檢視快照','link')
  const stamp=s.at.slice(0,10)
  const name=esc(s.name)+`<div class="compact"><small>快照 ${stamp}</small><br>${state}<br>${action}</div>`
  return tr([name,stamp,state,...s.vals.map(days),action])
 })
 rows.push(tr(['整體分析（獨立登錄）','','',...c.vals.map(days),''],'class="selected"'))
 return title+'<div class="matrix">'+tbl(['事件名稱','快照日期','資料狀態',...ms.map(m=>m.split('　')[0]),'操作'],rows)+'</div>'+
 '<p class="note">各事件顯示本次 EOT 採用的快照。整體分析天數獨立登錄，不加總各事件天數。</p>'
}
function historyPanel(c){
 const ver=latest(c),a=c.approval,n=c.net
 const records=c.history.map((v,i)=>`<div class="record">
 <div class="row"><b>${esc(v.label)}</b>${pill(v.result||'送審中',v.result==='已核定'?'good':'warm')}${btn('frozen:'+i,'檢視送審內容','link push')}</div>
 <div>送審　${v.at}　${esc(v.ref)}</div>
 ${v.reply?`<div>回覆　${v.reply}　${esc(v.replyRef)}</div>`:''}</div>`).reverse().join('')
 return `<aside class="timeline"><section>${head('計畫書送審歷程',editable(c)?btn('send','＋ 新增送審','main'):!ver.result?btn('reply','登錄審查結果','main'):'')}
 ${records||c.previous_version&&'<p class="muted">請至文件與歷史紀錄查閱既有送審版次。</p>'||'<p class="muted">尚未送審。送審時會保存納入事件的快照和本次整體分析成果。</p>'}</section>
 <section>${head('展延核定結果',!a&&ver?.result==='已核定'?btn('approve','登錄核定結果','main'):'')}
 ${a?`<p>${a.at}　${esc(a.ref)}</p><p class="muted">${attachment(a.file)}</p>`:'<p class="muted">審查核定後，依公文登錄各里程碑核定天數。</p>'}</section>
 ${c.manual?`<section><h3>核定里程碑</h3><p>${c.synced?'已同步工程設定':'核定時逐項登錄日期並同步工程設定。'}</p>${c.synced?tbl(['里程碑','核定日期'],ms.map((m,j)=>tr([esc(m),c.approved_dates[j]]))):''}</section>`:`<section>${head('修正網圖核定版',a&&!n?btn('net','登錄核定網圖','main'):'')}
 <p class="note">登錄只供展延分析。正式時程請至工程設定，透過「換基準」上傳並確認採用核定網圖。</p>
 ${n?`<p>${pill(n.label,'good')}　${n.at}　${esc(n.ref)}</p><p class="note">${attachment(n.file)}　${attachment(n.letter)}</p>`:'<p class="muted">只登錄最終核定版，供下一次 EOT 使用。</p>'}</section>`}</aside>`
}

const field=(label,k,v='',type='text',extra='')=>`<label class="field">${esc(label)}<input type="${type}" name="${k}" value="${esc(v)}" ${extra}></label>`
const area=(label,k,v='')=>`<label class="field wide">${label}<textarea name="${k}">${esc(v)}</textarea></label>`
const select=(label,k,arr,n)=>`<label class="field">${label}<select name="${k}">${options(arr,n)}</select></label>`
const file=(label='附件',id='file')=>field(label,id,'','file')
const required='required', when=(label,v='',k='at')=>field(label,k,v,'date',required)
function modal(title,body,save,apply){
 dialog.innerHTML=`<form><div class="row"><h2 id="title">${esc(title)}</h2>${btn('close','✕','link push','aria-label="關閉"')}</div><div class="body">${body}</div><div class="row"><span class="error" role="alert"></span>${btn('close',save?'取消':'關閉','push')}${save?`<button class="main">${save}</button>`:''}</div></form>`
 const form=dialog.querySelector('form')
 form.onsubmit=async e=>{
  e.preventDefault()
  if(!save||!write||form.dataset.busy)return
  const submit=form.querySelector('button.main')
  form.dataset.busy='1'
  submit.disabled=true
  try{
   const d={}
   const files=[...form.querySelectorAll('input[type=file]')].map(input=>input.files[0]).filter(Boolean)
   if(files.reduce((sum,f)=>sum+f.size,0)>23*1024*1024)throw Error('單次新增附件合計不可超過 23 MB')
   for(const [k,v] of new FormData(form)){
    if(k!=='attachment')d[k]=typeof v==='string'?v.trim():await encodeFile(v)
   }
   const err=await apply(d)
   if(err)throw Error(err)
   if(!currentVersion())return
   dialog.close()
   render()
   A.notice('已儲存')
  }catch(error){form.querySelector('.error').textContent=error.message}
  finally{delete form.dataset.busy;submit.disabled=false}
 }
 form.addEventListener('invalid',e=>{const p=e.target.closest('[data-tab]');if(p)formTab(+p.dataset.tab)},true)
 if(!dialog.open)dialog.showModal()
 $('.body').scrollTop=0
}
function formTab(t){
 root.querySelectorAll('[data-tab]').forEach(x=>x.hidden=+x.dataset.tab!==t)
 root.querySelectorAll('[data-act^="formtab:"]').forEach((x,i)=>x.setAttribute('aria-pressed',String(i===t)))
}
const inputDate=(k,v,i,attr='')=>`<input type="date" name="${k+i}" aria-label="${ms[i]} ${k==='b'?'影響前':'完成日'}" value="${esc(v)}" ${attr}>`
const inputDays=(i,v,attr='')=>`<input type="number" step="1" min="0" max="365000" name="v${i}" aria-label="${ms[i]} 天數" value="${esc(v)}" ${attr}>`
function entry(b,v,individual=false){
 return `<div class="hint">${individual?'影響前日期已自動帶入。填寫影響後日期或影響天數':'填寫分析天數或分析後日期'}，兩欄會連動。空白代表尚未分析，請用 0 表示無影響。</div>`+
 tbl(['里程碑',individual?'影響前日期':'基準完成日',individual?'影響後日期':'分析後完成日',individual?'影響天數':'分析天數'],ms.map((m,i)=>tr([m,date(b[i]),inputDate('d',plus(b[i],v[i]),i),inputDays(i,v[i])])))
}
function wireDays(b){
 $('#modal form').addEventListener('input',e=>{
 const m=/^([dv])(\d+)$/.exec(e.target.name)
 if(!m)return
 const i=+m[2],f=e.currentTarget.elements,start=b[i],end=f['d'+i],n=f['v'+i]
 if(m[1]==='v')end.value=plus(start,n.value)
 else n.value=diff(start,end.value)??''
 })
}
const vals=d=>ms.map((_,i)=>num(d['v'+i]))
function letterFields(l=[],index=-1){
 return `<div class="grid letter" data-index="${index}"><div class="row wide"><b>公文資料</b>${btn('remove','移除','link push')}</div>${['日期','文號','主旨','發文單位','受文單位'].map((x,i)=>field(x,'mail'+i,l[i],i===0?'date':'text')).join('')}${file('公文附件','attachment')}<small>${attachment(l[5])}</small></div>`
}
function editEvent(create){
 const e=create?{vals:blank(),letters:[],originals:[],status:0}:ev[ei]
 const network=currentNetwork()
 const t=create?0:et+1
 modal(create?'新增事件':'編輯事件',
 field('事件名稱（必填）','name',e.name,'text','required autofocus placeholder="先輸入事件名稱，其他資料可稍後補充"')+
 tabs('formtab',eTabs,t)+`<section data-tab="0" class="grid">
 <div class="wide">${select('分析狀態','status',statuses,e.status)}</div>${field('影響起日','start',e.start,'date')}${field('影響迄日','end',e.end,'date')}${area('備註','note',e.note)}</section>
 <section data-tab="1">${area('事件背景、發生原因與處理經過','reason',e.reason)}</section>
 <section data-tab="2" class="stack"><div class="grid"><div><small>影響前日期來源</small><h3>${esc(network.basis)}</h3></div>${field('分析日期','at',e.at,'date')}</div>${area('時程分析說明','desc',e.desc)}${entry(network.base,e.vals,true)}</section>
 <section data-tab="3"><div class="row"><b>往來公文</b>${btn('addmail','＋ 新增公文','push')}</div><p class="note">原始公文 ${e.originals.length} 份，於事件明細查閱。可在此補登公文。</p><div id="letters" class="stack">${e.letters.map(letterFields).join('')}</div></section>`,
 '儲存事件',async d=>{
 if(!d.name){$('#modal [name=name]').focus();return '請輸入事件名稱'}
 if(diff(d.start,d.end)<0){formTab(0);return '影響迄日須在起日當天或之後'}
 const letters=[]
 for(const block of dialog.querySelectorAll('.letter')){
  const inputs=[...block.querySelectorAll('input')]
  const file=await encodeFile(inputs.pop().files[0])||e.letters[block.dataset.index]?.[5]||null
  const row=[...inputs.map(x=>x.value.trim()),file]
  if(row.some(Boolean))letters.push(row)
 }
 if(letters.some(l=>!l[2])){formTab(3);return '請填寫公文主旨'}
 const updated={name:d.name,status:+d.status,start:d.start,end:d.end,reason:d.reason,note:d.note,at:d.at,desc:d.desc,letters,vals:vals(d),updated:today}
 await commit('event',{...updated,id:e.id})
 if(create)et=0
 })
 formTab(t);wireDays(network.base)
 if(!create)dialog.querySelector('[name=name]').blur()
}
function editCase(create){
 const c=create?nextCase():curr()
 modal(create?'新增 EOT':'編輯案件',`<div class="grid">${field('案件名稱','name',c.title,'text',required)}${when('檢討截止日',c.cut,'cut')}${area('案件說明及待確認事項','note',c.note)}</div><div class="hint">分析基準　${esc(c.basis)}</div>`,'儲存案件',d=>{
 if(!d.name)return '請輸入案件名稱'
 return commit('case',d,create?null:c.id)
 })
}
function choose(c){
 modal('選擇納入事件',`<p class="hint">已勾選的事件保留原快照。剛加入的事件採用目前的里程碑影響。</p>`+tbl(['納入','事件名稱','分析狀態','已關聯案件'],ev.map((e,i)=>tr([`<input aria-label="${esc(e.name)}" type="checkbox" name="s${i}" ${c.items.some(s=>s.i===i)?'checked':''}>`,esc(e.name),status(e),cases.map((x,j)=>x.items.some(s=>s.i===i)?'EOT'+(j+1):'').filter(Boolean).join('、')||'—']))),'確認選擇',d=>{
 return commit('choose',{events:ev.filter((e,i)=>d['s'+i]).map(e=>e.id)})
 })
}
function compare(c,i){
 const s=c.items.find(x=>x.i===i),e=ev[i]
 modal('事件影響快照',`<h3>${esc(s.name)}</h3><p class="hint">EOT${offset()+ci+1} 於 ${s.at} 採用。更新此快照不會更動其他 EOT 或已送審的資料。</p>`+
 `<p class="note">採用時依據 ${esc(s.basis)}　／　目前依據 ${esc(currentNetwork().basis)}</p>`+
 tbl(['里程碑','採用時完成日','採用天數','目前完成日','目前天數'],ms.map((m,j)=>tr([m,date(plus(s.before[j],s.vals[j])),days(s.vals[j]),date(plus(currentNetwork().base[j],e.vals[j])),days(e.vals[j])],s.vals[j]!==e.vals[j]||s.before[j]!==currentNetwork().base[j]?'class="selected"':''))),
 write&&editable(c)&&changed(s)?'採用最新分析':'',()=>commit('refresh',{event:e.id}))
}
function review(a,c,i){
 const ver=latest(c)
 if(a==='analysis'){
 modal('編輯整體時程分析',`<div class="stack">${when('分析日期',c.at)}${area('分析說明','desc',c.desc)}${entry(c.base,c.vals)}</div>`,'儲存分析',d=>commit('analysis',{at:d.at,desc:d.desc,vals:vals(d)}))
 wireDays(c.base)
 }
 if(a==='send')modal('新增計畫書送審',`<div class="grid">${field('版次（自行輸入）','label','','text','required placeholder="例如 A版、Rev.03"')}${when('送審日期',today)}${field('送審文號','ref','','text',required)}${file('計畫書')}${area('備註','memo')}</div><p class="hint">本次將保存 ${c.items.length} 件事件的採用快照，以及 ${date(c.at)} 的整體分析成果。</p>`,'登錄送審',d=>{
 if(!d.label||!d.ref)return '請填寫版次與送審文號'
 if(c.history.some(v=>v.label===d.label))return '這個版次已經使用，請換一個版次'
 if((!c.manual&&!c.items.length)||!c.at||c.vals.every(v=>v==null))return '請先選擇事件並登錄整體分析'
 return commit('send',d)
 })
 if(a==='frozen'){
 const v=c.history[i]
 modal('送審內容 · '+v.label,`<b>${v.at}　${esc(v.ref)}　${attachment(v.file)}</b>${text(v.memo||'無送審備註')}<p class="hint">${esc(v.result||'送審中')}　${esc(v.reply)}　${esc(v.replyRef)}　${esc(v.opinion)}</p>`+head('納入事件快照')+
 tbl(['事件名稱','採用日期',...ms.map(m=>m.split('　')[0])],v.items.map(s=>tr([esc(s.name),s.at,...s.vals.map(days)])))+`<br>`+head('整體分析','',date(v.analysisDate))+text(v.desc)+impact(v.base,v.vals))
 }
 if(a==='reply')modal('登錄審查結果 · '+ver.label,`<div class="grid">${select('結果','result',['退回修正','已核定'],0)}${when('回覆日期',today,'reply')}${field('回覆文號','replyRef','','text',required)}${area('審查意見','opinion')}</div>`,'儲存結果',d=>{if(!d.replyRef)return '請填寫回覆文號';return commit('reply',{...d,result:['退回修正','已核定'][d.result]})})
 if(a==='approve'&&c.manual)return modal('核定並同步里程碑',`<div class="grid">${when('核定日期',ver.reply)}${field('核定文號','ref',ver.replyRef,'text',required)}${file('核定公文')}</div>`+
 tbl(['里程碑','核定前','新核定日'],ms.map((m,j)=>tr([esc(m),c.base[j],inputDate('d',c.base[j],j,required)]))),'確認同步',d=>{
  const dates=ms.map((_,j)=>d['d'+j])
  return commit('approve',{...d,dates,vals:dates.map((v,j)=>diff(c.base[j],v))})
 })
 if(a==='approve')modal('登錄展延核定結果',`<div class="grid">${when('核定日期',ver.reply)}${field('核定文號','ref',ver.replyRef,'text',required)}${file('核定公文')}</div><p class="hint">依核定公文逐項輸入。明確核定 0 天請填 0。</p>`+
 tbl(['里程碑','基準完成日','分析天數','核定天數'],ms.map((m,j)=>tr([m,c.base[j],days(c.vals[j]),inputDays(j,null,'required')]))),'儲存核定結果',d=>{if(!d.ref)return '請填寫核定文號';return commit('approve',{...d,vals:vals(d)})})
 if(a==='net')modal('登錄修正網圖核定版',`<div class="grid">${field('核定版次','label','','text',required)}${when('核定日期',today)}${field('核定文號','ref','','text',required)}${file('修正網圖')}${file('核定公文','letter')}</div><p class="hint">請核對修正網圖的里程碑日期，儲存後供下一次 EOT 使用。</p>`+
 tbl(['里程碑','核定天數','修正網圖完成日'],ms.map((m,j)=>tr([m,days(c.approval.vals[j]),inputDate('d',plus(c.base[j],c.approval.vals[j]),j,required)]))),'儲存核定版',d=>{if(!d.ref||!d.label)return '請填寫文號及版次';return commit('net',{...d,dates:ms.map((_,j)=>d['d'+j])})})
}
root.addEventListener('click',e=>{
 const el=e.target.closest('[data-act]'),row=e.target.closest('[data-pick]')
 if(!el&&!row)return
 const [a,x]=(el?.dataset.act||'pick:'+row.dataset.pick).split(':'),i=Number(x),c=curr()
 switch(a){
 case 'figure':return showFigure(el.dataset.owner,i,el)
 case 'source':return sourceDetails(ev[ei])
 case 'records':return records(c)
 case 'close':dialog.close();return
 case 'clear':filter=query='';break
 case 'pick':case 'mail':ei=i;et=a==='pick'?0:2;paint();if(innerWidth<900)$('#detail').scrollIntoView();return
 case 'et':et=i;paint();return
 case 'goto':ci=i;view=1;render();return jumpToEvents()
 case 'jump':return jumpToEvents()
 case 'new':case 'edit':return editEvent(a==='new')
 case 'opening':return modal('歷史核定累計',field('截至 EOT 版次','revision','','number',required)+field('累計天數','days','','number',required)+field('原合約完工日','original','','date')+field('核定竣工日','approved',base[data.workspace.milestones.findIndex(m=>m.id===data.workspace.final)],'date',required),'確認登錄',d=>commit('opening',{...d,revision:+d.revision,days:+d.days}))
 case 'newcase':case 'editcase':return editCase(a==='newcase')
 case 'formtab':return formTab(i)
 case 'addmail':$('#letters').insertAdjacentHTML('afterbegin',letterFields());$('#letters input').focus();return
 case 'remove':el.closest('.letter').remove();return
 case 'letter':return modal('往來公文',tbl(['欄位','內容'],ev[ei].allLetters[i].map((s,j)=>tr([['日期','文號','主旨','發文單位','受文單位','附件','說明','發文日','發文字號','收文日','收文字號'][j],j===5?attachment(s)||'—':esc(s||'—')]))))
 case 'choose':return choose(c)
 case 'compare':return compare(c,i)
 default:return review(a,c,i)
 }
 render()
})
render()

}
})();
