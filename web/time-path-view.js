"use strict";
window.TimePathView=(()=>{
const FRAME="<!doctype html><html lang=\"zh-Hant\"><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>工程時間路徑圖</title><style>\n*{box-sizing:border-box}body{margin:0;background:white;color:#16354a;font:14px/1.5 \"Microsoft JhengHei\",sans-serif}\nbutton,select,input{color:inherit;background:white;border:1px solid #cfdce2;font:600 14px inherit;font-family:inherit;font-size:14px;border-radius:6px;padding:6px 9px;cursor:pointer}\nbutton:hover,select:hover{border-color:#00776f}button[aria-pressed=true]{background:#106e66;color:white;border-color:#106e66}button:disabled{opacity:.4;cursor:default}\nnav,header,footer,#legend,.key,.rail{display:flex;align-items:center;gap:6px;flex-wrap:wrap}nav{padding:10px 12px;border-bottom:1px solid #dfebef;background:#f7fafb}#display-settings{margin-left:auto}\n#focusInfo [data-detail=search]{color:#06665c;font-weight:700;background:#edf8f5}\n#body .search-group summary{cursor:pointer;font-weight:700;color:#116c64;padding:9px 0}#legend{gap:12px}header{padding:8px 15px;justify-content:space-between;font-size:13px;color:#475e6b}i{display:inline-block;border-radius:2px;background:#157e77;width:15px;height:10px;vertical-align:0;margin-right:5px}.key{gap:12px}.key i{width:23px;border:1px solid #147874}.key .idle{background:#e4f4f0;border-color:#90bcb7}.key .doing{background:linear-gradient(90deg,#157e77 50%,#e4f4f0 50%)}#stamp{color:#1b435d}\n#scroll{margin:0 12px;max-height:750px;overflow:auto;overflow-anchor:none;scrollbar-gutter:stable;scrollbar-width:thin}svg{width:100%;display:block;min-width:1050px;user-select:none}#axis{position:sticky;top:0;z-index:1;background:#edf3f6}#plot{cursor:grab;touch-action:pinch-zoom}#plot[data-panning],#plot[data-panning] g[role]{cursor:grabbing}g[role]{cursor:pointer}g[role]:hover>rect:first-of-type{stroke:#176963;stroke-width:2}g.idle:hover text{fill:#173748}\n.rail{margin:7px 14px;font-size:13px}.rail button{padding:2px 9px}.rail input{flex:1;min-width:130px;accent-color:#12796e}#label{font-variant-numeric:tabular-nums;margin-inline:6px}\nsmall{font-size:12px}footer{padding:3px 14px 10px;color:#566f7f;justify-content:space-between;font-size:12px}\ndialog{width:min(550px,95%);border:0;max-height:84vh;box-shadow:0 8px 40px #18344730;padding:22px;border-radius:10px;color:#153a4c}dialog::backdrop{background:#142e4055}dialog h2{margin:5px 0}dialog strong,article b{color:#006e67}dialog small{color:#547482}article{border-top:1px solid #e3eaed;padding:8px 0}summary{cursor:pointer;padding:8px 0}#close{float:right}\n#caption{font-weight:700}#print{background:#183e53;color:white}\n@page{size:420mm 297mm;margin:9mm}\n@media print{*{print-color-adjust:exact;-webkit-print-color-adjust:exact}body{width:1500px}nav,.rail,dialog{display:none!important}#axis{position:static}#scroll{max-height:none;overflow:visible}header{font-size:16px;padding:16px}#caption{font-size:18px}footer{font-size:15px}}\n\n#topic[aria-expanded=true]{border-color:#00766c;color:#00766c}\n\n#only{margin-left:auto}\n\n\n@media print{}\n#timeNote{font-size:12px;margin:0 15px 6px;color:#526c79}\n#pickHelp{padding:5px 0 8px;font-size:13px;color:#50687a}\n\n#focusInfo:not([hidden]){display:flex;align-items:center;flex-wrap:wrap;gap:6px 10px;margin:5px 14px;font-size:13px}\n#focusInfo button{font-size:13px;padding:4px 9px;max-width:100%;overflow:hidden;text-overflow:ellipsis}\n#focusInfo [aria-pressed=true]{color:white;background:#1765a1}\n#focusInfo small{font-size:12px;color:#415e73}\n\n\n\n.mode-buttons{display:flex;background:#e3ebed;border-radius:8px;gap:2px;padding:3px}\n.mode-buttons button{font-size:14px;font-weight:600;padding:7px 17px;border:0;border-radius:6px;color:#3e5969;background:transparent}\n.mode-buttons button[aria-pressed=true]{background:#076f68;box-shadow:0 1px 3px #1233;color:white}\n#period:not([hidden]){display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin:7px 12px;font-size:14px}\n#period input,#period button,#path-target{font-size:14px;padding:4px 7px;max-width:100%}\n@media print{#period,#path-target{display:none!important}}\n\n#trace{margin:8px 12px 0}\n.path-toolbar{display:flex;align-items:center;padding:12px 16px;border:1px solid #dbe5e9;border-left:4px solid #05786f;border-radius:9px}\n.path-choice{flex:0 1 25%;padding-right:1.3vw;min-width:190px;display:grid;gap:4px}\n.path-choice #path-target{color:#0a5056;width:100%;font-size:16px;font-weight:650;background:#f4faf9;border:1px solid #b7d8d3;height:34px;text-overflow:ellipsis}\n.path-choice>span,.path-metric>span{font-size:13px;color:#526879}\n#path-summary{display:flex;align-items:center;flex:1;min-width:0;font-variant-numeric:tabular-nums}\n.path-metric{padding:0 1.5vw;display:grid;gap:6px;border-left:1px solid #dce6e8;flex:1;white-space:nowrap}\n.path-metric b{color:#18384f;font-size:clamp(16px,1.32vw,22px);line-height:1.25}\n.path-metric .late{color:#b34914}\n.path-view,.path-actions{display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px}\n.path-view{color:#526879;font-size:13px;padding:5px 0}\n.path-view input{accent-color:#076f68;vertical-align:middle}\n.path-view button,.text-btn{background:transparent;color:#096d65;border:0;padding:2px;font-size:inherit}\n.text-btn:hover,.path-view button:hover{text-decoration:underline}\n.trace-links article.joined{border-left:3px solid #08766b;padding-left:10px}\n.trace-links article b{margin-left:14px}\n@media(max-width:960px){.path-toolbar{flex-wrap:wrap;gap:9px}.path-choice{flex:auto}#path-summary{flex-basis:100%;flex-wrap:wrap;gap:10px}}\n@media print{#trace{display:none}}\n#contracts[aria-pressed=true]{background:#e8e3fa;color:#5a368e;border-color:#b1a3ce}\n#contract-list label{display:flex;gap:10px;align-items:center;padding:10px 5px;border-bottom:1px solid #dbe5ee;cursor:pointer}\n#contract-list label:hover{background:#f2f9fa}\n#contract-list label span{margin-left:auto;font-variant-numeric:tabular-nums;white-space:nowrap}\n.chart-actions{display:flex;gap:9px;justify-content:flex-end;margin-top:18px}\n.chart-actions button:first-child{margin-right:auto}\n.chart-actions button:last-child{background:#086f69;color:white}\n#contract-warning{color:#9e461c;font-size:13px}\n#chart-preferences{width:min(455px,94%);padding:22px 25px}\n#chart-preferences fieldset{display:grid;gap:12px;border:none;border-top:1px solid #dce5eb;margin:19px 0;padding:15px 0 0}\n#chart-preferences legend{font-weight:700;color:#006e67;padding:0 10px 0 0}\n#chart-preferences label{display:flex;gap:9px;align-items:center;cursor:pointer}\n#chart-preferences input{accent-color:#00746a;width:16px;height:16px;margin:0}\n#chart-preferences .density{display:flex;gap:24px}\n#chart-preferences .density label{flex:1}\n#chart-preferences select{flex:1}\n#chart-preferences small{padding-left:25px;line-height:1.5}\nnav label[for=layer]{margin-left:6px;font-size:13px;color:#506774}\n</style>\n<dialog id=\"chart-preferences\" aria-labelledby=\"pref-title\">\n<h2 id=\"pref-title\">顯示設定</h2>\n<fieldset><legend>施工色帶</legend>\n<label><input id=\"pref-summary\" type=\"checkbox\">顯示已展開群組的彙總 Bar</label>\n<small>收合群組、底層工序及全線總覽始終顯示色帶。</small>\n<label><input id=\"pref-names\" type=\"checkbox\">顯示施工名稱</label>\n<label><input id=\"pref-progress\" type=\"checkbox\">顯示進度百分比</label></fieldset>\n<fieldset><legend>圖面設定</legend>\n<label><input id=\"pref-stamp\" type=\"checkbox\">顯示資料日期線</label>\n<label><input id=\"pref-grid\" type=\"checkbox\">顯示垂直格線</label>\n<div class=\"density\"><label>列高<select id=\"pref-height\"><option value=\"small\">緊湊</option><option value=\"normal\">標準</option><option value=\"large\">寬鬆</option></select></label>\n<label>字級<select id=\"pref-font\"><option value=\"small\">小</option><option value=\"normal\">標準</option><option value=\"large\">大</option></select></label></div>\n</fieldset>\n<div class=\"chart-actions\"><button id=\"pref-reset\">還原預設</button><button id=\"pref-cancel\">取消</button><button id=\"pref-apply\">套用</button></div>\n</dialog>\n<dialog id=\"contract-panel\" aria-labelledby=\"contract-title\"><h2 id=\"contract-title\">合約里程碑</h2><small id=\"contract-source\"></small><div id=\"contract-list\"></div><div class=\"chart-actions\"><button id=\"contract-clear\">清除全部</button><button id=\"contract-cancel\">取消</button><button id=\"contract-apply\">套用</button></div></dialog>\n<nav><div id=\"pathModes\" class=\"mode-buttons\" role=\"group\" aria-label=\"時程檢視\"><button id=\"all\" data-mode=\"all\">全部工程</button><button id=\"three\" data-mode=\"three\">三個月進度表</button><button id=\"critical\" data-mode=\"critical\">要徑</button></div><button id=\"base\">基準網圖</button><button id=\"current\">更新網圖</button>\n<label for=\"layer\">展開層級</label><select id=\"layer\" aria-label=\"展開層級\"><option value=\"-1\">全線總覽</option><option value=\"0\">第 1 層－工程總覽</option><option value=\"1\">第 2 層－施工分組</option><option value=\"2\">第 3 層－施工工序</option><option value=\"3\">全部展開</option><option value=\"custom\" disabled>自訂展開</option></select>\n<button id=\"topic\" aria-haspopup=\"dialog\" aria-expanded=\"false\" aria-controls=\"trades\">全部工種 ▾</button>\n<button id=\"contracts\" aria-haspopup=\"dialog\">里程碑</button><button id=\"display-settings\" aria-haspopup=\"dialog\">顯示設定</button><button id=\"saved-views\">我的版面</button><button id=\"print\">匯出</button></nav><div id=\"contract-warning\" role=\"status\" hidden></div><section id=\"trace\" hidden>\n<div class=\"path-toolbar\"><label class=\"path-choice\"><span>要徑終點</span><select id=\"path-target\"></select></label>\n<div id=\"path-summary\" aria-live=\"polite\"></div></div>\n<div class=\"path-view\"><label><input id=\"only\" type=\"checkbox\">只看要徑色帶</label>\n<button id=\"traceList\" title=\"核對圖上及未編入色帶的要徑作業\"><span id=\"traceCount\"></span> ↗</button>\n<span id=\"traceTitle\"></span><span id=\"traceNote\"></span></div></section>\n<section id=\"period\"  hidden><label>起 <input type=\"date\" id=\"start\"></label><label>迄 <input type=\"date\" id=\"end\"></label><button id=\"resetDates\" hidden>重設三個月</button><button id=\"compare\">核對作業</button></section><dialog class=\"rule-box\" id=\"trades\" aria-label=\"篩選與高亮\"></dialog><div id=\"focusInfo\" hidden></div>\n<header><div id=\"legend\"></div><div class=\"key\"><span><i class=\"idle\"></i><span id=\"idleLabel\">未施作</span></span><span><i class=\"doing\"></i>施工中</span><span><i></i>已完成</span><b id=\"stamp\"></b></div></header><div id=\"timeNote\" hidden></div>\n<div id=\"scroll\"><svg id=\"axis\" viewBox=\"0 0 1540 50\"></svg><svg id=\"plot\" preserveAspectRatio=\"none\"></svg></div>\n<div class=\"rail\"><button id=\"full\">全景</button><button id=\"minus\">−</button><button id=\"plus\">＋</button><button id=\"prev\">‹</button><span id=\"label\"></span><button id=\"next\">›</button><input type=\"range\" id=\"range\" aria-label=\"平移時間範圍\"><span>按住左鍵上下左右拖曳，滾輪縮放</span></div>\n<footer><span id=\"caption\"></span><span id=\"source\"></span></footer>\n<dialog id=\"dialog\"><button id=\"close\" aria-label=\"關閉\">✕</button><div id=\"body\"></div></dialog>";
function tracePaths(snapshot,template,reading){
 const paths=Object.create(null);
 for(const {id} of template.milestones){
  if(!snapshot||!reading){paths[id]={error:'無法取得同版 A5 資料，請重新載入。'};continue}
  const net=reading.upstream(snapshot.activities,{id});
  if(net.missing){paths[id]={error:'當期沒有此里程碑作業，無法追溯。'};continue}
  const tasks=[...net.main].map(a=>({
   id:a.id,name:a.name,start:a.actual_start||a.start,finish:a.actual_finish||a.finish,
   parents:(net.parents.get(a)||[]).filter(e=>e.gap===0).map(e=>({
    id:e.before.id,from:e.from.side==='完成'?'finish':'start',to:e.to.side==='完成'?'finish':'start'
   }))
  }));
  paths[id]={tasks,damaged:net.damaged,network:net}
 }
 return paths
}
// Pure layout rules, serialized with the chart for offline and standalone use.
function pathLayout(){
 function trade(g,b){return g.rule==='count'?['土建與潛盾',b.lane]:[g.name,b.lane??b.name]}
 function pack(lanes,pos){
  const result=[];
  for(const [key,blocks] of [...lanes].sort(([a],[b])=>typeof a==='number'&&typeof b==='number'?a-b:0)){
   if(typeof key==='object'){
    result.push({items:blocks,lane:key.section||key.lane,ordered:true});
    continue
   }
   const bands=[];
   for(const block of blocks.sort((a,b)=>pos(a.b)[0]-pos(b.b)[0])){
    const slot=bands.find(band=>pos(band.at(-1).b)[1]<pos(block.b)[0]);
    if(slot)slot.push(block);else bands.push([block])
   }
   bands.forEach((items,i)=>result.push({items,lane:i||typeof key==='number'?'':key}))
  }
  return result
 }
 // Build representative rows from the selected month's parts. Never change the source tree.
 function lineRows(z,index,select,period){
  const grouped=new Map(),tunnel=z.kind==='tunnel';
  for(const g of z.groups){
   if(!g.overview)continue;
   for(const item of g.parts){
    const p=select(g,item);
    if(!p)continue;
    const lane=tunnel?[...(p.path||[]),p.lane,g.name].find(v=>/^(上行|下行)/.test(v))?.slice(0,2):g.row??0;
    if(lane==null)continue;
    const name=tunnel?(p.path?.[0]==='隧道附屬工程'||/仰拱|附屬/.test(g.name)?'隧道附屬工程':'掘進及配合作業'):g.name;
    const key=JSON.stringify([lane,name]);
    if(!grouped.has(key))grouped.set(key,{lane,name,g:{...g,rule:'duration',parts:[]}});
    grouped.get(key).g.parts.push(p)
   }
  }
  const lanes=new Map();
  for(const {lane,name,g} of grouped.values()){
   const b={...summary(g.parts.flatMap(p=>p.ids),index),name,overviewBar:true,color:g.color};
   if(!period(b))continue;
   if(!lanes.has(lane))lanes.set(lane,[]);
   lanes.get(lane).push({g,b})
  }
  if(tunnel){
   const sorted=new Map(['下行','上行'].filter(l=>lanes.has(l)).map(l=>[l,lanes.get(l)]));
   return pack(sorted,period)
  }
  return pack(lanes,period)
 }
 function intervals(ranges,gap=0){
  const result=[];
  for(const [lo,hi] of ranges.sort((a,b)=>a[0]-b[0])){
   const last=result.at(-1);
   if(last&&lo<=last[1]+1+gap)last[1]=Math.max(last[1],hi);
   else result.push([lo,hi])
  }
  return result
 }
 // Follow only confirmed A5 edges. A filtered task is traversable, a missing edge is not.
 function connections(tasks,shown){
  const byId=new Map(tasks.map(a=>[a.id,a])),result=[];
  for(const task of tasks){
   if(!shown.has(task.id))continue;
   const seen=new Set();
   const queue=task.parents.map(edge=>({...edge,hidden:false}));
   for(const {id,from,to,hidden} of queue){
    if(id===task.id)continue;
    if(shown.has(id)){
     result.push({before:id,after:task.id,from,to,hidden});
     continue
    }
    const parent=byId.get(id);
    const key=JSON.stringify([id,to]);
    if(!parent||seen.has(key))continue;
    seen.add(key);
    for(const edge of parent.parents)queue.push({...edge,to,hidden:true})
   }
  }
  return result
 }
 // Keep the original template lanes for old layouts. Cross-filters use source activity IDs.
 // WBS separates work families. Use the activity name for steps sharing a family.
 const finishes=[
  ['基座與門',[
   ['設備基座',/設備(?:RC)?基座/],['門框安裝',/門框安裝/],['門扇安裝',/門扇安裝/]
  ]],
  ['平頂',[
   ['平頂粉刷',/平頂(?:水泥砂漿)?粉刷/],['平頂油漆',/平頂油漆/],['平頂骨架',/平頂骨架/],['平頂封板',/平頂封[板版]/]
  ]],
  ['牆面',[
   ['牆面粉刷',/牆面(?:水泥砂漿)?粉刷/],['牆面防水粉刷',/牆面防水砂漿粉刷/],['牆面油漆',/牆面油漆/],['牆面貼磚',/牆面貼磚/],
   ['鋁芯複合板',/鋁芯複合板/],['琺瑯鋼板骨架',/琺瑯鋼板骨架/],['琺瑯鋼板封板',/琺瑯鋼板封[板版]/],['琺瑯鋼板',/琺瑯鋼板/]
  ]],
  ['地坪',[
   ['墊層養生',/混凝土墊層養生/],['混凝土墊層',/混凝土墊層/],['地坪防水粉刷',/地坪防水砂漿粉刷/],
   ['地坪粉刷',/地坪(?:水泥砂漿)?粉刷/],['地坪貼磚',/地坪貼磚/],['地坪養生',/地坪養生/],['地坪施作',/地坪$/]
  ]],
  ['其他',[
   ['外牆裝修',/外牆裝修/],['屋頂裝修',/屋頂裝修/],['景觀工程',/景觀工程/],['標誌工程',/標誌工程/],
   ['PAO 施作',/PAO施作/],['雜項工程',/雜項工程/],['未細分裝修',/.*/]
  ]]
 ];
 const finishRules=finishes.flatMap(([,entries])=>entries);
 function finishTrade(name){
  const work=name.replace(/^\[[^\]]*\]/,'').split(/[-(（,，]/)[0].replace(/\s/g,'');
  return finishRules.find(([,re])=>re.test(work))[0]
 }
 function classify(z,g,p,r){
  const lane=p.lane||p.name,task=r?.name||'',context=[p.section,p.name,task].filter(Boolean).join(' ');
  const tags=[['工區',z.name]],add=(k,v)=>{if(v)tags.push([k,v])};
  const civil=g.rule==='count',tunnel=z.kind==='tunnel';
  const floor=/月台層|穿堂層|設備層|地面層|軌道層|屋頂|外牆|\bB[1-9]\d*F?\b|\b[1-9]\d*F\b/g;
  const exact=/^(?:月台層|穿堂層|設備層|地面層|軌道層|外牆及屋頂|軌道投入口|屋頂|外牆|B\d+F?|\d+F)$/;
  if(exact.test(lane))add('樓層',lane);
  else for(const level of (task.replace(/^\[[^\]]*\]/,'').match(floor)||[]))add('樓層',level);
  const area=/^(?:[A-Z]\s*口|[東西南北]井|到達井|校區|路口)$/;
  if(area.test(lane))add('部位',lane);
  if(/出入口/.test(context)||/^[A-Z]\s*口$/.test(lane))add('部位','出入口');
  if(/發進井/.test(context))add('部位','發進井');
  if(/到達井/.test(context))add('部位','到達井');
  if(/站體|主體/.test(context)||lane==='主體')add('部位','站體');
  if(/機房/.test(g.name+task))add('部位','機房區');
  if(tunnel)add('部位','隧道');
  if(/^(?:上行|下行)/.test(lane))add('方向',lane.slice(0,2));
  if(lane==='新增'||r?.has_baseline===false)add('資料','新增工項');
  if(!civil){
   if(/裝修/.test(g.name)){
    add('工種','裝修');add('部位',g.name==='機房裝修'?'機房區':'一般區');
    if(lane==='其他裝修')add('樓層','未分層裝修')
   }else{
    add('工種',g.name==='隧道水電'?'隧道水電':'水電環控');
    if(g.name==='機房水環'&&/移交/.test(task+p.name))add('系統','機房區移交');
    else if(!exact.test(lane)&&lane!=='其他裝修')add('系統',lane)
   }
  }else if(area.test(lane)||lane==='新增'){
   const names=[[/拆撐|支撐拆除/,'支撐拆除'],[/覆工板拆除/,'覆工板拆除'],[/開挖|第\s*\d+\s*挖/,'開挖'],[/支撐|第\s*\d+\s*撐/,'支撐'],[/防水/,'防水'],[/裝修/,'裝修'],[/覆工/,'覆工'],[/連續壁|連壁|排樁/,'擋土'],[/交維|交通維持/,'交維'],[/側牆/,'側牆'],[/結構|底版|頂版|樓版|底板|頂板|樓板|柱牆/,'主體']];
   add('工種',names.find(([re])=>re.test(context))?.[1]||'其他土建')
  }else add('工種',/^(?:上行|下行)(?:潛盾)?$/.test(lane)?'潛盾':lane);
  if(tags.some(([key,value])=>key==='工種'&&value==='裝修'))add('裝修工種',finishTrade(task));
  return tags
 }
 const nodeField='交付與施工節點';
 function catalogue(zones,index,interfaces=[]){
  const fields=new Map(['工種','裝修工種','系統','工區','部位','樓層','方向','資料'].map(k=>[k,new Set()]));
  const byId=new Map();
  for(const z of zones)for(const g of z.groups)for(const p of g.parts)for(const id of p.ids){
   if(!byId.has(id))byId.set(id,new Set());
   for(const [key,name] of classify(z,g,p,index[id])){
    fields.get(key).add(name);byId.get(id).add(JSON.stringify([key,name]))
   }
  }
  const nodes=new Map(interfaces.map(m=>[m.id,m]));
  const extra=new Set();
  for(const id of nodes.keys()){
   const row=index[id];
   if(!row)continue;
   if(!byId.has(id)){
    extra.add(id);
    const tags=new Set();
    // Only explicit station codes may associate an unassigned interface with a zone.
    const station=zones.find(z=>z.kind==='station'&&row.name?.startsWith('['+z.name.split(' ')[0]+']'));
    if(station)tags.add(JSON.stringify(['工區',station.name]));
    byId.set(id,tags)
   }
   byId.get(id).add(JSON.stringify([nodeField,id]))
  }
  if(nodes.size)fields.set(nodeField,new Set([...nodes.keys()].filter(id=>index[id])));
  const options=[...fields].flatMap(([key,values])=>[...values].map(name=>JSON.stringify([key,name])));
  function matches(keys){
   if(!keys?.length)return null;
   const rules=new Map();
   for(const token of keys){
    const [key]=JSON.parse(token);
    if(!rules.has(key))rules.set(key,[]);
    rules.get(key).push(token)
   }
   const result=new Set();
   for(const [id,tags] of byId)if([...rules.values()].every(list=>list.some(t=>tags.has(t))))result.add(id);
   return result
  }
  const finishGroups=finishes.map(([title,entries])=>[title,entries.map(([name])=>name).filter(name=>fields.get('裝修工種').has(name))]);
  return {fields,options,matches,finishGroups,nodeField,nodes,extra}
 }
 // Shared by the standalone chart and the P6 table. Keep this inside pathLayout
 // so the downloaded chart can render the controls without external assets.
 // Simple selections keep their previous storage format. Explicit operators and
 // repeated fields use one token per condition, in the order shown in the dialog.
 const textField=f=>f==='作業名稱'||f==='作業 ID';
 const operators=f=>textField(f)?['包含','不包含','等於','不等於']:['符合','不符合'];
 function rowsOf(keys){
  const rows=[],groups=new Map();
  for(const key of keys){
   const [field,value,op,join]=JSON.parse(key);
   if(Array.isArray(value)){rows.push({field,values:value,op,join});continue}
   if(!groups.has(field)){
    const row={field,values:[],op:'符合',join:'AND'};
    rows.push(row);groups.set(field,row)
   }
   groups.get(field).values.push(value)
  }
  if(rows.length)rows[0].join='AND';
  return rows
 }
 function tokens(rows){
  if(rows.every(r=>r.op==='符合'&&r.join==='AND')&&new Set(rows.map(r=>r.field)).size===rows.length)
   return rows.flatMap(r=>r.values.map(v=>JSON.stringify([r.field,v])));
  return rows.map((r,i)=>JSON.stringify([r.field,r.values,r.op,i?r.join:'AND']))
 }
 function conditionSource(cat,entries,wbsNodes=[]){
  const names=new Map(wbsNodes.map(w=>[w.path,w.name||w.scope_note||'']));
  const statuses={'Not Started':'未開始','In Progress':'進行中',Completed:'已完成',ms:'重要里程碑'};
  const wbs=new Set(),states=new Set(),labels=new Map(),byState=new Map();
  const stateOf=a=>Object.hasOwn(statuses,a.status)?statuses[a.status]:a.status||'未提供狀態';
  for(const [id,a] of entries){
   const parts=(a.wbs||'未分類').split('.');
   for(let i=1;i<=parts.length;i++)wbs.add(parts.slice(0,i).join('.'));
   const state=stateOf(a);
   states.add(state);
   if(a.is_milestone)states.add(statuses.ms);
   byState.set(id,state)
  }
  const sorted=[...wbs].sort(new Intl.Collator('zh-TW',{numeric:true}).compare);
  for(const path of sorted)labels.set(path,path+(names.get(path)?'　'+names.get(path):''));
  const ordered=new Set([...Object.values(statuses).filter(k=>states.has(k)),...states]);
  const fields=new Map([['工項狀態',ordered],['WBS',new Set(sorted)],['作業名稱',new Set()],['作業 ID',new Set()],...cat.fields]);
  fields.set('來源浮時',new Set(['負浮時','0～30 天']));
  const crews=new Set(entries.map(([,a])=>a.crew).filter(Boolean));
  if(crews.size)fields.set('工班分配',crews);
  const options=[...cat.options];
  for(const f of ['工項狀態','WBS','來源浮時',...(crews.size?['工班分配']:[])])for(const value of fields.get(f))options.push(JSON.stringify([f,value]));
  const label=(f,v)=>f==='WBS'?labels.get(v)||v:v;
  function valid(token){
   if(typeof token!=='string')return false;
   try{
    const raw=JSON.parse(token);
    if(!Array.isArray(raw))return false;
    const [f,v,op,join]=raw;
    if(!Array.isArray(v))return raw.length===2&&!!fields.get(f)?.has(v);
    return raw.length===4&&fields.has(f)&&operators(f).includes(op)&&['AND','OR'].includes(join)&&
     v.length>0&&(textField(f)?v.length===1&&typeof v[0]==='string'&&!!v[0].trim():v.every(x=>fields.get(f).has(x)))
   }catch{return false}
  }
  function evaluate(keys){
   if(!keys.length)return null;
   const groups=[];
   for(const {field:f,values,op,join} of rowsOf(keys)){
    const invert=op.startsWith('不'),set=new Set(values);
    let test;
    if(textField(f)){
     const q=values[0].trim().toLowerCase();
     test=(_,a)=>{
      const text=String(f==='作業 ID'?a.id:a.name||'').toLowerCase();
      return op.endsWith('包含')?text.includes(q):text===q
     }
    }else if(f==='WBS'){
     test=(_,a)=>{const path=a.wbs||'未分類';return values.some(v=>path===v||path.startsWith(v+'.'))}
    }else if(f==='工班分配'){
     test=(_,a)=>set.has(a.crew)
    }else if(f==='來源浮時'){
     test=(_,a)=>Number.isFinite(a.total_float)&&set.has(a.total_float<0?'負浮時':a.total_float<=30?'0～30 天':'')
    }else if(f==='工項狀態'){
     test=(id,a)=>set.has(byState.get(id))||!!a.is_milestone&&set.has(statuses.ms)
    }else{
     const ids=cat.matches(values.map(v=>JSON.stringify([f,v])));
     test=id=>ids.has(id)
    }
    if(!groups.length||join==='OR')groups.push([]);
    groups.at(-1).push((id,a)=>!!test(id,a)!==invert)
   }
   const result=new Set();
   for(const [key,row] of entries)if(groups.some(g=>g.every(fn=>fn(key,row))))result.add(key);
   return result
  }
  function describe(keys){
   return rowsOf(keys).map(({field,values,op,join},i)=>{
    const name=field===cat.nodeField?(values.length===1?'節點 '+values[0]:field+' '+values.length+' 筆'):
     field+' '+(op==='符合'?'':op+' ')+values.join('、');
    return (i?' '+join+' ':'')+(field===cat.nodeField&&op==='不符合'?'排除 ':'')+name
   }).join('')
  }
  return {...cat,fields,options,valid,evaluate,describe,label,statuses}
 }
 function facetPanel(catalogue,taskById,esc,prefix=''){
  const {nodeField,nodes}=catalogue;
  const positions=new Map(catalogue.options.map((k,i)=>[k,i]));
  const choices=[];
  for(const [field,names] of catalogue.fields){
   if(textField(field))continue;
   const groups=field==='裝修工種'?catalogue.finishGroups:[['',field===nodeField?[...nodes.keys()]:[...names]]];
   for(const [title,items] of groups){
    if(!items.length)continue;
    const html=items.map(name=>{
     const i=positions.get(JSON.stringify([field,name]));
     const row=field===nodeField?taskById(name):null;
     const label=field===nodeField?esc(row?.name||nodes.get(name).name||name)+'<small>'+esc(name)+(row?'　WBS '+esc(row.wbs):'　當期缺漏')+'</small>':esc(catalogue.label(field,name));
     return `<label><input type="checkbox" ${i==null?'disabled':'data-facet="'+i+'"'}>${label}</label>`
    }).join('');
    choices.push(`<div class="facets" data-field="${esc(field)}" hidden>${title?'<strong>'+esc(title)+'</strong>':''}${html}</div>`)
   }
  }
  return `<style>
dialog.rule-box{width:min(800px,96vw);max-width:96vw;max-height:92vh;margin:auto;inset:0;padding:0;border:none;border-radius:12px;box-shadow:0 14px 56px #10293f38;background:#fff;color:#203d51;font:14px/1.5 "Microsoft JhengHei",sans-serif;overflow:auto;overscroll-behavior:contain;text-align:left}
dialog.rule-box::backdrop{background:#102d4359}
dialog.rule-box:not([open]),dialog.rule-box [hidden],dialog.rule-box[data-mode=glow] .rule-search{display:none!important}
.rule-box *{box-sizing:border-box}
.rule-box .rule-head,.rule-box .rule-actions,.rule-box .rule-tabs,.rule-box .rule-foot,.rule-box .rule-find,.rule-box .rule-add{display:flex;align-items:center;gap:9px;flex-wrap:wrap}
.rule-box .rule-head,.rule-box .rule-foot{padding:14px 20px;background:#f5f8fa}
.rule-box .rule-head{border-bottom:1px solid #dce6eb;font-size:18px;font-weight:bold}
.rule-box .rule-body{padding:16px 20px}
.rule-box .rule-tabs{padding:3px;background:#e7eff1;border-radius:7px;gap:1px}
dialog.rule-box :is(button,select,input:not([type=checkbox])){height:34px;min-width:0;max-width:100%;border:1px solid #c3d3dc;box-shadow:none;color:#1c4058;background:white;border-radius:6px;padding:4px 9px;cursor:pointer;font:inherit;line-height:1.4;letter-spacing:normal;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
dialog.rule-box input:not([type=checkbox]){cursor:text}
dialog.rule-box input[type=checkbox]{display:inline-block;position:static;width:15px;height:15px;flex:none;accent-color:#04756d;margin:0 6px 0 0;vertical-align:middle}
dialog.rule-box :is(button,select):hover{border-color:#0b8478;background:#edf8f5}
dialog.rule-box :focus-visible{outline:2px solid #258dbe;outline-offset:1px}
dialog.rule-box .rule-tabs button{background:transparent;border:0;padding:4px 20px}
dialog.rule-box button[data-edit][aria-pressed=true],dialog.rule-box button[data-set=done]{color:white;background:#076e65;border-color:#076e65;font-weight:bold}
dialog.rule-box button[data-edit=glow][aria-pressed=true]{background:#ffe594;color:#614300}
dialog.rule-box button[data-set=done]{padding-inline:24px}
dialog.rule-box button[data-set=cancelX]{margin-left:auto;border:none;background:none;font-size:21px}
.rule-box .rule-search,.rule-box .rule-find input[type=search]{flex:1;min-width:140px!important}
.rule-box .rule-list{max-height:32vh;overflow:auto;padding:3px;margin-inline:-3px}
.rule-box .rule-grid{display:grid;grid-template-columns:88px minmax(150px,1fr) 110px minmax(160px,2fr) 36px;gap:8px;align-items:center;padding:5px 7px}
.rule-box .rule-label{background:#eff4f7;color:#4f6477;font-size:13px;border-radius:5px;margin-top:14px}
.rule-box .rule-grid+.rule-grid{border-top:1px solid #edf1f5}
.rule-box .rule-grid.active{background:#f0f9f8}
.rule-box .rule-grid>span{text-align:center}
.rule-box .rule-grid>*{min-width:0}
dialog.rule-box button[data-set=value]{text-align:left;display:block;padding-right:24px;position:relative}
.rule-box [data-set=value]::after{content:'▾';position:absolute;right:8px}
dialog.rule-box [data-set=remove]{border-color:transparent;background:transparent;font-size:19px;color:#6b7c8e}
dialog.rule-box [data-set=remove]:hover{background:#fff1ef;color:#9a3428}
.rule-box .rule-add{margin-top:6px;color:#536c80;font-size:13px}
dialog.rule-box button[data-set=add]{font-weight:600;color:#086e65;border-color:#93c9c0}
.rule-box .rule-choices{border:1px solid #cadae1;border-radius:7px;padding:9px 12px;margin-top:12px}
.rule-box .rule-find{margin-bottom:6px}
.rule-box .rule-find strong{color:#096e64}
.rule-box .rule-values{max-height:23vh;overflow:auto;overscroll-behavior:contain}
.rule-box .facets{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(210px,100%),1fr));gap:3px}
.rule-box .facets[data-field=WBS],.rule-box .facets[data-field="交付與施工節點"]{grid-template-columns:1fr}
.rule-box .facets strong{grid-column:1/-1;font-size:13px;color:#567284;margin-top:5px}
.rule-box .rule-actions label,.rule-box .rule-find label{display:flex;align-items:center;gap:0;cursor:pointer}
dialog.rule-box .facets label{display:block;padding:6px 8px;cursor:pointer;border-radius:5px;overflow-wrap:anywhere}
.rule-box .facets label:hover{background:#f1f6fa}
.rule-box .facets label:has(:checked){background:#dcf3ee;color:#005d53}
.rule-box[data-mode=glow] .facets label:has(:checked){background:#fff4c9;color:#604300}
.rule-box .facets small{display:block;padding-left:21px;color:#526b7b}
.rule-box .rule-foot{border-top:1px solid #dce6eb;position:sticky;bottom:0}
.rule-box [data-set=cancel],.rule-box .rule-count{margin-left:auto}
.rule-box .rule-error,.rule-box .facet-warning{color:#a13b15;margin-top:8px}
@media(max-width:670px){
 .rule-box .rule-label{display:none}.rule-box .rule-body{padding:10px}
 .rule-box .rule-grid{grid-template-columns:76px minmax(0,1fr) 36px;gap:5px;padding:8px 0}
 .rule-box [data-set=remove]{grid-area:1/3}.rule-box [data-part=op]{grid-column:1}
 .rule-box .rule-grid>:nth-child(4){grid-column:2/4}
 .rule-box .rule-actions{margin-bottom:10px}.rule-box .rule-foot{padding:10px}
}
</style>
<div class="rule-head">篩選與高亮<button data-set="cancelX" aria-label="關閉">×</button></div>
<div class="rule-body">
 <div class="rule-actions">
  <div class="rule-tabs"><button data-edit="glow">高亮</button><button data-edit="pick">篩選</button></div>
  <input class="rule-search" id="${prefix?'searchTask':'search'}" type="search" placeholder="全標搜尋作業名稱、ID 或 WBS" aria-label="全標搜尋作業名稱、ID 或 WBS">
  <label><input type="checkbox" id="${prefix}showLinks">網圖連線</label>
 </div>
 <div class="rule-grid rule-label"><span>邏輯</span><div>欄位</div><div>條件</div><div>值</div></div>
 <div class="rule-list" id="${prefix}ruleRows"></div>
 <div class="rule-add"><button data-set="add">＋ 新增列</button><span>先算 AND（且），再算 OR（或）</span><b class="rule-count" id="${prefix}ruleCount"></b></div>
 <div class="rule-choices" id="${prefix}choices" hidden>
  <div class="rule-find"><strong id="${prefix}currentField"></strong>
   <input type="search" id="${prefix}findValue" placeholder="搜尋清單" aria-label="搜尋清單">
   <label><input type="checkbox" id="${prefix}allNodes">全選</label>
   <button data-set="nodeList" hidden>核對原作業 ↗</button><button data-set="fold">收合</button>
  </div>
  <div class="rule-values">${choices.join('')}<div id="${prefix}noValues" hidden>找不到符合的選項</div></div>
 </div>
 <div id="${prefix}ruleError" role="alert" class="rule-error" hidden></div>
</div>
<div class="rule-foot">
 <button data-set="clear">清除高亮</button><button data-set="clearAll">全部重設</button>
 <button data-set="cancel">取消</button><button data-set="done">套用</button>
</div>`
 }
 function editor(panel,button,cat,s,esc,apply,inspect,prefix='',canLink=true){
  const get=k=>document.getElementById(prefix+k),search=document.getElementById(prefix?'searchTask':'search');
  get('showLinks').disabled=!canLink;
  const fields=[...cat.fields].filter(([f,v])=>v.size||textField(f)||f===cat.nodeField).map(([f])=>f);
  const blank=()=>({field:'',op:'符合',values:[],join:'AND'});
  const validRow=r=>r.field&&r.values.length&&r.values.every(x=>x.trim());
  const opts=(items,v)=>items.map(x=>`<option value="${esc(x)}" ${x===v?'selected':''}>${esc(x||'選擇欄位')}</option>`).join('');
  let draft,mode,active=-1;
  const rows=()=>draft[mode];
  function error(message=''){
   get('ruleError').hidden=!message;get('ruleError').textContent=message
  }
  function count(){
   const n=rows().filter(validRow).length;
   get('ruleCount').textContent=n+' 列條件';
   error()
  }
  function renderRows(){
   get('ruleRows').innerHTML=rows().map(({field,join,op,values},i)=>{
    const v=values.map(x=>cat.label(field,x)).join('、');
    return `<div class="rule-grid ${i===active?'active':''}" data-row="${i}">
     ${i?'<select data-part="join" aria-label="邏輯">'+opts(['AND','OR'],join)+'</select>':'<span>當</span>'}
     <select data-part="field" aria-label="欄位">${opts(['',...fields],field)}</select>
     <select data-part="op" aria-label="條件" ${field?'':'disabled'}>${opts(operators(field),op)}</select>
     ${textField(field)?'<input data-part="text" aria-label="值" placeholder="輸入'+field+'" value="'+esc(v)+'">':
      '<button data-set="value" aria-label="選擇值" title="'+esc(v)+'" '+(field?'':'disabled')+'>'+esc(v||'選擇值（可複選）')+'</button>'}
     <button data-set="remove" aria-label="刪除第 ${i+1} 列" title="刪除列">×</button>
    </div>`
   }).join('');count()
  }
  function filterChoices(){
   const q=get('findValue').value.trim().toLowerCase();
   let total=0,checked=0;
   panel.querySelectorAll('.facets:not([hidden])').forEach(group=>{
    let visible=0;
    group.querySelectorAll('label').forEach(el=>{
     el.hidden=!el.textContent.toLowerCase().includes(q);
     if(!el.hidden){
      visible++;
      const box=el.querySelector('input');
      if(!box.disabled){total++;if(box.checked)checked++}
     }
    });
    const title=group.querySelector('strong');if(title)title.hidden=!visible
   });
   const all=get('allNodes');
   all.disabled=!total;all.checked=total>0&&total===checked;all.indeterminate=checked>0&&checked<total;
   get('noValues').hidden=!!panel.querySelector('.facets:not([hidden]) label:not([hidden])')
  }
  function choose(i){
   const row=rows()[i];
   active=row?.field&&!textField(row.field)?i:-1;
   renderRows();
   get('choices').hidden=active<0;
   if(active<0)return;
   get('currentField').textContent=row.field+' · 複選符合任一項';
   get('findValue').value='';
   panel.querySelector('[data-set=nodeList]').hidden=row.field!==cat.nodeField;
   panel.querySelectorAll('.facets').forEach(el=>el.hidden=el.dataset.field!==row.field);
   panel.querySelectorAll('.facets:not([hidden]) [data-facet]').forEach(el=>el.checked=row.values.includes(JSON.parse(cat.options[el.dataset.facet])[1]));
   panel.querySelector('.rule-values').scrollTop=0;
   filterChoices()
  }
  function switchMode(name){
   mode=name;panel.dataset.mode=name;
   panel.querySelectorAll('[data-edit]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.edit===name)));
   panel.querySelector('[data-set=clear]').textContent=name==='glow'?'清除高亮':'清除篩選';
   if(!rows().length)rows().push(blank());
   choose(-1)
  }
  function open(){
   draft={pick:rowsOf(s.pick),glow:rowsOf(s.glow)};
   search.value=s.query;
   get('showLinks').checked=!!s.links;
   switchMode(s.edit);
   panel.showModal();
   button.setAttribute('aria-expanded','true')
  }
  function close(){
   panel.close();button.setAttribute('aria-expanded','false');button.focus({preventScroll:true})
  }
  function commit(showSearch=false){
   for(const k of ['pick','glow']){
    const bad=draft[k].findIndex(r=>r.field&&!validRow(r));
    if(bad!==-1){
     switchMode(k);choose(bad);error('第 '+(bad+1)+' 列請選擇或輸入值，或刪除此列。');return
    }
   }
   const pick=tokens(draft.pick.filter(validRow)),glow=tokens(draft.glow.filter(validRow));
   const query=search.value.trim(),changed=query!==s.query;
   const reset=changed||s.isolate||JSON.stringify(pick)!==JSON.stringify(s.pick);
   Object.assign(s,{pick,glow,edit:mode,query,links:get('showLinks').checked,isolate:!!glow.length&&s.isolate});
   const clearLegacy=draft.clearLegacy;
   close();apply({changed,clearLegacy,reset});
   if(showSearch&&query)inspect('search')
  }
  button.onclick=open;
  panel.oncancel=e=>{e.preventDefault();close()};
  panel.onkeydown=e=>{
   e.stopPropagation();
   if(e.key==='Enter'&&!e.isComposing&&(e.target===search||e.target.dataset.part==='text')){
    e.preventDefault();commit(e.target===search)
   }
  };
  const index=el=>Number(el.closest('[data-row]')?.dataset.row);
  panel.oninput=e=>{
   const el=e.target;
   if(el===get('findValue'))filterChoices();
   if(el.dataset.part==='text'){rows()[index(el)].values=[el.value];count()}
  };
  panel.onchange=e=>{
   e.stopPropagation();
   const el=e.target,part=el.dataset.part;
   if(part){
    const i=index(el),row=rows()[i];
    if(part==='field'){
     row.field=el.value;row.op=operators(row.field)[0];row.values=[];
     choose(i);
     if(textField(row.field))get('ruleRows').querySelectorAll('[data-row]')[i].querySelector('input').focus()
    }else if(part!=='text'){row[part]=el.value;count()}
    return
   }
   if(active<0||el!==get('allNodes')&&el.dataset.facet==null)return;
   const checked=[];
   panel.querySelectorAll('.facets:not([hidden]) [data-facet]').forEach(box=>{
    if(el===get('allNodes')&&!box.closest('label').hidden)box.checked=el.checked;
    if(box.checked)checked.push(JSON.parse(cat.options[box.dataset.facet])[1])
   });
   rows()[active].values=checked;
   renderRows();filterChoices()
  };
  panel.onclick=e=>{
   e.stopPropagation();
   const el=e.target,{edit,set}=el.dataset;
   if(edit)return switchMode(edit);
   if(set==='done')return commit();
   if(set==='cancel'||set==='cancelX')return close();
   if(set==='nodeList')return inspect('nodes');
   if(set==='value')return choose(active===index(el)?-1:index(el));
   if(set==='fold')return choose(-1);
   if(set==='add'){
    rows().push(blank());choose(-1);
    const list=get('ruleRows');list.scrollTop=list.scrollHeight;
    list.querySelectorAll('[data-part=field]')[rows().length-1].focus();return
   }
   if(set==='remove'){
    rows().splice(index(el),1);if(rows().length)rows()[0].join='AND';
    switchMode(mode);return
   }
   if(set==='clear'||set==='clearAll'){
    draft[mode]=[];
    if(set==='clearAll'){draft.pick=[];draft.glow=[];get('showLinks').checked=false}
    if(mode==='pick'||set==='clearAll'){search.value='';draft.clearLegacy=true}
    switchMode(mode)
   }
  }
 }
 function activeCondition(key){
  try{return !['個人備忘','備忘狀態'].includes(JSON.parse(key)[0])}catch{return true}
 }
 // Percentages are never inputs to the calendar geometry.
 function summary(ids,index){
  ids=[...new Set(ids)];
  let total=0,weight=0,done=0,working=false,known=true;
  const out={ids,baseline:null,current:null};
  for(const id of ids){
   const r=index[id];
   if(!r){known=false;continue}
   if(r.status==='Completed')done++;
   if(r.status==='In Progress')working=true;
   const d=r.original_duration,p=r.percent;
   if(!Number.isFinite(d)||d<0)known=false;
   else if(d>0){
    if(!Number.isFinite(p)||p<0||p>100)known=false;
    else {weight+=d;total+=p*d}
   }
   for(const mode of ['current','baseline']){
    const dates=r[mode];if(!dates)continue;
    if(!out[mode])out[mode]=dates.slice();
    if(dates[0]<out[mode][0])out[mode][0]=dates[0];
    if(dates[1]>out[mode][1])out[mode][1]=dates[1]
   }
  }
  return {...out,done,pct:known&&weight?total/weight:null,state:done===ids.length?2:done||working?1:0}
 }
 function branches(z,index){
  function node(path){return {path,key:JSON.stringify([z.name,...path]),name:path.at(-1)||z.name,children:new Map(),parts:[]}}
  const root=node([]);
  for(const g of z.groups)for(const p of g.parts){
   let at=root;
   const path=p.path||[...new Set([g.name,p.section||p.lane,p.name])];
   at.parts.push({g,p});
   for(const name of path){
    if(!at.children.has(name))at.children.set(name,node([...at.path,name]));
    at=at.children.get(name);at.parts.push({g,p})
   }
  }
  function finish(at){
   at.summary=summary(at.parts.flatMap(({p})=>p.ids),index);
   // Keep the template trade colour stable across filtering, folding and zoom.
   if(!at.parts.length)return;
   const {p,g}=at.parts[0],code=p.color??g.color;
   at.color=!at.path.length?(z.kind==='tunnel'?6:4)
    :at.parts.every(item=>(item.p.color??item.g.color)===code)?code:g.color;
   at.children.forEach(finish)
  }
  finish(root);
  return root
 }
 // Half-open ranges preserve the boundary even on a collapsed row.
 function segments(row,stamp){
  if(!row?.current)return [];
  const day=v=>Date.parse(v)/86400000;
  const start=day(row.current[0]),end=day(row.current[1])+1,cut=day(stamp),result=[];
  function add(kind,l,r){if(r>l)result.push([kind,l,r])}
  if(row.status==='Completed'&&row.actual_start&&row.actual_finish){
   add('done',day(row.actual_start),day(row.actual_finish)+1)
  }else{
   const actual=row.status==='In Progress'&&row.actual_start&&Number.isFinite(cut);
   const begun=actual&&day(row.actual_start)<Math.min(cut,end);
   if(begun)add('elapsed',day(row.actual_start),Math.min(cut,end));
   const a=row.remaining?day(row.remaining.start):start,b=row.remaining?day(row.remaining.end)+1:end;
   add('plan',begun?Math.max(a,Math.min(cut,end)):a,b)
  }
  return result
 }
 return {lineRows,summary,branches,segments,trade,pack,intervals,connections,catalogue,facetPanel,conditionSource,editor,rowsOf,tokens,activeCondition}
}
function timePathChart(d,s,layout,tracePaths){
 const $=id=>document.getElementById(id),esc=v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
 const day=86400000,dt=v=>Date.parse(v)/day,iso=n=>new Date(Math.round(n)*day).toISOString().slice(0,10),fmt=v=>v?.replaceAll('-','.')||'—',pct=v=>v==null?'待核對':+v.toFixed(2)+'%';
 const C=['#587689','#0b7c76','#bd6810','#995216','#305b88','#8055a2','#355681','#288e86','#4b78a4','#478182','#4b64a5'];
 const palette=['交維','擋土樁柱','挖撐','站體','裝修','水環','潛盾'];
 const bandsById=new Map(Object.entries(d.index).map(([id,r])=>[id,layout.segments(r,d.ref.data_date||d.ref.source_date)]));
 const routeRed='#be3926',ink='#16354a',teal='#007468',muted='#758a98';
 const color=(c,f)=>'color-mix(in srgb,'+c+' '+f+'%,white)';
 const status=['未施作','施工中','已完成'],rules={count:'合併按已完成筆數，單筆按填報百分比',mean:'同工序分段先平均，再等權平均工序',duration:'按當期原工期加權，為排程推估進度'};
 const dates=Object.values(d.index).flatMap(r=>[r.baseline,r.current,r.remaining&&[r.remaining.start,r.remaining.end]]).filter(Boolean);
 if(d.window)dates.push([d.window.start,d.window.end]);
 if(s.three&&s.dates)dates.push([s.dates.start,s.dates.end]);
 const A=dt(iso(Math.min(...dates.map(v=>dt(v[0])))).slice(0,4)+'-01-01'),B=dt((+iso(Math.max(...dates.map(v=>dt(v[1])))).slice(0,4)+1)+'-01-01');
 const modern=d.engine==='2.0',W=1540,R=W-10,ref=d.ref,stamp=ref.data_date||ref.source_date;
 const leftWidth=v=>Number.isFinite(v)?Math.max(220,Math.min(680,v)):modern&&s.detail===-1?245:319;
 let L=leftWidth(s.labelWidth),foldKeys=[];
 s.folds=s.folds||{};
 // Only committed options are serialized; opening and cancelling leave the graph intact.
 const defaults={summary:true,names:true,progress:true,stamp:true,grid:true,height:'normal',font:'normal'};
 function displayOptions(saved){
  const result={...defaults};
  for(const key of Object.keys(result)){
   const v=saved?.[key];
   if(typeof result[key]==='boolean'?typeof v==='boolean':['small','normal','large'].includes(v))result[key]=v
  }
  return result
 }
 s.display=displayOptions(s.display);
 const size=()=>({small:12,normal:14,large:17}[s.display.font]);
 const rowDelta=()=>({small:-5,normal:0,large:9}[s.display.height]);
 const prefPanel=$('chart-preferences');
 function preferences(write){
  const result={};
  for(const [key,value] of Object.entries(defaults)){
   const el=$('pref-'+key),prop=typeof value==='boolean'?'checked':'value';
   if(write)el[prop]=write[key];
   result[key]=el[prop]
  }
  return result
 }
 $('display-settings').onclick=()=>{preferences(s.display);prefPanel.showModal()};
 $('pref-reset').onclick=()=>preferences(defaults);
 $('pref-cancel').onclick=()=>prefPanel.close();
 $('pref-apply').onclick=()=>{
  s.display=displayOptions(preferences());prefPanel.close();draw()
 };
 const depthName=n=>['全線總覽','第 1 層－工程總覽','第 2 層－施工分組','第 3 層－施工工序','全部展開'][n+1];
 const isCustom=()=>Object.keys(s.folds).length>0;
 function toggleBranch(idx){
  const [key,open,defaultOpen]=foldKeys[idx];
  const next={...s.folds};
  if(!open===defaultOpen)delete next[key];else next[key]=!open;
  s.folds=next;draw()
 }
 const trees=new Map(d.zones.map(z=>[z,layout.branches(z,d.index)]));
 const line=(a,b,c,e,col,width=1,dash='')=>`<line x1="${a}" x2="${c}" y1="${b}" y2="${e}" stroke="${col}" stroke-width="${width}" stroke-dasharray="${dash}"/>`;
 const rect=(x,y,w,h,fill,r=2,stroke='none',sw=1)=>`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"/>`;
 const text=(x,y,t,size=16,c=ink,anchor='start',weight=600)=>`<text x="${x}" y="${y+size*.34}" font-size="${size}" font-weight="${weight}" text-anchor="${anchor}" fill="${c}">${esc(t)}</text>`;
 const getPeriod=o=>o?.[s.mode],x=n=>L+(R-L)*(n-s.left)/s.span,clamp=(v,a,b)=>Math.max(a,Math.min(v,b));
 const ctx=document.createElement('canvas').getContext('2d');
 const width=(v,n=15)=>{ctx.font=`600 ${n}px Microsoft JhengHei, sans-serif`;return ctx.measureText(v).width};
 let cards=[],drag=null,moved=false,printing=null,cuts=[];
 // Search the full monthly activity index before applying any chart template or viewport.
 const searchIndex=Object.entries(d.index).map(([id,r])=>[id,[id,r.name,r.wbs].join('\n').toLowerCase()]);
 let searchHits=null,lastQuery='',plotted=new Set();
 function matchActivities(){
  const query=s.query.trim().toLowerCase();
  if(query!==lastQuery){
   lastQuery=query;
   searchHits=query?new Set(searchIndex.filter(([,text])=>text.includes(query)).map(([id])=>id)):null
  }
  let picks=catalogue.evaluate(s.pick);
  for(const key of Object.keys(s.extra||{})){
   const ids=d.inherited?.[key]?.ids||[];
   picks=new Set(picks?ids.filter(id=>picks.has(id)):ids)
  }
  if(!picks||!searchHits)return picks||searchHits;
  return new Set([...searchHits].filter(id=>picks.has(id)))
 }
 const pos=b=>getPeriod(b)?.map(dt);
 // The platform mounts this same control group next to its heading.
 const modes={all:$('all'),three:$('three'),critical:$('critical')};
 const targets=d.targets||d.template.milestones;
 const validTarget=id=>targets.some(m=>m.id===id);
 const targetSelect=$('path-target');
 targetSelect.innerHTML=targets.map(m=>`<option value="${esc(m.id)}">${esc(m.id)} ${esc(m.name)}</option>`).join('');
 const period=()=>s.dates||d.window;
 function inWindow(r){
  if(!s.dates)return !!r?.inQueryWindow;
  const range=r?.queryRange;
  return !!range&&range.start<=s.dates.end&&range.end>=s.dates.start
 }
 function threeMonths(dates=null){
  if(!d.window)return;
  if(dates&&(dt(dates.start)<A||dt(dates.end)>=B))dates=null;
  if(s.target){s.lastTarget=s.target;s.marker=s.only?'':s.target}
  s.target='';s.only=false;s.mode='current';s.dates=dates;
  const {start,end}=period();
  windowAt(dt(end)-dt(start)+1,dt(start),true);
  $('scroll').scrollTop=0
 }
 modes.three.disabled=!d.window;
 modes.three.onclick=$('resetDates').onclick=()=>threeMonths();
 $('start').onchange=$('end').onchange=()=>{
  const start=$('start').value,end=$('end').value;
  if(!start||!end||start>end||dt(start)<A||dt(end)>=B){draw();return}
  threeMonths({start,end})
 };
 modes.all.onclick=()=>{
  if(s.target)s.lastTarget=s.target;
  s.target='';s.only=false;windowAt(B-A,A,false);$('scroll').scrollTop=0
 };
 modes.critical.disabled=!targets.length;
 modes.critical.onclick=()=>{
  const id=[s.target,s.lastTarget,d.final,targets[0]?.id].find(validTarget);
  if(id)readPath(id,true)
 };
 targetSelect.onchange=e=>readPath(e.target.value,s.only);
 function readPath(id,only){
  if(!validTarget(id))return;
  s.target=s.lastTarget=id;s.only=only;
  windowAt(B-A,A,false);$('scroll').scrollTop=0
 }
 $('compare').onclick=()=>{
  const ids=Object.keys(d.index).filter(id=>inWindow(d.index[id]));
  const hidden=ids.filter(id=>!mapped.has(id));
  modal('<h2>三個月作業核對</h2><p>'+esc(d.ref.id)+'　'+esc(d.ref.month)+' v'+d.ref.version+'　'+fmt(period().start)+' — '+fmt(period().end)+'</p>'+
   '<p>同版工程時程查詢全標共 '+ids.length+' 筆，編入色帶 '+(ids.length-hidden.length)+' 筆。此清單包含全部工區與工種。</p>'+
   '<details open><summary>未編入色帶（含節點、文件及未分類） '+hidden.length+' 筆</summary>'+hidden.map(task).join('')+'</details>'+
   '<details><summary>已編入色帶</summary>'+ids.filter(k=>mapped.has(k)).map(task).join('')+'</details>')
 };
 function windowAt(span,left,three=!!s.three){
  s.three=three;
  if(!three){s.marker='';s.dates=null}
  s.span=clamp(Math.round(span),three?1:30,B-A);s.left=clamp(left,A,B-s.span);
  draw()
 }
 function zoom(span,f=.5,date=s.left+s.span*f){
  const days=clamp(Math.round(span),30,B-A);
  windowAt(days,date-days*f)
 }
 function reset(){L=319;Object.assign(s,{folds:{},guides:[],labelWidth:L,extra:{},three:false,marker:'',dates:null,target:'',only:false,left:A,span:B-A,detail:modern?-1:0,filter:null,query:'',...initialSelection});$('search').value='';syncTrades();draw()}
 let path,critical=new Set(),visible,anchors,labelGaps;
 const mapped=new Set(d.zones.flatMap(z=>z.groups.flatMap(g=>g.parts.flatMap(p=>p.ids))));
 const pathUI={};
 const pathPanel=window.SchedulePathPanel({
  $:selector=>$(selector.slice(1)),esc,fmt:v=>String(v).slice(0,10).replaceAll('-','/'),
  num:n=>n.toLocaleString('en-US'),drawerTop:()=>'',openDrawer:html=>{
   if(!$('dialog').open)return modal(html);
   $('body').innerHTML=html;$('dialog').scrollTop=0
  }
 },pathUI);
 function pathAction(e){
  const button=e.target.closest('[data-action]');
  if(!button)return;
  if(button.dataset.action==='trace')pathPanel.trace(button.dataset.id);
  if(button.dataset.action==='path-info')pathPanel.pathInfo()
 }
 $('path-summary').onclick=$('body').onclick=pathAction;
 function updateTrace(){
  $('trace').hidden=!s.target;
  if(!s.target)return;
  const count=path.tasks?.length||0;
  targetSelect.value=s.target;
  if(pathUI.network!==path.network){
   pathUI.network=path.network;
   $('path-summary').innerHTML='';
   if(path.network)pathPanel.pathSummary(path.network)
  }
  $('traceTitle').textContent=s.mode==='baseline'?'紅色區間依基準定位，摘要依當月網圖。':'紅色區間依當月網圖定位。';
  $('traceCount').textContent=path.error||('圖上可見 '+visible.size+' 筆');
  $('traceNote').textContent=path.error?'':count===1?'僅能確認終點。':!visible.size?'目前範圍沒有可標示的色帶。':'';
  $('only').disabled=count<=1;$('only').checked=!!s.only;
  $('traceList').disabled=!!path.error
 }
 $('only').onclick=()=>{s.only=!s.only;draw();$('scroll').scrollTop=0};
 $('traceList').onclick=()=>{
  const hidden=path.tasks.filter(a=>!mapped.has(a.id)).length;
  modal('<h2>'+esc(s.target)+'　要徑試算</h2>'+task(s.target)+
   '<p>依 '+esc(ref.month)+' v'+ref.version+' 更新網圖，從終點沿零間隔關係回追，含並列分支。'+
   '共 '+path.tasks.length+' 筆，其中 '+hidden+' 筆未編入色帶，另有 '+(path.tasks.length-hidden-visible.size)+' 筆受層級、篩選或顯示範圍影響。日期採當月實際或排程日期。</p>'+
   (path.damaged?'<p>本版有 '+path.damaged+' 筆關係文字疑似截斷或無法對應，要徑可能不完整。</p>':'')+
   path.tasks.map(a=>`<article><small>${esc(a.id)}　${visible.has(a.id)?'圖上標示':mapped.has(a.id)?'目前未顯示':'未編入色帶'}</small><br>${esc(a.name)}<br>${fmt(a.start)} — ${fmt(a.finish)}<br><small>${a.parents.length?'接續前置　'+esc(a.parents.map(e=>e.id).join('、')):'追溯至此'}</small></article>`).join(''))
 };
 // Keep calendar spans independent of percent, including after clipping or zooming.
 function calendarBands(b,u,v,top,h,c){
  const segments={plan:[],elapsed:[],done:[]};
  function add(kind,lo,hi){
   const l=Math.max(u,x(lo)),r=Math.min(v,x(hi));
   if(r>l)segments[kind].push([l,r])
  }
  for(const id of b.ids){
   const row=d.index[id];
   if(!row?.current)continue;
   if(modern){
    for(const [kind,lo,hi] of bandsById.get(id))add(kind,lo,hi);
    continue
   }
   const [lo,hi]=row.current.map(dt);
   if(row.remaining)add('plan',dt(row.remaining.start),dt(row.remaining.end)+1);
   else add('plan',lo,hi+1);
   if(row.status==='Completed'&&row.actual_start&&row.actual_finish)
    add('done',dt(row.actual_start),dt(row.actual_finish)+1);
   if(row.status==='In Progress'&&row.actual_start&&stamp)
    add('elapsed',dt(row.actual_start),Math.min(dt(stamp),hi+1))
  }
  function paint(kind,fill){
   const ranges=[];
   for(const [l,r] of segments[kind].sort((a,b)=>a[0]-b[0])){
    const last=ranges.at(-1);
    if(last&&l<=last[1]+.0001)last[1]=Math.max(last[1],r);
    else ranges.push([l,r])
   }
   return ranges.map(([l,r])=>rect(l,top,r-l,h,fill,0).replace('<rect ','<rect data-span="'+kind+'" ')).join('')
  }
  // Both elapsed and completed intervals clip the same solid fill and white label.
  return {light:paint('plan',color(c,9)),dark:paint('done','white')+paint('elapsed','white')}
 }
 // Use the source activity dates in the displayed plan, never the group's envelope.
 function locateTasks(ids,a,t,y,selected,locations,box,top){
  const hits=[],periods=[];
  const countMatches=allowedIds&&locations===focusPoints;
  for(const id of ids){
   const chosen=selected.has(id);
   if(!chosen&&!countMatches)continue;
   const dates=d.index[id]?.[s.mode];
   if(!dates)continue;
   const [lo,hi]=dates.map(dt);
   if(!Number.isFinite(lo)||!Number.isFinite(hi)||lo>hi||hi<a||lo>t)continue;
   const first=Math.max(lo,a),last=Math.min(hi,t);
   const start=x(first),finish=x(last+1);
   if(finish<=L||start>=R)continue;
   if(countMatches)plotted.add(id);
   if(!chosen)continue;
   if(!locations.has(id))locations.set(id,{start,finish,y,box,top});
   hits.push(id);periods.push([first,last]);if(selected===critical)visible.add(id)
  }
  return {hits,periods:layout.intervals(periods)}
 }
 function protectLabel(x,y,w){
  if(s.target||s.links)labelGaps.push(rect(x-1,y-7,w+2,14,'black',0))
 }
 function criticalOverlay(height){
  if(!anchors.size||printing?.links===false)return '';
  const shown=new Map(anchors);
  const date=d.index[s.target]?.[s.mode]?.[1],end=x(dt(date));
  if(end>=L&&end<R)shown.set(s.target,{start:end,finish:end});
  const connections=layout.connections(path.tasks,shown);
  const drawn=new Set();
  let links='';
  for(const edge of connections){
   const prev=shown.get(edge.before),next=shown.get(edge.after);
   const a=prev[edge.from],b=next[edge.to],y=prev.y,z=next.y??y;
   if(y==null||a<L||a>R||b<L||b>R)continue;
   const same=y===z;
   if(same&&!edge.hidden&&Math.abs(a-b)<1)continue;
   const mid=(a+b)/2;
   const route=same?`M${a} ${y}H${b}`:`M${a} ${y}H${mid}V${z}H${b}`;
   if(drawn.has(route))continue;
   drawn.add(route);
   links+=`<path data-link="${edge.hidden?'via':'direct'}" d="${route}" stroke-dasharray="${edge.hidden?'4 3':'none'}"/>`;
  }
  if(!links)return '';
  const mask=labelGaps.length?`<mask id="link-gaps" maskUnits="userSpaceOnUse" x="0" y="0" width="${W}" height="${height}">
   ${rect(0,0,W,height,'white',0)}${labelGaps.join('')}</mask>`:'';
  return `${mask}<g pointer-events="none" aria-hidden="true" fill="none" stroke="${routeRed}" stroke-linejoin="round">
   <g stroke-width="1.6"${mask?' mask="url(#link-gaps)"':''}>${links}</g>
  </g>`
 }
 // Restrict the block before packing so unrelated dates and IDs do not leak into filters.
 function filteredBlock(b){
  if(!s.three&&!allowedIds&&!s.isolate)return b;
  const ids=b.ids.filter(id=>(!s.three||inWindow(d.index[id]))&&(!allowedIds||allowedIds.has(id))&&(!s.isolate||focusIds.has(id)));
  if(!ids.length)return null;
  if(ids.length===b.ids.length)return b;
  const rows=ids.map(id=>d.index[id]).filter(Boolean);
  if(modern)return {...b,partial:true,...layout.summary(ids,d.index)};
  const dates=key=>{
   const spans=rows.map(r=>r[key]).filter(Boolean);
   return spans.length?[spans.map(r=>r[0]).sort()[0],spans.map(r=>r[1]).sort().at(-1)]:null
  };
  const done=rows.filter(r=>r.status==='Completed').length;
  const state=done===ids.length?2:done||rows.some(r=>r.status==='In Progress')?1:0;
  return {...b,partial:true,ids,done,state,pct:ids.length===1?rows[0]?.percent:null,baseline:dates('baseline'),current:dates('current')}
 }
 function focusOverlay(height){
  focusLinks=[];
  const bar=$('focusInfo'),shown=focusIds||allowedIds;
  const active=!!(shown||s.filter||s.links);
  bar.hidden=!active;
  if(!active)return '';
  let shapes='',inside=0;
  const enabled=s.links&&d.relations&&shown;
  if(enabled){
   const drawn=new Set();
   for(const edge of d.relations){
    const [from,to,type,lag,at,bt]=edge;
    const prev=focusPoints.get(from),next=focusPoints.get(to);
    if(!prev||!next)continue;
    const a=prev[at],b=next[bt];
    if(a<L||a>R||b<L||b>R)continue;
    const internal=prev.box===next.box;
    if(internal)inside++;
    focusLinks.push({edge,internal});
    // Keep same-box junctions clear of the text mask without changing their dates.
    const y=internal?prev.top+1:prev.y,z=internal?next.top+1:next.y;
    const mid=(a+b)/2,route=`M${a} ${y}H${mid}V${z}H${b}`;
    if(drawn.has(route))continue;
    drawn.add(route);
    if(a!==b||y!==z)shapes+=`<path d="${route}" stroke="#000" stroke-width="1.6" fill="none"/>`;
    shapes+=`<circle data-junction="${internal?'inside':'between'}" cx="${b}" cy="${z}" r="3.5" fill="#000" stroke="white" stroke-width="1"/>`
   }
  }
  const otherPicks=zoneNames.size?s.pick.filter(k=>!isZone(k)):s.pick;
  const inherited=Object.keys(s.extra||{}).map(k=>'<button data-inherited="'+esc(k)+'">'+esc(d.inherited?.[k]?.label||k)+' ×</button>').join('');
  const restricted=s.pick.length||s.filter||s.isolate||s.only||s.three||inherited||s.span<B-A;
  bar.innerHTML=inherited+(searchHits?`<button data-reset="query" title="清除搜尋">搜尋　${esc(s.query)} ×</button><button data-detail="search">全標 ${searchHits.size} 筆 ↗</button><span>圖上 ${plotted.size} 筆</span>`:'')+
   (searchHits&&restricted&&plotted.size<searchHits.size?'<button data-toggle="allMatches" title="移除其他篩選，保留搜尋與高亮，回到全時段">只套用搜尋條件</button>':'')+
   (zoneNames.size?`<button data-reset="zone" title="清除工區篩選">工區　${esc([...zoneNames].join('、'))} ×</button>`:'')+
   (s.filter?`<button data-reset="legacy" title="清除舊版面列名條件">原圖列名 ${s.filter.length} 項 ×</button>`:'')+
   (otherPicks.length?`<button data-reset="other" title="清除其餘篩選">篩選　${esc(longName(otherPicks))} ×</button>`:'')+
   (focusIds?`<button data-reset="glow" title="清除高亮">高亮　${esc(longName(s.glow))} ×</button>`:'')+
   (focusIds?'<button data-toggle="isolate" aria-pressed="'+!!s.isolate+'">'+(s.isolate?'顯示背景':'只看高亮')+'</button>':'')+
   (s.pick.length?`<button data-detail="conditions">篩選符合 ${allowedIds.size} 筆 ↗</button>`:'')+
   (!searchHits&&allowedIds?`<span>圖上 ${plotted.size} 筆</span>`:'')+
   (focusIds?`<button data-detail="highlights">高亮符合 ${focusIds.size} 筆 ↗</button><span>${allowedIds?'圖上高亮':'圖上'} ${focusPoints.size} 筆</span>`:'')+
   (d.relations?`<button data-toggle="links" aria-pressed="${!!s.links}">網圖連線${s.links?' ✓':''}</button>`:'<span>缺同版網圖</span>')+
   (enabled?`<button data-detail="edges">直接關係 ${focusLinks.length} 筆 ↗</button><small>框內 ${inside} 筆 · 跨框 ${focusLinks.length-inside} 筆 · 黑點為接續端${d.damage?' · 來源關係可能不完整':''}</small>`:s.links&&!shown?'請先勾選高亮或篩選項目':'');
  if(!shapes)return '';
  const holes=labelGaps.length?`<mask id="focus-gaps" maskUnits="userSpaceOnUse" x="0" y="0" width="${W}" height="${height}">${rect(0,0,W,height,'white',0)}${labelGaps.join('')}</mask>`:'';
  return holes+`<g data-trade-links="${focusLinks.length}" pointer-events="none"${holes?' mask="url(#focus-gaps)"':''}>${shapes}</g>`
 }
 function searchDetails(ids=searchHits,heading='全標搜尋　'+s.query,locations=plotted){
  const groups=new Map();
  for(const id of ids){
   const label=locations.has(id)?'圖上顯示':!mapped.has(id)?'未編入色帶':
    !getPeriod(d.index[id])?'本底圖無日期':'其他條件或時段外';
   if(!groups.has(label))groups.set(label,[]);
   groups.get(label).push(id)
  }
  const title=`<h2>${esc(heading)}</h2><p>${esc(ref.id)}　${esc(ref.month)} v${ref.version}　共 ${ids.size} 筆　·　${s.mode==='baseline'?'基準網圖':'更新網圖'}</p>`;
  const sections=[...groups].map(([label,ids])=>
   `<details class="search-group" ${groups.size===1||ids.length<=30?'open':''}><summary>${label}　${ids.length} 筆</summary>${ids.map(task).join('')}</details>`
  ).join('');
  modal(title+(sections||'<p>本期沒有符合條件的原作業。</p>'))
 }
 function relationDetails(){
  const rows=focusLinks.map(({edge:[from,to,type,lag,at,bt],internal})=>{
   const start=d.index[from][s.mode][at==='start'?0:1],end=d.index[to][s.mode][bt==='start'?0:1];
   const gap=dt(end)+Number(bt==='finish')-dt(start)-Number(at==='finish')-lag;
   return `<article>${internal?'框內':'跨框'}　<b>${esc(from)} → ${esc(to)}</b>　${esc(type)}　延遲 ${lag} 天<br>${esc(d.index[from].name)} → ${esc(d.index[to].name)}<br><small>${fmt(start)} → ${fmt(end)}　扣除延遲後相隔 ${gap} 天</small></article>`
  }).join('');
  modal('<h2>網圖直接關係</h2><p>'+esc(ref.month)+' v'+ref.version+'　'+(s.mode==='baseline'?'當月關係套疊於基準日期':'更新網圖日期')+'。僅列所選作業兩端都在畫面內的關係，沒有連線不等於網圖漏接。'+(d.damage?'來源關係可能不完整。':'')+'</p>'+ (rows||'目前範圍沒有可顯示的直接關係。'))
 }
 // Place a single label across split spans without filling their gaps.
 function overviewLabel(b,y,prior,next){
  const [a,t]=pos(b),lo=Math.max(L,x(a)),hi=Math.min(R,x(t+1));
  if(hi<=lo)return '';
  const start=prior?Math.max(L,(x(pos(prior)[1]+1)+lo)/2):L;
  const end=next?Math.min(R,(hi+x(pos(next)[0]))/2):R;
  const value=!s.display.progress?'':b.state===2?'100%':b.state===1?pct(b.pct):'';
  const label=b.name;
  const candidates=!s.display.names?(value?[value]:[]):value?[label+' · '+value,label.split(' ')[0]+' · '+value,value,label]:[label];
  for(const title of candidates){
   const w=width(title,size())+8;
   if(w>end-start)continue;
   const center=clamp((lo+hi)/2,start+w/2,end-w/2);
   protectLabel(center-w/2,y,w);
   return '<g pointer-events="none" stroke="white" stroke-width="2.5" stroke-opacity=".92" paint-order="stroke">'+
    text(center,y,title,size(),b.state===0?'#516c82':ink,'middle',600)+'</g>'
  }
  return ''
 }
 function bar(b,g,z,y,h,prior,next){
  if(!modern&&!b.partial&&(!g.ordered||b===g))return block(b,g,z,y,h,prior,next,pos(b));
  const ranges=modern&&s.mode==='current'
   ?b.ids.flatMap(id=>(bandsById.get(id)||[]).map(([,lo,hi])=>[lo,hi-1]))
   :b.ids.map(id=>d.index[id]).filter(r=>r&&getPeriod(r)).map(pos);
  const spans=layout.intervals(ranges,b.overviewBar?30:0);
  const visibleWidth=([lo,hi])=>Math.min(s.left+s.span,hi+1)-Math.max(s.left,lo);
  const widest=spans.reduce((best,r)=>!best||visibleWidth(r)>visibleWidth(best)?r:best,null);
  const detail=modern&&!b.expanded&&s.span<=730;
  // A single percentage across the whole baseline row, skipping any blank days.
  let remainingFill=modern&&s.mode==='baseline'
   ?spans.reduce((days,[lo,hi])=>days+hi-lo+1,0)*(b.pct??0)/100:null;
  return spans.map((span,i)=>{
   const left=modern&&i?{[s.mode]:spans[i-1].map(iso)}:prior;
   const right=modern&&i+1<spans.length?{[s.mode]:spans[i+1].map(iso)}:next;
   const days=span[1]-span[0]+1;
   const ratio=remainingFill===null?undefined:clamp(remainingFill/days,0,1);
   if(remainingFill!==null)remainingFill-=days;
   return block(b,g,z,y,h,left,right,span,!modern&&i>0,!modern&&i<spans.length-1,!b.overviewBar&&(detail||span===widest),ratio)
  }).join('')
 }
 function block(b,g,z,y,h,prior,next,[a,t],leftBusy=false,rightBusy=false,showLabel=true,ratio=(b.pct??0)/100){
  const start=x(a),end=x(t+1),u=Math.max(start,L),v=Math.min(end,R);
  if(v<=u)return '';
  const key=cards.push({b,g,z,y,h,a,t})-1,c=C[b.color??g.color],idle=b.state===0,top=y-h/2,w=Math.max(2,v-u-(modern&&s.mode==='current'?0:1.5));
  const current=s.mode==='current';
  const fill=current?0:w*clamp((start+(end-start)*ratio-u)/(v-u),0,1);
  const bands=current?calendarBands(b,u,Math.min(v,u+w),top,h,c):null;
  const progress=modern?pct(b.pct):current&&b.ids.length>1?'完成 '+b.done+'/'+b.ids.length+' 筆':pct(b.pct);
  let label=z.kind==='tunnel'&&b===g?'掘進及配合作業':b.name;
  if(modern&&!b.expanded&&s.span<=730&&showLabel){
   const names=new Set();
   for(const id of b.ids){
    const r=d.index[id],range=r&&pos(r);
    if(!range||range[0]>t||range[1]<a)continue;
    const tags=r.name.match(/(?:BS|CS|RS)\s*\d+(?:[.,、]\s*(?:BS|CS|RS)?\d+)*|[A-Z0-9]+區|第\s*\d+\s*段/gi);
    if(tags)for(const tag of tags)names.add(tag)
   }
   if(names.size)label+=' '+[...names].join('、')
  }
  const value=s.display.progress?(b.state===2?'100%':b.state===1?progress:''):'';
  const full=[s.display.names?label:'',value].filter(Boolean).join(' · ');
  const {hits,periods}=critical.size?locateTasks(b.ids,a,t,y,critical,anchors):{hits:[],periods:[]};
  const onPath=hits.length>0;
  const focus=focusIds||allowedIds;
  const match=focus?locateTasks(b.ids,a,t,y,focus,focusPoints,key,top):null;
  const glowing=printing?.glow!==false&&!!(focusIds&&match.hits.length);
  const dim=focusIds&&printing?.glow!==false?!glowing&&!onPath:critical.size>1&&!onPath;
  const tip=[z.name,label,...(glowing?['高亮 '+match.hits.length+' 筆']:[]),...(hits.length?['含 '+hits.length+' 筆要徑作業']:[]),status[b.state],progress,getPeriod(b).map(fmt).join(' — ')].join('　');
  let out=(b.overviewBar?rect(u,top,w,h,color(c,10)):'')+(bands?.light||'')+rect(u,top,w,h,current?'transparent':color(c,idle?9:20),2,color(c,idle?34:95),b.state===1?1.9:.9);
  const candidates=showLabel?[full,...(s.display.names?[label,...(modern?[b.name]:[])]:[]),value].filter(Boolean):[];
  if(s.display.names&&z.kind==='tunnel'&&b===g)candidates.push('潛盾');
  if(s.display.names&&showLabel&&/^\d+ [挖撐]$/.test(label))candidates.push(label.split(' ')[0]);
  const font=size(),title=candidates.find(t=>width(t,font)<w-7);
  const titleSize=title&&width(title,font+2)<w-7&&font+2<=h?font+2:font;
  const caption=col=>title?text(u+w/2,y,title,titleSize,col,'middle'):'';
  if(title&&(s.target||s.links)){
   const tw=width(title,titleSize);
   protectLabel(u+(w-tw)/2,y,tw)
  }
  const outside=onPath?routeRed:glowing?'#795000':idle?muted:ink;
  out+=caption(idle?muted:ink);
  const mask=b.state===2&&b.overviewBar?rect(u,top,w,h,'white',0)+(bands?.dark||''):current?bands.dark:fill>0?rect(u,top,fill,h,'white',0):'';
  if(mask)out+=`<clipPath id="f${key}">${mask}</clipPath><g clip-path="url(#f${key})">${rect(u,top,w,h,c)+caption('white')}</g>`;
  const outlines=[];
  if(glowing){
   const spans=match.periods.map(([lo,hi])=>{
    const l=Math.max(u,x(lo)),r=Math.min(v,x(hi+1));
    outlines.push(rect(l,top,r-l,h,'none',1,'#af7400',1.5));
    return rect(l,top,r-l,h,'white',0).replace('<rect ','<rect data-span="highlight" ')
   }).join('');
   out+=`<clipPath id="gold${key}">${spans}</clipPath><g clip-path="url(#gold${key})">${rect(u,top,v-u,h,'#ffdf63')+caption('#493600')}</g>`
  }
  if(onPath){
   // Clip the paint and the contrasting text together. Preserve gaps in a merged bar.
   const paintRanges=modern&&current?layout.intervals(hits.flatMap(id=>(bandsById.get(id)||[]).filter(([k])=>k==='plan').map(([,lo,hi])=>[lo,hi-1]))):periods;
   const spans=paintRanges.filter(([first,last])=>first<=t&&last>=a).map(([first,last])=>{
    const l=Math.max(u,x(first)),r=Math.min(v,x(last+1));
    return rect(l,top,r-l,h,'white',0).replace('<rect ','<rect data-span="critical" ')
   }).join('');
   out+=`<clipPath id="route${key}">${spans}</clipPath><g clip-path="url(#route${key})">${rect(u,top,w,h,routeRed,2)+caption('white')}</g>`
  }
  if(glowing)out+=outlines.join('');
  if(!title){
   const gapR=rightBusy?0:next?(x(pos(next)[0])-v)/2:R-v,gapL=leftBusy?0:prior?(u-x(pos(prior)[1]+1))/2:u-L;
   for(let word of candidates){
    if(width(word,14)+9<gapR){protectLabel(v+5,y,width(word,14));out+=text(v+5,y,word,14,outside);break}
    if(width(word,14)+9<gapL){protectLabel(u-5-width(word,14),y,width(word,14));out+=text(u-5,y,word,14,outside,'end');break}
   }
  }
  if(!onPath&&!current&&b.state===1&&fill>0&&fill<w)out+=`<circle cx="${u+fill}" cy="${top}" r="3.4" fill="${c}" stroke="white"/>`;
  if(w<8)out+=rect(u-2,top,w+5,h,'transparent');
  return `<g tabindex="0" role="button" ${onPath?'data-critical="'+hits.length+'" data-critical-task="'+esc(hits.join(' '))+'"':dim?'opacity="0.38"':''} ${glowing?'data-glow="'+match.hits.length+'"':''} data-bar="${key}" class="${idle?'idle':''}" aria-label="${esc(tip)}"><title>${esc(tip)}</title>${out}</g>`
 }
 function wrapName(label,max){
  if(width(label,size())<max)return [label];
  const lines=[''];
  for(const ch of label){
   const i=lines.length-1;
   if(width(lines[i]+ch,size())>max)lines.push(ch);else lines[i]+=ch
  }
  return lines
 }
 function rows(z,depth){
  const lanes=new Map();
  for(const g of z.groups){
   if(!depth&&!g.overview&&!s.only)continue;
   let parts=!depth?[g]:depth===1&&g.rule!=='count'?g.lanes:g.parts;
   for(const original of parts){
    const b=filteredBlock(original);
    if(!b)continue;
    if(s.only&&!b.ids.some(id=>critical.has(id)))continue;
    if(!chosen(g,b)||!getPeriod(b))continue;
    const lane=depth&&g.ordered?b:!depth?(z.kind==='tunnel'?g.name:Number.isInteger(g.row)?g.row:''):g.rule==='count'?b.lane:depth===1?g.name:b.lane;
    if(!lanes.has(lane))lanes.set(lane,[]);
    lanes.get(lane).push({b,g});
   }
  }
  return layout.pack(lanes,pos);
  }
 // Date guides are independent from the critical-path endpoint and task filters.
 const contracts=d.contracts||[];
 const contractDate=id=>d.index[id]?.[s.mode]?.[1];
 const readGuides=ids=>[...new Set(Array.isArray(ids)?ids.filter(id=>typeof id==='string'):[])];
 s.guides=readGuides(s.guides);
 let axisHeight=50;
 const contractPanel=$('contract-panel');
 $('contracts').onclick=()=>{
  $('contract-source').textContent=(s.mode==='current'?'當月網圖':'獨立基準')+' · 僅標記日期，不篩選施工項目';
  $('contract-list').innerHTML=contracts.map(({id,name})=>
   `<label><input type="checkbox" value="${esc(id)}" ${s.guides.includes(id)?'checked':''}><b>${esc(id)}</b> ${esc(name)}<span>${fmt(contractDate(id))==='—'?'無對應日期':fmt(contractDate(id))}</span></label>`
  ).join('')||'<p>本工程未設定合約里程碑。</p>';
  contractPanel.showModal()
 };
 $('contract-clear').onclick=()=>{for(const input of $('contract-list').querySelectorAll('input'))input.checked=false};
 $('contract-cancel').onclick=()=>contractPanel.close();
 $('contract-apply').onclick=()=>{
  s.guides=Array.from($('contract-list').querySelectorAll('input:checked'),input=>input.value);
  contractPanel.close();draw()
 };
 function dateGuides(height){
  const visible=[],missing=[],outside=[],ends=[];
  let axis='',plot='';
  for(const id of s.guides){
   const item=contracts.find(m=>m.id===id),date=item&&contractDate(id);
   if(!date){missing.push(id);continue}
   const px=x(dt(date));
   if(px<L||px>=R){outside.push(id);continue}
   visible.push({...item,date,px})
  }
  const warning=$('contract-warning');
  warning.textContent=[missing.length?'本底圖無對應日期　'+missing.join('、'):'',outside.length?'日期窗外　'+outside.join('、'):''].filter(Boolean).join('　·　');
  warning.hidden=!warning.textContent;
  $('contracts').textContent='里程碑'+(s.guides.length?' ('+s.guides.length+')':'');
  $('contracts').ariaPressed=String(!!s.guides.length);
  for(const {id,name,date,px} of visible.sort((a,b)=>a.px-b.px)){
   const half=Math.ceil(Math.max(width(id,13),width(fmt(date),12))/2)+9;
   const center=clamp(px,L+half,R-half);
   let row=ends.findIndex(right=>right+5<=center-half);
   if(row<0)row=ends.length;
   ends[row]=center+half;
   const y=-39*(row+1),purple='#684399';
   axis=`<g data-contract-label="${esc(id)}"><title>${esc(id+' '+name+' '+fmt(date))}</title>${line(center,y+34,px,0,purple)+rect(center-half,y,half*2,34,purple,5)+text(center,y+9,id,13,'white','middle',700)+text(center,y+24,fmt(date),12,'white','middle')}</g>`+axis;
   plot+=`<g data-contract-line="${esc(id)}" pointer-events="none">${line(px,0,px,height,purple,1.8,'7 3')}</g>`
  }
  const extra=39*ends.length;
  axisHeight=50+extra;
  return {axis:extra?'<g transform="translate(0 '+extra+')">'+axis+'</g>':'',plot,extra}
 }
 function milestoneMarker(height){
  const target=s.target||(s.three?s.marker:'');
  const date=d.index[target]?.[s.mode]?.[1];
  if(!target||!date||!Number.isFinite(dt(date)))return {axis:'',plot:''};
  const dayX=x(dt(date)),before=dayX<L,after=dayX>=R;
  const caption=(before?'← ':'')+target+'  '+fmt(date)+(after?' →':'');
  const half=Math.ceil(width(caption,13)/2)+9,red='#af361e';
  let center=clamp(dayX,L+half,R-half);
  const dataX=x(dt(stamp));
  if(s.display.stamp&&s.span>150&&dataX>=L&&dataX<=R){
   const labelX=clamp(dataX,L+49,R-49),gap=half+53;
   if(Math.abs(center-labelX)<gap){
    const left=labelX-gap,right=labelX+gap;
    center=(center<labelX&&left>=L+half)||right>R-half?left:right;
   }
  }
  const tag=rect(center-half,27,2*half,21,red,4)+text(center,37,caption,13,'white','middle',700);
  const mark=before||after?'':line(dayX,0,dayX,height,red,2,'8 4');
  const pointer=mark?line(center,46,dayX,50,red,1.6):'';
  return {
   axis:`<g data-target-date="${esc(date)}">${pointer+tag}</g>`,
   plot:mark?`<g data-milestone-line="${esc(target)}" pointer-events="none">${mark}</g>`:''
  };
 }
 // These rows exist only while their template IDs are selected. No inferred dates.
 function extraNodes(){
  if(!extra.size)return null;
  const parts=[];
  const pickNodes=s.pick.some(isNode),glowNodes=s.glow.some(isNode);
  for(const id of extra){
   if(!(pickNodes&&allowedIds?.has(id))&&!(glowNodes&&focusIds?.has(id)))continue;
   const r=d.index[id];
   if(!getPeriod(r))continue;
   const state=r.status==='Completed'?2:r.status==='In Progress'?1:0;
   parts.push({...r,lane:id,ids:[id],state,done:Number(state===2),pct:r.percent})
  }
  if(!parts.length)return null;
  parts.sort((a,b)=>getPeriod(a)[0].localeCompare(getPeriod(b)[0]));
  return {kind:'interfaces',name:nodeField,groups:[{name:nodeField,rule:'count',color:0,parts}]}
 }
 function draw(){
  cards=[];cuts=[];plotted.clear();visible=new Set();anchors=new Map();labelGaps=[];focusPoints=new Map();
  if(!validTarget(s.target))s.target='';
  if(!s.target)path=null;
  else if(path?.id!==s.target){
   const snapshot=d.activities?{activities:d.activities}:null;
   const result=tracePaths(snapshot,{milestones:[{id:s.target}]},window.ScheduleReading);
   path={id:s.target,...result[s.target]}
  }
  if(!path)s.target='';
  critical=new Set(path?.tasks?.map(a=>a.id));
  if(critical.size<2)s.only=false;
  const depth=modern?s.detail:s.query?2:Math.max(s.only||s.filter||focusIds||allowedIds?1:0,s.detail,s.span<=195?2:s.span<=730?1:0);
  const mode=s.three?'three':s.target?'critical':'all';
  for(const [key,button] of Object.entries(modes))button.ariaPressed=String(key===mode);
  $('period').hidden=!s.three;
  if(s.three){
   for(const key of ['start','end']){
    $(key).min=iso(A);$(key).max=iso(B-1);$(key).value=period()[key]
   }
   $('resetDates').hidden=!s.dates
  }
  $('compare').hidden=!s.three;
  const updated=s.mode==='current';
  $('idleLabel').textContent=updated?'未施作／後續排程':'未施作';
  $('timeNote').hidden=!updated;
  $('timeNote').textContent='施工中以'+(ref.data_date?'資料日期':'來源檔日期')+'為界，深色顯示已過時間，淺色顯示'+(d.hasRemaining?'後續排程，優先採用 XER 剩餘起訖。':'後續排程。')+'百分比與完成筆數僅供參考。';
  if(modern)$('timeNote').textContent='施工中以'+(ref.data_date?'資料日期':'來源檔日期')+'為界，深色表示已完成或已跨時間，淺色表示後續排程。進度按當期原始工期加權。';
  $('layer').value=isCustom()?'custom':String(s.detail);
  $('base').ariaPressed=String(s.mode==='baseline');$('current').ariaPressed=String(s.mode==='current');
  $('label').textContent=iso(s.left).slice(0,7)+'  —  '+iso(s.left+s.span-1).slice(0,7);
  $('range').max=B-s.span;$('range').value=s.left;$('range').disabled=s.span===B-A;
  $('prev').disabled=s.left<=A;$('next').disabled=s.left+s.span>=B;
  $('plus').disabled=s.span<=30;$('minus').disabled=s.span>=B-A;
  let bg='',fg='',y=0;
  const step=Math.max(size()+6,(depth===-1?25:depth?29:d.zones.length>5?23:29)+rowDelta());
  foldKeys=[];
  const supplemental=extraNodes();
  if(supplemental)drawZone(supplemental);
  d.zones.forEach(drawZone);
  function drawLine(z,i,tree){
   const rows=layout.lineRows(z,d.index,(g,p)=>{
    if(!chosen(g,p))return null;
    const part=filteredBlock(p);
    return s.only&&!part?.ids.some(id=>critical.has(id))?null:part
   },pos);
   if(!rows.length){
    if(s.three||allowedIds||s.only||s.isolate||s.filter)return;
    if(!getPeriod(tree.summary))return
   }
   const tunnel=z.kind==='tunnel',top=y,h=Math.max(56,rows.length*step+10);
   bg+=rect(0,y,W,h,tunnel?'white':'#f3f7f9',0)+rect(0,y,5,h,tunnel?'#84bcb9':'#eeb84a',0);
   const key=foldKeys.push([tree.key,false,false])-1;
   const [code,...name]=tunnel?[z.name,'潛盾隧道']:z.name.split(' ');
   bg+='<g data-fold="'+key+'" role="button" tabindex="0" aria-expanded="false"><title>展開 '+esc(z.name)+'</title>'+
    rect(5,y,L-40,h,'transparent')+rect(13,y+11,16,16,'white',2,'#638191')+text(21,y+19,'+',15,teal,'middle')+
    text(38,y+18,code,size()+1,teal)+text(38,y+39,name.join(' ')||(tunnel?'潛盾隧道':''),size())+'</g>'+
    '<g data-z="'+i+'" role="button" tabindex="0"><title>切換工區篩選</title>'+text(L-18,y+19,'◎',16,teal,'middle')+'</g>';
   if(!rows.length)fg+=text(L+12,y+23,'本底圖無代表工項，展開查看明細',14,muted);
   rows.forEach(({lane,items},j)=>{
    const cy=top+5+(j+.5)*step;
    if(lane)bg+=text(L-40,cy,lane,13,muted,'end');
    items.forEach(({b,g},k)=>{
     const prior=items[k-1]?.b,next=items[k+1]?.b;
     fg+=bar(b,g,z,cy,step-5,prior,next)+overviewLabel(b,cy,prior,next)
    })
   });
   y+=h;cuts.push(y);bg+=line(0,y,R,y,'#c9d8df')
  }
  function drawBranch(z,i,branch){
   const limited=s.three||allowedIds||s.isolate||s.filter;
   const parts=limited?branch.parts.filter(({g,p})=>chosen(g,p)).map(({p})=>filteredBlock(p)).filter(Boolean):null;
   const info=limited?layout.summary(parts.flatMap(p=>p.ids),d.index):branch.summary;
   if(!getPeriod(info)||s.only&&!info.ids.some(k=>critical.has(k)))return;
   const level=branch.path.length,expandable=!!branch.children.size;
   const expanded=expandable&&(s.folds[branch.key]??(level<=depth));
   const b={...info,name:branch.name,color:branch.color,level,branch,expandable,expanded};
   const g={name:branch.path.slice(0,-1).join(' ／ ')||z.name,id:branch.parts[0].g.id,
    rule:'duration',ordered:true,parts:branch.parts.map(x=>x.p)};
   const offset=12+level*18,bold=level<2,label=b.name;
   const lines=wrapName(label,L-offset-46),h=Math.max((bold?26:29)+rowDelta(),lines.length*(size()+3)+5),cy=y+h/2;
   const cell=['#d6e5ed','#eaf1f5','#f5f9fa','#fff'][level];
   bg+=rect(0,y,W,h,level===0?'#f0f6f8':'#fff',0)+rect(0,y,L,h,cell,0)+line(0,y+h,W,y+h,'#dce5eb');
   const idx=foldKeys.push([branch.key,expanded,level<=depth])-1;
   const caption=lines.map((l,j)=>text(offset+22,cy+(j-(lines.length-1)/2)*(size()+3),l,size(),bold?'#123e56':ink,'start',bold?700:500)).join('');
   const glyph=expandable?rect(offset,cy-7,14,14,'white',2,'#638191')+text(offset+7,cy,expanded?'−':'+',14,teal,'middle'):'';
   bg+=expandable?'<g data-fold="'+idx+'" role="button" tabindex="0" aria-expanded="'+expanded+'"><title>'+esc(expanded?'收合 '+label:'展開 '+label)+'</title>'+rect(0,y,L-33,h,'transparent')+glyph+caption+'</g>':caption;
   if(!level)bg+='<g data-z="'+i+'" role="button" tabindex="0"><title>切換工區篩選</title>'+text(L-19,cy,'◎',16,teal,'middle')+'</g>';
   if(!expanded||s.display.summary)fg+=bar(b,g,z,cy,Math.min(h-5,(bold?18:24)+rowDelta()));
   y+=h;cuts.push(y);
   if(expanded)branch.children.forEach(child=>drawBranch(z,i,child))
  }
  function drawZone(z,i){
   const isExtra=z.kind==='interfaces';
   if(!isExtra&&zoneNames.size&&!zoneNames.has(z.name))return;
   const single=zoneNames.size===1;
   if(modern&&!isExtra){
    const tree=trees.get(z);
    if(depth===-1&&!s.folds[tree.key])return drawLine(z,i,tree);
    return drawBranch(z,i,tree)
   }
   const rr=rows(z,depth);
   if(!rr.length)return;
   const h=Math.max(54,rr.length*step+8),tun=z.kind==='tunnel';
   bg+=rect(0,y,W,h,tun?'white':'#f3f7f9',0)+rect(0,y,5,h,tun?'#84bcb9':'#eeb84a',0);
   const [code,...name]=z.name.split(' ');
   const zoneLabel=tun?z.name:code;
   const short=width(zoneLabel,16)>127?zoneLabel.slice(0,10):zoneLabel;
   if(isExtra)bg+=text(15,y+16,'交付與施工',16,teal)+text(15,y+38,'節點',15);
   else bg+=`<g data-z="${i}" role="button" tabindex="0"><title>${esc(z.name)} · ${single?'清除工區篩選':'只看此工區'}</title>${rect(4,y,140,h,'transparent')}${text(15,y+16,short,tun?15:19,teal)}${text(15,y+38,tun?'潛盾隧道':name.join(' '),15)}${text(127,y+16,single?'−':'+',18,teal,'middle')}</g>`;
   rr.forEach(({items,lane,ordered},j)=>{
    const cy=y+4+step*(j+.5);
    cuts.push(j===rr.length-1?y+h:cy+step/2);
    if(lane){
      const shorten=(v,n)=>{let r=v;while(r&&width(r,13)>n)r=r.slice(0,-1);return r===v?r:r+'…'};
      const title=items[0].b.name;
      const section=lane.replace('發進井・臨時','井・臨').replace('發進井・永久','井・永').replace('站體中段','中段').replace('潛盾','');
      const shortTitle=title.replace(/ /g,'').replace('地盤改良','地改').replace('軌道層側牆・','軌道牆').replace('結構及養生','及養生');
      if(ordered){
       const first=!j||rr[j-1].lane!==lane||rr[j-1].items[0].g!==items[0].g;
       if(first)bg+=rect(143,cy-step/2,L-143,step,'#e3edf2',0);
       bg+='<g><title>'+esc(lane+'　'+title)+'</title>'+text(149,cy,first?shorten(section||lane,63):'',13,teal)+
        text(L-7,cy,shorten(shortTitle,91),13,ink,'end')+'</g>'
      }else bg+=text(L-9,cy,shorten(lane,149),14,'#496677','end')
     }
    if(j&&depth)bg+=line(143,cy-step/2,R,cy-step/2,'#e2e9ef');
    items.forEach(({b,g},k)=>{fg+=bar(b,g,z,cy,step-5,items[k-1]?.b,items[k+1]?.b)});
   });
   y+=h;bg+=line(0,y,R,y,'#c9d8df')
  }
  if(!y){y=96;fg=text(W/2,48,searchHits?.size?'此圖面沒有符合的色帶，點「全標 '+searchHits.size+' 筆」核對原作業':s.filter?.length===0?'舊版面未選取任何列，請清除原圖列名條件':'這個範圍沒有符合條件的工項',18,muted,'middle')}
  let axis=text(14,15,isCustom()?'自訂展開':depthName(depth),17)+text(14,37,s.span<370?fmt(iso(s.left))+' — '+fmt(iso(s.left+s.span-1)):iso(s.left).slice(0,7)+' — '+iso(s.left+s.span-1).slice(0,7),13,muted);
  const tick=s.span>1460?12:s.span>570?3:1;
  let date=new Date(Math.floor(s.left)*day);date.setUTCDate(1);date.setUTCMonth(Math.floor(date.getUTCMonth()/tick)*tick);
  while(+date/day<s.left+s.span){
   let day1=+date/day,m=date.getUTCMonth(),yr=date.getUTCFullYear(),a=x(day1);
   date.setUTCMonth(m+tick);
   let end=Math.min(R,x(+date/day)),start=Math.max(a,L);
   if(s.display.grid&&a>=L)bg+=line(a,0,a,y,'#d1dfe6',1.1);
   const t=tick===12?String(yr):tick===3?yr+' Q'+(1+m/3):yr+'/'+(m+1);
   if(end-start>width(t)+4)axis+=text((start+end)/2,16,t,16,ink,'middle');
  }
  let cursor=new Date(Math.floor(s.left)*day);cursor.setUTCDate(1);
  if(s.span>150)while(+cursor/day<s.left+s.span){
   const p=x(+cursor/day);if(p>=L)axis+=line(p,cursor.getUTCMonth()%3?39:33,p,48,'#96abb9');
   cursor.setUTCMonth(cursor.getUTCMonth()+1)
  }
  else for(let n=Math.floor(s.left);n<s.left+s.span;n++){
   let day2=new Date(n*day);
   if(s.span<55||day2.getUTCDay()===1){
    if(x(n+.5)>=L&&x(n+.5)<=R)axis+=text(x(n+.5),38,day2.getUTCDate(),13,muted,'middle');
    if(s.display.grid&&x(n)>=L)bg+=line(x(n),0,x(n),y,'#cfdae0',1,'3 4')
   }
  }
  if(s.display.stamp&&stamp){
   let a=x(dt(stamp));
   if(a>=L&&a<=R){
    bg+=line(a,0,a,y,ink,1.8,'5 3');
    if(s.span>150){let u=clamp(a,L+49,R-49);axis+=rect(u-49,27,98,21,ink,5)+text(u,37,fmt(stamp),13,'white','middle')}
   }
  }
  const marker=milestoneMarker(y),guides=dateGuides(y);
  if(modern)axis+='<g data-divider="1" style="cursor:col-resize"><title>拖曳調整左欄寬度</title>'+rect(L-6,0,12,50,'transparent')+line(L,4,L,47,'#668a9a',3)+'</g>';
  $('axis').setAttribute('viewBox','0 0 '+W+' '+axisHeight);
  $('axis').innerHTML=guides.axis+'<g transform="translate(0 '+guides.extra+')">'+axis+marker.axis+'</g>';$('plot').setAttribute('viewBox',`0 0 ${W} ${y}`);$('plot').innerHTML=bg+fg+guides.plot+marker.plot+focusOverlay(y)+criticalOverlay(y);
  updateTrace();
  $('caption').textContent=(s.mode==='baseline'?'獨立基準':'更新網圖')+'　'+ref.id+'　'+ref.month+' v'+ref.version+'　模板 V'+d.revision+(d.preview?'（匯入預覽）':'');
 }
 function modal(html){$('body').innerHTML=html;$('dialog').showModal();$('dialog').scrollTop=0}
 function task(id){
  const r=d.index[id];
  if(!r)return `<article>${esc(id)}　當期缺漏</article>`;
  const work=s.mode==='current'?`<br><small>${esc(({Completed:'已完成','In Progress':'施工中','Not Started':'未施作'})[r.status]||'待核對')}　${r.actual_start?'實際開工 '+fmt(r.actual_start)+'　':''}${r.actual_finish?'實際完成 '+fmt(r.actual_finish)+'　':''}剩餘工期 ${esc(r.remaining_duration??'—')}${r.remaining?'　剩餘排程 '+fmt(r.remaining.start)+' – '+fmt(r.remaining.end):''}</small>`:'';
  return `<article>${critical.has(id)?'<b>要徑　</b>':''}<small>${esc(id)}　WBS ${esc(r.wbs)}　${r.has_baseline?'':'新增工項／無基準對應'}</small><br>${esc(r.name)}<br>${esc((getPeriod(r)||[]).map(fmt).join(' – ')||'本底圖無日期')}　<b>${esc(pct(r.percent))}</b>　原工期 ${esc(r.original_duration??'—')}${work}</article>`
 }
 function openBar(key){
  const {b,g,z}=cards[key];
  if(z.kind==='interfaces')return modal('<h2>'+nodeField+'</h2>'+task(b.ids[0]));
  const included=new Set(b.ids);
  const parts=g.parts.map(filteredBlock).filter(p=>p&&p.ids.some(k=>included.has(k))).map(p=>{
   if(!modern)return p;
   const ids=p.ids.filter(id=>included.has(id));return {...p,...layout.summary(ids,d.index)}
  });
  modal(`<small>${esc(z.name)}　／　${esc(g.name)}　·　${esc(modern?'原始作業 '+b.ids.length+' 筆':g.id)}</small><h2>${esc(b.name)}</h2>
  <strong>${status[b.state]}　${b.ids.length>1&&g.rule==='count'?'完工筆數占比 ':''}${pct(b.pct)}　·　完成 ${b.done} / ${b.ids.length} 筆</strong>
  <p>${esc(getPeriod(b).map(fmt).join(' — '))}<br>${rules[g.rule]}</p>
  ${s.target?`<p>${esc(s.target)} 要徑作業　${b.ids.filter(id=>critical.has(id)).length} / ${b.ids.length} 筆</p>`:''}<button id="locate">展開此區與時段</button><h3>工序與填報進度</h3>`+
  parts.map(p=>`<article>${esc(p.lane+'　'+p.name)} <b>${pct(p.pct)}</b><br><small>${esc((getPeriod(p)||[]).map(fmt).join(' – ')||'無日期')}　${p.ids.length} 筆</small></article>`).join('')+
  `<details ${s.mode==='current'&&b.ids.length<=6?'open':''}><summary>核對原始作業（${b.ids.length}）</summary>${b.ids.map(task).join('')}</details>`);
  $('locate').onclick=()=>{selectZone(z.name);s.detail=2;s.folds={};$('dialog').close();let [a,e]=pos(b);windowAt(e-a+64,a-32);$('scroll').scrollTop=0}
 }
 const axisEl=$('axis');
 if(modern){
  axisEl.onpointerdown=e=>{
   if(!e.target.closest('[data-divider]'))return;
   e.preventDefault();axisEl.setPointerCapture(e.pointerId)
  };
  axisEl.onpointermove=e=>{
   if(!axisEl.hasPointerCapture(e.pointerId))return;
   const box=axisEl.getBoundingClientRect();
   L=leftWidth(Math.round((e.clientX-box.left)*W/box.width));s.labelWidth=L;draw()
  }
 }
 const activate=e=>{
  if(moved&&e.detail&&e.currentTarget===$('plot'))return;
  if(modern){
   const fold=e.target.closest('[data-fold]');
   if(fold){toggleBranch(+fold.dataset.fold);return}
   const point=e.target.closest('[data-point]');
   if(point){const id=point.dataset.point;return modal('<h2>'+esc(id)+'</h2>'+task(id))}
  }
  const b=e.target.closest('[data-bar],[data-z]');if(!b)return;
  if(b.dataset.bar!=null)return openBar(+b.dataset.bar);
  selectZone(zoneNames.size===1?'':d.zones[+b.dataset.z].name);
  draw();$('scroll').scrollTop=0
 };
 $('plot').onclick=activate;
 $('plot').onkeydown=e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();activate(e)}};
 const category=layout.trade;
 const keyFor=(g,b)=>JSON.stringify(category(g,b));
 const options=[...new Set(d.zones.flatMap(z=>z.groups.flatMap(g=>g.parts.map(b=>keyFor(g,b)))))];
 if(s.filter)s.filter=s.filter.filter(key=>options.includes(key));
 const chosen=(g,b)=>!s.filter||s.filter.includes(keyFor(g,b));
 const catalogue=layout.conditionSource(layout.catalogue(d.zones,d.index,d.template.interfaces),
  Object.entries(d.index).map(([id,a])=>[id,{...a,id}]),d.wbsNodes);
 const {nodeField,nodes,extra}=catalogue;
 const isNode=token=>JSON.parse(token)[0]===nodeField&&JSON.parse(token)[2]!=='不符合';

 let focusIds,allowedIds,focusPoints,focusLinks;
 const longName=catalogue.describe;
 const named=(key,items)=>items.length?key+' '+longName(items):'';
 const isZone=token=>JSON.parse(token)[0]==='工區';
 const zoneToken=name=>JSON.stringify(['工區',name]);
 let zoneNames;
 function withZone(keys,name){
  const rest=layout.rowsOf(keys.filter(k=>!isZone(k)));
  if(name){
   const next={field:'工區',values:[name],join:'AND',op:'符合'};
   if(rest.some(r=>r.join==='OR')){
    const rows=[];
    for(const row of rest){if(row.join==='OR')rows.push(next);rows.push(row)}
    return layout.tokens([...rows,next])
   }
   rest.push(next)
  }
  return layout.tokens(rest)
 }
 function selectZone(name){
  s.pick=withZone(s.pick,name);
  syncTrades()
 }
 const initialSelection={glow:[],pick:[],edit:'glow',links:false,isolate:false};
 function readSelection(v){
  const saved={...initialSelection,edit:v.edit==='pick'?'pick':'glow',links:!!v.links,isolate:!!v.isolate};
  for(const name of ['glow','pick']){
   const keys=Array.isArray(v[name])?v[name].filter(layout.activeCondition):v[name];
   if(keys!=null&&(!Array.isArray(keys)||keys.some(k=>!catalogue.valid(k))))
    throw Error('本月缺少已存的篩選或高亮選項，請重新設定。');
   saved[name]=[...(keys||[])]
  }
  if(!saved.glow.length)saved.isolate=false;
  return saved
 }
 const values=s.glow||[],filters=s.pick||[];
 s.missingSelection=[...values,...filters].some(k=>!catalogue.valid(k));
 Object.assign(s,readSelection({...s,glow:values.filter(catalogue.valid),pick:filters.filter(catalogue.valid)}));
 const panel=$('trades');
 panel.innerHTML=layout.facetPanel(catalogue,id=>d.index[id],esc);
 function syncTrades(){
  const rows=layout.rowsOf(s.pick);
  zoneNames=new Set(rows.some(r=>r.join==='OR'||r.field==='工區'&&r.op!=='符合')?[]:rows.filter(r=>r.field==='工區').flatMap(r=>r.values));
  allowedIds=matchActivities();focusIds=catalogue.evaluate(s.glow);
  if(!focusIds)s.isolate=false;
  const count=rows.length+Number(!!s.filter)+Number(!!s.query)+Object.keys(s.extra||{}).length;
  $('topic').textContent=(s.glow.length||count?
   [s.glow.length?'高亮 '+layout.rowsOf(s.glow).length:'',count?'篩選 '+count:''].filter(Boolean).join(' · '):'篩選與高亮')+' ▾';
 }
 layout.editor(panel,$('topic'),catalogue,s,esc,({changed,clearLegacy})=>{
  if(clearLegacy){s.filter=null;s.extra={}}
  if(changed&&s.query&&!s.three){s.left=A;s.span=B-A;$('scroll').scrollTop=0}
  syncTrades();draw()
 },type=>type==='search'?searchDetails():modal('<h2>'+nodeField+'</h2>'+[...nodes.keys()].map(task).join('')),'',!!d.relations);
 function clearSelection(name){
  s[name]=[];
  if(name==='pick'){s.filter=null;s.query=$('search').value=''}
  if(!s.glow.length&&!s.pick.length&&!s.query)s.links=false;
  syncTrades();draw()
 }
 $('focusInfo').onclick=e=>{
  const a=e.target.dataset;
  if(a.inherited){delete s.extra[a.inherited];syncTrades();draw();return}
  if(a.reset==='query'){s.query=$('search').value='';syncTrades();draw();return}
  if(a.detail==='search')return searchDetails();
  if(a.detail==='conditions')return searchDetails(allowedIds,'篩選符合');
  if(a.detail==='highlights')return searchDetails(focusIds,'高亮符合',focusPoints);
  if(a.toggle==='allMatches'){
   s.extra={};s.pick=[];s.filter=null;s.isolate=false;s.only=false;s.target='';
   syncTrades();windowAt(B-A,A,false);$('scroll').scrollTop=0;return
  }
  if(a.reset==='zone'){selectZone('');draw();return}
  if(a.reset==='other'){s.pick=zoneNames.size?s.pick.filter(isZone):[];syncTrades();draw();return}
  if(a.reset==='legacy'){s.filter=null;syncTrades();draw();return}
  if(a.reset)clearSelection(a.reset);
  if(a.toggle==='isolate'){
   s.isolate=!s.isolate;draw();$('scroll').scrollTop=0
  }
  if(a.toggle==='links'){s.links=!s.links;syncTrades();draw()}
  if(a.detail)relationDetails()
 };
 $('layer').onchange=e=>{
  const level=Number(e.target.value);
  if(!depthName(level))return;
  s.detail=level;s.folds={};draw();viewport.scrollTop=0
 };
 syncTrades();
 $('base').onclick=()=>{s.three=false;s.dates=null;s.marker='';s.mode='baseline';draw()};
 $('current').onclick=()=>{s.mode='current';draw()};
 function fit(){
  if(s.three){const {start,end}=period();windowAt(dt(end)-dt(start)+1,dt(start))}
  else windowAt(B-A,A)
 }
 $('full').onclick=fit;$('plus').onclick=()=>zoom(s.span*.65);$('minus').onclick=()=>zoom(s.span/.65);
 $('prev').onclick=()=>windowAt(s.span,s.left-s.span*.6);$('next').onclick=()=>windowAt(s.span,s.left+s.span*.6);
 $('range').min=A;$('range').oninput=e=>windowAt(s.span,+e.target.value);
 $('search').value=s.query;
 $('close').onclick=()=>$('dialog').close();
 const plot=$('plot'),viewport=$('scroll');
 plot.onpointerdown=e=>{
  if(e.button!==0||!e.isPrimary||drag)return;
  moved=false;
  drag={id:e.pointerId,x:e.clientX,y:e.clientY,left:s.left,top:viewport.scrollTop,
        daysPerPixel:s.span*W/plot.clientWidth/(R-L)}
 };
 function endPan(e){
  if(!drag||e.type!=='blur'&&e.pointerId!==drag.id)return;
  const id=drag.id;
  drag=null;
  delete plot.dataset.panning;
  if(plot.hasPointerCapture(id))plot.releasePointerCapture(id)
 }
 window.addEventListener('pointermove',e=>{
  if(!drag||e.pointerId!==drag.id)return;
  if(!(e.buttons&1))return endPan(e);
  const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
  if(!moved){
   if(Math.max(Math.abs(dx),Math.abs(dy))<5)return;
   // Capture only after movement so a click still reaches the original bar.
   plot.setPointerCapture(e.pointerId);
   plot.dataset.panning='true';
   moved=true
  }
  const offset=Math.abs(dx)<5?0:dx*drag.daysPerPixel;
  const left=clamp(drag.left-offset,A,B-s.span);
  if(left!==s.left)windowAt(s.span,left);
  viewport.scrollTop=drag.top-(Math.abs(dy)<5?0:dy)
 });
 window.addEventListener('pointerup',endPan);
 window.addEventListener('pointercancel',endPan);
 window.addEventListener('blur',endPan);
 plot.onlostpointercapture=e=>{if(e.target===plot)endPan(e)};
 // Follow the underlying activity when a summary row splits during zoom.
 function wheelTarget(e,matrix,date){
  const hit=document.elementFromPoint(e.clientX,e.clientY);
  const bar=hit?.closest('[data-bar]');
  const yy=(e.clientY-matrix.f)/matrix.d;
  const card=bar?cards[bar.dataset.bar]:hit?.closest('#plot')&&cards.find(c=>
   Math.abs(yy-c.y)<=c.h/2&&date>=c.a&&date<c.t+1);
  if(!card)return null;
  const {z,g,b,y,h,a,t}=card;
  // An external label can sit months away from a short activity.
  if(date<a||date>=t+1)date=(Math.max(a,s.left)+Math.min(t+1,s.left+s.span))/2;
  let id=null,best=Infinity,at=date;
  for(const key of b.ids){
   const period=d.index[key]?.[s.mode];
   if(!period)continue;
   const lo=Math.max(a,dt(period[0]),s.left),hi=Math.min(t+1,dt(period[1])+1,s.left+s.span);
   if(hi<=lo)continue;
   if(date>=lo&&date<hi){id=key;at=date;break}
   const distance=Math.max(lo-date,date-hi);
   if(distance<best){
    id=key;best=distance;
    const margin=Math.min(.5,(hi-lo)/2);
    at=clamp(date,lo+margin,hi-margin)
   }
  }
  return {z,g,id,date:at,offset:clamp((yy-y)/h,-.42,.42)}
 }
 function followRow(anchor,clientY){
  const {z,g,id,date,offset}=anchor;
  const candidates=cards.filter(c=>c.z===z&&(modern||c.g===g)&&c.a<=date&&date<c.t+1);
  const row=candidates.find(c=>c.b.ids.includes(id))||candidates[0];
  if(!row)return;
  const matrix=plot.getScreenCTM();
  viewport.scrollTop+=matrix.f+(row.y+offset*row.h)*matrix.d-clientY
 }
 viewport.addEventListener('wheel',e=>{
  if(e.ctrlKey||e.metaKey||e.shiftKey||!e.deltaY||s.span===B-A&&e.deltaY>0)return;
  e.preventDefault();
  if(s.span<=30&&e.deltaY<0)return;
  const matrix=plot.getScreenCTM();
  const f=clamp(((e.clientX-matrix.e)/matrix.a-L)/(R-L),0,1);
  const date=s.left+s.span*f;
  const anchor=wheelTarget(e,matrix,date);
  zoom(s.span*(e.deltaY<0?.8:1.25),f,anchor?.date??date);
  if(anchor)followRow(anchor,e.clientY)
 },{passive:false});
 $('legend').innerHTML=palette.map((n,i)=>`<span><i style="background:${C[[0,1,2,4,5,10,6][i]]}"></i>${n}</span>`).join('');

 $('stamp').textContent=(ref.data_date?'資料日期 ':'來源檔日期 ')+fmt(stamp);
 $('source').textContent=ref.source_file+'　／　'+ref.baseline_file+(ref.baseline_id?' · '+ref.baseline_id.slice(0,8):'')+'　·　引擎 '+d.engine;
 if(s.three&&d.window){
  s.mode='current';
  if(s.span)windowAt(s.span,s.left,true);else threeMonths(s.dates)
 }else windowAt(s.span||B-A,s.span?s.left:A,false);
 function saveView(){
  const full=s.left===A&&s.span===B-A;
  const dates=s.three&&!s.dates?'三個月':full?'全景':iso(s.left)+' 至 '+iso(s.left+s.span-1);
  const summary=[dates,isCustom()?'自訂展開':depthName(s.detail),s.mode==='current'?'更新網圖':'基準',s.query,s.filter?'原圖列名 '+s.filter.length+' 項':'',named('高亮',s.glow),named('篩選',s.pick),s.isolate?'只看高亮':'',s.links?'網圖連線':'',s.target].filter(Boolean).join(' · ');
  const {mode,detail,query,filter,left,span,only,target,three}=s;
  return {summary,settings:{display:{...s.display},guides:[...s.guides],folds:{...s.folds},labelWidth:L,mode,detail,query,filter,left,span,full,three,anchor:three?period().start:null,dates:s.dates,marker:s.marker,only,target,glow:[...s.glow],pick:[...s.pick],links:s.links,edit:s.edit,isolate:s.isolate,
   scrollTop:viewport.scrollTop,scrollLeft:viewport.scrollLeft}};
 }
 function restoreView(v){
  // Older views could store both a single area and a multi-select filter.
  if(v.zone&&!catalogue.options.includes(zoneToken(v.zone)))throw Error('本月沒有此工區，請選擇其他版面。');
  if(v.filter!==null&&(!Array.isArray(v.filter)||v.filter.some(k=>!options.includes(k))))
   throw Error('本月缺少已存工種，請重新設定。');
  if(v.target&&!validTarget(v.target))throw Error('本月沒有此里程碑。');
  if(!['baseline','current'].includes(v.mode)||![-1,0,1,2,3].includes(v.detail)||typeof v.query!=='string'||
   !Number.isFinite(v.left)||!Number.isFinite(v.span)||v.span<=0||v.three&&!d.window)
   throw Error('無法套用此時間範圍。');
  if(v.three&&v.dates){
   const {start,end}=v.dates;
   if(!Number.isFinite(dt(start))||!Number.isFinite(dt(end))||dt(start)>dt(end)||dt(start)<A||dt(end)>=B)
    throw Error('無法套用此日期範圍。')
  }
  const selection=readSelection(v);
  if(v.zone){
   if(selection.pick.some(isZone)&&!selection.pick.includes(zoneToken(v.zone)))
    throw Error('舊版面工區條件互相衝突，請重新選擇工區。');
   selection.pick=withZone(selection.pick,v.zone)
  }
  L=leftWidth(v.labelWidth);s.labelWidth=L;s.folds={...v.folds};
  Object.assign(s,{...selection,display:displayOptions(v.display),guides:readGuides(v.guides),extra:{},mode:v.mode,detail:v.detail,query:v.query,filter:v.filter,target:v.target||'',marker:validTarget(v.marker)?v.marker:'',only:!!v.only});
  $('search').value=s.query;
  syncTrades();
  if(v.three){
   threeMonths(v.dates);
   if(v.anchor&&Number.isFinite(dt(v.anchor)))windowAt(v.span,v.left+dt(period().start)-dt(v.anchor),true)
  }else if(v.full)windowAt(B-A,A,false);
  else windowAt(v.span,v.left,false);
  viewport.scrollTop=v.scrollTop||0;viewport.scrollLeft=v.scrollLeft||0;
 }
 $('saved-views').onclick=()=>{
  if(panel.open){panel.close();$('topic').setAttribute('aria-expanded','false')}
  window.ScheduleLayouts().open({page:'path',projects:[ref.id],capture:saveView,apply:restoreView});
 };
 // Use only source activities intersecting a painted interval. Split bars share IDs.
 function exportInfo(){
  const ids=new Set();
  for(const {b,a,t} of cards)for(const id of b.ids){
   const span=d.index[id]?.[s.mode];
   if(span&&dt(span[1])>=Math.max(a,s.left)&&dt(span[0])<=Math.min(t,s.left+s.span-1))ids.add(id)
  }
  return {ids,range:[s.left*day,(s.left+s.span-1)*day],full:[A*day,(B-1)*day],
   glow:!!focusIds,links:!!(s.links||s.target)}
 }
 function exportSummary(all){
  const rows=[['工程','月份','版本','模板','底圖','工區',modern?'工程總覽':'系統',modern?'施工分組':'樓層／工作面','工序','開始','完成','日曆天（含起訖）','完成筆數','作業數','進度 (%)','作業 ID']];
  const ids=all?null:exportInfo().ids;
  const zones=[...d.zones,extraNodes()].filter(Boolean);
  if(modern){
   const entries=new Map();
   for(const z of zones)for(const g of z.groups)for(const b of g.parts){
    const path=b.path||[g.name,b.lane,b.name];
    const key=JSON.stringify([z.name,...path]);
    if(!entries.has(key))entries.set(key,{z,path,ids:new Set()});
    for(const id of b.ids)if(!ids||ids.has(id))entries.get(key).ids.add(id)
   }
   for(const {z,path,ids:members} of entries.values()){
    if(!members.size)continue;
    const result=layout.summary(members,d.index),[start,end]=getPeriod(result)||[];
    rows.push([ref.id,ref.month,ref.version,'V'+d.revision+(d.preview?' 預覽':''),s.mode==='current'?'更新網圖':'獨立基準',
     z.name,path[0],path[1]||'',path.at(-1),start,end,start?dt(end)-dt(start)+1:null,result.done,members.size,
     result.pct==null?null:+result.pct.toFixed(2),result.ids.join('、')])
   }
   return rows
  }
  for(const z of zones)for(const g of z.groups)for(const b of g.parts){
   const keys=[...new Set(b.ids)].filter(id=>d.index[id]&&(!ids||ids.has(id)));
   if(!keys.length)continue;
   const tasks=keys.map(id=>d.index[id]),dates=tasks.map(getPeriod).filter(Boolean);
   const start=dates.map(v=>v[0]).sort()[0],end=dates.map(v=>v[1]).sort().at(-1);
   const done=tasks.filter(r=>r.status==='Completed').length;
   const progress=keys.length===b.ids.length?b.pct:keys.length===1?tasks[0].percent:null;
   rows.push([ref.id,ref.month,ref.version,'V'+d.revision+(d.preview?' 預覽':''),s.mode==='current'?'更新網圖':'獨立基準',
    z.name,g.name,b.lane,b.name,start,end,dates.length?dt(end)-dt(start)+1:null,done,keys.length,
    progress==null?null:+progress.toFixed(2),keys.join('、')])
  }
  return rows
 }
 function exportPlot(options){
  const saved=s,top=viewport.scrollTop,left=viewport.scrollLeft;
  s={...saved};
  try{
   if(options.all)Object.assign(s,{pick:[],extra:{},filter:null,isolate:false,query:'',only:false,three:false,dates:null});
   s.left=options.start/day;s.span=(options.end-options.start)/day+1;
   s.links=options.links;
   syncTrades();
   // Keep the original selection for "only highlights", even when hiding the paint.
   printing=options;
   if(s.links&&!s.target&&!allowedIds&&!focusIds)allowedIds=new Set(Object.keys(d.index));
   draw();
   if(!cards.length)throw Error('指定日期內沒有可列印的色帶，請調整時間或輸出範圍。');
   return {width:W,axisHeight,axis:$('axis').innerHTML,body:$('plot').innerHTML,cuts:[...cuts],
    note:$('caption').textContent,legend:$('legend').innerHTML}
  }finally{
   printing=null;s=saved;syncTrades();draw();
   viewport.scrollTop=top;viewport.scrollLeft=left
  }
 }
 window.chartExport={info:exportInfo,summary:exportSummary,print:exportPlot};
 window.chartState=s;
}

return {FRAME,tracePaths,timePathChart,pathLayout};
})();
