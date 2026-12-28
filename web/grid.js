"use strict";
window.P6Grid=(()=>{
 const A=window.ScheduleApp,R=window.ScheduleReading,{state:s,$,$$,esc}=A;
 const cols=['status','baseline_start','baseline_finish','start','finish','schedule_variance_days','total_float'];
 const labels=['狀態','基準開始','基準完成','開始','完成','超前/落後(天)','浮時'];
 const hidden=new Set(),weights=cols.map(()=>1);
 let selected,manual=null,key='',links=false;
 const fields=()=>cols.filter(k=>!hidden.has(k));
 function range(base,d,f,view){
  const next=JSON.stringify([d.groups,f,s.zoom,base.start,base.end,base.mode]);
  if(key!==next){manual=null;key=next;}
  if(view){
   manual=view.manual;links=!!view.links;
   hidden.clear();cols.forEach((k,i)=>{
    if(!view.fields.includes(k))hidden.add(k);
    weights[i]=Number.isFinite(view.weights[i])?view.weights[i]:1;
   });
  }
  return manual||base;
 }
 function draw(){
  const v=$('.reading-gantt'),top=v?.scrollTop;
  window.ScheduleView.renderChart();
  if(top&&$('.reading-gantt'))$('.reading-gantt').scrollTop=top;
 }
 function focus(start,span){
  const date=n=>R.iso(Math.round(n)*R.DAY);
  manual={start:date(start),end:date(start+Math.max(2,span)-1),mode:'manual'};
  draw();
 }
 function drag(e,move,end){
  if(e.button!==0)return;
  e.preventDefault();e.stopPropagation();
  let frame=0;
  const tick=m=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>move(m.clientX-e.clientX));};
  const done=m=>{cancelAnimationFrame(frame);move(m.clientX-e.clientX);window.removeEventListener('pointermove',tick);end?.();};
  window.addEventListener('pointermove',tick);window.addEventListener('pointerup',done,{once:true});
 }
 function relationships(sheet,entries){
  const root=sheet.getBoundingClientRect(),paths=[];
  for(const [id,{row,a}] of entries){
   for(const token of String(a.predecessors||'').split(',')){
    const match=token.trim().match(/^([^:]+):\s*([FS])([FS])(?:\s+[+-]?\d+(?:\.\d+)?)?$/);
    if(!match)continue;
    const pred=entries.get(a.ref.project_id+'|'+match[1].trim());
    const from=pred?.row.querySelector('.reading-bar.current'),to=row.querySelector('.reading-bar.current');
    if(!from||!to||from.querySelector('i')||to.querySelector('i'))continue;
    const edge=(bar,type)=>{const r=bar.getBoundingClientRect();return [(type==='S'?r.left:r.right)-root.left,r.top-root.top+r.height/2];};
    const [x,y]=edge(from,match[2]),[u,v]=edge(to,match[3]);
    paths.push('<path d="M'+x+' '+y+' H'+(x+6)+' V'+v+' H'+u+'"/>');
   }
  }
  sheet.insertAdjacentHTML('beforeend','<svg class="p6-lines" width="'+root.width+'" height="'+root.height+'" fill="none" stroke="#455769">'+paths.join('')+'</svg>');
  $('#line-count').textContent=paths.length+' 條同頁可核對關係';
 }
 function bind(axis,px){
  const sheet=$('.reading-sheet');if(!sheet)return;
  const viewport=sheet.parentElement,header=sheet.querySelector('.g-head .time');
  const head=sheet.querySelector('.value-head'),toolbar=$('#gantt .toolbar');
  const map=new Map(s.filtered.map(a=>[a.ref.project_id+'|'+a.id,a]));
  const entries=new Map();
  for(const row of $$('.g-row.activity',sheet)){
   const b=row.querySelector('.g-label'),id=b.dataset.project+'|'+b.dataset.id,a=map.get(id);
   if(!a)continue;
   entries.set(id,{a,row});
   if(a.critical===true||s.filters.milestone&&a.milestone_tags?.includes(s.filters.milestone))row.classList.add('on-path');
   if(a.status==='Completed')row.classList.add('finished');
   row.classList.toggle('selected-row',id===selected);
   row.onpointerdown=()=>{selected=id;sheet.querySelector('.selected-row')?.classList.remove('selected-row');row.classList.add('selected-row');};
  }
  toolbar.insertAdjacentHTML('beforeend', '<div class="p6-tools"><button class="btn small" id="locate">定位至工項</button><button class="btn small" id="restore-axis">重設顯示</button><details><summary>欄位</summary><div>'+cols.map((k,i)=>'<label><input type="checkbox" data-col="'+k+'" '+(hidden.has(k)?'':'checked')+'>'+labels[i]+'</label>').join('')+'</div></details><label><input id="show-links" type="checkbox" '+(links?'checked':'')+'>關係線</label><small id="line-count"></small><b style="color:#187349">■ 未完成</b><b style="color:#886200">🟨 選定要徑</b><b style="color:#16599b">■ 實際</b> □ 基準</div>');
  $('#show-links').onchange=e=>{links=e.target.checked;draw();};
  $('#restore-axis').onclick=()=>{manual=null;draw();};
  $('#locate').onclick=()=>{
   const a=map.get(selected),r=a&&R.current(a);
   if(!r)return A.notice('請先點選有當期日期的工項列',true);
   const days=(R.time(r.end)-R.time(r.start))/R.DAY+1,pad=Math.max(4,Math.ceil(days*.2));
   focus(R.time(r.start)/R.DAY-pad,days+pad*2);
  };
  for(const c of $$('[data-col]',toolbar))c.onchange=()=>{c.checked?hidden.delete(c.dataset.col):hidden.add(c.dataset.col);if(!fields().length)hidden.delete(c.dataset.col);draw();};
  const sizing=()=>sheet.style.setProperty('--columns',cols.map((k,i)=>hidden.has(k)?'0px':weights[i]+'fr').join(' '));
  sizing();
  cols.forEach((k,i)=>{
   if(hidden.has(k))for(const cell of $$('.reading-values:not(.wbs-values)>span:nth-child('+(i+1)+')',sheet))cell.style.visibility='hidden';
   const cell=head.children[i],handle=document.createElement('i');handle.className='col-grip';cell.append(handle);
   handle.onpointerdown=e=>{const w=weights[i];drag(e,dx=>{weights[i]=Math.max(.4,Math.min(4,w+dx/50));sizing();},draw);};
  });
  const start=R.time(axis.start)/R.DAY;
  const available=()=>viewport.clientWidth-parseFloat(getComputedStyle(sheet).getPropertyValue('--split'));
  const origin=()=>viewport.getBoundingClientRect().left+viewport.clientWidth-available();
  header.title='左鍵左右拖曳縮放，以游標日期為中心。拖曳下方圖面平移。';
  header.onpointerdown=e=>{
   const x=e.clientX-origin(),width=available(),anchor=start+(x+viewport.scrollLeft)/px;
   drag(e,dx=>{const scale=Math.min(120,Math.max(.06,px*Math.exp(dx/160)));focus(anchor-x/scale,Math.round(width/scale));});
  };
  sheet.onpointerdown=e=>{
   if(!e.target.closest('.g-row .time'))return;
   const left=start+viewport.scrollLeft/px,span=Math.round(available()/px);
   drag(e,dx=>{if(Math.abs(dx)>2)focus(left-dx/px,span);});
  };
  if(links)relationships(sheet,entries);
 }
 const saveView=()=>({manual,links,fields:fields(),weights:[...weights]});
 return {range,bind,fields,saveView,reset:()=>manual=null};
})();
