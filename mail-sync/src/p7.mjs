import {parseWebsiteFormMessage} from './website-form.mjs';

export function isProvider(row) {
  return row.direction === 'inbound' && row.sender_email?.toLowerCase() === 'notify@web3forms.com';
}

export async function receiveP7(db, row, connection) {
  if (!isProvider(row) || connection.mailbox_kind !== 'shared_inquiry' ||
      connection.email?.toLowerCase() !== 'inquiry@wonlyglobal.com') return null;
  const body = (row.body_text || '').replace(/\r\n?/g,'\n');
  if (!/^form[ _]version[ \t]*:[ \t]*p7_1[ \t]*$/im.test(body)) return null;
  const form = parseWebsiteFormMessage(row);
  const fields = form?.rawFields || {};
  const sid = fields.submission_id;
  const received = row.received_at || new Date().toISOString();
  const unique = ['name','email','source','submission_id','form_version','landing_page','message']
    .every(k => body.match(new RegExp('^\\s*'+k+'[ \\t]*:', 'gim'))?.length === 1);
  let reviewCode = unique ? 'invalid_envelope' : 'missing_or_duplicate_field';
  if (unique && form && row.message_id && fields.form_version==='p7_1') {
    const payload = {
      submission_id:sid, form_version:'p7_1', source:form.sourceDetail,
      name:form.name, email:form.email, company:form.companyName, country:form.country,
      job_title:form.jobTitle, phone:form.phone, product:form.product, quantity:form.quantity,
      timeline:form.timeline, business_type:form.businessType,
      message:body.match(/^message[ \t]*:[ \t]*([\s\S]*?)(?=^(?:source|language|entry_channel|form_version|submission_id|journey_session|journey_events|landing_page)[ \t]*:|(?![\s\S]))/im)?.[1].trim() || form.customerMessage,
      entry_channel:fields.entry_channel, landing_page:form.attribution.landingPage,
      utm_source:form.attribution.utmSource, utm_medium:form.attribution.utmMedium,
      utm_campaign:form.attribution.utmCampaign, referrer_url:form.attribution.referrerUrl,
      session_ref:form.attribution.sessionRef, journey_events:form.journeyEvents,
    };
    const envelope = {message_id:row.message_id, subject:row.subject, body_text:row.body_text,
      creator:connection.created_by, recipient:connection.email, received_at:received, fields};
    // Retry only a confirmed failed transaction with the same idempotency keys.
    // Never retry a conflict, an ambiguous response, or an identity decision.
    for (let attempt=0; attempt<2; attempt++) {
      const {data,error} = await db.rpc('wonly_p7_receive',{payload,envelope});
      if (error) throw error;
      if (data?.submission_id === sid && data.inquiry_id && ['completed','duplicate'].includes(data.status))
        return {id:data.inquiry_id,method:'website_p7_receipt'};
      reviewCode = ['review','invalid','failed'].includes(data?.status) ? data.status : 'unconfirmed';
      if (reviewCode !== 'failed') break;
    }
  }
  // Unverified identities stay independent. Do not match by subject or reply headers.
  const {error} = await db.from('email_intake').upsert({
    message_id:row.message_id || null, sender_email:row.sender_email, recipient_email:connection.email,
    subject:row.subject, body_text:row.body_text || '', received_at:received,
    processing_status:'pending_review', created_by:connection.created_by,
    parsed_data:{detected_source:'website',triage_reason:'website_identity_review',review_code:reviewCode,submission_id:sid || null},
  },{onConflict:'message_id',ignoreDuplicates:true});
  if (error) throw error;
  return {id:null,method:'website_identity_review'};
}
