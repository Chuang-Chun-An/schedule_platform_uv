const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const ctx=vm.createContext({window:{},console});
for(const file of ['schedule-reading','time-path-view','schedule-facets'])
 vm.runInContext(fs.readFileSync(path.join(__dirname,'../web',file+'.js'),'utf8'),ctx);
const F=ctx.window.ScheduleFacets;
const token=(kind,value)=>JSON.stringify([kind,value]);
function fixture(ids=['P']){
 const d={id:ids[0],groups:[],activities:[]},charts=new Map();
 for(const pid of ids){
  const ref={project_id:pid,month:'2026-11',version:1};
  d.groups.push(ref);
  const index={};
  for(const [id,name] of [['A','平頂水泥砂漿粉刷'],['B','門框安裝'],['C','門扇安裝'],['M','[Y01]交付'],['X','模板外文件']]){
   const wbs='05.001';
   index[id]={name,wbs};
   d.activities.push({id,name,ref,wbs:ids.length>1?pid+'.'+wbs:wbs,start:'2026-11-12',finish:'2026-11-14',
    predecessors:id==='B'?'A: FS, C: SS -2':'',successors:id==='A'?'B: FS':''});
  }
  const zone=(name,ids)=>({name,kind:'station',groups:[{name:'一般裝修',parts:[{ids,lane:'月台層',name:'裝修'}]}]});
  charts.set(pid,{ref:{...ref,id:pid},zones:[zone('Y01 甲',['A','B']),zone('Y02 乙',['C'])],index,template:{interfaces:[{id:'M'},{id:'absent'}]}});
 }
 return {d,charts};
}
const names=rows=>Array.from(rows,a=>a.id);
const resolve=(cat,values)=>F.resolve(cat,F.selection(cat,values));
test('A5 reads actual time-path facets, union within a dimension, intersection across dimensions',()=>{
 const {d,charts}=fixture(),cat=F.build(d,charts);
 const zones=[token('工區','Y01 甲'),token('工區','Y02 乙')];
 const doors=[token('裝修工種','門框安裝'),token('裝修工種','門扇安裝')];
 const model=resolve(cat,{pick:zones,glow:doors});
 assert.deepEqual(names(d.activities.filter(model.accept)),['A','B','C','M']);
 assert.deepEqual(names(model.glow),['B','C']);
 const isolated=resolve(cat,{pick:zones.slice(0,1),glow:doors,isolate:true});
 assert.deepEqual(names(d.activities.filter(isolated.accept)),['B']);
 const chart=charts.get('P'),reference=ctx.window.TimePathView.pathLayout().catalogue(chart.zones,chart.index,chart.template.interfaces);
 assert.deepEqual(names(cat.matches([...zones,...doors])),Array.from(reference.matches([...zones,...doors])));
});
test('full project search includes omitted undated tasks, WBS and case-insensitive IDs',()=>{
 const {d,charts}=fixture();delete d.activities[4].start;delete d.activities[4].finish;
 const cat=F.build(d,charts);
 assert.deepEqual(names(cat.search(' x ')),['X']);
 assert.deepEqual(names(cat.search('模板外')),['X']);
 assert.equal(cat.search('05.001').size,5);
 const f=resolve(cat,{query:'模板外',pick:[token('工區','Y01 甲')]});
 assert.equal(f.hits.size,1);assert.equal(d.activities.filter(f.accept).length,0);
 assert.equal(resolve(cat,{query:'不存在'}).hits.size,0);
 assert.equal(cat.search('  '),null);
});
test('cross-project nodes with identical IDs and predecessor links stay separate',()=>{
 const {d,charts}=fixture(['P','Q']),cat=F.build(d,charts);
 assert.equal(cat.nodes.size,4);assert.equal(cat.nodeKeys.length,2);
 const f=resolve(cat,{pick:[token('交付與施工節點','P / M')]});
 assert.deepEqual(d.activities.filter(f.accept).map(a=>a.ref.project_id),['P']);
 const edges=cat.relations(new Set(d.activities)).edges;
 assert.equal(edges.length,4);
 assert.ok(edges.every(e=>e.before.ref===e.after.ref));
 assert.equal(cat.relations(new Set([d.activities[0],d.activities[6]])).edges.length,0);
 assert.equal(edges.filter(e=>e.type==='SS'&&e.lag===-2&&e.from.side==='開始').length,2);
});
test('missing template retains search and invalid saved conditions fail explicitly',()=>{
 const {d}=fixture(),cat=F.build(d,new Map());
 assert.equal(cat.errors.length,1);assert.equal(cat.search('門').size,2);
 assert.equal(d.activities.filter(resolve(cat,{}).accept).length,5);
 assert.throws(()=>F.selection(cat,{glow:[token('工種','裝修')]}),/本月缺少/);
 assert.equal(F.selection(cat,{isolate:true}).isolate,false);
 assert.equal(F.selection(cat,{pick:[token('工種','裝修')]},false).pick.length,0);
});
test('version mismatches cannot silently use other time-path revisions',async()=>{
 const {d,charts}=fixture(),chart=charts.get('P');
 ctx.window.ScheduleApp={params:r=>new URLSearchParams(r).toString(),api:async()=>chart};
 assert.equal(await F.fetchChart(d.groups[0]),chart);
 for(const mismatch of [{version:2},{month:'2026-10'},{project_id:'Q'}]){
  const r=await F.fetchChart({...d.groups[0],...mismatch});
  assert.match(r.unavailable,/版本不符/);
 }
});

