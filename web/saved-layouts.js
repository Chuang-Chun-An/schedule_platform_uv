"use strict";
// Kept self-contained so the same manager also runs in exported charts.
window.ScheduleLayouts=function scheduleLayouts(){
 function library(page,projects,storage){
  const key='schedule.layouts.v1:'+page+':'+JSON.stringify([...projects].sort());
  function read(){
   const items=JSON.parse(storage.getItem(key)??'[]');
   if(!Array.isArray(items)||items.some(r=>typeof r?.name!=='string'||!r.settings||typeof r.settings!=='object'))
    throw Error('無法讀取既有版面，已保留原資料。');
   for(const item of items){
    const v=item.settings,filters=v.filters,sets=v.plan?.facets||v;
    if(filters&&Object.hasOwn(filters,'note')){if(filters.note)item.summary='已移除停用條件';delete filters.note}
    for(const k of ['pick','glow'])if(Array.isArray(sets[k])){
     const active=sets[k].filter(key=>{try{return !['個人備忘','備忘狀態'].includes(JSON.parse(key)[0])}catch{return true}});
     if(active.length!==sets[k].length){
      sets[k]=active;item.summary='已移除停用條件';
      if(v.plan)delete v.plan.focusSummary;
      if(k==='glow'&&!active.length)sets.isolate=false
     }
    }
   }
   return items;
  }
  function write(name,entry,previous){
   name=name.trim();
   if(!name||name.length>48)throw Error('請輸入 1 到 48 個字的版面名稱。');
   const rows=read(),i=rows.findIndex(r=>r.name===name);
   if(!previous&&i>=0)throw Error('已有同名版面，請改名或按「更新」。');
   if(previous&&JSON.stringify(rows[i])!==JSON.stringify(previous))
    throw Error('版面已在其他分頁異動，請重新開啟。');
   if(!entry)rows.splice(i,1);
   else{
    const row={name,summary:entry.summary,settings:entry.settings};
    if(i<0)rows.unshift(row);else rows[i]=row;
   }
   storage.setItem(key,JSON.stringify(rows));
  }
  return {read,write};
 }
 function open({page,projects,capture,apply}){
  const dialog=document.createElement('dialog');
  dialog.className='saved-layouts';
  dialog.setAttribute('aria-label','我的版面');
  dialog.innerHTML=`<style>
   .saved-layouts{width:min(560px,94vw);max-height:85vh;overflow:auto;margin:auto;position:fixed;inset:0;padding:20px;background:white;color:#16354a;border:1px solid #cfdee4;border-radius:14px;box-shadow:0 16px 58px #132d4133;font:14px/1.5 "Microsoft JhengHei",sans-serif}
   .saved-layouts::backdrop{background:#102b4055}
   .saved-layouts .sl-head,.saved-layouts form,.saved-layouts .sl-row,.saved-layouts .sl-buttons{display:flex;align-items:center;gap:7px;flex-wrap:wrap}
   .saved-layouts .sl-head{justify-content:space-between;font-size:18px}
   .saved-layouts p{font-size:13px;margin:6px 0;color:#486477}
   .saved-layouts form{margin:14px 0 6px}
   .saved-layouts form[hidden]{display:none}
   .saved-layouts input,.saved-layouts button{box-sizing:border-box;font:inherit;border-radius:6px;padding:6px 10px;border:1px solid #bbcfd8;background:white;color:#16354a;cursor:pointer;min-height:34px}
   .saved-layouts input{flex:1;min-width:110px;cursor:text}
   .saved-layouts button:hover{border-color:#08776f}
   .saved-layouts .sl-main{color:white;background:#086f66;border-color:#086f66}
   .saved-layouts .sl-row{border-top:1px solid #dde6eb;padding:12px 0}
   .saved-layouts .sl-text{flex:1;min-width:145px;overflow-wrap:anywhere}
   .saved-layouts .sl-warn,.saved-layouts .sl-remove{color:#a1322a}
   .saved-layouts small{font-size:12px;color:#507083;display:block}
   .saved-layouts [role=status]{margin:6px 0;overflow-wrap:anywhere}
   @media(max-width:520px){.saved-layouts{padding:14px}.saved-layouts .sl-text{min-width:100%}.saved-layouts .sl-buttons{width:100%}.saved-layouts .sl-buttons button{flex:1}}
  </style>
  <div class="sl-head"><strong>我的版面</strong><button type="button" aria-label="關閉版面管理">關閉</button></div>
  <p></p><small>僅存於此瀏覽器。套用時沿用目前月報，三個月隨月份移動，自訂日期固定。</small>
  <form><input aria-label="版面名稱" placeholder="輸入版面名稱" maxlength="48" autocomplete="off" required><button class="sl-main">儲存目前版面</button></form>
  <div role="status"></div><div class="sl-list"></div>`;
  const find=q=>dialog.querySelector(q),message=find('[role=status]'),list=find('.sl-list'),input=find('input');
  find('p').textContent=projects.join('、')+' · '+(page==='query'?'工程時程查詢':'時間路徑圖');
  const close=()=>dialog.close();
  find('.sl-head button').onclick=close;
  dialog.onclose=()=>dialog.remove();
  function run(action){
   message.textContent='';message.className='';
   try{action()}catch(error){
    message.className='sl-warn';
    message.textContent=error instanceof DOMException?'瀏覽器無法存取版面，請確認網站儲存權限與可用空間。':
     error instanceof SyntaxError?'版面資料無法讀取，原資料已保留。':error.message;
   }
  }
  function button(box,text,action,style=''){
   const b=document.createElement('button');
   b.type='button';b.textContent=text;b.className=style;b.onclick=()=>run(action);box.append(b);
  }
  let store;
  function refresh(){
   const rows=store.read();list.replaceChildren();
   if(!rows.length)list.textContent='尚無已儲存的版面。';
   for(const row of rows){
    const item=document.createElement('div');
    item.className='sl-row';
    item.innerHTML='<div class="sl-text"><strong></strong><small></small></div><div class="sl-buttons"></div>';
    item.querySelector('strong').textContent=row.name;
    item.querySelector('small').textContent=row.summary;
    const box=item.lastElementChild;
    function confirm(remove){
     box.replaceChildren();
     button(box,remove?'確認刪除':'確認覆寫',()=>{
      store.write(row.name,remove?null:capture(),row);
      refresh();message.textContent=(remove?'已刪除「':'已更新「')+row.name+'」';
     },'sl-remove');
     button(box,'取消',refresh);
    }
    button(box,'套用',()=>{apply(row.settings);close()},'sl-main');
    button(box,'更新',()=>confirm(false));
    button(box,'刪除',()=>confirm(true),'sl-remove');
    list.append(item);
   }
  }
  document.body.append(dialog);dialog.showModal();
  run(()=>{
   store=library(page,projects,window.localStorage);
   refresh();
   find('form').onsubmit=e=>{
    e.preventDefault();
    run(()=>{
     const name=input.value.trim();
     store.write(name,capture());input.value='';refresh();message.textContent='已儲存「'+name+'」';
    });
   };
  });
  if(!find('form').onsubmit)find('form').hidden=true;
 }
 return {library,open};
};
