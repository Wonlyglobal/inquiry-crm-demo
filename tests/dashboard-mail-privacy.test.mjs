import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {compactFollowup} from '../assets/dashboard-inquiry-ledger.mjs';
import {renderMailActivity} from '../assets/mail-activity-dashboard.mjs';
test('sales ledger never emits customer identity from manual or synced notes',()=>{
 const item={id:'q',owner:'s'},followups=[{inquiry_id:'q',source:'manual',content:'Acme Secret Company 已联系',customer_feedback:'Acme Secret Company'}];
 assert.equal(compactFollowup(item,{followups,showCustomerDetails:false}),'已记录手动跟进');
 assert.match(compactFollowup(item,{followups,showCustomerDetails:true}),/Acme Secret Company/);
 const sync=[{inquiry_id:'q',source:'email_sync',content:'Acme Secret Company 邮件正文'}];
 assert.equal(compactFollowup(item,{followups:sync,showCustomerDetails:false}),'有系统同步记录');
 assert.equal(compactFollowup(item,{followupError:true,showCustomerDetails:false}),'跟进记录读取失败');
});
test('sales email statistics keep counts but expose no original-review or AI detail entry',()=>{
 const args=[[{id:'s',full_name:'Sales'}],{},'2026-12','2026-12-04',[]];
 const sales=renderMailActivity(...args,{showDetails:false}),manager=renderMailActivity(...args,{showDetails:true});
 assert.doesNotMatch(sales.table,/data-mail-activity-review|data-email-observation-sales|<th>操作/);
 assert.match(sales.table,/实际收件 \/ 发件/);
 assert.match(manager.table,/data-mail-activity-review/);
 assert.match(manager.table,/data-email-observation-sales/);
});
test('dashboard sales projection skips note bodies and mail reply detail reads',()=>{
 const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
 assert.match(html,/showCustomerDetails:profile.role!=="sales"/);
 assert.equal((html.match(/showDetails:profile.role!=="sales"/g)||[]).length,2);
 assert.match(html,/const ledgerMailPromise=profile.role==="sales"\?Promise.resolve\(new Map\(\)\):loadInquiryMailReplies/);
 assert.match(html,/select\(profile.role==="sales"\?"id,inquiry_id,method,source,direction,email_message_id,whatsapp_message_id,next_follow_up_at,completed_at,created_at":/);
});
