const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const R=require('../web/risk.js');
function matrix(points,mode='raw'){
 const board=vm.runInNewContext(fs.readFileSync(require.resolve('../web/board.js'),'utf8')+'\nBoard',{
  window:{ScheduleApp:{esc:String,content:{addEventListener(){}}}},ScheduleRisk:R
 });
 board.settings.mode=mode;
 return board.matrix(points);
}
function project(d,y,c=null,mode='raw'){
 const date=n=>new Date(Date.UTC(2026,10,30+n)).toISOString().slice(0,10);
 const m={id:'MS',history:[],display:{reference_date:date(d),current_date:date(y),schedule_variance_days:d-y},
  eot:c==null?{}:{days:c,net:d-y+c}};
 return R.project({id:'P',data_date:date(0),selected_ref:{month:'2026-11',version:1}},m,mode,false);
}
test('距目標日向右減少，預測天數向上增加，提前量保留',()=>{
 const html=matrix([project(1000,1100),project(600,580),project(600,600)]);
 const points=[...html.matchAll(/data-target="(.*?)" data-forecast="(.*?)" cx="(.*?)" cy="(.*?)"/g)].map(m=>m.slice(1).map(Number));
 assert.deepEqual(points.map(p=>p.slice(0,2)),[[1000,1100],[600,580],[600,600]]);
 assert.ok(points[0][2]<points[1][2]&&points[1][3]>points[2][3]);
 for(const word of ['距原目標日','距預測完成日','正常','提前或如期','落後','明顯落後','每月需追趕超過 5 天','今日到期','逾期','未完成'])assert.ok(html.includes(word));
 assert.doesNotMatch(html,/落後量|data-trial/);
});
test('如期及恰好每月追趕五天均落在含等號一側',()=>{
 for(const [x,y,level] of [[600,600,'正常'],[600,700,'落後'],[600,701,'明顯落後'],[0,80,'今日到期'],[-10,80,'逾期']]){
  const p=project(x,y);
  assert.equal(p.level,level);
  const html=matrix([p]);
  assert.ok(html.includes('data-target="'+x+'"'));
  assert.doesNotMatch(html,/NaN|Infinity/);
 }
});
test('試算只改縱座標，無展延資料仍顯示原始預測',()=>{
 const p=project(1000,1100,80,'net');
 assert.match(matrix([p],'net'),/data-trial="1020"/);
 assert.match(matrix([p],'net'),/data-target="1000" data-forecast="1100"/);
 assert.doesNotMatch(matrix([p]),/data-trial/);
 const html=matrix([project(1000,1100,null,'net')],'net');
 assert.doesNotMatch(html,/data-trial/);
 assert.match(html,/data-forecast="1100"/);
 assert.match(matrix([project(70,40,80,'net')],'net'),/data-trial="-40"/);
});
test('缺日期不以零代替，已完成不列入',()=>{
 const p=project(100,100);
 assert.match(matrix([{...p,done:true}]),/無未完成工程/);
 for(const [patch,reason] of [[{date:null},'缺資料日'],[{d:null},'缺目標日'],[{display:{}},'缺預測完成日']]){
  const html=matrix([{...p,...patch}]);
  assert.ok(html.includes(reason));
  assert.doesNotMatch(html,/data-target/);
 }
});
