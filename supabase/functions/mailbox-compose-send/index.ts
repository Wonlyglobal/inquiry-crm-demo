import {prepareInline,marker} from "../_shared/mail-inline.mjs";
import {prepareFiles,activateFiles} from "../_shared/mail-files.mjs";
import {signedParts,finishHtml,plainHtml} from "../_shared/mail-signature.mjs";
import {logo} from "../_shared/wonly-logo.ts";
import {decorateMail} from "../_shared/mail-engagement.ts";
import { selectPersonalMailbox } from "../_shared/mailbox-selection.ts";
import { withReadOnlyGuard } from "../_shared/read-only.ts";
import { createClient } from "npm:@supabase/supabase-js@2.57.4";
import nodemailer from "npm:nodemailer@11.4.0";

const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Content-Type":"application/json"};
function envKey(grouped:string,standard:string){const value=Deno.env.get(grouped);if(value){try{return JSON.parse(value).default||""}catch{}}return Deno.env.get(standard)||""}
function clean(value:unknown,max=50000){return String(value||"").trim().slice(0,max)}
function errorText(error:unknown){return error instanceof Error?error.message:String(error||"未知错误")}
function validEmail(value:string){return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)}
async function sha256(value:string){const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value));return [...new Uint8Array(bytes)].map(x=>x.toString(16).padStart(2,"0")).join("")}
const blockedExtension=/\.(?:exe|com|bat|cmd|msi|scr|js|jse|vbs|vbe|wsf|ps1|sh|app|dmg)$/i;
function decodeAttachment(item:Record<string,unknown>){
  const filename=clean(item.name,180).replace(/[\\/\0]/g,"_");
  const contentType=clean(item.type,150)||"application/octet-stream";
  const encoded=clean(item.base64,140_000_000).replace(/^data:[^,]*,/,"");
  if(!filename||blockedExtension.test(filename))throw new Error(`不支持该附件类型：${filename||"未命名文件"}`);
  let content:Uint8Array;try{content=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0))}catch{throw new Error(`附件读取失败：${filename}`)}
  if(!content.length||content.length>50*1024*1024)throw new Error(`附件 ${filename} 必须小于 50MB`);
  return {filename,contentType,content};
}
async function loadMaterialAttachment(assetId:string,userId:string){
  const serviceUrl=clean(Deno.env.get("MATERIAL_LIBRARY_URL"),500).replace(/\/$/,"");
  const integrationSecret=clean(Deno.env.get("MATERIAL_LIBRARY_SECRET"),500);
  if(!serviceUrl||!integrationSecret)throw new Error("物料库连接尚未配置");
  const response=await fetch(`${serviceUrl}/api/integrations/crm/assets/${encodeURIComponent(assetId)}/download`,{headers:{Authorization:`Bearer ${integrationSecret}`,"X-CRM-User-ID":userId},signal:AbortSignal.timeout(30000)});
  if(!response.ok)throw new Error(response.status===404?"物料不存在或已更新":"物料附件读取失败");
  const content=new Uint8Array(await response.arrayBuffer());
  const disposition=response.headers.get("content-disposition")||"",encoded=disposition.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
  const filename=(encoded?decodeURIComponent(encoded):`material-${assetId}`).replace(/[\\/\0]/g,"_");
  if(!content.length||content.length>50*1024*1024)throw new Error(`附件 ${filename} 必须小于 50MB`);
  if(blockedExtension.test(filename))throw new Error(`不支持该附件类型：${filename}`);
  return {filename,contentType:response.headers.get("content-type")||"application/octet-stream",content};
}

