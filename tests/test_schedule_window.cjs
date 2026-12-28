const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const window={};
vm.runInNewContext(fs.readFileSync(__dirname+'/../web/schedule-window.js','utf8'),{window});
const make=tree=>window.ScheduleWindow(tree,node=>node.w?25:18);
test('交錯階層的累計高度、首尾、定位、展開順序及鍵盤邊界',()=>{
 const v=make([{w:{}},{r:{index:20}},{w:{}},{w:{}},{r:{index:0}}]);
 assert.equal(v.count,2);assert.equal(v.total,111);
 assert.equal(v.range(43,32,0).before,43);
 assert.equal(v.range(93,18,0).after,0);
 assert.equal(v.reveal(0,0,40),71);
 assert.equal(v.reveal(20,71,40),25);
 assert.equal(v.reveal(20,10,40),10);
 assert.equal(v.adjacent(-1,1,0,40),20);
 assert.equal(v.adjacent(20,1,0,40),0);
 assert.equal(v.adjacent(0,-1,71,40),20);
 assert.equal(v.adjacent(0,1,71,40),undefined);
 assert.equal(make([{w:{}}]).adjacent(-1,1,0,40),undefined);
 assert.equal(make([]).range(0,500).to,0);
});
test('萬筆捲動視窗的總高度不變，僅含鄰近範圍',()=>{
 const v=make(Array.from({length:10000},(_,index)=>({r:{index}})));
 for(const y of [0,1,200*18,77555,179500,0]){
  const a=v.range(y,500);
  assert.ok(a.to-a.from<=65);
  assert.ok(a.before<=y&&v.total-a.after>=y+500);
  assert.equal(a.before+(a.to-a.from)*18+a.after,180000)
 }
});
