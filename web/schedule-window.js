"use strict";
// Row offsets include WBS headings. Activity numbers exclude the headings.
window.ScheduleWindow=function(tree,height){
 const tops=new Float64Array(tree.length+1),positions=new Map(),tasks=[];
 for(let i=0;i<tree.length;i++){
  const node=tree[i];
  tops[i+1]=tops[i]+height(node);
  if(node.r){
   positions.set(node.r.index,i);
   node.number=tasks.push(node.r.index)
  }
 }
 const total=tops[tree.length];
 function rowAt(y){
  let lo=0,hi=tree.length;
  while(lo<hi){
   const mid=(lo+hi)>>>1;
   if(tops[mid+1]<=y)lo=mid+1;else hi=mid
  }
  return lo
 }
 function range(y,view,buffer=18){
  const first=rowAt(Math.max(0,y)),last=Math.min(tree.length,rowAt(y+view)+1);
  const from=Math.max(0,first-buffer),to=Math.min(tree.length,last+buffer);
  return {from,to,first,last,before:tops[from],after:total-tops[to]}
 }
 function reveal(index,y,view){
  const i=positions.get(index);
  if(i===undefined)return y;
  return Math.min(tops[i],Math.max(y,tops[i+1]-view))
 }
 function adjacent(index,step,y,view){
  const i=positions.get(index);
  if(i!==undefined)return tasks[tree[i].number-1+step];
  const {first,last}=range(y,view);
  for(let j=step>0?first:last-1;tree[j];j+=step)if(tree[j].r)return tree[j].r.index
 }
 return {positions,range,reveal,adjacent,total,count:tasks.length}
};
