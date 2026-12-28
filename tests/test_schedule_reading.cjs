const {test}=require('node:test');
const assert=require('node:assert/strict');
const R=require('../web/schedule-reading.js');
const f={range:'three',start:'2026-11-01',end:'2027-01-31'};
const activity=(id,extra={})=>({id,name:id,wbs:'05.1',start:'2026-11-30',finish:'2026-12-27',has_baseline:true,
 baseline_start:'2025-02-04',baseline_finish:'2025-03-03',milestone_tags:['MS1','MS2'],crew:'支撐',status:'Not Started',total_float:-3,...extra});

test('A7 and A5 share identical query fixture boundaries, WBS, keyword and unknown-date semantics',()=>{
 const fixture=require('./fixtures/schedule_query.json');
 for(const c of fixture.cases){const q=c.query,f={range:q.start?'custom':'all',wbs:q.wbs,status:q.status,search:q.keyword,start:q.start,end:q.end};
  assert.deepEqual(R.select(fixture.activities,f).items.map(a=>a.id),c.ids);
 }
});

test('shared row model and distinct date markers preserve source evidence, including coincident dates',()=>{
 const a=activity('A',{actual_start:'2026-11-10',remaining_start:'2026-11-15',remaining_finish:'2026-12-27',remaining_source:'fixture:verified'});
 assert.equal(R.rowModel(a,null).remaining,null);
 assert.equal(R.rowModel(a,'2026-11-15').remaining.end,'2026-12-27');
 assert.equal(R.rowModel(a,'2026-11-15').actual.point,true);
 for(const key of ['remaining_start','remaining_finish','remaining_source'])assert.equal(R.rowModel({...a,[key]:null},'2026-11-15').remaining,null);
 assert.deepEqual(R.dateMarkers({data_date:null,source_date:'2026-11-30'},f).map(x=>x.kind),['source']);
 const markers=R.dateMarkers({data_date:'2026-11-30',source_date:'2026-11-30'},f);
 assert.deepEqual(markers.map(x=>x.label),['Data Date','來源檔日期']);assert.equal(markers[0].left,markers[1].left);
 assert.equal(markers[0].left,29/92);
 assert.equal(R.dateMarkers({data_date:'2026-02-30',source_date:'2025-01-01'},f).length,0);
});

test('next important milestone follows saved project policy and never manufactures a missing candidate',()=>{
 const activities=[activity('past',{finish:'2026-11-01'}),activity('done',{status:'Completed'}),activity('start',{start:'2026-12-01',finish:null}),activity('next',{finish:'2026-11-30'}),activity('unknown',{start:null,finish:null})];
 const d={source_date:'2026-11-30',activities,milestones:activities.map(a=>({id:a.id,label:a.id}))};
 assert.equal(R.nextMilestone(d).activity.id,'next');
 assert.equal(R.nextMilestone({...d,milestones:[{id:'start'}]}).activity.id,'start');
 assert.equal(R.nextMilestone({...d,milestones:[{id:'done'},{id:'unknown'},{id:'past'},{id:'missing'}]}),null);
 assert.equal(R.nextMilestone({...d,source_date:null}),null);
});

test('V2 projection controls sign while source dates and selected membership stay intact',()=>{
 const rows=[activity('A'),activity('B',{baseline_finish:'2027-01-01'}),activity('C',{has_baseline:false})];
 const projected=rows.map((a,i)=>({...a,display:{contract_id:'v2-negative-delay',comparison_endpoint:'finish',current_date:a.finish,reference_date:a.baseline_finish,schedule_variance_days:[-664,5,null][i]}}));
 assert.deepEqual(R.select(rows,f).items.map(a=>a.id),R.select(projected,f).items.map(a=>a.id));
 assert.equal(R.comparison(projected[0]).days,-664);
 const s=R.summarize(projected,f);
 assert.equal(s.later,1);assert.equal(s.earlier,1);assert.equal(s.noBaseline,1);assert.equal(s.unknown,1);
 assert.equal(s.problems[0].maxDays,664);
 assert.equal(projected[0].finish,rows[0].finish);assert.equal(projected[0].total_float,-3);
});

