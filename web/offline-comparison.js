"use strict";
// Contract fields are supplied by analytics.COMPARE_FIELDS in the frozen context.
function compareOffline(result, now, prev, fields){
 const rows=s=>new Map(s.activities.map(a=>[a.id,a]));
 const left=rows(prev),right=rows(now);
 const summary={comparable:true,added:0,removed:0,changed:0,unchanged:0};
 const activities=[];
 const diff=(a,b)=>a==null||b==null?null:a-b;
 const days=(a,b)=>a&&b?(Date.parse(a)-Date.parse(b))/86400000:null;
 const same=(a,b)=>a===b||JSON.stringify(a??null)===JSON.stringify(b??null);
 for(const id of [...new Set([...left.keys(),...right.keys()])].sort()){
  const before=left.get(id),after=right.get(id);
  const changed_fields=before&&after?fields.filter(k=>!same(before[k],after[k])):[];
  const change_type=!before?'added':!after?'removed':changed_fields.length?'changed':'unchanged';
  summary[change_type]++;
  if(change_type==='unchanged')continue;
  activities.push({id,name:(after||before).name,before,after,change_type,changed_fields,
   float_change:diff(after?.total_float,before?.total_float),
   percent_change:diff(after?.percent,before?.percent),
   display:{contract_id:result.contract_id,start_change_days:days(before?.start,after?.start),
            finish_change_days:days(before?.finish,after?.finish)}});
 }
 for(const m of result.milestones){
  const old=left.get(m.id),d=m.display;
  const prior=d.comparison_endpoint==='finish'?old?.actual_finish||old?.finish:old?.start;
  d.previous_date=prior||null;
  d.monthly_change_days=days(prior,d.current_date);
  d.monthly_reason=d.monthly_change_days!=null?null:old?'missing-comparable-date':'no-previous-activity';
 }
 result.previous_ref=prev.selected_ref;
 result.previous_month=prev.month;
 result.previous_version=prev.version;
 result.summary.changed_count=summary.changed;
 result.comparison={summary,activities};
 return result;
}
if(typeof module!=='undefined')module.exports=compareOffline;
