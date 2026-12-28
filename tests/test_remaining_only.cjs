const test=require('node:test'),assert=require('node:assert/strict'),R=require('../web/schedule-reading.js');
test('剩餘期間使用來源排程，原始開工日僅置於預設收合說明',()=>{
 const a={id:'T',name:'導溝',status:'In Progress',source_actual_start:'2026-06-10',
  actual_start:null,actual_finish:null,start:'2026-04-30',finish:'2026-05-20',
  remaining_start:'2026-04-30',remaining_finish:'2026-05-20',remaining_source:'test.xer'};
 assert.equal(R.actual(a),null);
 assert.deepEqual(R.current(a),R.remaining(a,'2025-05-31'));
 assert.equal(R.dateNotes([{id:'normal'}],String),'');
 const caption=R.dateNotes([a],String);
 assert.match(caption,/排程日期說明.*2026-06-10.*2026-04-30.*2026-05-20/);
 assert.doesNotMatch(caption,/ open|異常/);
});