test('inclusive overlap, single date, missing dates, exact tag and WBS branch',()=>{
 const rows=[activity('A'),activity('B',{wbs:'05.10',milestone_tags:['MS1A']}),
  activity('C',{start:null,finish:f.start,wbs:'05.1.2'}),activity('D',{start:null,finish:null}),
  activity('E',{start:'2027-01-31',finish:'2027-02-02'})];
 assert.deepEqual(R.select(rows,{...f,milestone:'MS1',wbs:'05.1'}).items.map(a=>a.id),['A','C','E']);
 assert.equal(R.select(rows,{...f,range:'all'}).items.length,5);
 assert.equal(R.select(rows,{...f,range:'milestone'}).items.length,0);
 assert.match(R.select(rows,{...f,range:'milestone'}).prompt,/請選擇/);
 assert.equal(R.select(rows,{...f,range:'milestone',milestone:'MS1A'}).items[0].id,'B');
 assert.throws(()=>R.select(rows,{...f,end:'2026-02-30'}),/日期範圍/);
});
test('secondary filters intersect and null Float is never zero',()=>{
 const rows=[activity('A'),activity('B',{crew:'別組'}),activity('C',{total_float:null}),activity('D',{total_float:0})];
 assert.deepEqual(R.select(rows,{...f,crew:'支撐',risk:'negative',search:'a',status:'Not Started'}).items.map(a=>a.id),['A']);
 assert.deepEqual(R.select(rows,{...f,risk:'near'}).items.map(a=>a.id),['D']);
});
test('expanding and returning the axis never changes membership or all-result summaries',()=>{
 const rows=Array.from({length:133},(_,i)=>activity('A'+i));
 const selected=R.select(rows,f).items,ids=selected.map(a=>a.id);
 const narrow=R.axis(selected,f,'query'),wide=R.axis(selected,f,'comparison');
 assert.equal(narrow.start,f.start);assert.ok(wide.start<'2025-02-04');
 assert.equal(R.geometry(R.baseline(rows[0]),narrow).kind,'before');
 assert.equal(R.geometry(R.baseline(rows[0]),wide).kind,'visible');
 assert.deepEqual(selected.map(a=>a.id),ids);assert.deepEqual(R.axis(selected,f,'query'),narrow);
 const summary=R.summarize(selected,f);assert.equal(summary.total,133);assert.equal(summary.baselineOutside,133);
 assert.equal(summary.groups.get('05.1').count,133);assert.equal(summary.later,133);
 assert.equal(selected.slice(100,200).length,33);assert.equal(summary.groups.get('05.1').count,133);
});
test('clipping is explicit and known intervals use inclusive geometry',()=>{
 const axis={start:'2026-11-01',end:'2026-11-30'};
 const clipped=R.geometry(R.interval('2026-10-01','2026-12-01'),axis);
 assert.equal(clipped.clipLeft,true);assert.equal(clipped.clipRight,true);assert.equal(clipped.width,1);
 assert.equal(R.geometry(R.interval('2026-12-01',null),axis).kind,'after');
 assert.equal(R.geometry(null,axis).kind,'unknown');
});
test('start milestones compare starts and unknown values never become zero',()=>{
 const rows=[activity('M',{start:'2026-11-01',finish:null,baseline_start:'2026-11-03',baseline_finish:null}),
 activity('N',{has_baseline:false,baseline_start:null,baseline_finish:null}),activity('U',{baseline_finish:null})];
 assert.deepEqual(R.comparison(rows[0]),{kind:'start',days:-2,current:'2026-11-01',baseline:'2026-11-03'});
 const summary=R.summarize(rows,f);assert.equal(summary.earlier,1);assert.equal(summary.unknown,2);assert.equal(summary.same,0);assert.equal(summary.noBaseline,1);
});
test('Actual only uses known dates; Remaining requires every piece of provenance',()=>{
 const a=activity('A',{actual_start:'2026-11-28',remaining_duration:20,remaining_start:'2026-12-01',remaining_finish:'2026-12-20',remaining_source:'測試資料來源'});
 assert.equal(R.actual(a).point,true);assert.equal(R.actual(a).end,a.actual_start);
 assert.equal(R.remaining(a,null),null);assert.equal(R.remaining(a,'2026-11-30').end,'2026-12-20');
 for(const field of ['remaining_start','remaining_finish','remaining_source'])assert.equal(R.remaining({...a,[field]:null},'2026-11-30'),null);
 assert.equal(R.remaining({...a,remaining_finish:'2026-11-01'},'2026-11-30'),null);
 assert.equal(R.actual({...a,actual_finish:'2026-12-01'}).point,false);
});

