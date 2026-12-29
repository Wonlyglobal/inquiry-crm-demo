// Observational, metadata only. Existing client RLS remains the access boundary.
const instant=v=>{const n=Date.parse(v||'');return Number.isFinite(n)?n:null};
const addr=v=>String(v||'').trim().toLowerCase();
const header=v=>String(v||'').trim().replace(/^<|>$/g,'');
const headerIds=v=>{const text=String(v||'');const enclosed=[...text.matchAll(/<([^<>]+)>/g)].map(x=>x[1].trim());return enclosed.length?enclosed:text.split(/[\s,]+/).map(header).filter(Boolean)};
const parents=m=>[m.in_reply_to,...(Array.isArray(m.reference_ids)?m.reference_ids:[])].flatMap(headerIds);
const allowed=role=>['owner','sales_manager','sales'].includes(role);
export function summarizeInquiryMail(inquiry,{messages=[],connections=[],people=[],error=false,partial=false,asOf=new Date().toISOString()}={}){
 const base={inquiryId:inquiry.id,asOf,lastIncoming:null,lastSent:null,lastReply:null,lastHistoricalReply:null,syncAt:null,partial};
 if(inquiry.external_owner_name)return {...base,code:'external_owner',label:'外部负责人：'+inquiry.external_owner_name+'；联系进展以跟进记录为准'};
 if(!inquiry.owner_id)return {...base,code:'unassigned',label:'尚未分配业务员'};
 if(error)return {...base,code:'unavailable',label:'邮件状态读取失败，请刷新核对'};
 const boxes=connections.filter(c=>c.user_id===inquiry.owner_id&&c.mailbox_kind==='personal');
 const emails=new Set([...boxes.map(c=>addr(c.email)),...people.filter(p=>p.id===inquiry.owner_id).map(p=>addr(p.email))].filter(Boolean));
 const internal=new Set([...connections.map(c=>addr(c.email)),...people.map(p=>addr(p.email))].filter(Boolean));
 const external=e=>e&&!internal.has(e)&&!/@(?:[^@.]+\.)*(?:wonlyglobal\.com|wonly\.net|wangligroup\.com|wonlygroup\.com)$/i.test(e);
 const cutoff=instant(asOf)??Date.now();
 const rows=messages.filter(m=>m.inquiry_id===inquiry.id&&m.association_status==='matched');
 const received=rows.filter(m=>m.direction==='inbound'&&external(addr(m.sender_email))&&instant(m.received_at)!==null&&instant(m.received_at)<=cutoff);
 const logicalIncoming=new Map();
 for(const m of received){const key=header(m.message_id)||m.id,old=logicalIncoming.get(key);if(!old||instant(m.received_at)<instant(old.received_at))logicalIncoming.set(key,m)}
 const incoming=[...logicalIncoming.values()];
 const byHeader=new Map(incoming.filter(m=>header(m.message_id)).map(m=>[header(m.message_id),m]));
 // Replies to an internal forwarding envelope retain the customer's exact
 // thread through that envelope. Never infer a reply from the subject alone.
 const threadRows=new Map();for(const m of rows){const id=header(m.message_id);if(id){const group=threadRows.get(id)||[];group.push(m);threadRows.set(id,group)}}
 const customerAncestors=m=>{const pending=parents(m),seen=new Set(),found=new Map();let budget=500;while(pending.length&&budget-->0){const id=pending.pop();if(seen.has(id))continue;seen.add(id);const customer=byHeader.get(id);if(customer)found.set(id,customer);for(const row of threadRows.get(id)||[])pending.push(...parents(row))}return found};
 const assigned=instant(inquiry.assigned_at);
 const verified=m=>['verified_owner_copy','verified_owner_sent'].includes(m.association_method)&&boxes.some(b=>b.id===m.mailbox_connection_id);
 const ownerSent=rows.filter(m=>m.direction==='outbound'&&!/draft|草稿|outbox|发件箱/i.test(m.folder||'')&&(verified(m)||emails.has(addr(m.sender_email))||m.historical&&m.mailbox_owner_id===inquiry.owner_id)&&instant(m.sent_at)!==null&&instant(m.sent_at)<=cutoff);
 const outbound=ownerSent.filter(m=>assigned===null||instant(m.sent_at)>=assigned);
 const isCustomerReply=m=>{
  if(/^\s*(?:fw|fwd|转发|转寄)\s*[:：]/i.test(m.subject||''))return false;
  return verified(m)||[...customerAncestors(m).values()].some(parent=>(m.recipient_emails||[]).some(to=>addr(to)===addr(parent.sender_email)));
 };
 const replies=outbound.filter(isCustomerReply);
 const historicalReplies=ownerSent.filter(m=>assigned!==null&&instant(m.sent_at)<assigned&&isCustomerReply(m));
 const newest=(items,key)=>items.reduce((v,m)=>!v||instant(m[key])>instant(v)?m[key]:v,null);
 base.lastIncoming=newest(incoming,'received_at');base.lastSent=newest(outbound,'sent_at');base.lastReply=newest(replies,'sent_at');
 base.lastHistoricalReply=newest(historicalReplies,'sent_at');
 const active=boxes.filter(c=>c.status!=='disabled'&&c.sync_enabled!==false);
 const syncing=active.some(c=>c.status!=='connected'||c.error_message||!c.last_synced_at);
 // Freshness for all connected owner mailboxes is limited by the oldest cursor.
 base.syncAt=active.length&&active.every(c=>instant(c.last_synced_at)!==null)?active.map(c=>c.last_synced_at).sort((a,b)=>instant(a)-instant(b))[0]:null;
 base.syncNote=syncing?'邮箱未连接、未同步或同步异常':base.syncAt?'仅已同步记录；接入前历史可能缺失':'同步覆盖暂不可核对';
 if(partial)return {...base,code:'partial',label:'记录未完整读取，暂不判断回复状态'};
 if(!base.lastReply&&base.lastHistoricalReply)return {...base,code:'historical_reply',label:instant(base.lastIncoming)>instant(base.lastHistoricalReply)?'已核实历史回复；客户再次来信，后续回复待核对':'已核实历史回复，后续进展待核对'};
 const newestIncoming=incoming.find(m=>m.received_at===base.lastIncoming);
 const newestAnswered=newestIncoming&&replies.some(m=>customerAncestors(m).has(header(newestIncoming.message_id))&&(m.recipient_emails||[]).some(to=>addr(to)===addr(newestIncoming.sender_email)));
 if(newestAnswered&&instant(base.lastIncoming)>instant(base.lastReply))return {...base,code:'time_conflict',label:'已检出回复线程，但邮件时序存在冲突，请核对原邮箱'};
 if(base.lastIncoming&&(!base.lastSent||instant(base.lastIncoming)>instant(base.lastSent)))return {...base,code:'incoming',label:base.lastReply?'客户再次来信，回复待核对':'回复记录待补齐'};
 if(base.lastReply&&instant(base.lastReply)>=instant(base.lastIncoming))return {...base,code:'replied',label:'已回复，待客户回信'};
 if(base.lastSent)return {...base,code:'sent_unverified',label:'已检出业务员发件，回复线程待核对'};
 return {...base,code:'no_evidence',label:'邮件记录待补齐，不能判断回复'};
}
export function mailReplyText(s,{includeSync=false,formatDate=v=>new Date(v).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false})}={}){
 return [s.label,s.lastReply?'最近业务员回复：'+formatDate(s.lastReply):s.lastHistoricalReply?'历史业务员回复：'+formatDate(s.lastHistoricalReply)+'（早于当前登记分配时间）':s.lastSent?'最近业务员发件：'+formatDate(s.lastSent):'',s.lastIncoming?'最近客户来信：'+formatDate(s.lastIncoming):'',includeSync&&s.syncAt?'同步至 '+formatDate(s.syncAt):'',includeSync?s.syncNote||'':''].filter(Boolean).join('\n');
}
export async function loadInquiryMailReplies(client,inquiries,{role,actorId,pageSize=500,maxPages=20}={}){
 let permitted=allowed(role)?inquiries.filter(i=>role!=='sales'||i.owner_id===actorId):[];
 const results=new Map(inquiries.map(i=>[i.id,{inquiryId:i.id,code:'restricted',label:'邮件回复情况仅负责人、主管及老板可查看'}]));
 if(!permitted.length)return results;
 const ids=[...new Set(permitted.map(i=>i.id))],ownerIds=[...new Set(permitted.map(i=>i.owner_id).filter(Boolean))];
 try{
  const fresh=new Map();
  for(let start=0;start<ids.length;start+=200){
   const result=await client.from('inquiries').select('id,owner_id,assigned_at').in('id',ids.slice(start,start+200));
   if(result.error)throw Error('inquiry_read_failed');
   for(const row of result.data||[])fresh.set(row.id,row);
  }
  permitted=permitted.filter(inquiry=>{
   const row=fresh.get(inquiry.id);
   if(!row)return false;
   if(row.owner_id!==inquiry.owner_id||instant(row.assigned_at)!==instant(inquiry.assigned_at)){
    results.set(inquiry.id,{inquiryId:inquiry.id,code:'owner_changed',label:'负责人或分配时间已变化，请刷新询盘后核对'});return false;
   }
   return true;
  });
  if(!permitted.length)return results;
  const activeIds=permitted.map(i=>i.id);
  const connections=[],people=[],messages=[];let partial=false;
  for(let start=0;start<ownerIds.length;start+=200){
   const owners=ownerIds.slice(start,start+200);
   const both=await Promise.allSettled([
    client.from('mailbox_connections').select('id,user_id,email,mailbox_kind,status,sync_enabled,last_synced_at,error_message').eq('mailbox_kind','personal').in('user_id',owners),
    client.from('profiles').select('id,email').in('id',owners)
   ]);
   for(let n=0;n<both.length;n++){const r=both[n];if(r.status==='fulfilled'&&!r.value.error)(n?people:connections).push(...(r.value.data||[]));else partial=true;}
  }
  for(let start=0;start<activeIds.length;start+=200){
   for(let page=0;page<maxPages;page++){
    const result=await client.from('email_messages').select('id,inquiry_id,mailbox_connection_id,message_id,in_reply_to,reference_ids,direction,sender_email,recipient_emails,subject,folder,sent_at,received_at,association_status,association_method').in('inquiry_id',activeIds.slice(start,start+200)).eq('association_status','matched').order('created_at',{ascending:false}).order('id',{ascending:false}).range(page*pageSize,(page+1)*pageSize-1);
    if(result.error)throw Error('metadata_read_failed');messages.push(...(result.data||[]));
    if((result.data||[]).length<pageSize)break;
    if(page===maxPages-1)partial=true;
   }
  }
  // Historical evidence uses a separate table so it cannot create live-mail
  // notifications or change SLA/followup/quotation state.
  for(let start=0;start<activeIds.length;start+=100){
   for(let page=0;page<maxPages;page++){
    const result=await client.rpc('get_inquiry_mail_history',{target_ids:activeIds.slice(start,start+100),include_body:false,page_offset:page*500});
    if(result.error){partial=true;break}
    messages.push(...(result.data?.items||[]));
    if(!result.data?.has_more)break;if(page===maxPages-1)partial=true;
   }
  }
  for(const inquiry of permitted)results.set(inquiry.id,summarizeInquiryMail(inquiry,{messages,connections,people,partial}));
 }catch{for(const inquiry of permitted)results.set(inquiry.id,summarizeInquiryMail(inquiry,{error:true}));}
 return results;
}
