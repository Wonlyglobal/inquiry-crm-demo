import {marker,prepareInline} from './mail-inline.mjs';

export async function scheduledPictures(db,job){
 if(!job.body_text.includes(marker))return prepareInline(job.body_text);
 const {data:id,error}=await db.rpc('sending_picture_set',{job_id:job.id});
 if(error||!id)throw Error('定时图片已失效或发件权限有变化，未发送');
 const file=await db.storage.from('mail-files').download('inline/'+id);
 if(file.error||!file.data)throw Error('定时图片暂时无法读取，未发送');
 // Never expose image data through JSON parse errors or the outbox log.
 try{return prepareInline(job.body_text,JSON.parse(await file.data.text()))}
 catch{throw Error('定时图片与正文不一致，未发送')}
}
export async function clearRetiredPictures(db){
 const {data:ids,error}=await db.rpc('retire_mail_pictures');
 if(error)throw Error('无法检查过期正文图片');
 if(!ids?.length)return;
 const bucket=db.storage.from('mail-files');
 const result=await bucket.remove(ids.map(id=>'inline/'+id));
 if(result.error)throw Error('正文图片清理未完成');
 const done=await db.rpc('finish_mail_picture_cleanup',{removed:ids});
 if(done.error)throw Error('正文图片清理待确认');
}
