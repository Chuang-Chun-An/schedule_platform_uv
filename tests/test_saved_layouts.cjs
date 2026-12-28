const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm'),fs=require('node:fs');
const window={};
vm.runInNewContext(fs.readFileSync(require.resolve('../web/saved-layouts.js'),'utf8'),{window});
const {library}=window.ScheduleLayouts();
const entry={summary:'自訂日期',settings:{filters:{wbs:'05.1',search:'支撐',start:'2026-01-01',end:'2026-07-31'}}};
function memory(){
 const map=new Map();
 return {getItem:key=>map.get(key),setItem:(key,value)=>map.set(key,value)};
}
test('版面以標案組合與頁面區分，重開仍可讀取條件',()=>{
 const disk=memory(),a=library('query',['A','B'],disk);
 a.write('  我的查詢 ',entry);
 assert.equal(library('query',['A','B'],disk).read()[0].name,'我的查詢');
 assert.equal(library('query',['B','A'],disk).read()[0].settings.filters.search,'支撐');
 assert.equal(library('path',['A','B'],disk).read().length,0);
 assert.equal(library('query',['A'],disk).read().length,0);
});
test('重名、空白及舊分頁不覆蓋，確認後可更新及刪除',()=>{
 const a=library('path',['A'],memory());
 assert.throws(()=>a.write('   ',entry));
 a.write('一',entry);a.write('二',entry);
 assert.throws(()=>a.write('一',entry),/同名/);
 const original=a.read()[1];
 a.write('一',{summary:'全部',settings:{filter:[]}},original);
 assert.throws(()=>a.write('一',null,original),/分頁/);
 assert.equal(a.read()[1].settings.filter.length,0);
 a.write('一',null,a.read()[1]);assert.equal(a.read().length,1);
 assert.equal(a.read()[0].name,'二');
});
test('拒絕寫入或資料損壞時保留原記錄',()=>{
 const disk=memory(),a=library('query',['A'],disk);
 a.write('原版',entry);
 disk.setItem=()=>{throw Error('quota')};
 assert.throws(()=>a.write('新版',entry),/quota/);
 assert.equal(a.read().length,1);
 disk.getItem=()=>'{}';
 assert.throws(()=>a.write('新版',entry),/保留/);
});
