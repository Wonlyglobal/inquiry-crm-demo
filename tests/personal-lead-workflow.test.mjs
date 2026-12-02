import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {beijingInput,beijingInstant,profileFields,activityReadback} from '../assets/personal-lead-workflow.mjs';
test('action deadlines consistently use Beijing time independent of browser timezone',()=>{assert.equal(beijingInstant('2026-11-17T18:00'),'2026-11-17T10:00:00.000Z');assert.equal(beijingInput('2026-11-17T10:00:00Z'),'2026-11-17T18:00');assert.equal(beijingInstant(''),null);assert.throws(()=>beijingInstant('bad'))});
test('profile revision payload cannot change source or acquisition and recorded dates',()=>{assert.deepEqual(profileFields({company:'A',country:'CN',source:'email',acquired_on:'2026-01-01',recorded_at:'x'}),{company:'A',contact:'',country:'CN',demand:''})});
test('personal list is independent from the period statistics and only sales mounts it',()=>{const s=fs.readFileSync(new URL('../assets/sales-leads-page.mjs',import.meta.url),'utf8');assert.match(s,/data.actor.role==='sales'/);assert.match(s,/Promise.allSettled/);assert.match(s,/personalWorkflow\?\.hasUnsaved\(\)/);const module=fs.readFileSync(new URL('../assets/personal-lead-workflow.mjs',import.meta.url),'utf8');assert.match(module,/personal_sales_lead_country_list/);assert.doesNotMatch(module,/localStorage|sessionStorage/);assert.match(module,/history_total/);assert.match(module,/request_id:v.request_id/)});

import {historyMarkup,mountInquiryLeadHistory} from '../assets/inquiry-lead-history.mjs';
test('linked opportunity history escapes notes and does not request data for non-own sales',async()=>{const html=historyMarkup({history_total:1,offset:0,history:[{at:'2026-11-17T10:00:00Z',note:'<script>bad</script>',next_action:'<img>',next_due_at:'2026-11-18T10:00:00Z'}]});assert.doesNotMatch(html,/<script>|<img>/);assert.match(html,/&lt;script&gt;/);let calls=0;const host={hidden:false,replaceChildren(){}};await mountInquiryLeadHistory(host,{rpc:()=>{calls++}}).refresh({inquiryId:'x',ownSales:false});assert.equal(calls,0);assert.equal(host.hidden,true)});
test('both application entry points mount linked lead history only for original owner sales',()=>{for(const file of ['index.html','grace.html']){const html=fs.readFileSync(new URL('../'+file,import.meta.url),'utf8');assert.match(html,/id="detail-lead-history"/);assert.match(html,/ownSales:profile.role==='sales'&&inquiry.owner_id===profile.id/);assert.match(html,/mountInquiryLeadHistory/)}});

test('saved lead receipt must match this lead, note and saved timestamp before showing readback success',()=>{
 const detail={lead:{id:'lead'},history:[{note:'准备报价，规格待确认',at:'2026-12-02T02:00:00Z'}]},receipt={id:'lead',saved_at:'2026-12-02T02:00:00Z'};
 assert.equal(activityReadback(detail,receipt,' 准备报价，规格待确认 ').note,'准备报价，规格待确认');
 assert.equal(activityReadback(detail,{...receipt,id:'other'},'准备报价，规格待确认'),null);
 assert.equal(activityReadback(detail,{...receipt,saved_at:'2026-12-02T03:00:00Z'},'准备报价，规格待确认'),undefined);
 assert.equal(activityReadback(detail,receipt,'已报价'),undefined);
});
