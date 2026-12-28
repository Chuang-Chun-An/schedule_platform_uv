const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../web/integrated.js'),'utf8');
function setup(storage){
 const state={role:'viewer',context:{mode:'local-excel'},filters:{}};
 const input={value:'=測試'};
 const app={state,$:()=>input,closeDrawer(){},notice(){}};
 const window={ScheduleApp:app,ScheduleView:{renderChart(){}}};
 vm.runInNewContext(source,{window,localStorage:storage,URLSearchParams,location:{search:''}});
 const ui=window.IntegratedSchedule;
 function read(id,month='2026-10'){
  const d=state.data={id,notes:{A:'舊共用文字'},activities:[{id:'A'}],selected_ref:{project_id:id,month,version:1}};
  ui.prepare(d);
  return d.activities[0].note;
 }
 const save=()=>ui.click('save-note',{dataset:{project:state.data.id,id:'A'}});
 return {read,save,input,state};
}
test('停用私人入口後，舊內容不載入、不刪除、不分享給其他人或工程',async()=>{
 const calls=[];
 const storage={getItem:k=>calls.push(k),setItem:k=>calls.push(k),removeItem:k=>calls.push(k)};
 const a=setup(storage);
 assert.equal(a.read('P1'),undefined);
 await a.save();
 assert.equal(a.read('P1','2026-11'),undefined);
 assert.equal(a.read('P2'),undefined);
 a.state.role='admin';
 assert.equal(a.read('P1'),undefined);
 assert.deepEqual(calls,[]);
});
test('唯讀試用及儲存受限時也不提供備忘功能',async()=>{
 const a=setup({getItem(){throw Error('blocked')}});
 a.read('P1');
 await a.save();
 assert.equal(a.read('P1'),undefined);
 a.state.context.mode='readonly-preview';a.input.value='不應寫入';
 await a.save();
 assert.equal(a.read('P1'),undefined);
 assert.equal(Object.hasOwn(a.state.data,'notes'),false);
});
