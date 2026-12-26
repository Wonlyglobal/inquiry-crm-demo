import {replay,summarize} from './grace-mail-facts.mjs?v=1';
import {replyText} from './grace-reply-preview.mjs?v=1';

const norm=s=>String(s||'').toLowerCase().trim();
const time=m=>Date.parse(m.received_at||m.sent_at||m.created_at);
const clear=t=>!!t.last && !t.stopped && !t.held && !t.last.reason && !t.uncertain.length && !t.last.intents.includes('referral');

function deadlineLabel(value){
  const i=['monday','tuesday','wednesday','thursday','friday','saturday','sunday'].indexOf(norm(value));
  return i<0?value:'周'+'一二三四五六日'[i];
}
function explain(t){
  if(t.stopped)return ['暂停营销，交由负责人核对停联记录。'];
  if(t.last?.reason==='auto')return ['疑似自动回复，不据此判断采购意向。'];
  if(t.last?.reason==='bounce')return ['疑似退信，请核对原始投递结果。'];
  if(!clear(t))return ['先核对原文中的条件、数量和联系对象，暂不生成回复。'];
  const f=t.facts,items=[];
  if(f.quantity)items.push('提及数量 '+f.quantity.value+'，单位及范围以原文为准。');
  if(f.phaseOne)items.push('首批数量 '+f.phaseOne.value+'，单独核实项目总量。');
  if(f.quoteBy)items.push('报价时限 '+deadlineLabel(f.quoteBy.value)+'，需确认日期和时区。');
  if(f.deliverBy)items.push('期望交货 '+deadlineLabel(f.deliverBy.value)+'，尚未确认可行性。');
  const notes=summarize(t);
  items.push(...notes.restrictions,...notes.actions.map(x=>x.check));
  return items.length?items:['尚未识别明确请求，请先核对用途、决策人和时间安排。'];
}

// No prospect data is copied into another workspace. Render only bound labels and
// validated quantities, never source HTML or a customer's contact information.
function panel(title,scope,items){
  const root=document.createElement('section');
  root.className='grace-sales-review';
  const heading=document.createElement('h4');
  heading.textContent=title;
  const hint=document.createElement('p');
  hint.textContent=scope;
  const list=document.createElement('ul');
  for(const note of items){
    const li=document.createElement('li');
    li.textContent=note;
    list.append(li);
  }
  root.append(heading,hint,list);
  return root;
}
export function leadNotes(lead,actorId){
  if(!actorId||!lead?.id||lead.sales_id!==actorId||lead.inquiry_id||lead.converted_at)return [];
  const note=[lead.demand,lead.progress_note].filter(x=>typeof x==='string').join('\n');
  const t=replay([{id:'note',body_text:note,direction:'inbound'}]);
  if(!clear(t))return explain(t);
  const items=explain(t);
  if(t.facts.product?.value==='lock')items.push('核对门型、锁体和安装条件。');
  if(t.facts.product?.value==='door'&&!t.facts.locks)items.push('确认门和锁是否由同一方选型。');
  return items;
}
export function insertLeadReview(anchor,lead,actorId){
  const notes=leadNotes(lead,actorId);
  if(anchor&&notes.length)anchor.before(panel('Grace · 线索核实','仅根据本条销售记录整理，采购意向待确认。',notes));
}

// Reconstruct a direct reply chain from the authenticated personal mailbox only.
// Refuse to join unrelated projects by address, domain, subject or display name.
export function threadFor({profile,message,mailbox,inquiry,rows,allowed}){
  const addr=norm(message?.sender_email),own=norm(mailbox?.email);
  const intake=Array.isArray(inquiry?.email_intake)?inquiry.email_intake:[inquiry?.email_intake];
  if(!profile?.active||profile.role!=='sales'||!profile.id||!message?.id||message.direction!=='inbound'||
     !own||!addr||own===addr||!message.mailbox_connection_id||!message.inquiry_id||
     mailbox?.user_id!==profile.id||mailbox.mailbox_kind!=='personal'||mailbox.status!=='connected'||
     mailbox.id!==message.mailbox_connection_id||inquiry?.owner_id!==profile.id||inquiry.id!==message.inquiry_id||
     intake.length!==1||norm(intake[0]?.sender_email)!==addr||allowed!==true||
     !Array.isArray(rows)||!rows.length||rows.length>50)return null;
  const ordered=[...rows].sort((a,b)=>time(b)-time(a));
  if(ordered[0].id!==message.id||ordered[0].body_text!==message.body_text||
      ordered[0].subject!==message.subject||ordered[0].direction!=='inbound')return null;
  const ids=new Map();
  for(const [i,m] of ordered.entries()){
    if(!m.id||m.inquiry_id!==inquiry.id||m.mailbox_connection_id!==mailbox.id||
       !['inbound','outbound'].includes(m.direction)||typeof m.body_text!=='string'||
       !Number.isFinite(time(m))||i&&time(m)===time(ordered[i-1])||
       typeof m.message_id!=='string'||!m.message_id.trim()||ids.has(m.message_id.trim()))return null;
    ids.set(m.message_id.trim(),m);
  }
  const path=[];
  for(let m=ordered[0];m;){
    const inbound=m.direction==='inbound';
    if(norm(m.sender_email)!==(inbound?addr:own)||m.recipient_emails?.length!==1||
       norm(m.recipient_emails[0])!==(inbound?own:addr)||m.cc_emails?.length||
       m.attachment_count!==0||!m.body_text.trim()||m.body_text.length>10000)return null;
    path.unshift(m);
    const parent=String(m.in_reply_to||'').trim();
    if(!parent)break;
    const prev=ids.get(parent);
    if(!prev||time(prev)>=time(m))return null;
    m=prev;
  }
  // Another conversation under this inquiry may supersede the apparent thread.
  if(path.length!==ordered.length)return null;
  const t=replay(path);
  return clear(t)?t:null;
}

