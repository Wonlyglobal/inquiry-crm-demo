import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
for(const page of ['index.html','grace.html'])test(page+' checks template fields before immediate and scheduled delivery',()=>{
 const html=readFileSync(page,'utf8'),start=html.indexOf('for(const selector of ["#mail-compose-subject","#mail-compose-body"])');
 assert.ok(start>html.indexOf('$("#mail-compose-form").addEventListener("submit"'));
 const end=html.indexOf('const files=',start);
 assert.ok(end< html.indexOf('schedule_mailbox_message_from',start)&&end<html.indexOf('mailbox-compose-send',start));
 const run=Function('$','mailComposerMessage','toast',html.slice(start,end));
 function check(subject,body,reply=false){
  let selected;
  run(id=>({value:id.endsWith('subject')?subject:body,focus(){},setSelectionRange(a,b){selected=this.value.slice(a,b)}}),reply,()=>{});
  return selected;
 }
 assert.equal(check('Re: {{original_subject}}','{{sender_name}}'),'{{original_subject}}');
 assert.equal(check('Hello','Best regards,\n{{sender_name}}'),'{{sender_name}}');
 assert.equal(check('Hi','Hello\n---------- 原始邮件 ----------\n{{customer_name}}',true),undefined);
 assert.equal(check('Hi','Best regards,\nChloe'),undefined);
});
