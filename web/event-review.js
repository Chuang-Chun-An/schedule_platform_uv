"use strict";
// The document projection never mutates the saved case or its submission snapshots.
window.EventReview=(()=>{
const A=window.ScheduleApp,{state,esc}=A, $=id=>document.getElementById(id)
const icons={plan:'M3 4h18M3 9h7v2H3zM9 14h9v2H9zM15 19h6v2h-6z',file:'M5 3h10l4 4v14H5z M14 3v5h5M9 12h6M9 16h4',grid:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',chart:'M3 20h18 M5 16v-4 M12 16V5 M19 16V9',calendar:'M3 5h18v16H3z M7 3v4 M17 3v4 M3 10h18',arrow:'M5 12h14 M13 6l6 6-6 6',back:'M19 12H5 M11 6l-6 6 6 6',info:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0 M12 11v6 M12 7v.1',close:'M5 5l14 14 M19 5L5 19',alert:'M12 3L1.5 21h21z M12 9v5 M12 17v.1',right:'M9 6l6 6-6 6',down:'M6 9l6 6 6-6'}
const icon=k=>`<svg aria-hidden="true" viewBox="0 0 24 24" class="icon"><path d="${icons[k]}"/></svg>`
let model,focusEvent='',eventIndex=0,activeId=''
const p=()=>model
const shortDate=x=>x?.slice(2)||'—'
const pinList=()=>new Set(p().snapshot.focus||[])
const star=id=>A.focusButton(p().snapshot,id)
const amt=n=>n==null?'待確認':n+' 天'
const duration=e=>e.start_date&&e.end_date?(Date.parse(e.end_date)-Date.parse(e.start_date))/86400000+1:null
const related=e=>e.activity_ids.map(id=>p().activities.find(a=>a.id===id)).filter(Boolean)
const linkedFocus=e=>related(e).some(a=>[...pinList()].some(w=>a.wbs===w||a.wbs?.startsWith(w+'.')))

const milestones=e=>p().rows.map(m=>({...m,...e.book.impacts[m.id]}))
const eventRule=e=>state?.context?.projects?.find(p=>p.id===state.project)?.presentation?.events?.[e.id]||{}
const cumulative=e=>eventRule(e).cumulative
const labelDays=e=>cumulative(e)?'章節累計':'表列影響'

function batches(data,events){
 const ids=new Set(events.map(e=>e.id))
 const saved=data.submissions.map(s=>({
  events:s.event_snapshots.map(e=>e.id),label:s.business_version,date:s.submitted_date,
  status:s.history.at(-1)?.status||'提送中',created:s.created_at,id:s.id
 }))
 const entries=data.register||[]
 const period=entries.filter(r=>r.kind==='submit').map(r=>{
  const accepted=Object.keys(r.claims).filter(m=>entries.some(a=>a.kind==='approve'&&a.plan===r.label&&a.milestone===m))
  const status=accepted.length===Object.keys(r.claims).length?'已核定':accepted.length?'部分核定':'提送中'
  return {...r,status}
 })
 return [...saved,...period].filter(x=>x.events.some(id=>ids.has(id)))
   .sort((a,b)=>b.date.localeCompare(a.date))
}
function planStage(b,context=p()){
 if(!b)return '尚未送審'
 const stage=({'提送中':'送審中','審查中':'送審中','已核定':'核定'})[b.status]||b.status
 return context.round+stage
}
function stage(e,context=p()){
 const records=context.register||[]
 const cut=records.filter(r=>r.kind==='cut'&&r.event===e.id).at(-1)
 if(e.workflow==='註銷'||cut?.action==='放棄')return '註銷'
 const plan=context.batches.find(s=>s.events.includes(e.id))
 if(plan&&plan.status!=='撤回')return planStage(plan,context)
 if(e.workflow==='已核定'&&e.approval)return '事件核定'
 if(['粗估','網圖已計算'].includes(e.workflow))return e.workflow
 if(e.workflow==='撤回')return '撤回'
 return e.evaluations?.some(x=>x.days!=null)||records.some(r=>r.kind==='analysis'&&r.events.includes(e.id))||
   Object.keys(e.book?.impacts||{}).length?'網圖已計算':'粗估'
}
function stageLabel(e){
 const s=stage(e)
 const cls=s==='粗估'?'rough':s==='網圖已計算'?'network':['註銷','撤回'].includes(s)?'removed':s.endsWith('核定')?'accepted':'sent'
 return `<span class="stage ${cls}">${esc(s)}</span>`
}
function roundName(record){
 const round=record.title.match(/第[一二三四五六七八九十0-9]+次/)?.[0]
 return round?round+'展延':'展延'
}
function eventStatus(data,event){
 const current=data.workspace?.events.find(item=>item.id===event.id)
 if(current)return current.withdrawn?'註銷':['尚未分析','初步評估','網圖已計算'][current.status]
 const record=data.cases.find(c=>c.id===event.case_id)
 if(!record)return '尚未分析'
 const context={round:roundName(record),register:data.register,batches:batches(data,[event])}
 return stage({...event,book:data.evidence?.[event.id]},context)
}
function mount(data,record,events,button){
 const snapshot=data.snapshot
 const rows=snapshot.milestones.map(m=>({...m,name:m.label,activity:snapshot.activities.find(a=>a.id===m.id)}))
 const plans=batches(data,events)
 model={snapshot,activities:snapshot.activities,rows,doc:record.document,cut:record.cutoff_date||'未設定',register:data.register,
  batches:plans,round:roundName(record),button,events:events.map(e=>{
   const source=data.evidence?.[e.id]
   const book={...source,section:source?.section||e.title,
     why:e.reason?[e.reason]:source?.why||[e.excerpt||'尚未填寫案由'],
     analysis:e.schedule_analysis?[e.schedule_analysis]:source?.analysis||['尚未填寫時程分析'],
     letters:[...(source?.letters||[]),...(e.letters||[])],impacts:source?.impacts||{}}
   return {...e,book}
  })}
 eventIndex=Math.max(0,events.findIndex(e=>e.id===activeId));focusEvent=''
 const top=plans[0],states=[...new Set(model.events.map(e=>stage(e)))]
 const host=$('eventReview')
 host.innerHTML=`<section class="panel dossier">
 <div class="statusLead"><small>計畫書送審</small><strong>${esc(planStage(top))}</strong></div>
 <div class="statusCopy"><strong>${top?esc(top.label)+'　'+esc(top.date)+'　'+esc(top.status):'事件先行列管'}</strong>
 <small>${top?'本版納入 '+events.filter(e=>top.events.includes(e.id)).length+' 件，依送審副本對照。':'尚無送審紀錄。網圖狀態依已登錄評估或原計畫書影響表判讀。'}</small></div>
 <div class="flowActions">${button('new-event','新增事件')}${button('submission','新增送審版')}<button id="showHistory" class="control">計畫書與送審紀錄</button></div></section>
 <section class="panel eventBook"><div class="head"><h2>展延事件 <small id="eventCount"></small></h2>
 <div class="line wrap"><select id="eventFilter" aria-label="篩選展延事件"><option value="all">全部事件</option>
 ${states.map(s=>`<option value="${esc(s)}">${esc(s)}（${model.events.filter(e=>stage(e)===s).length}）</option>`).join('')}
 <option value="review">主張待確認</option><option value="linked">有關聯作業</option><option value="pins">關聯專案重點</option></select>
 <input type="search" placeholder="搜尋事件、作業或里程碑" aria-label="搜尋事件、類別、作業或里程碑" id="findEvent"></div></div>
 <div id="eventList"></div>
 <div class="caption between wrap"><span>事件期間含起訖日，不可直接加總為展延天數。</span><span>檢討截止　${esc(model.cut)}</span></div></section>
 <div id="eventInfo" aria-live="polite"></div>`

 host.oninput=e=>{if(e.target.id==='findEvent'){focusEvent=e.target.value;paintEvents()}}
 host.onchange=e=>{if(e.target.id==='eventFilter')paintEvents()}
 host.onclick=click
 paintEvents()
}
function periodAxis(){
 const dated=p().events.filter(e=>duration(e)!=null)
 if(!dated.length)return {labels:'',bar:()=>''}
 const start=Math.min(...dated.map(e=>Date.parse(e.start_date)))
 const end=Math.max(...dated.map(e=>Date.parse(e.end_date)+86400000))
 const pos=n=>(n-start)*100/(end-start)
 const labels=[0,1,2].map(i=>`<small>${new Date(start+(end-start-86400000)*i/2).toISOString().slice(2,10)}</small>`).join('')
 return {labels,bar:e=>`<i style="left:${pos(Date.parse(e.start_date))}%;width:${duration(e)*8640000000/(end-start)}%"></i>`}
}
function eventLine(e,i,axis){
 const active=i===eventIndex,n=duration(e)
 const dates=n==null?'日期待確認':shortDate(e.start_date)+' – '+shortDate(e.end_date)
 const affected=milestones(e).filter(m=>m.days>0).length
 return `<div class="eventLine" data-active="${active}">
 <button class="eventItem" data-event="${i}" aria-pressed="${active}"><span class="eventNum">${String(i+1).padStart(2,'0')}</span>
 <span><strong>${esc(e.title)}</strong><small>${esc(e.category)}${linkedFocus(e)?'　★ 專案重點':''}　·　${cumulative(e)?'含交維累計':e.claimed_days==null?'主張待確認':affected?affected+' 項延期':Object.keys(e.book.impacts).length?'未影響里程碑':'待評估'}</small></span></button>
 <button class="spanRow" data-event="${i}" aria-pressed="${active}" aria-label="查看${esc(e.title)}期間與說明"><span>${dates}</span><span class="barTrack">${n==null?'':axis.bar(e)}</span><b>${n==null?'—':amt(n)}</b></button>
 <button class="eventValues" data-event="${i}" aria-label="查看${esc(e.title)}事件狀態及公文">${stageLabel(e)}<span data-show-mail title="查看往來公文">${e.book.letters.length} 份</span>${icon('right')}</button>
 </div>`
}
function eventLinks(e){
 return e.activity_ids.map(id=>{
  const a=related(e).find(a=>a.id===id)
  if(!a)return `<p>${esc(id)}　當期無對應作業</p>`
  return `<div class="eventTask line wrap"><button class="link" data-task="${esc(id)}">${esc(id)}</button>
  ${a.wbs?`<span class="line">${star(a.wbs)}WBS ${esc(a.wbs)}</span>`:''}
  <button class="link" data-find-task="${esc(id)}">到 A5 查看 ${icon('right')}</button></div>`
 }).join('')
}

function article(e){
 return `<h3>案由</h3>${e.book.why.map(t=>`<p>${esc(t)}</p>`).join('')}<h3>時程分析</h3>${e.book.analysis.map(t=>`<p>${esc(t)}</p>`).join('')}`
}
function correspondence(e){
 const hint=eventRule(e).hint
 const body=e.book.letters.map(([sd,sn,rd,rn,sub,note],i)=>{
  const mode=sd?'發文':rd?'收文':'待確認'
  return `<tr><td>${i+1}</td><td>${mode}<br>${esc(sd||rd||'—')}</td><td>${esc(sn||rn||'待確認')}</td><td><button class="mailText" data-letter="${i}">${esc(sub||'查看公文')}</button></td></tr>`
 }).join('')
 if(!body)return '<p>尚無往來公文，可在「編輯」中新增。</p>'
 return `${hint?`<p class="alertMail">${esc(hint)}</p>`:''}<table class="letters"><thead><tr><th>序</th><th>收發日期</th><th>文號</th><th>主旨（點選看說明）</th></tr></thead><tbody>${body}</tbody></table>`
}
function detailBody(e,tab){
 if(tab==='mail')return correspondence(e)
 const analysis=tab==='analysis'
 return `<h3>${analysis?'時程分析':'案由'}</h3>${(analysis?e.book.analysis:e.book.why).map(t=>`<p>${esc(t)}</p>`).join('')}`
}
function showDetailTab(tab){
 const e=p().events[eventIndex]
 document.querySelectorAll('[data-content]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.content===tab)))
 $('detailBody').innerHTML=detailBody(e,tab);$('detailBody').scrollTop=0
}
function impactTable(e){
 return `<div class="impactWrap"><table class="impact"><thead><tr><th>里程碑</th><th>影響前</th><th>影響後</th><th>${labelDays(e)}</th><th>P6 評估</th></tr></thead>
 <tbody>${milestones(e).map(m=>{
 const date=t=>t?t.split('/').map(part=>part.slice(-2).padStart(2,'0')).join('-'):'—'
 const flagged=eventRule(e).flag===m.id
 return `<tr class="${m.days===0?'unchanged':''}"><td><button class="link" data-impact="${esc(m.id)}"><b>${esc(m.id)}</b> ${esc(m.name)}</button></td><td>${date(m.before)}</td><td>${date(m.after)}</td><td class="${flagged?'warn':''}">${flagged?'※ ':''}${m.days==null?'未列':amt(m.days)}</td><td>${A.amount(e.evaluations?.find(r=>r.tag===m.tag)?.days)}</td></tr>`
 }).join('')}</tbody></table></div>`
}
function eventDetails(e,i){
 const n=duration(e),sum=milestones(e).filter(m=>m.days>0).length
 const tab=$('eventInfo').querySelector('[data-content][aria-pressed=true]')?.dataset.content||'text'
 return `<section class="panel eventDetail">
 <div class="head"><h2>事件明細 <small>${String(i+1).padStart(2,'0')}</small></h2>${p().button('edit-event','編輯',e.id)}${p().button('evaluate','評估與狀態',e.id)}<button class="link" data-evidence="${i}">查看原文 ${icon('right')}</button></div>
 <h3>${esc(e.title)}</h3>
 <div class="issueTop line wrap">${stageLabel(e)}<small>${n==null?'事件日期待確認':e.start_date+' 至 '+e.end_date+'　·　'+amt(n)}${e.resumed_at?'　·　'+e.resumed_at+' 復工':''}</small></div>
 <div class="detailTabs"><button data-content="text" aria-pressed="${tab==='text'}">案由</button><button data-content="analysis" aria-pressed="${tab==='analysis'}">時程分析</button><button data-content="mail" aria-pressed="${tab==='mail'}">往來公文 <b>${e.book.letters.length}</b></button></div>
 <div id="detailBody">${detailBody(e,tab)}</div>
 ${e.activity_ids.length?`<div class="taskLinks">${eventLinks(e)}</div>`:''}
 </section>
 <section class="panel eventResult"><div class="head"><h2>${cumulative(e)?'章節累計影響':'本事件影響'} <small>全 ${p().rows.length} 項</small></h2><small>${sum} 項延期　·　${Object.keys(e.book.impacts).length?'計畫書表列':'未有表列資料'}</small></div>
 <p class="resultNote ${e.claimed_days==null?'needsReview':''}">${esc(eventRule(e).note||e.notes||'文件未列的影響天數保留空白。')}</p>
 ${impactTable(e)}
 <small>日期與天數依原表列示。點選里程碑可對照當期時程及核定紀錄。</small>
 </section>`
}
function paintEvents(){
 const q=focusEvent.trim().toLowerCase(),filter=$('eventFilter').value
 const list=p().events.map((e,i)=>({e,i})).filter(({e})=>{
  if(filter==='review'&&e.claimed_days!=null||filter==='linked'&&!related(e).length||filter==='pins'&&!linkedFocus(e))return false
  if(!['all','review','linked','pins'].includes(filter)&&filter!==stage(e))return false
  return [e.title,e.category,e.id,...e.activity_ids,...Object.keys(e.book.impacts),...e.book.letters.flatMap(r=>[r[1],r[3]]),...related(e).map(a=>a.wbs)].join(' ').toLowerCase().includes(q)
 })
 $('eventCount').textContent=list.length+' / '+p().events.length+' 件'
 if(!list.length){
  $('eventList').innerHTML=`<div class="empty">${filter==='pins'?'沒有符合的專案重點。僅比對原文列出的作業所屬 WBS。':'查無符合條件的展延事件。'}　<button class="link" id="clearEvents">清除篩選</button></div>`
  $('eventInfo').innerHTML=''
  return
 }
 if(!list.some(r=>r.i===eventIndex))eventIndex=list[0].i
 activeId=p().events[eventIndex].id
 const axis=periodAxis()
 $('eventList').innerHTML=`<div class="eventHead"><span>事件名稱／類別</span><div><span>影響起訖</span><span class="between">${axis.labels}</span><span>期間</span></div><div><span>事件狀態</span><span>往來公文</span></div></div>${list.map(({e,i})=>eventLine(e,i,axis)).join('')}`
 $('eventInfo').innerHTML=eventDetails(p().events[eventIndex],eventIndex)
}

function drawer(title,body){A.openDrawer(A.drawerTop(title)+`<div class="review-ui"><h2 id="drawer-title">${title}</h2>${body}</div>`)}
async function click(event){
 const el=event.target.closest('button')
 if(!el||el.dataset.action)return
 const d=el.dataset,e=p().events[eventIndex]
 if(el.id==='showHistory'){
  const panel=document.querySelector('.submission-history')
  panel.open=true;panel.scrollIntoView({block:'start'});return
 }
 if(el.id==='clearEvents'){focusEvent=$('findEvent').value='';$('eventFilter').value='all';return paintEvents()}
 if(d.event!=null){
  eventIndex=Number(d.event);paintEvents()
  if(event.target.closest('[data-show-mail]'))showDetailTab('mail')
  if(innerWidth<960)$('eventInfo').scrollIntoView({block:'start'})
  return
 }
 if(d.content)return showDetailTab(d.content)
 if(d.focus){
  if(await A.markFocus(p().snapshot,el)&&el.isConnected)paintEvents()
  return
 }
 if(d.findTask||d.task){
  state.taskIntent=d.findTask||d.task
  return A.navigate('project',p().snapshot.id,String(p().snapshot.version))
 }
 if(d.letter!=null){
  const row=e.book.letters[+d.letter]
  return drawer('往來公文',`<h3>${esc(e.title)}</h3>${['發文日期','發文文號','收文日期','收文文號','主旨','說明'].map((name,i)=>`<h3>${name}</h3><p>${esc(row[i]||'—')}</p>`).join('')}<small>${+d.letter<(state.extensions.evidence?.[e.id]?.letters.length||0)?esc(p().doc)+'　'+esc(e.book.section):'事件補充登錄'}</small>`)
 }
 if(d.impact){
  const m=milestones(e).find(x=>x.id===d.impact)
  const dates=m.activity?.display||{}, evaluation=e.evaluations?.find(x=>x.tag===m.tag)
  const approval=e.approval
  const byPlan=p().batches.find(s=>s.events.includes(e.id))
  const accepted=(p().register||[]).filter(r=>r.kind==='approve'&&r.plan===byPlan?.label&&r.milestone===m.id).at(-1)
  drawer('關聯里程碑時程',`<h3>${esc(m.id)}　${esc(m.name)}</h3>
   <p>獨立基準　${A.fmt(dates.reference_date)}<br>當期預測／實際　${A.fmt(dates.current_date)}<br>原始偏差　${A.delta(dates.schedule_variance_days)}</p>
   <h3>${esc(e.title)}</h3><p>${labelDays(e)}　${m.days==null?'未列':amt(m.days)}<br>平台 P6 評估　${A.amount(evaluation?.days)}　${esc(evaluation?.source_ref)}<br>事件核定　${A.amount(approval?.days)}　${esc(approval?.source_ref)}<br>送審版逐項核定　${A.amount(accepted?.days)}　${esc(accepted?.source)}</p>
   <p>${esc(eventRule(e).note||e.notes)}</p>`)
 }
 if(d.evidence!=null){
  const original=state.extensions.evidence?.[e.id]
  drawer('事件文件依據',`<h3>${esc(e.title)}</h3><p>${esc(e.source_ref||p().doc)}</p><p>${esc(e.excerpt)}</p>
    ${article(original?{book:original}:e)}<h3>文件說明</h3><p>${esc(e.notes)}</p><small>最後更新　${A.timestamp(e.updated_at)}</small>`)
 }
}
return {mount,eventStatus}
})()
