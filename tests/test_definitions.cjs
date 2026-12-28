const {test}=require('node:test'),assert=require('node:assert/strict');
const selection=require('../web/definitions.js');
const data=selection([{id:'A',wbs:'05.1',finish:'2027-02-05'},{id:'B',wbs:'05.1.2',finish:'2027-02-05'},
 {id:'C',wbs:'05.10',finish:'2030-03-11'},{id:'D',wbs:'05.1'}]);
test('complete subtree, tied suggestions and independent confirmation',()=>{
 const ids=new Set(data.groups.get('05.1').all.map(x=>x.id));
 assert.deepEqual([...ids],['A','B','D']);
 const s=data.selection(ids,'D');
 assert.deepEqual(s.candidates.map(a=>a.id),['A','B']);
 assert.equal(s.completion,'D');
 ids.delete('D');assert.equal(data.selection(ids,'D').completion,'');
 assert.deepEqual(data.selection(new Set(['D']),'').candidates,[]);
});
