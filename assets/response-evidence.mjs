// All projections use the existing inquiry audience. No raw messages in dashboards.
const replies={replied:'已核实对客邮件',other:'其他渠道跟进',contacted:'已记录首联',noted:'有跟进记录，回复待核实',unverified:'未查到邮件回复'};
const mail={offline:'邮箱未接入',sync_error:'邮箱同步异常',partial:'邮箱覆盖不全',synced:'仅限已同步记录',unassigned:'未分配'};
const time=new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
export function responseText(row,s){
 if(!s)return '回复状态暂不可用';
 if(s.coverage==='unassigned')return row.external_owner_name?'外部负责人':'尚未分配';
 const label=s.response==='unverified'&&s.coverage!=='synced'?'回复待核实':replies[s.response];
 return [s.needs_reassignment?'原负责人已停用，请重新分配':'',label||'待核实',
  s.response==='replied'?'':mail[s.coverage],row.first_valid_contact_at?'首联 '+time.format(new Date(row.first_valid_contact_at)):''].filter(Boolean).join(' · ');
}
export async function readSignals(client,rows){
 const ids=[...new Set(rows.map(r=>r.id).filter(Boolean))],map=new Map();
 for(let offset=0;offset<ids.length;offset+=200){
  const batch=ids.slice(offset,offset+200);
  const {data,error}=await client.rpc('inquiry_response_signals',{target_ids:batch});
  if(error||!Array.isArray(data))throw Error('signals unavailable');
  for(const signal of data)if(batch.includes(signal.id))map.set(signal.id,signal);
 }
 return map;
}
export function assignmentSummary(rows,start,end,now=Date.now()){
 const items=rows.filter(r=>r.validity==='valid'&&Date.parse(r.assigned_at)>=+start&&Date.parse(r.assigned_at)<=+end);
 const done=items.filter(r=>Number.isFinite(Date.parse(r.first_valid_contact_at))&&Date.parse(r.first_valid_contact_at)>=Date.parse(r.assigned_at));
 const fast=done.filter(r=>Date.parse(r.first_valid_contact_at)-Date.parse(r.assigned_at)<=1800000);
 const late=items.filter(r=>!r.first_valid_contact_at&&now-Date.parse(r.assigned_at)>1800000);
 return {items,done,fast,late};
}
export async function mountResponsePanel(host,{source,scope,people,open,current}){
 if(!host)return;
 const stamp=host.responseStamp=Symbol();
 host.hidden=!source;host.replaceChildren();
 if(!source)return;
 const el=(parent,tag,text,cls='')=>{
  const n=document.createElement(tag);n.textContent=text;n.className=cls;if(tag==='button')n.type='button';parent.append(n);return n;
 };
 const valid=()=>host.responseStamp===stamp&&current();
 el(host,'p','正在核对分配和回复凭证…','hint');
 try{
  const map=await source.read();
  if(!valid())return;
  if(!source.fields)throw Error('no timing');
  host.replaceChildren();
  const names=new Map(people.map(p=>[p.id,p.full_name]));
  const rows=source.rows.filter(r=>map.has(r.id));
  const left=rows.filter(r=>map.get(r.id).needs_reassignment);
  if(left.length){
   const notice=el(host,'div','','reassignment-notice');
   el(notice,'strong','待重新分配 · '+left.length+' 条未完结记录');
   el(notice,'small','原负责人已停用，显示权限内全部日期。点击编号核对后再分配。');
   for(const r of left){
    const b=el(notice,'button','#'+String(r.inquiry_no).padStart(6,'0'),'table-action');
    b.onclick=()=>{if(valid())open(r.id)};
   }
  }
  const {items,done,fast,late}=assignmentSummary(rows.filter(scope.matches),scope.start,scope.end);
  const details=el(host,'details',''),summary=el(details,'summary','');
  el(summary,'strong','本期有效分配 '+items.length+' 条');
  el(summary,'span','已首联 '+done.length+'  ·  30 分钟内 '+fast.length+'  ·  逾期未记录首联 '+late.length);
  el(details,'p','按分配时间逐条核对，含跨渠道保留的分配记录。官方新增仍按需求去重。未查到凭证不代表未联系。时间为北京时间。','hint');
  if(!items.length)el(details,'p','当前筛选暂无分配记录','hint');
  for(const r of items.sort((a,b)=>Date.parse(b.assigned_at)-Date.parse(a.assigned_at))){
   const s=map.get(r.id),b=el(details,'button','','response-line');
   el(b,'strong','#'+String(r.inquiry_no).padStart(6,'0')+'  '+(names.get(r.owner_id)||(s.needs_reassignment?'负责人已停用':'负责人待核对')));
   el(b,'span',time.format(new Date(r.assigned_at))+' 分配');
   el(b,'span',responseText(r,s));
   b.onclick=()=>{if(valid())open(r.id)};
  }
 }catch{
  if(!valid())return;
  host.replaceChildren();el(host,'span','分配或邮件状态读取失败，暂不判断回复情况。');
  const retry=el(host,'button','重新读取','table-action');
  retry.onclick=()=>{if(valid())mountResponsePanel(host,{source,scope,people,open,current})};
 }
}
