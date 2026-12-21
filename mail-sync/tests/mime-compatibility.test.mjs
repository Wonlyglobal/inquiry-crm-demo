import test from 'node:test';
import assert from 'node:assert/strict';
import nodemailer from 'nodemailer';
import {simpleParser} from 'mailparser';
// Stream transport serializes locally. No SMTP, database or credentials.
test('locked mail stack preserves Unicode, reply threading and attachment bytes',async()=>{
 const transport=nodemailer.createTransport({streamTransport:true,buffer:true,newline:'windows'});
 const replyId='<synthetic-original@example.invalid>';
 const sent=await transport.sendMail({from:'"合成销售" <sender@example.invalid>',to:'"Synthetic Buyer" <buyer@example.invalid>',cc:['copy@example.invalid'],subject:'合成报价 / Synthetic quote',text:'合成正文\nReply content',html:'<p>合成正文</p>',inReplyTo:replyId,references:[replyId],attachments:[{filename:'synthetic.txt',content:Buffer.from('synthetic attachment')}]});
 const parsed=await simpleParser(sent.message);
 assert.equal(parsed.subject,'合成报价 / Synthetic quote');
 assert.equal(parsed.to.value[0].address,'buyer@example.invalid');
 assert.equal(parsed.cc.value[0].address,'copy@example.invalid');
 assert.equal(parsed.from.value[0].name,'合成销售');
 assert.equal(parsed.inReplyTo,replyId);
 assert.ok([parsed.references].flat().includes(replyId));
 assert.match(parsed.text,/Reply content/);
 assert.equal(parsed.attachments[0].content.toString(),'synthetic attachment');
});

import {signedParts,scheduledParts,plainHtml,finishHtml} from '../src/mail-signature.mjs';
import {logo} from '../src/wonly-logo.mjs';
import {decorateMail} from '../src/mail-engagement.mjs';
test('stream-only MIME round trip preserves one inline logo and working untracked signature links',async()=>{
 const transport=nodemailer.createTransport({streamTransport:true,buffer:true,newline:'windows'});
 const signature='WONLY GROUP\n\nExample Sales\nEmail: example@sales.wonlyglobal.com\nwww.wonlyglobal.com';
 const quote='\n\n------------------ 原始邮件 ------------------\nQuoted text';
 const immediate=signedParts('First line\n\n'+signature+quote,signature);
 const scheduled=scheduledParts({body_text:immediate.text,signature_chars:Array.from(signature).length});
 const cid='logo@example.invalid';
 for(const parts of [immediate,scheduled])for(const tracked of [false,true]){
  const core=tracked?(await decorateMail(parts.core,'https://example.invalid/',async s=>s)).content:plainHtml(parts.core);
  const html=finishHtml(core,parts,cid);
  const result=await transport.sendMail({from:'rep@example.invalid',to:'buyer@example.invalid',subject:'Local fixture',text:parts.text,html,
   attachments:[{filename:'WONLY.png',content:logo,encoding:'base64',contentType:'image/png',cid}]});
  const parsed=await simpleParser(result.message,{skipImageLinks:true});
  assert.equal(parsed.attachments.length,1);
  assert.equal(parsed.attachments[0].cid,cid);
  assert.equal(parsed.attachments[0].content.toString('base64'),logo);
  assert.equal(parsed.html.split('src="cid:'+cid+'"').length,2);
  assert.equal(parsed.html.split('href="mailto:example@sales.wonlyglobal.com"').length,2);
  assert.match(parsed.html,/href="https:\/\/www.wonlyglobal.com\/"/);
  assert.ok(parsed.html.indexOf('WONLY GROUP')<parsed.html.indexOf('Quoted text'));
  assert.equal(parsed.text.split('WONLY GROUP').length,2);
 }
});

import {prepareFiles,redactMailFiles} from '../src/mail-files.mjs';
test('large catalogue survives MIME encoding as a download link in both alternatives',async()=>{
 const transport=nodemailer.createTransport({streamTransport:true,buffer:true});
 const key='1a'.repeat(32);
 const db={rpc:async()=>({data:{attempt:'demo',days:30,files:[{name:'Doors & Locks 画册.pdf',size:120*1048576,key}]}})};
 const file=await prepareFiles(db,'demo');
 const message=await transport.sendMail({from:'sales@example.invalid',to:'demo@example.invalid',
  subject:'Catalog',text:file.text+'See attached.',html:file.html+'<p>See attached.</p>'});
 const parsed=await simpleParser(message.message);
 assert.ok(message.message.length<8192);
 assert.equal(parsed.attachments.length,0);
 assert.match(parsed.html,/Doors &amp; Locks 画册.pdf/);
 for(const body of [parsed.html,parsed.text]){
  assert.ok(body.includes('mail-download.html#'+key));
  assert.ok(!redactMailFiles(body).includes(key));
 }
});
