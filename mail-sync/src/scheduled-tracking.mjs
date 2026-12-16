import {decorateMail} from './mail-engagement.mjs';
async function hash(value){
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value));
 return Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');
}
export async function prepareScheduledTracking(db,job,box,url){
 if(job.track_interactions!==true)return null;
 const {content,links,pixel_hash}=await decorateMail(job.body_text,url.replace(/\/$/,'')+'/functions/v1/mail-event/',hash);
 const {data,error}=await db.from('mail_engagement').insert({
  sender:job.sender_user_id,source_lead_id:job.source_lead_id||null,inquiry_id:job.inquiry_id,
  has_cc:!!job.cc_emails?.length,connection_id:box.id,from_address:box.email,
  recipient:job.recipient_email,subject:job.subject,links,pixel_hash
 }).select('id').single();
 if(error||!data)throw Error('无法初始化邮件追踪');
 return {id:data.id,content};
}
export async function activateTracking(db,tracking,sent_at,message_id){
 if(!tracking)return false;
 try{
  const {data,error}=await db.from('mail_engagement').update({sent_at,message_id}).eq('id',tracking.id).select('id').single();
  if(!error&&data)return true;
 }catch{}
 console.error('邮件已发出，追踪未确认，请勿重发',tracking.id);
 return false;
}
