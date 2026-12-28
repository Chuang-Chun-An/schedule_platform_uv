'use strict';
window.TrialEngine=(()=>{
 const day=86400000,iso=t=>new Date(t).toISOString().slice(0,10),shift=(d,n)=>iso(Date.parse(d)+day*n)
 const valid=d=>typeof d==='string'&&/^20\d\d-\d\d-\d\d$/.test(d)&&Number.isFinite(Date.parse(d))&&iso(d)===d
 const diff=(a,b)=>a&&b?Math.round((Date.parse(a)-Date.parse(b))/day):null
 const max=(...args)=>args.filter(Boolean).sort().at(-1),min=(...args)=>args.filter(Boolean).sort()[0]
 function check(x,msg){if(!x)throw Error(msg)}
 function calendar(p){
  const work=d=>(p.week||[1,2,3,4,5]).includes(new Date(d).getUTCDay())&&!p.off?.includes(d)
  function move(d,n=0,dir=n<0?-1:1){
   check(valid(d)&&Number.isInteger(n)&&Math.abs(n)<10000,'日期或工作天數超出試算範圍')
   let i=0
   while(!work(d)||n){check(++i<20000,'日曆無可用工作日');d=shift(d,dir);if(work(d)&&n)n-=dir}
   check(valid(d),'日期超出 2000 至 2099 年')
   return d
  }
  const count=(a,b)=>{let n=0;for(let d=a;d<=b;d=shift(d,1))if(work(d))n++;return n}
  return {move,count,work}
 }
 function solve(p,rows,cut){
  check(valid(cut),'請設定有效進度截止日')
  const {move,count,work}=calendar(p),by=new Map(rows.map(r=>[r.id,r])),path=new Set(),done=new Map()
  check(rows.length===by.size,'工項 ID 重複')
  function calc(id){
   if(done.has(id))return done.get(id)
   const r=by.get(id)
   check(r,'找不到前置工項 '+id);check(!path.has(id),id+' 存在循環關係');path.add(id)
   const {as,af,expected}=r,ms=r.ms,def=r.duration
   check(Number.isInteger(def)&&def>=0&&def<5000&&!!ms===(def===0),id+' 工期須為整數工作天，僅里程碑為 0')
   check(!af||as||ms,id+' 實際完成前需有實際開始')
   check((!as||valid(as)&&as<=cut)&&(!af||valid(af)&&af<=cut&&(!as||af>=as)),id+' 實際日期先後有誤或超過截止日')
   check(!af||(!expected&&!(r.rem>0)),id+' 已完成請清空預計完成日期及剩餘工期')
   let earliest=move(max(shift(cut,1),r.start)),lower=''
   for(const [pred,kind,lag] of r.deps){
    check(['FS','SS','FF','SF'].includes(kind)&&Number.isInteger(lag),id+' 前置關係或時差不支援')
    const x=calc(pred),pt=kind[0]==='F'?x.finish:x.start
    const target=move(pt,lag+(kind==='FS'?1:0))
    if(kind[1]==='S')earliest=max(earliest,target)
    else lower=max(lower,target)
   }
   const from=as?move(shift(cut,1)):earliest
   let left=af||ms?0:r.rem==null||r.rem===''?def:Number(r.rem)
   if(expected){
    check(valid(expected)&&expected>cut&&work(expected),id+' 預計完成需晚於截止日且為工作日')
    const v=ms?0:Math.max(1,count(from,expected))
    check(r.rem==null||r.rem===''||+r.rem===v,id+' 預計完成與剩餘工期不一致，請擇一填寫')
    left=v
   }
   check(Number.isInteger(left)&&left>=0&&left<5000&&(af||ms||left>0),id+' 請填入有效剩餘工作天數')
   const finish=af||max(move(from,Math.max(0,left-1)),lower,ms&&expected)
   const start=ms?finish:as||move(finish,1-left)
   const result={...r,start,finish,left,warning:expected&&finish!==expected?'受前置關係限制，預計 '+expected+'，可行 '+finish:''}
   path.delete(id);done.set(id,result);return result
  }
  return rows.map(r=>calc(r.id))
 }
 const names=['開工準備','基礎工程','結構工程','外牆及屋面','機電工程','裝修與驗收']
 function demo(){
  const p={id:'BLD01',name:'文華社區活動中心新建工程（模擬）',department:'建築',week:[1,2,3,4,5],off:['2027-01-01'],depth:1,final:'MS.6',names:{},pubs:[],drafts:{},mode:'build'}
  const rows=[
   ['A010','放樣及工區圍設',1,7],['A020','臨時水電及便道',1,8,'A010 SS 2'],['MS.1','工區移交',1,0,'A010 FF,A020 FF'],
   ['B010','基礎開挖與支撐',2,13,'MS.1'],['B020','筏基鋼筋及模板',2,10,'B010'],['B030','底板混凝土澆置與養護',2,8,'B020'],['MS.2','基礎完成',2,0,'B030 FF'],
   ['C010','一樓柱牆及二樓版',3,16,'MS.2'],['C020','二樓柱牆及屋頂版',3,18,'C010'],['C030','屋頂女兒牆及拆模',3,6,'C020'],['MS.3','結構封頂',3,0,'C030 FF'],
   ['D010','外牆粉刷及門窗框',4,14,'C020 FS -2'],['D020','屋頂防水與試水',4,9,'C030'],['D030','外牆塗裝及拆架',4,12,'D010,D020'],['MS.4','外牆完成',4,0,'D030 FF'],
   ['E010','機電管線預埋',5,25,'C010 SS 3'],['E020','幹線及配電盤安裝',5,15,'E010,C020'],['E030','給排水與消防設備安裝',5,14,'C020'],['E040','機電系統整合測試',5,6,'E020,E030,D020'],['MS.5','機電測試完成',5,0,'E040 FF'],
   ['F010','室內隔間與天花板',6,12,'C030,E020 SS 5'],['F020','地坪、油漆與燈具',6,14,'F010,D010'],['F030','無障礙設施與戶外鋪面',6,10,'MS.4'],['F040','聯合查驗及缺失改善',6,7,'F020,F030,MS.5'],['MS.6','工程完工',6,0,'F040 FF']
  ].map(([id,name,k,duration,pred])=>{const wbs='0'+k;p.names[wbs]=names[k-1];return {id,name,wbs,duration,ms:duration===0,start:'2026-09-01',deps:pred?pred.split(',').map(s=>{const [pid,rel='FS',n='0']=s.split(' ');return [pid,rel,+n]}):[]}})
  const base=solve(p,rows,'2026-08-31')
  p.base=base.map(r=>({...r,bs:r.start,bf:r.finish}))
  const {count,move}=calendar(p)
  for(const cut of ['2026-10-31','2026-11-30']){
   const startRows=p.base.map(r=>{
    const delay=r.id==='B030'||r.id==='MS.2'?3:r.wbs>='03'?3:0
    const a=move(r.start,delay),b=move(r.finish,delay)
    const as=a<=cut?a:'',af=b<=cut?b:''
    const rem=as&&!af?count(shift(cut,1),b)+(r.id==='C020'?4:0):null
    return {...r,as,af,rem}
   })
   const result=solve(p,startRows,cut);p.pubs.push({month:cut.slice(0,7),cut,version:1,at:cut+'T18:00:00+08:00',rows:result,source:'模擬建築網圖'})
  }
  return p
 }
 const latest=(p,m)=>p.pubs.filter(x=>!m||x.month===m).sort((a,b)=>a.month.localeCompare(b.month)||a.version-b.version).at(-1)
 const history=p=>p.pubs.filter(x=>x===latest(p,x.month)).sort((a,b)=>a.month.localeCompare(b.month))
 const previous=(p,m)=>history(p).filter(x=>x.month<m).at(-1)
 function draft(p,m){
  if(p.drafts[m])return structuredClone(p.drafts[m])
  const current=latest(p,m),prior=previous(p,m)
  const data=current||prior
  const rows=(data?.rows||p.work||p.base).map(r=>({...r,start:r.bs||r.start,expected:current?r.expected:'',rem:current?r.rem:r.af?0:r.as?r.left??r.rem:null}))
  return {month:m,cut:current?.cut||shift(m+'-01',Math.min(14,27)),rows}
 }
 return {solve,calendar,demo,draft,history,previous,latest,diff,max,min,check,iso,shift,valid}
})()
