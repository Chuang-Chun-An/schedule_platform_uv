// Patches only reference earlier months in this file. Never mutate a cached base.
(() => {
 'use strict';
 function apply(old, patch){
  if(patch===null)return old;
  const [op,a,b,order]=patch;
  switch(op){
   case 0:return a;
   case 1:{
    const next=Object.assign(Object.create(null),old);
    for(const key of b)delete next[key];
    for(const [key,edit] of Object.entries(a))next[key]=apply(next[key],edit);
    return Object.fromEntries((order||Object.keys(next)).map(k=>[k,next[k]]));
   }
   case 2:{
    const next=old.slice(0,a);
    for(const [i,edit] of Object.entries(b))next[i]=apply(old[i],edit);
    return next;
   }
   case 3:{
    const map=new Map(old.map(item=>[item.id,item]));
    return Array.from(a||map.keys(),id=>Object.hasOwn(b,id)?apply(map.get(id),b[id]):map.get(id));
   }
   case 4:return old.concat(a);
   default:throw Error('無法辨識月版資料格式。');
  }
 }
 function reader(load){
  const cache=new Map();
  async function decode(key,depth=0){
   if(depth>=24)throw Error('月版資料參照異常。');
   if(cache.has(key))return cache.get(key);
   const data=await load(key);
   const value=data.$base?apply(await decode(data.$base,depth+1),data.patch):data;
   if(cache.size>=8)cache.delete(cache.keys().next().value);
   cache.set(key,value);
   return value;
  }
  return async key=>structuredClone(await decode(key));
 }
 if(typeof module!=='undefined'&&module.exports)module.exports={apply,reader};
 else window.offlineMonthReader=reader;
})();
