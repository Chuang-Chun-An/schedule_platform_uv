'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
global.window={}
require('../tools/review/engine.js')
const e=window.TrialEngine

test('建築展示網圖、保留舊版與日期連動',()=>{
 const p=e.demo(),base=structuredClone(p.base),m=e.draft(p,'2026-12')
 assert.equal(m.rows.length,25)
 const solve=()=>e.solve(p,m.rows,m.cut).at(-1).finish
 const prev=solve()
 m.rows.find(r=>r.id==='C020').rem=40
 assert.ok(solve()>prev)
 assert.deepEqual(p.base,base)
 const h=e.latest(p,'2026-10')
 p.pubs.push({...h,version:2})
 assert.deepEqual(e.history(p).map(x=>x.version),[2,1])
 assert.equal(e.latest(p).month,'2026-11')
 assert.equal(p.pubs.length,3)
})
test('週末、國定假日與前置條件',()=>{
 const p=e.demo(),calendar=e.calendar(p)
 assert.equal(calendar.move('2026-12-31',1),'2027-01-04')
 assert.equal(calendar.move('2027-01-04',-1),'2026-12-31')
 const rows=[{id:'A',start:'2026-12-29',duration:3,deps:[]}]
 for(const k of ['FS','FF','SS','SF'])rows.push({id:k,start:'2026-12-29',duration:1,deps:[['A',k,0]]})
 assert.deepEqual(e.solve(p,rows,'2026-12-28').map(r=>r.finish),['2026-12-31','2027-01-04','2026-12-31','2026-12-29','2026-12-29'])
})
test('錯誤日期、缺前置與循環阻擋',()=>{
 const p=e.demo(),m=e.draft(p,'2026-12')
 const solve=()=>e.solve(p,m.rows,m.cut)
 m.rows.at(-1).deps=[['MISSING','FS',0]]
 assert.throws(solve,/找不到/)
 m.rows.at(-1).deps=[['MS.6','SS',0]]
 assert.throws(solve,/循環/)
 m.rows.at(-1).deps=[]
 m.rows[0].af='2027-12-15'
 assert.throws(solve,/實際日期/)
})
