const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const script=fs.readFileSync(path.join(__dirname,'../web/construction.js'),'utf8');

function host({milestoneOnly=false,offline=false,reports=[],wrong=false}={}){
 const state={view:'time-path',section:'construction',project:'P1',month:'2026-09',version:2,context:{months:['2026-09','2026-10']}};
 const requests=[],writes=[];
 const api=async url=>{
  requests.push(url);
  if(url.startsWith('/api/construction-reports?'))return {project:'P1',reports,milestoneOnly,editable:true};
  return {ref:{id:'P1',month:'2026-09',version:wrong?1:2,baseline_file:'P1-0.xlsx'},
   zones:[{name:'測試站',groups:[{name:'開挖',parts:[
    {name:'北區',lane:'作業面',ids:['a','b'],done:0,pct:24.25,baseline:['2026-07-03','2026-07-05'],current:['2026-09-05','2026-09-07']},
    {name:'新工作',ids:['c'],done:0,pct:null,baseline:null,current:['2026-09-07','2026-09-08']}
   ]}]}]};
 };
 const window={OfflineSchedule:offline,ScheduleApp:{state,api,params:q=>new URLSearchParams(q).toString(),post:(url,body)=>writes.push(body)}};
 vm.runInNewContext(script,{window});
 return {load:window.ConstructionReports.load,requests,writes,state};
}

test('只複製選定月版施工作業，無基準者留白',async()=>{
 const {load,requests}=host();
 const data=await load(),[first,next]=data.example.zones[0].groups[0].items;
 assert.match(requests[1],/month=2026-09&version=2/);
 assert.equal(first.bs,'2026-07-03');
 assert.equal(first.pct,24.3);
 assert.equal(first.ids,undefined);
 assert.equal(next.bs,'');
 assert.equal(next.be,'');
 assert.equal(next.pct,'');
 assert.equal(next.start,'2026-09-07');
});

test('核定修正網圖僅有里程碑時不得代用 0 版，版次不符不得帶入',async()=>{
 const data=await host({milestoneOnly:true}).load();
 assert.equal(data.example.zones[0].groups[0].items[0].bs,'');
 const invalid=await host({wrong:true}).load();
 assert.equal(invalid.example,null);
 assert.match(invalid.message,/版次不符/);
});

test('既有報告無需讀取網圖，切換工程或離線後不可寫入',async()=>{
 const {load,requests,state,writes}=host({reports:[{id:'r',revision:3}]});
 const data=await load();
 assert.equal(requests.length,1);
 data.write('update',data.reports[0]);
 assert.equal(writes[0].revision,3);
 state.project='P2';
 assert.throws(()=>data.write('delete',data.reports[0]));
 assert.equal(writes.length,1);
 const offline=await host({offline:true}).load();
 assert.equal(offline.editable,false);
 assert.throws(()=>offline.write('create',{}));
});
