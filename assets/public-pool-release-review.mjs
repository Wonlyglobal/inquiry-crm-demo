const dayMs=86400000;
const advancedStages=new Set(['quoted','sample_sent','negotiating']);
const time=value=>Date.parse(value||'');
const chinaDay=now=>new Date(now+8*3600000).toISOString().slice(0,10);

export function publicPoolReleaseReview(inquiries,followups,requests,{now=Date.now(),minimumDays=30}={}){
 const latest=new Map();
 const pending=new Set(requests.filter(row=>row.status==='pending'&&row.request_type==='release').map(row=>row.inquiry_id));
 for(const row of followups){
  const at=time(row.created_at);
  if(Number.isFinite(at)&&at<=now&&at>(latest.get(row.inquiry_id)||0))latest.set(row.inquiry_id,at);
 }
 const today=chinaDay(now);
 return inquiries.flatMap(row=>{
  if(!row.owner_id||row.external_owner_name||row.archived_at||row.merged_into_id||row.excluded_from_dashboard||row.is_test_data||
   row.data_environment&&row.data_environment!=='production'||row.validity!=='valid'||['pending_assignment','won','lost'].includes(row.status))return [];
  const last=latest.get(row.id);
  const assigned=time(row.assigned_at||row.created_at);
  const basis=last?Math.max(last,Number.isFinite(assigned)?assigned:0):assigned;
  const days=Math.floor((now-basis)/dayMs);
  if(!Number.isFinite(days)||days<minimumDays)return [];
  const protections=[];
  if(row.retained_until&&row.retained_until>=today)protections.push('已批准保留至 '+row.retained_until);
  if(time(row.next_follow_up_at)>=now)protections.push('已有后续跟进计划');
  if(advancedStages.has(row.status)||row.quoted_at)protections.push('已报价或进入后续商机阶段');
  if(row.invalid_review_status==='pending')protections.push('有效性审核中');
  if(pending.has(row.id))protections.push('已有释放申请待审核');
  return [{...row,days,lastFollowup:last?new Date(last).toISOString():null,protections}];
 }).sort((a,b)=>b.days-a.days||String(a.id).localeCompare(String(b.id)));
}
