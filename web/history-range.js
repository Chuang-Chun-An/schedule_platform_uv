"use strict";
// Chart months are calendar months. Keep complete histories for comparisons and provenance.
window.TrendRange=(()=>{
 const R=ScheduleRisk,{esc}=window.ScheduleApp;
 const valid=m=>/^\d{4}-(0[1-9]|1[0-2])$/.test(m);
 function offset(month,delta){
  const n=R.index(month)-1+delta;
  return Math.floor(n/12)+'-'+String(n%12+1).padStart(2,'0');
 }
 function validate(start,end,cutoff){
  if(!valid(start)||!valid(end))return '請選擇起月和迄月。';
  if(start>end)return '起月不能晚於迄月。';
  if(end>cutoff)return '迄月不能晚於查閱月 '+cutoff+'。';
  return '';
 }
 function period(cutoff,dates,choice){
  if(!valid(cutoff))return null;
  const earliest=dates.reduce((min,m)=>valid(m)&&m<min?m:min,cutoff);
  const kind=choice?.cutoff===cutoff?choice.kind:'recent';
  const start=kind==='custom'?choice.start:kind==='all'?earliest:offset(cutoff,-5);
  const end=kind==='custom'?choice.end:cutoff;
  const months=Array.from({length:R.index(end)-R.index(start)+1},(_,i)=>offset(start,i));
  const caption=kind==='recent'?'近 6 個月':kind==='all'?'全部期間':start===end?start:start.slice(2)+' ～ '+end.slice(2);
  return {cutoff,kind,earliest,start,end,months,caption};
 }
 const contains=(range,m)=>!range||m>=range.start&&m<=range.end;
 function slice(point,range){
  const trend=[];
  let prior;
  for(const h of point.trend||point.history||[]){
   if(contains(range,h.month))trend.push({...h,changed:!!(!h.pdf&&prior&&(prior.analysis!==h.analysis||!R.sameBaseline(prior,h)))});
   if(!h.pdf)prior=h;
  }
  return {...point,trend};
 }
 function button(range){
  return range?`<button type="button" class="trend-tool" data-trend-range aria-label="歷史趨勢區間" title="${range.start} ～ ${range.end}" aria-expanded="false">${range.caption} <span>▾</span></button>`:'';
 }
 function open(anchor,title,body,setup){
  const el=document.createElement('section');
  el.className='trend-pop';el.popover='auto';
  el.setAttribute('aria-label',title);el.setAttribute('role','dialog');
  el.innerHTML=`<header><strong>${title}</strong><button type="button" aria-label="關閉">×</button></header>`+body;
  anchor.closest('.trend-panel').append(el);
  const close=()=>{el.hidePopover();anchor.focus({preventScroll:true})};
  el.querySelector('header button').onclick=close;
  el.addEventListener('toggle',e=>{
   if(e.newState==='closed'){
    anchor.setAttribute('aria-expanded','false');
    el.remove();
   }
  });
  el.onkeydown=e=>{if(e.key==='Escape'){e.preventDefault();close()}};
  setup(el,close);
  el.showPopover();anchor.setAttribute('aria-expanded','true');
  const r=anchor.getBoundingClientRect(),h=el.offsetHeight,w=el.offsetWidth;
  const panel=anchor.closest('.trend-panel').getBoundingClientRect();
  const beside=anchor.hasAttribute('data-trend-projects')&&panel.left>=w+18;
  const x=beside?panel.left-w-10:r.right-w;
  const y=beside?panel.top:r.bottom+h+12<=innerHeight?r.bottom+5:r.top-h-5;
  el.style.left=Math.max(8,Math.min(innerWidth-w-8,x))+'px';
  el.style.top=Math.max(8,Math.min(innerHeight-h-8,y))+'px';
  (el.querySelector('input[type=search]')||el.querySelector('header button')).focus({preventScroll:true});
 }
 function bindRange(panel,range,apply){
  const anchor=panel?.querySelector?.('[data-trend-range]');
  if(!anchor||!range)return;
  anchor.textContent=range.caption+' ▾';
  anchor.title=range.start+' ～ '+range.end;
  anchor.onclick=()=>open(anchor,'歷史趨勢區間',`
   <div class="trend-presets"><button data-kind="recent">近 6 個月</button><button data-kind="all">全部期間</button></div>
   <form><div class="trend-months"><label>起月<input type="month" required max="${range.cutoff}" value="${range.start}"></label>
   <label>迄月<input type="month" required max="${range.cutoff}" value="${range.end}"></label></div>
   <small role="alert"></small><footer><button type="button">取消</button><button type="submit">套用</button></footer></form>`,(el,close)=>{
    const commit=choice=>{close();apply({cutoff:range.cutoff,...choice})};
    for(const b of el.querySelectorAll('[data-kind]'))b.onclick=()=>commit({kind:b.dataset.kind});
    el.querySelector('footer button').onclick=close;
    const form=el.querySelector('form');
    form.noValidate=true;
    form.onsubmit=e=>{
     e.preventDefault();
     const [start,end]=Array.from(form.querySelectorAll('input'),i=>i.value);
     const error=validate(start,end,range.cutoff);
     el.querySelector('small').textContent=error;
     if(!error)commit({kind:'custom',start,end});
    };
   });
 }
 function retained(ids,points){
  const keep=ids.filter(id=>points.some(p=>p.pid===id));
  return keep.length===points.length?[]:keep;
 }
 function picker(points,ids,visible=null){
  const label=visible?'矩陣 '+visible.size+' 標':!ids.length?'全部 '+points.length+' 標':ids.length===1?ids[0]:'已選 '+ids.length+' 標';
  return `<button type="button" data-trend-projects class="trend-tool" aria-label="標別與圖例" aria-expanded="false" title="標別與圖例">${esc(label)} ▾</button>`;
 }
 function bindPicker(panel,points,ids,apply,highlight){
  const linked=apply===null;
  const button=panel.querySelector('[data-trend-projects]');
  const clear=()=>highlight();
  panel.onpointerover=e=>{
   const hit=e.target.closest('[data-series]');
   if(hit)highlight(hit.dataset.series);
  };
  panel.onpointerout=e=>{if(e.target.closest('[data-series]'))clear()};
  button.onclick=()=>{
   const groups=new Map();
   for(const p of points.slice().sort((a,b)=>a.pid.localeCompare(b.pid,'zh-Hant'))){
    const dept=p.row.department||'其他';
    if(!groups.has(dept))groups.set(dept,[]);
    groups.get(dept).push(p.pid);
   }
   const list=[...groups].map(([dept,group])=>`<fieldset><legend>${esc(dept)}</legend>${group.map(id=>
    `<label data-pid="${esc(id)}" ${linked?'tabindex="0"':''}>${linked?'':`<input type="checkbox" value="${esc(id)}" ${!ids.length||ids.includes(id)?'checked':''}>`}
    <i style="border-color:${Board.color(id)};border-top-style:${Board.styleKey(id)==='┄'?'dashed':'solid'}"></i>${esc(id)}</label>`).join('')}</fieldset>`).join('');
   open(button,'標別與圖例',`
    <input type="search" aria-label="搜尋標別或工程處" placeholder="搜尋標別或工程處">
    ${linked?'<p>目前跟隨風險矩陣。將左圖還原至 100% 即可恢復原本選標。</p>':'<div class="trend-choose"><button>全部</button><button>清除</button><output></output></div>'}
    <div class="trend-list">${list}<p ${points.length?'hidden':''}>找不到符合的標別</p></div>
    ${linked?'':'<footer><button>取消</button><button>套用</button></footer>'}`,(el,close)=>{
     const labels=el.querySelectorAll('label[data-pid]');
     const search=el.querySelector('input[type=search]');
     search.oninput=()=>{
      const query=search.value.trim().toLowerCase();
      for(const label of labels){
       const name=label.closest('fieldset').querySelector('legend').textContent;
       label.hidden=!(name+' '+label.dataset.pid).toLowerCase().includes(query);
      }
      for(const field of el.querySelectorAll('fieldset'))field.hidden=!field.querySelector('label:not([hidden])');
      el.querySelector('.trend-list p').hidden=!!el.querySelector('fieldset:not([hidden])');
     };
     for(const label of labels){
      const id=label.dataset.pid;
      const preview=()=>{if(linked||!ids.length||ids.includes(id))highlight(id);else clear()};
      const focus=label.querySelector('input')||label;
      label.onpointerenter=focus.onfocus=preview;
      label.onpointerleave=focus.onblur=clear;
     }
     el.addEventListener('beforetoggle',e=>{if(e.newState==='closed')clear()});
     if(linked)return;
     const boxes=[...el.querySelectorAll('[type=checkbox]')];
     const selected=()=>boxes.filter(b=>b.checked).map(b=>b.value);
     const [cancel,done]=el.querySelectorAll('footer button');
     const update=()=>{
      const count=selected().length;
      done.disabled=!count;
      el.querySelector('output').textContent='已選 '+count+' / '+points.length;
     };
     el.onchange=update;
     const [all,none]=el.querySelectorAll('.trend-choose button');
     all.onclick=none.onclick=e=>{for(const box of boxes)box.checked=e.currentTarget===all;update()};
     cancel.onclick=close;
     done.onclick=()=>{const choice=selected();if(choice.length){close();apply(retained(choice,points))}};
     update();search.focus();
    });
  };
 }
 const infoButton='<button type="button" class="trend-info" aria-label="圖表說明" aria-expanded="false" title="圖表說明">i</button>';
 function sources(series,forecast=false){
  return series.flatMap(p=>(p.trend||[]).filter(h=>h.pdf&&(forecast?h.display?.current_date:h.value!=null))
   .map(h=>({key:p.pid+' '+h.month,label:h.pdf.label})));
 }
 function bindInfo(panel,series,{progress=false,forecast=false}={}){
  const anchor=panel?.querySelector('.trend-info');
  if(!anchor)return;
  anchor.onclick=()=>{
   const pdf=sources(series,forecast);
   const content=progress?
    '<p>累計以百分比顯示。施工與成本各自計算，以實際發布月份為準。</p><p>月增量是本月累計減去上月累計。增量差是本月增量減去上月增量，兩者的單位都是百分點。</p>':
    (forecast?'<p>實線為當期預測，虛線為基準日期。</p>':'<p><b>＊</b>　基準或整體分析有變更。可在資料依據查看來源。</p>')+
    '<p><b>○</b>　空心資料點代表里程碑表 PDF 補點，僅供趨勢參考，不計入正式月變。</p>'+
    (pdf.length?'<h4>區間內的 PDF 補點</h4>'+pdf.map(p=>'<p><b>'+esc(p.key)+'</b><br>'+esc(p.label)+'</p>').join(''):'');
   open(anchor,'圖表說明',content+'<p>缺月或缺值會中斷連線，不以零代替。</p>',()=>{});
  };
 }
 return {infoButton,sources,bindInfo,offset,period,validate,contains,slice,button,open,bindRange,picker,bindPicker,retained};
})();
