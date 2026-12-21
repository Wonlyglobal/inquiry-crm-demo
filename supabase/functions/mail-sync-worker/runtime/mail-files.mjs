const escape=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
export async function prepareFiles(db,bid,actor,job,tracking,subject,to,inquiry){
 if(!bid)return null;
 const {data,error}=await db.rpc('prepare_mail_files',{bid,actor,job_id:job,tracking_id:tracking,mail_subject:subject,mail_to:to,ref_id:inquiry});
 if(error||!data?.attempt||!data.files?.length||![7,30,90].includes(data.days))throw Error('附件已失效、上传不完整或无权外发，未发送');
 const title='Download files · Valid for '+data.days+' days';
 let text=title,html='<div style="font:14px/1.6 Arial,sans-serif;margin:18px 0"><strong>'+title+'</strong>';
 for(const f of data.files){
  if(!/^[a-f0-9]{64}$/.test(f.key))throw Error('附件链接无效');
  const href='https://crm.foreverdoodle.com/mail-download.html#'+f.key;
  const label=f.name+' ('+(f.size<1048576?Math.ceil(f.size/1024)+' KB':(f.size/1048576).toFixed(1)+' MB')+')';
  text+='\n'+label+'\n'+href;
  html+='<div><a style="color:#111;text-decoration:underline" href="'+href+'">'+escape(label)+'</a></div>';
 }
 return {attempt:data.attempt,text:text+'\n\n',html:html+'</div>',count:data.files.length};
}
// No SMTP retry after acceptance. Activation is idempotent and separately retried.
export async function activateFiles(db,delivery){
 if(!delivery)return true;
 for(let i=0;i<3;i++){
  try{const {error}=await db.rpc('activate_mail_files',{delivery:delivery.attempt});if(!error)return true}catch{}
 }
 return false;
}
export async function clearExpiredFiles(db){
 const {data,error}=await db.rpc('expired_mail_files');
 if(error)throw Error('无法检查附件有效期');
 for(const batch of data||[]){
  const removed=batch.paths.length?await db.storage.from('mail-files').remove(batch.paths):{};
  if(!removed.error)await db.rpc('mark_mail_files_removed',{bid:batch.bid});
 }
}

// Never copy bearer links from a sent message or quoted reply to CRM records.
export function redactMailFiles(body){
 return body.replace(/(crm[.]foreverdoodle[.]com\/mail-download[.]html)(?:#|%23|&#35;)[a-f0-9]{64}/gi,'$1#redacted');
}