test('upstream joins both directions, handles cycles, truncation and exact project scope',()=>{
 const row=(id,extra={})=>activity(id,{ref:{project_id:'P'},milestone_tags:[],...extra});
 const rows=[row('M',{predecessors:'A: FS, B: SS -2, C: F'}),row('A',{predecessors:'D: FF 3',milestone_tags:['MS1']}),
    row('B',{predecessors:'D: SF'}),row('C',{successors:'M: FS',milestone_tags:['MS10']}),
    row('D',{predecessors:'A: FS',start:'2020-05-01',finish:'2020-12-02'}),row('X',{total_float:-100}),
    row('D',{ref:{project_id:'OTHER'},successors:'M: FS'})];
 const targets=[{key:'P/M',project:'P',id:'M',tag:'MS1'}];
 const query={...f,range:'network',target:'P/M',milestone:'MS1'};
 const result=R.select(rows,query,targets);
 assert.deepEqual(result.items.map(x=>x.id),['M','A','B','C','D']);
 assert.equal(result.network.damaged,1);
 assert.deepEqual(R.select(rows,{...query,branch:'tagged'},targets).items,[rows[1]]);
 assert.deepEqual(R.select(rows,{...query,branch:'other',search:'D'},targets).items,[rows[4]]);
 assert.equal(R.select(rows,{...query,target:'other'},targets).items.length,0);
 assert.ok(R.select(rows,query,[{...targets[0],id:'unknown'}]).prompt);
 assert.equal(R.usesWindow(query),false);
});

test('FS, FF, SS and SF use the proper date boundary and signed lag',()=>{
 const before=activity('A',{start:'2026-11-01',finish:'2026-11-10'});
 const after=activity('B',{start:'2026-11-11',finish:'2026-11-15'});
 for(const [type,lag] of [['FS',0],['SS',10],['FF',5],['SF',15]]){
  assert.equal(R.linkGap(before,after,type,lag).gap,0);
 }
 assert.equal(R.linkGap(before,{...after,start:'2026-11-08'},'FS',-3).gap,0);
 assert.equal(R.linkGap(before,{...after,start:null},'FS',0).gap,null);
 assert.equal(R.linkGap(before,after,'FS',0.5).gap,null);
 assert.equal(R.linkGap({...before,actual_finish:'2026-11-09'},after,'FS',0).gap,1);
});
test('trace from a finish milestone preserves parallel paths, shortest gaps and unknowns',()=>{
 const make=(id,finish,predecessors)=>activity(id,{start:'2035-06-01',finish,predecessors});
 const end={...make('MS.6','2035-10-04','A: FS, B: FS 90, C: FS, D: FS, E: FS'),start:null,is_milestone:true};
 const a=make('A','2035-10-04','F: FS'),b=make('B','2035-07-06','F: FS -2');
 const c=make('C','2035-10-02','G: FS'),d=make('D',null,''),e=make('E','2035-10-05','');
 const ancestor=make('F','2035-05-31',''),g=make('G','2035-05-30','');
 const tasks=[end,a,b,c,d,e,ancestor,g];
 const targets=[{key:'M',id:end.id,tag:'MS6'}];
 const q={range:'critical',target:'M'};
 const result=R.select(tasks,q,targets);
 assert.deepEqual(result.items,[end,a,b,ancestor]);
 assert.equal(result.network.distance.get(g),3);
 assert.equal(result.network.minGap,2);
 assert.deepEqual(R.select(tasks,{...q,range:'network',branch:'nearest'},targets).items,[c]);
 assert.deepEqual(R.select(tasks,{...q,range:'network',branch:'secondary'},targets).items,[c,g]);
 assert.deepEqual(R.select(tasks,{...q,range:'network',branch:'waiting'},targets).items,[d,e]);
 assert.deepEqual(R.select(tasks,{...q,range:'network',branch:'gap:2'},targets).items,[c]);
});
