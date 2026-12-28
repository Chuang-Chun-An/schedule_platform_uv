const {test}=require('node:test');
const assert=require('node:assert/strict');
const {apply,reader}=require('../web/offline-delta.js');

test('reader patches preserve order and own keys without mutating earlier months',()=>{
 const rows=[{id:'old'},{id:'__proto__',done:false},{id:'a'}];
 const edits=JSON.parse('{"__proto__":[1,{"done":[0,true]},[]],"new":[0,{"id":"new"}]}');
 const next=apply(rows,[3,['a','__proto__','new'],edits]);
 assert.deepEqual(next,[{id:'a'},{id:'__proto__',done:true},{id:'new'}]);
 assert.equal(rows[1].done,false);
 assert.equal({}.done,undefined);
 assert.deepEqual(apply([1,2],[2,1,{0:[0,null]}]),[null]);
 assert.deepEqual(apply([0],[4,[false]]),[0,false]);
 assert.deepEqual(Object.keys(apply({a:1,b:2,c:3},[1,{},['c'],['b','a']])),['b','a']);
});

test('isolated cache on month switch and missing reference',async()=>{
 const data={jan:{tasks:[1]},mar:{$base:'jan',patch:[1,{tasks:[4,[2]]},[]]},bad:{$base:'bad',patch:null}};
 const get=reader(async k=>data[k]);
 (await get('jan')).tasks.push(3);
 assert.deepEqual(await get('mar'),{tasks:[1,2]});
 (await get('mar')).tasks.push(4);
 assert.deepEqual(await get('jan'),{tasks:[1]});
 await assert.rejects(get('bad'),/參照/);
});