test('shared panel escapes node names and edits highlights and filters independently',()=>{
 const {d,charts}=fixture();
 d.activities[3].name='<交付>';
 const cat=F.build(d,charts),s=F.selection(cat,{});
 const html=cat.layout.facetPanel(cat,id=>cat.nodes.get(id).row,x=>String(x).replaceAll('<','&lt;').replaceAll('>','&gt;'),'a5-');
 assert.match(html,/&lt;交付&gt;/);assert.doesNotMatch(html,/<交付>/);
 assert.match(html,/當期缺漏/);assert.match(html,/id="a5-allNodes"/);
 s.glow=cat.layout.tokens(cat.layout.rowsOf(cat.nodeKeys));
 s.edit='pick';
 const zone=token('工區','Y01 甲');
 s.pick=cat.layout.tokens(cat.layout.rowsOf([zone]));
 assert.equal(s.pick[0],zone);
 s.pick=cat.layout.tokens([]);
 assert.equal(s.pick.length,0);assert.deepEqual(Array.from(s.glow),Array.from(cat.nodeKeys));
});

const rule=(field,values,op='符合',join='AND')=>JSON.stringify([field,values,op,join]);
test('P6 conditions use AND before OR, retain order, and support repeated fields and exclusion',()=>{
 const {d,charts}=fixture();
 const cat=F.build(d,charts);
 const pick=[rule('作業 ID',['x'],'等於'),rule('工區',['Y01 甲','Y02 乙'],'符合','OR'),rule('作業名稱',['安裝'],'包含'),rule('作業名稱',['門扇'],'不包含')];
 const restored=F.selection(cat,JSON.parse(JSON.stringify({pick})));
 assert.deepEqual(Array.from(restored.pick),pick);
 assert.deepEqual(names(cat.evaluate(restored.pick)),['B','X']);
 assert.deepEqual(names(cat.evaluate([rule('工區',['Y01 甲'],'不符合')])),['C','X']);
 assert.throws(()=>F.selection(cat,{pick:[rule('工區',['失效'])]}),/本月缺少/);
 assert.throws(()=>F.selection(cat,{pick:[rule('作業名稱',[' '],'包含')]}),/本月缺少/);
 assert.throws(()=>F.selection(cat,{pick:[rule('作業 ID',['x'],'等於','XOR')]}),/本月缺少/);
});
test('WBS follows exact segments, statuses and milestones match raw records without a template',()=>{
 const {d}=fixture();
 const [a,b,c,m,x]=d.activities;
 a.wbs='05.1.2';b.wbs='05.10';c.wbs='05.1';m.wbs='01.1';x.wbs='05.1.2';
 a.status='In Progress';b.status='In Progress';c.status='Not Started';m.is_milestone=true;
 const cat=F.build(d,new Map());
 const model=resolve(cat,{pick:[token('WBS','05.1')],glow:[token('工項狀態','進行中')]});
 assert.deepEqual(names(d.activities.filter(model.accept)),['A','C','X']);
 assert.deepEqual(names(model.glow),['A','B']);
 assert.deepEqual(names(cat.evaluate([token('工項狀態','重要里程碑')])),['M']);
 assert.deepEqual(names(cat.evaluate([token('工項狀態','進行中'),token('工項狀態','未開始')])),['A','B','C']);
 assert.deepEqual(names(d.activities.filter(resolve(cat,{pick:[token('WBS','05.1')],glow:[token('工項狀態','進行中')],isolate:true}).accept)),['A']);
});
test('cross-project WBS and OR branches keep the right source rows',()=>{
 const {d,charts}=fixture(['P','Q']),cat=F.build(d,charts);
 const actual=cat.evaluate([rule('WBS',['P.05']),rule('交付與施工節點',['Q / M'],'符合','OR')]);
 assert.deepEqual(Array.from(actual,a=>a.ref.project_id+'/'+a.id),['P/A','P/B','P/C','P/M','P/X','Q/M']);
});

