import {chineseInquirySummary} from './official-inquiry-summary-zh.mjs?v=20261117-table1';
// Display-only extraction. Original text is never overwritten, uploaded or treated as an instruction.
const rawMail=/^\s*(?:[-_]{5,}|Alimail\b|来自阿里邮箱|发件人\s*[:：]|Sender\s*[:：]|From\s*[:：])/im;
function prefix(value){const text=String(value||'').trim(),at=text.search(rawMail);return at>=0?text.slice(0,at).trim():text}
const wholeMail=t=>/^\s*(?:Subject\s*:|Dear\s+(?:Sales|Team|Sir|Madam|International)|Hello\s+Dear)/i.test(t)&&/regards|sincerely|с уважением|发件人|Subject:/i.test(t);
export function followupSource(f={}){
 if(f.email_message_id||f.source==='email_sync')return {kind:'email',label:'系统同步邮件',reason:'来源标记或已关联邮件编号'};
 if(f.whatsapp_message_id||f.source==='whatsapp_cloud_api')return {kind:'whatsapp',label:'系统同步WhatsApp',reason:'来源标记或已关联WhatsApp编号'};
 if(f.source==='manual'){
  if(!prefix(f.content)||wholeMail(String(f.content||'')))return {kind:'unknown',label:'邮件原文记录 · 来源待核对',reason:'历史manual标记与整封邮件正文并存，不计为明确手动备注'};
  return {kind:'manual',label:'手动备注',reason:'系统来源标记为manual'};
 }
 return {kind:'unknown',label:'来源待核对',reason:'缺少可靠来源标记；不根据记录人或沟通方式猜测'};
}
export function followupBody(value=''){
 const original=String(value).replace(/\r/g,'').trim();
 const form=/Form Submission Data|A new form has been submitted|Details below\./i.test(original);
 if(form){const message=original.match(/(?:^|\n)[ \t]*Message[ \t]*[:：]?[ \t]*(?:\n[ \t]*)?([\s\S]*?)(?=\n[ \t]*(?:Source|Journey(?:[ _]session|[ _]events)?|User[ _]journey|Page[ _]url|Recipient)[ \t]*(?::|：|\n)|$)/i)?.[1];
  if(message?.trim())return {text:message.trim(),form:true,quoted:false,interests:original.match(/(?:^|\n)[ \t]*Interests[ \t]*[:：]?[ \t]*\n[ \t]*([^\n]+)/i)?.[1]?.trim()||''};
  return {text:'',form:true,quoted:false,interests:''};
 }
 const first=prefix(original);if(first)return {text:first,quoted:first!==original,form:false};
 const greeting=original.match(/(?:^|\n)[ \t]*((?:Dear|Hello|Greetings|Estimados|Hola|Bonjour)\b[\s\S]*)/i)?.[1];
 return {text:greeting?prefix(greeting):'',quoted:true,form:false};
}
// Formatting-only normalization binds a saved Chinese demand summary to the same
// customer email. It never matches a changed reply merely by inquiry/company ID.
export function canonicalMailBody(value=''){
 const [main,...trailer]=followupBody(value).text.split(/\n\s*(?:best regards|kind regards)\b/i);
 const commercialTail=trailer.join('\n').split('\n').filter(line=>!/^[<\s]*https?:/i.test(line)&&/\b(?:order|quotation|quote|price|budget|terms|units?|doors?|warranty)\b|订单|报价|预算|保修|交期|数量/i.test(line)).join('\n');
 const text=main+'\n'+commercialTail;
 return text.replace(/^\s*\d+[.)]?\s*$/gm,'').replace(/^\s*\d+[.)]\s*/gm,'').replace(/^\s*[-*]+\s*$/gm,'').normalize('NFKC').toLowerCase().replace(/[−–—]/g,'-').replace(/[^\p{L}\p{N}\p{Sc}\p{Sm}.,:;/+%!?()-]/gu,'');
}
export function matchingRecordedSummary(f,{recordedSummary='',inquiryOriginal=''}={}){
 if(!recordedSummary.trim()||followupSource(f).kind==='manual')return null;
 const accepted=chineseInquirySummary({demand_summary:recordedSummary});
 if(accepted.source!=='已录入中文摘要')return null;
 const expected=canonicalMailBody(inquiryOriginal),actual=canonicalMailBody(f.content);
 if(expected.length<200||actual!==expected)return null;
 return {text:recordedSummary.trim().split(/\n\s*\n/)[0],fullText:recordedSummary.trim()};
}
export function followupSummaryZh(f={},context={}){
 const source=followupSource(f),original=String(f.content||''),body=followupBody(original),first=prefix(original),quoted=body.quoted,text=body.text;
 const recorded=matchingRecordedSummary(f,context);if(recorded)return {...recorded,basis:'CRM已录入中文需求摘要；当前邮件正文一致；不代表已回复或已报价',source};
 // A Chinese manual note is already the primary evidence; keep its qualifiers verbatim.
 if(source.kind==='manual'&&/[\u3400-\u9fff]/u.test(first)&&!/[A-Za-z]{18}/.test(first)&&!/@|https?:/.test(first)){
  const clean=first.replace(/\s+/g,' ').trim();return {text:clean.length>220?clean.slice(0,220)+'…':clean,basis:'原备注中文摘录，原文保留',source};
 }
 const parts=[];if(body.form)parts.push('网站表单中的客户自述需求');
 if(quoted)parts.push('含转发或引用邮件，不能据此认定业务员已实际回复');
 else if(source.kind==='unknown'&&wholeMail(original))parts.push('整封邮件原文记录，不能据此认定为业务员主动跟进');
 const preparing=/\b(?:preparing|will\s+(?:prepare|send|provide)|plan\s+to|going\s+to).{0,70}(?:quot(?:e|ation)|proposal)|(?:将|准备|计划|稍后).{0,20}报价/isu.test(text);
 const notQuoted=/\b(?:not|never|haven['’]?t|have\s+not)\b[^\n.!?]{0,20}\b(?:sent|provided|attached|issued)\b[^\n.!?]{0,30}\b(?:quote|quotation)\b|\b(?:cannot|can['’]?t)\s+(?:quote|provide[^\n]{0,15}(?:quote|quotation))\b|(?:未|没有|还没|尚未).{0,12}(?:发送报价|报价)/isu.test(text);
 const deniedPlan=/\b(?:not|never|no longer|isn['’]?t|aren['’]?t|won['’]?t)\b.{0,20}(?:prepar|plan)|(?:不再|不|未).{0,8}(?:准备|计划).{0,12}报价/isu.test(text);
 if(deniedPlan)parts.push('原文否定准备报价或报价计划，不能认定已报价');
 else if(preparing)parts.push('提及正在准备或计划提供报价，尚不能认定已报价');
 else if(notQuoted)parts.push('提及尚未报价或未发送报价');
 else if(/\b(?:please\s+(?:send|provide|quote|share|offer)|request\s+for|we\s+(?:need|request))[^.!?\n]{0,65}(?:price|pricing|quote|quotation)|请(?:直接)?报价|请报.{0,12}(?:单价|价格)/isu.test(text))parts.push(f.direction==='inbound'?'客户询价请求，不代表我方已报价':'邮件包含询价要求，不能据此认定我方已报价');
 else if(/(?:please\s+)?find.{0,35}(?:attached.{0,20})?(?:quotation|quote)|(?:quotation|quote).{0,12}(?:is\s+)?attached|(?:已发送|附上|附件).{0,12}报价/isu.test(text))parts.push(f.direction==='inbound'?'客户来信提及报价或附件，不代表我方已报价':'提及报价或报价附件，实际发送及审批情况需核对');
 if(/\b(?:no reply|not replied|awaiting.{0,15}reply|waiting.{0,20}response)\b|未回复|等待.{0,8}回复/iu.test(text))parts.push('记录提及等待回复；不代表邮箱已完整核验');
 if(/phishing|scam|fraud|钓鱼|诈骗/iu.test(text))parts.push('记录人提示疑似钓鱼或欺诈风险，尚非独立核验结论');
 if(/(?:contact(?:ed)?|建联|联系).{0,30}(?:whatsapp|wechat|微信)|(?:whatsapp|wechat|微信).{0,30}(?:contact|建联|联系)/isu.test(text))parts.push('提及通过微信或WhatsApp联系');
 const selected=[];for(const [pattern,label] of [[/Wooden Doors/i,'木门'],[/Security Doors/i,'安全门'],[/Fire Doors/i,'防火门'],[/Smart Locks/i,'智能锁']])if(pattern.test(body.interests||''))selected.push(label);if(selected.length)parts.push('客户选择产品：'+selected.join('、'));
 const spanish=[];const hinged=text.match(/(\d+)\s+puertas?\s+abatibles?/i),sliding=text.match(/(\d+)\s+(?:puertas?\s+)?correderas?/i);if(hinged)spanish.push(hinged[1]+'樘平开门');if(sliding)spanish.push(sliding[1]+'樘推拉门');if(spanish.length)parts.push('需求数量：'+spanish.join('、'));
 const demand=chineseInquirySummary({original_message:text});
 if(demand.source==='需人工核对'&&!preparing&&!notQuoted&&!deniedPlan)parts.push('中文业务要点尚未可靠归纳，需展开原文核对'+(demand.text.includes('否定或条件')?'条件与限制':'业务要点'));
 if(!preparing&&!notQuoted&&!deniedPlan&&demand.source!=='需人工核对'&&!/^需求暂未可靠/.test(demand.text))parts.push((source.kind==='manual'?'记录涉及：':'邮件内容涉及：')+demand.text.replace(/数量未明确[。；]?/g,'').replace(/[；。]+$/,''));
 if(!parts.length)parts.push('暂未可靠提取中文业务要点，请展开原文核对');
 if(f.customer_feedback&&f.customer_feedback!==f.content){const feedback=String(f.customer_feedback).trim();if(/[\u3400-\u9fff]/u.test(feedback)&&!/[A-Za-z]{18}|@|https?:/u.test(feedback)&&!rawMail.test(feedback))parts.push('记录的客户反馈：'+feedback.slice(0,160));}
 return {text:[...new Set(parts)].join('；')+'。',basis:'本机规则摘要，须结合原文；不自动改变阶段',source};
}
