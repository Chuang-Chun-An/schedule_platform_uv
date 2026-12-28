"use strict";
(() => {
 const A=window.ScheduleApp;
 A.focusButton=(d,path)=>{
  const on=d.focus?.includes(path)||false;
  const title=(on?'移出':'加入')+'專案重點　'+A.esc(path);
  return `<button type="button" class="focus-star" data-focus="${A.esc(path)}" aria-pressed="${on}" title="${title}" aria-label="${title}" ${A.disabled('edit_extensions')}>${on?'★':'☆'}</button>`;
 };
 A.markFocus=async(d,el,path=el.dataset.focus)=>{
  const mark=!d.focus?.includes(path);
  el.disabled=true;
  try{
   const result=await A.post('/api/focus',{...d.selected_ref,path,mark});
   d.focus=result.focus;
   A.notice(path+(mark?' 已加入專案重點':' 已移出專案重點'),false,3000);
   return true;
  }catch(err){A.notice(err.message,true);return false;}
  finally{el.disabled=false;}
 };
})();