test('單標查詢與圖面雙向延續條件，分開縮放與月報日期',()=>{
 const d={id:'P',window:{start:'2026-12-01',end:'2027-02-28'}};
 const selection={pick:[token('WBS','05')],glow:[token('工區','Y01 甲')],edit:'pick',links:true,isolate:true,query:'裝修'};
 const local={month:'2026-11',three:true,span:38,left:20400,mode:'current',detail:2};
 const common=F.captureReading('P',{range:'three',crew:'A'},selection);
 const chart=F.toChart(common,local,'2026-11');
 assert.equal(chart.span,38);
 assert.equal(chart.detail,2);
 assert.equal(chart.links,true);
 assert.equal(chart.isolate,true);
 assert.equal(chart.query,'裝修');
 assert.equal(chart.pick[0],selection.pick[0]);
 assert.equal(F.toChart(common,local,'2026-12').span,0);
 const back=F.fromChart('P',chart);
 assert.equal(back.selection.glow[0],selection.glow[0]);
 assert.equal(F.toQuery(back,d).start,'2026-12-01');
 assert.equal(F.toQuery(back,d).crew,'A');
 assert.equal(back.span,undefined);
 const dates={start:'2026-12-10',end:'2027-01-08'};
 const custom=F.fromChart('P',{...chart,dates});
 assert.equal(F.toQuery(custom,d).end,'2027-01-08');
 assert.equal(F.toChart(custom,{...local,dates},'2026-12').span,38);
 const critical=F.captureReading('P',{range:'critical',target:'P/MS.1A'},selection);
 const path=F.toChart(critical,local,'2026-12');
 assert.equal(path.target,'MS.1A');
 assert.equal(path.three,false);
 assert.equal(path.only,true);
 assert.equal(F.toQuery(F.fromChart('P',path),d).target,'P/MS.1A');
 const cleared=F.fromChart('P',{...path,query:'',pick:[],glow:[],target:'',extra:{}});
 assert.equal(cleared.range,'all');
 assert.equal(cleared.selection.pick.length,0);
 assert.equal(F.toQuery(cleared,d).crew,'');
});

test('移除個人備忘並保留工班及來源浮時條件，僅高亮不減少筆數',()=>{
 const {d,charts}=fixture();
 const a=d.activities[0];
 Object.assign(a,{note:'待協調 abc',crew:'甲班',total_float:-3});
 const cat=F.build(d,charts);
 for(const t of [token('來源浮時','負浮時'),token('工班分配','甲班')]){
  const r=resolve(cat,{glow:[t]});
  assert.deepEqual(names(r.glow),['A']);
  assert.equal(d.activities.filter(r.accept).length,d.activities.length);
  assert.deepEqual(names(d.activities.filter(resolve(cat,{pick:[t]}).accept)),['A']);
 }
 for(const old of [token('備忘狀態','有備忘'),token('備忘狀態','無備忘'),JSON.stringify(['個人備忘',['ABC'],'包含','AND'])]){
  assert.equal(cat.valid(old),false);
  const s=F.selection(cat,{pick:[old,token('工班分配','甲班')],glow:[old],isolate:true});
  assert.deepEqual([...s.pick],[token('工班分配','甲班')]);
  assert.equal(s.glow.length,0);assert.equal(s.isolate,false);
 }
});
