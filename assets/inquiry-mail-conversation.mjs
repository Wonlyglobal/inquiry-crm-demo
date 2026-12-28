import {automatic} from './purchase-intent.mjs?v=20261228-3';
import {paintIntent} from './research-desk.mjs?v=20261228-3';
import {paintInsights} from './mail-insights.mjs?v=20261228-3';
import {splitMailText,detectMailSignals,paintMailSignals} from './mail-pipeline-signals.mjs?v=20261202-concise1';
export const conversationTime=m=>{const value=m.raw_headers?.date_source==='unavailable'?null:m.raw_headers?.original_date||(m.direction==='outbound'?m.sent_at:m.received_at)|| (m.historical?m.event_at:null);return value&&Number.isFinite(Date.parse(value))?value:''};
const time=conversationTime;
const header=v=>String(v||'').trim().replace(/^<|>$/g,'');
export function mergeConversation(live=[],history=[]){
 const map=new Map();
 for(const m of [...history,...live]){
  const key=header(m.message_id)||String(m.id),previous=map.get(key);
  const quality=x=>(x.body_text?10:0)+(!x.body_truncated?2:0)+(!x.historical?4:0)+(x.direction==='outbound'?1:0);
  if(!previous||quality(m)>quality(previous))map.set(key,{...m,recordKey:key});
 }
 return [...map.values()].sort((a,b)=>(time(a)?Date.parse(time(a)):Infinity)-(time(b)?Date.parse(time(b)):Infinity)||a.recordKey.localeCompare(b.recordKey));
}
export function bodyParts(value=''){
 return splitMailText(value);
}
export function conversationKind(message){
 const internal=email=>/@(?:[^@.]+\.)*(?:wonlyglobal\.com|wonly\.net)$/i.test(String(email||'').trim());
 const recipients=message.recipient_emails||[];
 if(internal(message.sender_email)&&(message.direction!=='outbound'||recipients.length>0&&recipients.every(internal)))return 'internal';
 return message.direction==='outbound'?'outbound':'customer';
}
export function conversationView(messages,filter='all'){
 const counts={all:messages.length,customer:0,outbound:0,internal:0};
 for(const message of messages)counts[conversationKind(message)]++;
 const items=messages.filter(message=>filter==='all'||conversationKind(message)===filter).slice().sort((a,b)=>{
  const left=time(a),right=time(b);
  return left&&right?Date.parse(right)-Date.parse(left)||String(a.id).localeCompare(String(b.id)):left?-1:right?1:String(a.id).localeCompare(String(b.id));
 });
 return {counts,items};
}
export function paintConversation(host,messages,{formatDate=v=>new Date(v).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false})}={}){
 host.replaceChildren();
 if(!messages.length){const p=document.createElement('p');p.textContent='暂无已同步邮件';host.append(p);return}
 for(const m of messages){
  const row=document.createElement('article');row.className='inquiry-conversation-message '+(conversationKind(m)==='outbound'?'outbound':conversationKind(m)==='internal'?'internal':'inbound');row.setAttribute('data-conversation-record',String(m.id));row.setAttribute('data-mail-origin',m.historical?'history':'synced');
  const h=document.createElement('header'),who=document.createElement('b'),date=document.createElement('time');
  who.textContent=conversationKind(m)==='outbound'?'我方发件':conversationKind(m)==='internal'?'内部转发 / 往来':'客户来信';
  date.textContent=time(m)?formatDate(time(m))+'（北京时间）'+(!m.historical&&!m.raw_headers?.original_date?' · 原始邮件时间待核对':''):'收发时间待核对';h.append(who,date);
  const people=document.createElement('small');people.textContent='发件人：'+(m.sender_email||'未提供')+' → 收件人：'+((m.recipient_emails||[]).join('、')||'未提供');
  const title=document.createElement('strong');title.textContent=m.subject||'无主题';
  const parts=bodyParts(m.body_text),body=document.createElement('p');body.textContent=(parts.text.length>240?parts.text.slice(0,240)+'…（预览，展开原文查看完整内容）':parts.text)||(!m.body_text?'正文未取得，请在原邮箱核对':'本封正文仅包含引用内容，请展开原文核对');
  const original=document.createElement('details'),summary=document.createElement('summary'),pre=document.createElement('pre');summary.textContent='展开原文';pre.textContent=m.body_text||'正文未取得';original.append(summary,pre);
  row.append(h,people,title,body,original);
  if(m.body_truncated||m.body_status==='unavailable'){const warning=document.createElement('p');warning.textContent=m.body_status==='unavailable'?'正文待同步':'正文不完整';row.append(warning)}
  host.append(row);
 }
}
export function mountInquiryConversation(host,{client,role,isCurrent=()=>true,getContext=()=>({}),onReviewSignal=()=>{}}={}){
 let inquiryId=null,offset=0,live=[],history=[],liveMore=true,historyMore=true,sequence=0,busy=false,filter='all',ready=false,loadError=false,partial=false;
 host.innerHTML='<div class="inquiry-conversation-tools"><h4>邮件沟通记录</h4><button type="button" class="ghost" data-conversation-refresh>重新核对</button></div><div class="inquiry-conversation-filters" role="group" aria-label="邮件类型"><button type="button" class="ghost" data-mail-filter="all" aria-pressed="true">全部</button><button type="button" class="ghost" data-mail-filter="customer" aria-pressed="false">客户来信</button><button type="button" class="ghost" data-mail-filter="outbound" aria-pressed="false">我方发件</button><button type="button" class="ghost" data-mail-filter="internal" aria-pressed="false">内部转发</button></div><p data-conversation-status role="status"></p><section class="research-desk" data-intent aria-label="采购意向"></section><section data-mail-insights aria-label="业务判断"></section><section data-mail-signals aria-label="邮件进展"></section><div data-conversation-messages></div><button type="button" class="ghost" data-conversation-more>加载更早记录</button>';
 const $=s=>host.querySelector(s);
 function render(){
  const view=conversationView(mergeConversation(live,history),filter);
  const labels={all:'全部',customer:'客户来信',outbound:'我方发件',internal:'内部转发'};
  for(const button of host.querySelectorAll('[data-mail-filter]')){
   const key=button.getAttribute('data-mail-filter');button.textContent=labels[key]+' '+(ready?view.counts[key]:loadError?'—':'…');button.disabled=!ready;button.setAttribute('aria-pressed',String(key===filter));
  }
  if(!ready){$('[data-conversation-messages]').textContent=loadError?'邮件读取失败，请重试':'正在读取邮件…';return;}
  paintConversation($('[data-conversation-messages]'),view.items);
  if(!view.items.length&&partial)$('[data-conversation-messages]').textContent='部分邮件未读取，请重试';
  if(!view.items.length&&view.counts.all)$('[data-conversation-messages]').textContent='已加载记录中暂无此类邮件';
 }
 for(const button of host.querySelectorAll('[data-mail-filter]'))button.onclick=()=>{filter=button.getAttribute('data-mail-filter');render()};
 async function load(reset=false){
  if(busy||!inquiryId)return;busy=true;$('[data-conversation-refresh]').disabled=true;$('[data-conversation-more]').disabled=true;const seq=++sequence,id=inquiryId;
  if(reset){offset=0;live=[];history=[];ready=false;loadError=false;partial=false;liveMore=historyMore=true;render();$('[data-intent]')?.replaceChildren();$('[data-mail-insights]')?.replaceChildren();$('[data-mail-signals]').replaceChildren()}
  $('[data-conversation-status]').textContent='正在读取已授权邮件记录…';
  try{
   if(!['owner','sales_manager','sales'].includes(role))throw Error('邮件沟通内容仅负责人、主管及老板可查看');
   const results=await Promise.allSettled([
    liveMore?client.from('email_messages').select('id,inquiry_id,message_id,direction,sender_email,recipient_emails,subject,body_text,sent_at,received_at,created_at,raw_headers,association_method,association_status,folder,attachment_count').eq('inquiry_id',id).eq('association_status','matched').order('created_at',{ascending:false}).order('id',{ascending:false}).range(offset,offset+24):Promise.resolve({data:[]}),
    historyMore?client.rpc('get_inquiry_mail_history',{target_ids:[id],include_body:true,page_offset:offset}):Promise.resolve({data:{items:[],has_more:false}})
   ]);
   if(seq!==sequence||!isCurrent(id))return;
   let errors=0;
   for(let n=0;n<results.length;n++){const r=results[n];if(r.status==='rejected'||r.value.error){errors++;continue}if(n===0){live.push(...(r.value.data||[]));liveMore=(r.value.data||[]).length===25}else{history.push(...(r.value.data?.items||[]));historyMore=!!r.value.data?.has_more}}
   partial=errors>0;ready=errors<2||live.length+history.length>0;loadError=errors===2;
   const records=mergeConversation(live,history);render();
   const base=getContext();let signalContext={...base,role,available:false};
   try{
    if(base.inquiry?.id===id){
     const [fresh,owner,boxes]=await Promise.all([
      client.from('inquiries').select('id,owner_id,assigned_at,status,validity,invalid_review_status,updated_at').eq('id',id).single(),
      client.from('profiles').select('id,email').eq('id',base.inquiry.owner_id).single(),
      client.from('mailbox_connections').select('user_id,email').eq('user_id',base.inquiry.owner_id).eq('mailbox_kind','personal')
     ]);
     if(fresh.error||owner.error||boxes.error||fresh.data?.owner_id!==base.inquiry.owner_id||fresh.data?.status!==base.inquiry.status||fresh.data?.updated_at!==base.inquiry.updated_at)throw Error('signal_context_changed');
     signalContext={...base,role,inquiry:fresh.data,available:true,ownEmails:[owner.data?.email,...(boxes.data||[]).map(box=>box.email)].filter(Boolean)};
    }
   }catch{signalContext.available=false}
   if(seq!==sequence||!isCurrent(id))return;
   const onOpenMessage=messageId=>{
    if(seq!==sequence||!isCurrent(id))return;
    if(filter!=='all'){filter='all';render()}
    const row=[...host.querySelectorAll('[data-conversation-record]')].find(item=>item.getAttribute('data-conversation-record')===String(messageId));
    if(row){row.querySelector('details').open=true;row.scrollIntoView({block:'center',behavior:'smooth'})}
   };
   const dated=records.map(m=>({...m,at:conversationTime(m)}));
   const intent=ready&&paintIntent($('[data-intent]'),dated,signalContext,base.inquiry,!!errors||liveMore||historyMore,onOpenMessage);
   const signals=detectMailSignals(records.filter(m=>!automatic(m)),signalContext);
   if(intent?.hold)for(const signal of signals){
    signal.route=null;
    signal.note='客户表示暂停采购或要求停止联系，仅供回顾。';
   }
   paintMailSignals($('[data-mail-signals]'),signals,{partial:!!errors||!signalContext.available,loadedCount:records.length,onReview:signal=>onReviewSignal(signal,signalContext),onOpenMessage});
   paintInsights($('[data-mail-insights]'),dated,signalContext,base.inquiry,!!errors||liveMore||historyMore,onOpenMessage);
   $('[data-conversation-status]').textContent=errors?'部分邮件未加载，请重试':`已加载 ${records.length} 封已关联邮件${liveMore||historyMore?'，更早记录请继续加载':''}`;
   if(!errors)offset+=25;
   $('[data-conversation-more]').hidden=!liveMore&&!historyMore;
  }catch(error){if(seq===sequence&&isCurrent(id)){ready=live.length+history.length>0;loadError=true;partial=true;render();$('[data-conversation-status]').textContent=error.message}}
  finally{if(seq===sequence){busy=false;$('[data-conversation-refresh]').disabled=false;$('[data-conversation-more]').disabled=false;}}
 }
 $('[data-conversation-refresh]').onclick=()=>load(true);$('[data-conversation-more]').onclick=()=>load();
 return {open(id){if(id!==inquiryId){inquiryId=id;sequence++;busy=false;filter='all';}return load(true)},clear(){sequence++;inquiryId=null;busy=false;live=[];history=[];ready=false;loadError=false;partial=false;render();$('[data-conversation-messages]').replaceChildren();$('[data-intent]')?.replaceChildren();$('[data-mail-insights]')?.replaceChildren();$('[data-mail-signals]').replaceChildren()}};
}
export function historyBackfillQueue({client,role,actorId,onUpdate=()=>{}}){
 const states=new Map(),entries=new Map(),pending=[];let running=0;
 async function pump(){
  if(running>=2||!pending.length||document.visibilityState==='hidden')return;
  const item=pending.shift();item.queued=false;item.running=true;running++;
  try{
   if(!item.requestId){
    const started=await client.functions.invoke('inquiry-mail-history',{body:{action:'start',inquiry_id:item.inquiry.id,request_id:crypto.randomUUID(),days:90}});
    if(started.error||!started.data?.request_id)throw Error('not_started');
    item.requestId=started.data.request_id;
   }
   const result=await client.functions.invoke('inquiry-mail-history',{body:{action:'continue',request_id:item.requestId}});
   if(result.error)throw Error('not_confirmed');
   if(entries.get(item.inquiry.id)!==item)return;
   const incomplete=(result.data?.jobs||[]).some(j=>['partial','failed','cancelled'].includes(j.status))||['partial','failed','cancelled'].includes(result.data?.progress?.status);
   item.done=!!result.data?.done;
   states.set(item.inquiry.id,incomplete?'90天历史回补不完整，请核对邮箱连接及原邮件线程':item.done?'90天历史检索任务已结束，仅已匹配邮件纳入记录':'90天历史正在后台分批回补，完成后自动读取');
  }catch{if(entries.get(item.inquiry.id)===item)states.set(item.inquiry.id,'90天历史回补暂未确认，请核对邮箱连接或稍后刷新')}
  finally{running--;item.running=false;onUpdate();void pump();}
 }
 function enqueue(item){if(!item.done&&!item.running&&!item.queued){item.queued=true;pending.push(item)}}
 return {states,add(inquiries){
  if(!['owner','sales_manager','sales'].includes(role))return;
  for(const i of inquiries)if(i.owner_id&&(role!=='sales'||i.owner_id===actorId)){
   let item=entries.get(i.id);
   if(!item||item.inquiry.owner_id!==i.owner_id){item={inquiry:i,done:false,queued:false,running:false};entries.set(i.id,item);states.set(i.id,'90天历史待核对');enqueue(item)}
  }
  void pump();void pump();
 },resume(){for(const item of entries.values())enqueue(item);void pump();void pump();}};
}