export async function checkReply(db,profile,message){
  if(!message?.inquiry_id||!message.mailbox_connection_id||!profile?.id||
      profile.active!==true||profile.role!=='sales')return '';
  const box=await db.from('mailbox_connections').select('id,user_id,mailbox_kind,status,email')
    .eq('id',message.mailbox_connection_id).eq('user_id',profile.id).eq('mailbox_kind','personal').maybeSingle();
  if(box.error||!box.data)return '';
  const inquiry=await db.from('inquiries').select('id,owner_id,email_intake(sender_email)')
    .eq('id',message.inquiry_id).eq('owner_id',profile.id).maybeSingle();
  if(inquiry.error||!inquiry.data)return '';
  const policy=await db.rpc('check_inquiry_contact_allowed',{target_inquiry_id:message.inquiry_id});
  if(policy.error||policy.data?.allowed!==true)return '';
  const result=await db.from('email_messages')
    .select('id,mailbox_connection_id,inquiry_id,message_id,in_reply_to,direction,sender_email,recipient_emails,cc_emails,subject,body_text,sent_at,received_at,created_at,attachment_count')
    .eq('mailbox_connection_id',message.mailbox_connection_id).eq('inquiry_id',message.inquiry_id)
    .order('created_at',{ascending:false}).limit(51);
  if(result.error)return '';
  const t=threadFor({profile,message,mailbox:box.data,inquiry:inquiry.data,rows:result.data,allowed:policy.data.allowed});
  return t?replyText(t):'';
}

export function insertMailReview(anchor,message,viewer,db){
  const profile=viewer();
  if(!anchor||!profile?.id||profile.active!==true||profile.role!=='sales'||
     !message?.id||!message.mailbox_connection_id||message.direction!=='inbound')return;
  const t=replay([message]);
  const root=panel('Grace · 来信核对','仅分析本封正文，结果供人工复核。',explain(t));
  anchor.before(root);
  if(!clear(t))return;
  const note=document.createElement('p');
  if(!message.inquiry_id||message.attachment_count!==0||!t.last.intents.length){
    note.textContent=!message.inquiry_id?'未关联询盘，只展示核实建议。':
      message.attachment_count!==0?'请人工核查附件和正文。':'请先确认客户希望的下一步。';
    root.append(note);
    return;
  }
  const box=document.createElement('details');
  const toggle=document.createElement('summary');
  toggle.textContent='核对上下文并预览回信';
  note.setAttribute('role','status');
  const draft=document.createElement('div');
  draft.dir='auto';
  draft.className='grace-sales-copy';
  box.append(toggle,note,draft);
  let generation=0;
  box.addEventListener('toggle',async()=>{
    const tag=++generation;
    draft.textContent='';
    note.textContent='';
    if(!box.open)return;
    note.textContent='正在核对本人邮箱、最新来信与联系规则…';
    let body;
    try{body=await checkReply(db,profile,message)}catch{body=null}
    if(!root.isConnected||!box.open||tag!==generation)return;
    const who=viewer();
    if(who?.id!==profile.id||who?.active!==true||who?.role!=='sales'){box.open=false;return}
    note.textContent=body?'本地待审稿，未保存、未发送。发送前请再次核实。':
      body===null?'暂时无法核对，收起后可重试。':'尚不能确认归属、联系条件或完整邮件链，暂不展示草稿。';
    if(body)draft.textContent=body;
    if(box.matches(':focus-within'))box.scrollIntoView({block:'nearest'});
  });
  root.append(box);
}
