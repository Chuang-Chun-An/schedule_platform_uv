"use strict";
window.SchedulePathPanel=(app,ui)=>{
 const {$,esc,fmt,num,openDrawer,drawerTop}=app;
 function pathSummary(n){
  const el=$('#path-summary');
  if(!el||!n)return;
  const a=n.endpoint,display=a.display||{},v=display.schedule_variance_days;
  const isStart=display.comparison_endpoint==='start'||(!a.finish&&!!a.start);
  const actual=isStart?a.actual_start:a.actual_finish;
  const date=display.current_date||actual||(isStart?a.start:a.finish);
  const metric=(k,value,cls='')=>`<div class="path-metric"><span>${k}</span><b class="${cls}">${value}</b></div>`;
  el.innerHTML=metric((actual?'實際':'預測')+(isStart?'開始':'完成'),date?fmt(date):'未提供')+
   metric('較基準',v==null?'不可比較':v<0?'落後 '+num(-v)+' 天':v>0?'提前 '+num(v)+' 天':'準時',v<0?'late':'')+
   metric('要徑作業',num(n.main.size)+' 筆')+
   `<div class="path-actions"><button class="btn" data-action="trace">逐層追溯</button>
   <button class="text-btn" data-action="path-info">${n.damaged?'試算依據 · 關係可能不完整':'試算依據'}</button></div>`;
 }
 function pathInfo(){
  const n=ui.network;if(!n)return;
  const count=(n.parents.get(n.endpoint)||[]).filter(e=>e.gap===0).length;
  openDrawer(drawerTop('要徑')+`<h2 id="drawer-title">日期接續試算</h2>
   <h3>${esc(n.endpoint.id)}　${esc(n.endpoint.name)}</h3>
   <p>要徑共 ${num(n.main.size)} 筆，含終點，依篩選前的完整時程計算。終點有 ${count} 條直接接續關係。</p>
   ${n.damaged?'<p class="reading-note">本版有關係文字截斷或作業無法對應，可能無法列出完整要徑。</p>':''}
   <p>從終點依 FS、SS、FF、SF 往前逐層比對。按日曆天扣除關係延遲，保留間隔為零的所有分支。一般作業完成後隔日開工可接續，完成里程碑可在同日交付。</p>
   <p>遇到缺日期、負間隔或非整日延遲，該關係不列入接續。未套用 P6 工作日曆和時刻。</p>
   <h3>停止追溯的作業（${n.stops.length}）</h3>
   ${n.stops.map(a=>`<p><button class="text-btn" data-action="trace" data-id="${esc(a.id)}">${esc(a.id)}</button>　${esc(a.name)}</p>`).join('')}`);
 }
 const gapLabel=v=>v==null?'待確認':v<0?'重疊 '+(-v)+' 天':v===0?'接續':'間隔 '+v+' 天';
 function trace(id){
  const n=ui.network;if(!n)return;
  const row=id?[...n.members].find(a=>a.id===id):n.endpoint;
  if(!row)return;
  const entries=n.parents.get(row)||[];
  const date=x=>x?x.side+' '+x.date:'日期未提供';
  const link=(a,action='trace')=>`<button class="text-btn" data-action="${action}" data-id="${esc(a.id)}">${esc(a.id)}</button>`;
  const back=n.via.get(row);
  const direct=entries.filter(e=>e.gap===0),other=entries.filter(e=>e.gap!==0);
  const links=rows=>rows.map(e=>`<article class="${e.gap===0?'joined':''}"><div>${link(e.before)}<b>${gapLabel(e.gap)}</b></div>
    <p>${esc(e.before.name)}</p><small>${e.type}　延遲 ${e.lag} 天<br>前置${date(e.from)}　／　本項${date(e.to)}</small></article>`).join('');
  openDrawer(drawerTop('要徑試算')+`<h2 id="drawer-title">逐層追溯　${link(n.endpoint)}</h2>
   <p>${esc(row.id)}　${esc(row.name)}</p>
   ${back?`<p>往終點一層　${link(back.after)}　${back.type}　${gapLabel(back.gap)}</p>`:''}
   <p>直接前置 ${entries.length} 條，日期接續 ${direct.length} 條。點前置作業繼續往上查。</p>
   <div class="trace-links">${links(direct)}${other.length?`<details class="trace-more"><summary>其他直接前置（${other.length}）</summary>${links(other)}</details>`:!direct.length?'本版找不到更早的前置關係。':''}</div>`);
 }

 return {pathSummary,pathInfo,trace};
};
