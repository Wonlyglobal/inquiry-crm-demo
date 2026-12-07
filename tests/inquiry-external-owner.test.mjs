import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {inquiryOwnerName} from '../assets/inquiry-external-owner.mjs';
import {buildCustomerDirectory} from '../assets/customer-directory.mjs';
test('external ownership is displayed without an auth identity and remains separate per external owner',()=>{
 assert.equal(inquiryOwnerName({external_owner_name:'西班牙代理商蒋总'},[]),'西班牙代理商蒋总');
 const base={owner_id:null,companies:{id:'c',name:'Example'},status:'received'};
 const rows=buildCustomerDirectory([{...base,id:'a',external_owner_name:'代理甲'},{...base,id:'b',external_owner_name:'代理乙'},{...base,id:'c'}]);
 assert.equal(rows.length,2);assert.deepEqual(rows.map(x=>x.ownerName),['代理甲','代理乙']);
});
test('external save path never invokes email or group delivery, and public pool queries exclude external owners',()=>{
 const s=fs.readFileSync(new URL('../index.html',import.meta.url),'utf8');
 const path=s.slice(s.indexOf('$("#external-owner-save").onclick='),s.indexOf('let assignmentSuggestion=null;'));
 assert.match(path,/record_external_inquiry_owner/);assert.doesNotMatch(path,/email-forward|group-notify|request_original_email_forward/);
 assert.match(s,/if\(view==="public-pool"\)\{q=q.is\("external_owner_name",null\)/);
 assert.match(s,/#detail-kpi-owner"\).textContent = inquiryOwnerName/);
});

import {summarizeInquiryMail} from '../assets/inquiry-mail-replies.mjs';
test('external assignment is not presented as unassigned or a fabricated sales reply',()=>{const r=summarizeInquiryMail({id:'e',external_owner_name:'蒋总'});assert.equal(r.code,'external_owner');assert.equal(r.lastReply,null);assert.doesNotMatch(r.label,/尚未分配/);});
