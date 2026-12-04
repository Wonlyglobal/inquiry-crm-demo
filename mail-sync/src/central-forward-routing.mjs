export const CENTRAL_INQUIRY_MAILBOX='wonlyglobal@wonly.net';
const email=x=>String(x||'').trim().toLowerCase();
export function isCentralMailbox(connection){return connection.mailbox_kind==='shared_inquiry'&&email(connection.email)===CENTRAL_INQUIRY_MAILBOX;}
export function isCentralInternalForward(message,connection){
 return isCentralMailbox(connection)&&message.direction==='outbound'&&email(message.sender_email)===CENTRAL_INQUIRY_MAILBOX
 &&/sent|已发送/i.test(message.folder||'')&&!/junk|spam|draft|outbox|垃圾|草稿|发件箱/i.test(message.folder||'')
 &&(/^\s*(fw|fwd|转发)\s*[:：]/i.test(message.subject||'')||/forwarded message|begin forwarded|转发邮件|原始邮件|original message/i.test(message.body_text||''));
}
export async function applyCentralForwardRoute(db,message,connection){
 if(!isCentralMailbox(connection))return {message,internalForward:false};
 const {data,error}=await db.rpc('apply_central_forward_route',{target_message:message.id});if(error)throw error;
 return {message:data?.inquiry_id?{...message,inquiry_id:data.inquiry_id}:message,internalForward:data?.kind==='assignment_forward'||isCentralInternalForward(message,connection)||(data?.kind==='central_received'&&/@(?:[^@.]+\.)*(?:wonlyglobal\.com|wonly\.net)$/i.test(message.sender_email||'')&&(/^\s*(fw|fwd|转发)\s*[:：]/i.test(message.subject||'')||/forwarded message|转发邮件|原始邮件/i.test(message.body_text||'')))};
}
export async function reconcileCentralForwardRoutes(db,connection){
 if(!isCentralMailbox(connection))return;
 const {error}=await db.rpc('process_central_forward_routes',{target_connection:connection.id,batch_size:25});if(error)throw error;
}
