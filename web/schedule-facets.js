"use strict";
window.ScheduleFacets=(()=>{
 const store=new WeakMap();
 const key=(field,name)=>JSON.stringify([field,name]);
 const fieldOf=token=>JSON.parse(token)[0];
 const nameOf=token=>JSON.parse(token)[1];
 const blank=()=>({glow:[],pick:[],edit:'glow',links:false,isolate:false,query:''});
 const projectOf=(d,row)=>row.ref?.project_id||d.id;

 // Match the saved snapshot exactly. Missing templates must not prevent ordinary P6 queries.
 async function fetchChart(ref){
  const {api,params}=window.ScheduleApp;
  try{
   const chart=await api('/api/time-path?'+params(ref));
   if(chart.ref?.id!==ref.project_id||chart.ref.month!==ref.month||chart.ref.version!==ref.version)
    throw Error('時間路徑圖與作業版本不符');
   return chart;
  }catch(error){return {unavailable:error.message}}
 }
 function build(d,charts){
  const layout=window.TimePathView.pathLayout(),multi=d.groups.length>1;
  const fields=new Map(),finishGroups=new Map(),nodes=new Map(),sources=[],errors=[];
  const texts=new Map();
  let nodeField;
  for(const ref of d.groups){
   const pid=ref.project_id||d.id,chart=charts.get(pid);
   const rows=d.activities.filter(a=>projectOf(d,a)===pid);
   for(const a of rows){
    const wbs=multi&&a.wbs?.startsWith(pid+'.')?a.wbs.slice(pid.length+1):a.wbs;
    texts.set(a,[a.id,a.name,wbs].join('\n').toLowerCase());
   }
   const source={pid,rows};
   sources.push(source);
   if(!chart||chart.unavailable){
    errors.push(pid+' 缺少同版分類資料'+(chart?.unavailable?'（'+chart.unavailable+'）':''));
    continue;
   }
   const cat=layout.catalogue(chart.zones,chart.index,chart.template.interfaces);
   source.cat=cat;
   nodeField=cat.nodeField;
   const nodeName=id=>multi?pid+' / '+id:id;
   for(const [field,values] of cat.fields){
    if(!fields.has(field))fields.set(field,new Set());
    for(const value of values)fields.get(field).add(field===nodeField?nodeName(value):value);
   }
   for(const [title,values] of cat.finishGroups){
    if(!finishGroups.has(title))finishGroups.set(title,new Set());
    for(const value of values)finishGroups.get(title).add(value);
   }
   const byId=new Map(rows.map(a=>[a.id,a]));
   for(const [id,m] of cat.nodes){
    const row=byId.get(id),name=nodeName(id);
    nodes.set(name,{id,name:row?.name||m.name||id,row,pid});
   }
  }
  const options=[...fields].flatMap(([k,values])=>[...values].map(v=>key(k,v)));
  const nodeKeys=options.filter(t=>fieldOf(t)===nodeField);
  const matches=keys=>{
   if(!keys.length)return null;
   const set=new Set();
   for(const {pid,rows,cat} of sources){
    if(!cat)continue;
    const tokens=multi?keys.map(t=>{
     if(fieldOf(t)!==nodeField)return t;
     const name=nameOf(t),prefix=pid+' / ';
     return name.startsWith(prefix)?key(nodeField,name.slice(prefix.length)):t;
    }):keys;
    const ids=cat.matches(tokens);
    for(const row of rows)if(ids.has(row.id))set.add(row);
   }
   return set;
  };
  const search=value=>{
   const q=value.trim().toLowerCase();
   return q?new Set(d.activities.filter(a=>texts.get(a).includes(q))):null;
  };
  function relations(selected){
   const edges=[];
   let damaged=false;
   for(const src of sources){
    src.graph??=window.ScheduleReading.relations(src.rows);
    damaged||=src.graph.damaged.size>0;
    for(const [after,list] of src.graph.parents){
     if(!selected.has(after))continue;
     for(const edge of list)if(selected.has(edge.before))edges.push(edge);
    }
   }
   return {edges,damaged};
  }
  const cat={layout,fields,finishGroups:[...finishGroups].map(([title,names])=>[title,[...names]]),nodes,nodeField,nodeKeys,options,matches,search,relations,errors};
  return layout.conditionSource(cat,d.activities.map(a=>[a,a]),d.wbs_nodes);
 }
 function attach(d,charts){
  store.set(d,build(d,new Map(charts.map((chart,i)=>[d.groups[i].project_id,chart]))));
 }
 function catalog(d){
  if(!store.has(d))store.set(d,build(d,new Map()));
  return store.get(d);
 }
 function selection(cat,raw,strict=true){
  const v=raw||{},out=blank();
  for(const mode of ['glow','pick']){
   const list=Array.isArray(v[mode])?v[mode].filter(cat.layout.activeCondition):v[mode]??[];
   if(!Array.isArray(list)||strict&&list.some(t=>!cat.valid(t)))
    throw Error('本月缺少已存的篩選或高亮選項，請重新設定。');
   out[mode]=list.filter(cat.valid);
  }
  out.edit=v.edit==='pick'?'pick':'glow';
  out.query=typeof v.query==='string'?v.query:'';
  out.links=!!v.links;
  out.isolate=!!v.isolate&&out.glow.length>0;
  return out;
 }
 // Shared intent contains no viewport, table, template or activity objects.
 const extraKeys=['search','wbs','status','crew','risk'];
 function captureReading(project,filters,condition){
  const {range,start,end,target}=filters;
  const {pick,glow,query,edit,links,isolate}={...blank(),...condition};
  return {project,range,dates:range==='custom'?{start,end}:null,
   target:range==='critical'?target?.slice(project.length+1):'',
   selection:{pick:[...pick],glow:[...glow],query,edit,links,isolate},
   extra:Object.fromEntries(extraKeys.filter(k=>filters[k]).map(k=>[k,filters[k]]))};
 }
 function fromChart(project,s){
  const range=s.three?(s.dates?'custom':'three'):s.target?'critical':'all';
  return captureReading(project,{...s.extra,...s.dates,range,target:project+'/'+s.target},s)
 }
 function toQuery(shared,d){
  const {range,dates,target,extra}=shared;
  const filters=Object.fromEntries(extraKeys.map(k=>[k,extra[k]||'']));
  Object.assign(filters,{range,...(dates||d.window)});
  if(range==='critical')filters.target=target?d.id+'/'+target:'';
  return filters;
 }
 function toChart(shared,local,month){
  const {range,dates,target,selection,extra}=shared;
  const three=range==='three'||range==='custom';
  const same=three===!!local.three&&(target||'')===(local.target||'')&&
   (!three||JSON.stringify(dates)===JSON.stringify(local.dates||null)&&(dates||local.month===month));
  const view={...local,...selection,extra:{...extra},month,dates,three,target:target||'',
   only:!!target&&(same?local.only:true),lastTarget:target||local.lastTarget};
  if(!same)Object.assign(view,{span:0,left:0,marker:''});
  return view;
 }
 function resolve(cat,s){
  const hits=cat.search(s.query),pick=cat.evaluate(s.pick),glow=cat.evaluate(s.glow);
  const accept=a=>(!hits||hits.has(a))&&(!pick||pick.has(a))&&(!s.isolate||!glow||glow.has(a));
  return {hits,pick,glow,accept};
 }
 function create(d,initial,refresh,onlySearch){
  const cat=catalog(d),{nodeField,nodes}=cat;
  const A=window.ScheduleApp,{esc,fmt}=A;
  const $=id=>document.getElementById(id);
  const s=selection(cat,initial,false);
  let filters=resolve(cat,s),links=[];
  const count=()=>cat.layout.rowsOf(s.pick).length+Number(!!s.query.trim());
  const caption=()=>[s.glow.length?'高亮 '+cat.layout.rowsOf(s.glow).length:'',count()?'篩選 '+count():''].filter(Boolean).join(' · ')||'篩選與高亮';
  function button(){
   return '<button id="a5-topic" class="control" aria-haspopup="dialog" aria-controls="a5-trades" aria-expanded="false">'+caption()+' ▾</button>';
  }
  function panel(){
   const controls=cat.layout.facetPanel(cat,id=>nodes.get(id).row,esc,'a5-');
   const warning=cat.errors.length?'<div class="facet-warning">'+esc(cat.errors.join('、'))+'。仍可依 WBS、狀態及原作業查詢。</div>':'';
   return '<dialog class="rule-box" id="a5-trades" aria-label="篩選與高亮">'+controls.replace('<div class="rule-body">',()=>'<div class="rule-body">'+warning)+'</dialog><div id="a5-focusInfo" aria-live="polite" hidden></div>';
  }
  function update(resetRows=true){
   filters=resolve(cat,s);
   $('a5-topic').textContent=caption()+' ▾';
   refresh(resetRows);
  }
  function details(type){
   const entries=[];
   const task=a=>{
    const i=entries.push(a)-1;
    return `<button data-inspect="${i}" class="text-btn">${esc(projectOf(d,a))} · ${esc(a.id)}　${esc(a.name)}</button>
     <small>WBS ${esc(a.wbs)}　${fmt(a.actual_start||a.start)} – ${fmt(a.actual_finish||a.finish)}</small>`;
   };
   const edge=e=>task(e.before)+'<b>→ '+esc(e.type)+'　延遲 '+esc(e.lag)+' 天</b>'+task(e.after);
   const title={search:'全標搜尋',edges:'直接關係',nodes:nodeField}[type];
   const list=type==='search'?[...(filters.hits||[])].map(task):type==='edges'?links.map(edge):
    [...nodes.values()].map(m=>m.row?task(m.row):esc(m.pid+' '+m.id+' '+m.name+'　當期缺漏'));
   if(type==='nodes'){
    const dialog=document.createElement('dialog');
    dialog.className='rule-box';dialog.setAttribute('aria-label',title);
    dialog.innerHTML='<div class="rule-head">'+title+'　'+list.length+' 筆<button data-set="cancelX" aria-label="關閉">×</button></div><div class="rule-body" id="a5-inspect">'+
     list.map(html=>'<article>'+html+'</article>').join('')+'</div>';
    document.body.appendChild(dialog);
    dialog.onclose=()=>dialog.remove();
    dialog.onclick=e=>{
     const button=e.target.closest('button');if(!button)return;
     dialog.close();
     if(button.dataset.inspect==null)return;
     $('a5-trades').close();$('a5-topic').setAttribute('aria-expanded','false');
     const row=entries[+button.dataset.inspect];window.ScheduleView.detail(row.id,projectOf(d,row))
    };
    dialog.showModal();return
   }
   A.openDrawer(A.drawerTop(title)+'<h2 id="drawer-title">'+title+'　'+list.length+' 筆</h2><div id="a5-inspect">'+
    list.map(html=>'<article>'+html+'</article>').join('')+'</div>');
   $('a5-inspect').onclick=e=>{
    const b=e.target.closest('[data-inspect]');if(!b)return;
    const row=entries[+b.dataset.inspect];
    window.ScheduleView.detail(row.id,projectOf(d,row));
   };
  }
  function bind(){
   cat.layout.editor($('a5-trades'),$('a5-topic'),cat,s,esc,({reset})=>update(reset),details,'a5-');
   $('a5-focusInfo').onclick=e=>{
    const {reset,toggle:action,detail}=e.target.dataset;
    if(detail)return details(detail);
    if(reset)return clear(reset);
    if(action==='isolate'){s.isolate=!s.isolate;update()}
    if(action==='links'){s.links=!s.links;update(false)}
    if(action==='allMatches'){
     s.pick=[];s.isolate=false;filters=resolve(cat,s);
     onlySearch();
    }
   };
  }
  function clear(name){
   const reset=name!=='glow'||s.isolate;
   if(name==='query'||name==='pick')s.query='';
   if(name==='zone'||name==='other')s.pick=s.pick.filter(t=>(fieldOf(t)==='工區')!==(name==='zone'));
   if(name==='glow'){s.glow=[];s.isolate=false}
   if(name==='pick'||name==='expression')s.pick=[];
   if(!s.glow.length&&!count())s.links=false;
   update(reset);
  }
  function summary(rows,gridOnly){
   const {hits,glow,pick}=filters,info=$('a5-focusInfo');
   const active=hits||glow||pick||s.links;
   info.hidden=!active;links=[];
   if(!active){info.innerHTML='';return}
   const high=glow?rows.filter(a=>glow.has(a)):rows;
   const selected=glow||pick||hits;
   const graph=s.links&&selected?cat.relations(new Set(high)):null;
   links=graph?.edges||[];
   const chip=(k,v)=>v?`<button data-reset="${k}" title="${esc(v)}">${esc(v)} ×</button>`:'';
   const mixed=cat.layout.rowsOf(s.pick).some(r=>r.join==='OR');
   const zones=mixed?[]:s.pick.filter(t=>fieldOf(t)==='工區'),others=mixed?s.pick:s.pick.filter(t=>fieldOf(t)!=='工區');
   info.innerHTML=(hits?chip('query','搜尋　'+s.query)+`<button data-detail="search">全標 ${hits.size} 筆 ↗</button><span>表內 ${rows.length} 筆</span>`:'')+
    (hits&&rows.length<hits.size?'<button data-toggle="allMatches">只套用搜尋條件</button>':'')+
    chip('zone',zones.length&&cat.describe(zones))+chip(mixed?'expression':'other',others.length&&'篩選　'+cat.describe(others))+
    chip('glow',glow&&'高亮　'+cat.describe(s.glow))+
    (glow?`<button data-toggle="isolate" aria-pressed="${s.isolate}">${s.isolate?'顯示背景':'只看高亮'}</button><span>高亮 ${high.length} 筆</span>`:'')+
    `<button data-toggle="links" aria-pressed="${s.links}">網圖連線${s.links?' ✓':''}</button>`+
    (graph?`<button data-detail="edges">直接關係 ${links.length} 筆 ↗</button><small>${gridOnly?'顯示甘特圖可檢視連線':'僅連接已繪製的端點'}${graph.damaged?' · 來源關係可能不完整':''}</small>`:s.links?'請先勾選高亮或篩選項目':'');
  }
  const save=()=>({...s,pick:[...s.pick],glow:[...s.glow]});
  const description=()=>[s.pick.length&&'篩選 '+cat.describe(s.pick),s.glow.length&&'高亮 '+cat.describe(s.glow),s.isolate&&'只看高亮',s.links&&'網圖連線'].filter(Boolean).join(' · ');
  return {button,panel,bind,summary,save,description,clear,
   get query(){return s.query},get active(){return !!(s.pick.length||s.glow.length||s.query.trim())},
   accept:a=>filters.accept(a),glows:a=>filters.glow?.has(a),hasGlow:()=>!!filters.glow,
   edges:rows=>cat.relations(new Set(filters.glow?rows.filter(a=>filters.glow.has(a)):rows)).edges,
   draw:rows=>drawLinks(links,rows)};
 }
 // Coordinates are relative to the scrolling sheet. Only direct links whose two endpoints
 // are inside the currently displayed date range and rendered rows can be drawn.
 function drawLinks(edges,rows){
  const sheet=document.querySelector('.compact-plan .sheet');
  if(!sheet)return;
  sheet.querySelector('.a5-relations')?.remove();
  if(!edges.length)return;
  const origin=sheet.getBoundingClientRect(),cells=new Map();
  for(const tr of sheet.querySelectorAll('tr.taskRow')){
   const bar=tr.querySelector('.nowBar'),cell=tr.querySelector('.gCell>div');
   if(!bar||!cell)continue;
   const b=bar.getBoundingClientRect(),c=cell.getBoundingClientRect();
   const middle=(b.left+b.right)/2,point=bar.classList.contains('diamond');
   cells.set(rows[+tr.dataset.task],{left:c.left,right:c.right,x1:point?middle:b.left,x2:point?middle:b.right,y:(b.top+b.bottom)/2});
  }
  function end(row,boundary){
   const cell=cells.get(row);
   if(!cell||!boundary)return;
   const x=boundary.side==='完成'?cell.x2:cell.x1;
   if(x<cell.left-0.5||x>cell.right+0.5)return;
   return [Math.round(x-origin.left+sheet.scrollLeft),Math.round(cell.y-origin.top+sheet.scrollTop)];
  }
  const dots=new Set(),lines=new Set();
  let top=Infinity,bottom=0;
  for(const e of edges){
   const a=end(e.before,e.from),b=end(e.after,e.to);
   if(!a||!b)continue;
   top=Math.min(top,a[1],b[1]);bottom=Math.max(bottom,a[1],b[1]);
   dots.add(a.join(','));dots.add(b.join(','));
   lines.add('M'+a.join(' ')+'H'+Math.round((a[0]+b[0])/2)+'V'+b[1]+'H'+b[0]);
  }
  if(!dots.size)return;
  const circles=[...dots].map(pair=>{const [cx,cy]=pair.split(',');return `<circle cx="${cx}" cy="${cy}" r="2.4"/>`});
  sheet.insertAdjacentHTML('beforeend',`<svg class="a5-relations" aria-hidden="true" style="top:${top-3}px" width="${sheet.scrollWidth}" height="${bottom-top+6}" viewBox="0 ${top-3} ${sheet.scrollWidth} ${bottom-top+6}"><path d="${[...lines].join(' ')}" fill="none" stroke="#15191c" stroke-width="1.35"/>${circles.join('')}</svg>`);
 }
 return {fetchChart,attach,catalog,build,selection,resolve,create,captureReading,fromChart,toQuery,toChart};
})();