Deno.serve(withReadOnlyGuard(async req=>{if(req.method==="OPTIONS")return new Response("ok",{headers:cors});try{
  const authorization=req.headers.get("Authorization")||"",url=Deno.env.get("SUPABASE_URL")||"";
  const userClient=createClient(url,envKey("SUPABASE_PUBLISHABLE_KEYS","SUPABASE_ANON_KEY"),{global:{headers:{Authorization:authorization}}});
  const admin=createClient(url,envKey("SUPABASE_SECRET_KEYS","SUPABASE_SERVICE_ROLE_KEY"),{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:{user},error:userError}=await userClient.auth.getUser();if(userError||!user)throw new Error("未登录");
  const {data:caller,error:callerError}=await userClient.from("profiles").select("id,email,full_name,role,active").eq("id",user.id).single();
  if(callerError||!caller?.active||!["sales","sales_manager","marketing","owner"].includes(caller.role))throw new Error("当前账号无权使用个人邮箱发信");
  const input=await req.json(),to=clean(input.to,320).toLowerCase(),subject=clean(input.subject,300),body=clean(input.body),inquiryId=clean(input.inquiry_id,100)||null,quotationId=clean(input.quotation_id,100)||null,inReplyTo=clean(input.in_reply_to,500)||null,aiDraftId=clean(input.ai_draft_id,100)||null,factCheckId=clean(input.fact_check_id,100)||null;
  const cc=clean(input.cc,2000).split(/[,;\s]+/).map((item:string)=>item.toLowerCase()).filter(Boolean);
  if(input.mail_bundle_id!=null&&(!/^[0-9a-f-]{36}$/.test(input.mail_bundle_id)||input.attachments?.length||input.material_asset_ids?.length))
    throw new Error("请重新确认附件发送方式");
  const inline=prepareInline(String(input.body||"").trim(),input.inline_images);
  const rawAttachments=Array.isArray(input.attachments)?input.attachments:[];
  const materialAssetIds=Array.isArray(input.material_asset_ids)?[...new Set<string>(input.material_asset_ids.map((item:unknown)=>clean(item,100)).filter(Boolean))]:[];
  if(inline.attachments.length+rawAttachments.length+materialAssetIds.length>100)throw new Error("附件最多 100 个");
  const attachments=[...rawAttachments.map(decodeAttachment),...await Promise.all(materialAssetIds.map((assetId:string)=>loadMaterialAttachment(assetId,user.id)))];
  if(attachments.reduce((sum,item)=>sum+item.content.length,inline.bytes)>50*1024*1024)throw new Error("普通附件总大小不能超过 50MB");
  if(!validEmail(to)||cc.some((item:string)=>!validEmail(item))||!subject||!body)throw new Error("收件人、主题或正文格式不正确");
  const leadId=clean(input.lead_id,100)||null;
  if(leadId){
    const {data,error}=await userClient.rpc("personal_sales_lead_detail",{target_id:leadId,history_offset:0});
    const lead=data?.lead;
    if(error||lead?.id!==leadId||lead.sales_id!==user.id||clean(lead.email,320).toLowerCase()!==to||
       (lead.inquiry_id||null)!==inquiryId)throw new Error("线索归属或联系方式已变化，请从线索重新打开写邮件");
  }
  let messageKind="standalone";
  if(inquiryId){
    const {data:inquiry,error}=await userClient.from("inquiries").select("id,owner_id").eq("id",inquiryId).single();if(error||!inquiry)throw new Error("无权访问关联询盘");if(inquiry.owner_id!==user.id&&!["owner","sales_manager"].includes(caller.role))throw new Error("只能发送本人负责询盘的邮件");
    const {data:latest,error:latestError}=await admin.from("email_messages").select("direction").eq("inquiry_id",inquiryId).order("created_at",{ascending:false}).limit(1).maybeSingle();if(latestError)throw latestError;
    messageKind=!latest||latest.direction==="inbound"?"reply":"outreach";
    if(messageKind==="outreach"){const {data:policy,error:policyError}=await userClient.rpc("check_inquiry_contact_allowed",{target_inquiry_id:inquiryId});if(policyError)throw policyError;if(!policy?.allowed)throw new Error(`触达规则拦截：${clean(policy?.reason,500)||"当前不允许主动联系客户"}`)}
  }
  if(aiDraftId){
    if(!inquiryId||!factCheckId)throw new Error("AI 草稿未完成发送前事实检查");
    const [{data:draft},{data:check,error:checkError}]=await Promise.all([
      admin.from("email_ai_drafts").select("id").eq("id",aiDraftId).eq("author_id",user.id).maybeSingle(),
      admin.from("ai_suggestions").select("id,target_id,status,requested_by,proposed_data").eq("id",factCheckId).eq("suggestion_type","email_draft_fact_check").eq("target_type","inquiry").maybeSingle(),
    ]);
    if(!draft||checkError||!check||check.target_id!==inquiryId||check.requested_by!==user.id||check.status!=="generated")throw new Error("AI 草稿事实检查记录无效或已过期");
    const checked=check.proposed_data||{},editableBody=body.split(/\n\s*-{10,}\s*原始邮件\s*-{10,}\s*\n/)[0].trim(),contentHash=await sha256(JSON.stringify({subject,body:editableBody}));
    if(checked.draft_id!==aiDraftId||checked.draft_content_hash!==contentHash)throw new Error("AI 草稿在事实检查后已被修改，请重新检查");
    if(checked.verdict==="block")throw new Error("AI 草稿包含无依据的高风险事实或承诺，禁止发送");
    if(!["pass","warning"].includes(checked.verdict))throw new Error("AI 草稿事实检查结果无效");
  }
  if(quotationId){
    const [{data:quote,error:quoteError},{data:customer,error:customerError}]=await Promise.all([
      admin.from("quotation_versions").select("id,inquiry_id,status").eq("id",quotationId).maybeSingle(),
      admin.from("email_intake").select("sender_email").eq("inquiry_id",inquiryId).order("created_at",{ascending:false}).limit(1).maybeSingle(),
    ]);
    if(quoteError||customerError)throw quoteError||customerError;
    if(!quote||quote.inquiry_id!==inquiryId)throw new Error("报价与当前询盘不匹配");
    if(quote.status!=="approved")throw new Error("只有主管批准后的报价才能发送");
    if(clean(customer?.sender_email,320).toLowerCase()!==to)throw new Error("报价必须发送到该询盘登记的客户邮箱");
  }
  const connection=await selectPersonalMailbox(admin,user.id,clean(input.mailbox_connection_id,100));
  const {data:password,error:secretError}=await admin.rpc("read_mailbox_secret",{target_connection_id:connection.id});if(secretError||!password)throw new Error("邮箱凭据不可用，请重新连接");
  const transport=nodemailer.createTransport({host:connection.smtp_host,port:connection.smtp_port,secure:Number(connection.smtp_port)===465,auth:{user:connection.email,pass:password},connectionTimeout:15000,greetingTimeout:15000,socketTimeout:30000});
  const signature=clean(input.signature,1800);
  if(signature&&(/[<>]/.test(signature)||signature.includes("原始邮件")||signature.includes(marker)))throw new Error("请核对签名文字");
  const parts=signedParts(body,signature);
  const {core}=parts;
  let trackingId:string|null=null, outgoing=plainHtml(core);
  if(input.track===true){
    if(/[,;<>:"\\()\[\]]/.test(to))throw new Error("请填写一个主收件人，其他地址放在抄送栏");
    const {links,pixel_hash,content}=await decorateMail(inline.separate(core),url+"/functions/v1/mail-event/",sha256);
    const {data:row,error}=await admin.from("mail_engagement").insert({sender:user.id,has_cc:cc.length>0,source_lead_id:leadId,connection_id:connection.id,from_address:connection.email,inquiry_id:inquiryId||null,subject,recipient:to,pixel_hash,links}).select("id").single();
    if(error||!row)throw new Error("追踪初始化失败，邮件未发送");
    trackingId=row.id;
    outgoing=content;
  }
  const cid=crypto.randomUUID()+"@wonlyglobal.com";
  const delivery=await prepareFiles(admin,input.mail_bundle_id,user.id,null,trackingId,subject,to,inquiryId);
  const text=(delivery?.text||"")+inline.plain(parts.text);
  outgoing=(delivery?.html||"")+inline.render(finishHtml(outgoing,parts,cid));
  const files=[...attachments,...inline.attachments];
  const sent=await transport.sendMail({from:`"${caller.full_name||connection.email}" <${connection.email}>`,to,cc:cc.length?cc:undefined,subject,text,html:outgoing,attachments:signature?[...files,{filename:"WONLY.png",content:logo,encoding:"base64",contentType:"image/png",cid}]:files,...(inReplyTo?{inReplyTo,references:[inReplyTo]}:{})});
  const sentAt=new Date().toISOString();let contactPolicyRecorded=messageKind!=="outreach",quotationRecorded=!quotationId;const warnings:string[]=[];
  if(!await activateFiles(admin,delivery))warnings.push("邮件已发出，但附件链接激活未确认，请联系管理员，勿重复发送");
  if(trackingId){
    try {
      const result=await admin.from("mail_engagement").update({sent_at:sentAt,message_id:sent.messageId||null}).eq("id",trackingId).select("id").single();
      if(result.error)warnings.push("追踪未激活，请勿重复发送");
    }catch{warnings.push("追踪状态未知，请勿重复发送")}
  }
  if(messageKind==="outreach"){const result=await userClient.rpc("record_inquiry_marketing_contact",{target_inquiry_id:inquiryId,contact_reason:"CRM 邮箱主动邮件已发送"});contactPolicyRecorded=!result.error;if(result.error)warnings.push(`触达记录更新失败：${result.error.message}`)}
  if(quotationId){const result=await userClient.rpc("mark_quotation_sent",{target_quotation_id:quotationId,target_message_id:null});quotationRecorded=!result.error;if(result.error)warnings.push(`报价状态更新失败：${result.error.message}`)}
  await admin.from("audit_logs").insert({actor_id:user.id,entity_type:quotationId?"quotation":inquiryId?"inquiry":"profile",entity_id:quotationId||inquiryId||user.id,action:quotationId?"quotation_email_sent":"mailbox_message_sent",after_data:{tracking_id:trackingId,mailbox_connection_id:connection.id,sender_email:connection.email,recipient:to,cc,subject,message_id:sent.messageId||null,inquiry_id:inquiryId,quotation_id:quotationId,message_kind:messageKind,ai_draft_id:aiDraftId,fact_check_id:factCheckId,contact_policy_recorded:contactPolicyRecorded,quotation_recorded:quotationRecorded,attachment_count:delivery?.count||attachments.length,inline_image_count:inline.attachments.length,mail_bundle_id:input.mail_bundle_id||null,material_asset_ids:materialAssetIds,warnings},reason:quotationId?"报价已通过 CRM 邮箱发送":"业务员从 CRM 邮箱页面发送邮件"});
  return new Response(JSON.stringify({sent:true,recipient:to,message_id:sent.messageId||null,sent_at:sentAt,contact_policy_recorded:contactPolicyRecorded,quotation_recorded:quotationRecorded,warnings}),{headers:cors});
}catch(error){return new Response(JSON.stringify({error:errorText(error)}),{status:400,headers:cors})}}));
