const test=require('node:test');
const assert=require('node:assert/strict');
const compare=require('../web/offline-comparison.js');

test('離線任選版次保留變動方向、缺值及里程碑端點',()=>{
 const a={id:'a',name:'端點',finish:'2026-11-12',total_float:-14,percent:60,milestone_tags:['MS1']};
 const prior={month:'2026-10',version:2,activities:[a,{id:'removed'}, {id:'same'}]};
 const current={activities:[{...a,finish:'2026-11-15',total_float:null,percent:65},
  {id:'added'}, {id:'same'}]};
 const summary={summary:{},milestones:[{id:'a',display:{comparison_endpoint:'finish',current_date:'2026-11-15'}}]};
 const data=compare(summary,current,prior,['finish','total_float','percent','milestone_tags']);
 assert.deepEqual(data.comparison.summary,{comparable:true,added:1,removed:1,changed:1,unchanged:1});
 const changed=data.comparison.activities[0];
 assert.equal(changed.display.finish_change_days,-3);
 assert.equal(changed.float_change,null);
 assert.equal(changed.percent_change,5);
 assert.deepEqual(changed.changed_fields,['finish','total_float','percent']);
 assert.equal(data.previous_version,2);
 assert.equal(data.milestones[0].display.monthly_change_days,-3);
 assert.equal(prior.activities[0].finish,'2026-11-12');
});
