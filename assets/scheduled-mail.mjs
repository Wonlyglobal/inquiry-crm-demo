// Read-only. Never infer a lead from its email address or create follow-ups for queued mail.
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const time=v=>v?new Date(v).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false}):'—';
const state=job=>({pending:job.attempts?'等待重试':'等待发送',sending:'发送中',sent:'已发送',failed:'发送异常',cancelled:'已取消'})[job.status]||'状态待核对';
const stamp=job=>job.status==='sent'?['实际发送',job.sent_at]:
 job.status==='pending'?[job.attempts?'下次重试':'计划发送',job.next_attempt_at]:
 job.status==='sending'?['开始处理',job.started_at]:['安排时间',job.created_at];

export function scheduledRow(job,open,cancel){
 const inquiry=Array.isArray(job.inquiries)?job.inquiries[0]:job.inquiries;
 const related=inquiry?'#'+String(inquiry.inquiry_no||'').padStart(6,'0')+' · '+(inquiry.title||'询盘'):
  job.source_lead_id?'客户线索':'未关联';
 const actions=[{label:'查看详情',onClick:()=>open(job.id)}];
 if(job.status==='pending')actions.push({label:'取消发送',onClick:()=>cancel(job.id)});
 const [label,at]=stamp(job);
 return {id:job.id,scheduledId:job.id,cells:[label+' · '+time(at),job.recipient_email,job.subject||'无主题',related,state(job)],actions};
}

function ownJobs(db,actor,fields,leadId){
 if(!actor)throw Error('未登录');
 let q=db.from('mail_outbox').select(fields).eq('sender_user_id',actor).eq('delivery_mode','scheduled');
 if(leadId)q=q.eq('source_lead_id',leadId);
 return q;
}
export async function scheduledForLead(db,actor,leadId){
 if(!leadId)throw Error('未指定线索');
 const {data,error}=await ownJobs(db,actor,'id,subject,status,recipient_email,next_attempt_at,attempts,started_at,created_at',leadId)
  .in('status',['pending','sending','failed']).order('created_at',{ascending:false}).limit(20);
 if(error)throw error;
 return data;
}
export function scheduledSummary(jobs){
 if(!jobs.length)return '';
 return '<div class="scheduled-summary"><strong>定时邮件</strong><small>北京时间 · 未计入已发统计</small>'+jobs.map((job,i)=>{
  const [label,at]=stamp(job);
  return '<div class="scheduled-entry"><div><b>'+esc(state(job))+'</b> · '+label+' '+esc(time(at))+
   '<div dir="auto">'+esc(job.subject||'无主题')+'</div><small>'+esc(job.recipient_email)+'</small></div>'+
   '<button type="button" data-scheduled-index="'+i+'">查看详情</button></div>';
 }).join('')+'</div>';
}
export function scheduledDetails(job){
 const [label,at]=stamp(job);
 const fields=[[label,time(at)],['收件人',job.recipient_email],['抄送',job.cc_emails?.join(', ')],
  ['发件邮箱',job.mailbox_connections?.email],['关联记录',job.source_lead_id?'客户线索':job.inquiry_id?'询盘':'未关联']];
 if(job.status==='failed'&&job.last_error)fields.push(['异常说明',job.last_error]);
 return '<span class="scheduled-badge">'+esc(state(job))+'</span> <small>北京时间</small><h3 dir="auto">'+esc(job.subject||'无主题')+'</h3>'+
  '<dl>'+fields.filter(([,v])=>v).map(([k,v])=>'<dt>'+k+'</dt><dd>'+esc(v)+'</dd>').join('')+'</dl>'+
  '<div class="scheduled-text" dir="auto">'+esc(job.body_text||'（无正文）')+'</div>'+
  (job.source_lead_id?'<a href="/sales-leads.html?lead='+encodeURIComponent(job.source_lead_id)+'#lead-details" target="_blank" rel="noopener noreferrer">打开关联线索 ↗</a>':'');
}
export async function openScheduledMail(db,actor,id,leadId){
 if(document.querySelector('dialog.scheduled-detail'))return;
 const dialog=document.createElement('dialog');
 dialog.className='scheduled-detail';
 dialog.setAttribute('aria-label','定时邮件详情');
 dialog.innerHTML='<div class="scheduled-bar"><strong>定时邮件详情</strong><button type="button" aria-label="关闭详情">×</button></div><div class="scheduled-content" aria-live="polite">正在读取邮件…</div>';
 dialog.querySelector('button').onclick=()=>dialog.close();
 dialog.addEventListener('close',()=>dialog.remove(),{once:true});
 dialog.addEventListener('keydown',e=>e.stopPropagation());
 document.body.append(dialog);
 dialog.showModal();
 const content=dialog.querySelector('.scheduled-content');
 try{
  const {data,error}=await ownJobs(db,actor,'subject,body_text,status,recipient_email,cc_emails,source_lead_id,inquiry_id,attempts,next_attempt_at,created_at,started_at,sent_at,last_error,mailbox_connections!mailbox_connection_id(email)',leadId)
   .eq('id',id).maybeSingle();
  if(error)throw error;
  if(dialog.open)content.innerHTML=data?scheduledDetails(data):'邮件不存在或当前账号无权查看。';
 }catch{
  content.textContent='暂时无法读取邮件详情，请关闭后重试。';
 }
}
