import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {syncBrief,verifyBrief,showBrief} from '../assets/inquiry-review.mjs';

const make=()=>({
 id:'sample',updated_at:'2026-01-01',researched_at:'2026-01-01',name:'Example',country:'A',
 ai_summary:'公司提供设备。2008 年的工厂资料仅供参考。',main_business:'设备',
 risks_counterevidence:[{risk:'在营状态待核实'}],research_evidence_sources:[{url:'https://example.org'}],
 research_sales_brief:{public_research:{summary:'旧总结',status:'company_match_required',facts:[{fact:'示例'}]},next_best_action:'原人工建议'}
});
test('synchronize body, evidence, risk and both summary readers without promoting identity',()=>{
 const old=make(),next=structuredClone(old);
 next.ai_summary='2025 年的报告记录了设备销售。';
 syncBrief(next,old);
 const b=next.research_sales_brief;
 assert.equal(b.decision_summary,b.public_research.summary);
 assert.match(b.decision_summary,/候选企业.*待核实/s);
 assert.match(b.decision_summary,/2025.*在营状态待核实.*1 条/s);
 assert.equal(b.next_best_action,'原人工建议');
 assert.equal(old.research_sales_brief.public_research.summary,'旧总结');
 assert.deepEqual(b.public_research.facts,old.research_sales_brief.public_research.facts);
 const retry=structuredClone(next);syncBrief(retry,next);
 assert.equal(retry.research_sales_brief.sync_version.id,b.sync_version.id);
 verifyBrief(retry,next);
 assert.throws(()=>verifyBrief(old,next),/回读/);
 assert.throws(()=>verifyBrief({...retry,research_evidence_sources:[]},next),/回读/);
 assert.throws(()=>syncBrief({...retry,ai_summary:''},next),/空白/);
 assert.throws(()=>syncBrief({...retry,name:'Another'},next),/主体/);
});
test('long evidence preserves qualification, no website text for missing manual body',()=>{
 const c=make();c.ai_summary='历史经营。'.repeat(230)+'同名公司仍待核实。';
 syncBrief(c,null);assert.match(c.research_sales_brief.decision_summary,/同名公司仍待核实/);
 const empty=make();empty.ai_summary='';syncBrief(empty,null);
 assert.equal(empty.research_sales_brief.public_research.summary,'旧总结');
});
test('same-version attachment lookup, upload, audit and readback; no duplicate on reopen',async()=>{
 const c=make();syncBrief(c,null);
 const input={parentElement:{},files:[new Blob(['%PDF-sample'])]},status={},note={};
 const root={querySelector:key=>({'[data-sync-status]':status,'[data-report-status]':note,'[data-report-file]':input})[key]};
 let doc=null,uploads=0,audits=0;
 const client={storage:{from(){return {upload:async(path,file,opts)=>{assert.equal(opts.upsert,false);uploads++;return {}}}}},
  from(table){return {select(){return this},eq(){return this},maybeSingle:async()=>({data:doc}),
  insert(row){if(table==='audit_logs'){audits++;return {}}doc={...row,id:'doc'};return this},
  async single(){return {data:table==='companies'?c:doc}}}}};
 const open=async role=>{showBrief(c,root,client,{role,id:'owner'});await new Promise(r=>setImmediate(r))};
 await open('marketing');assert.ok(input.parentElement.hidden);
 await open('owner');assert.equal(input.parentElement.hidden,false);
 await input.onchange();assert.match(note.textContent,/已归档/);
 await open('owner');assert.equal(input.parentElement.hidden,true);
 assert.equal(uploads,1);assert.equal(audits,1);
});
for(const file of ['index.html','grace.html'])test(file+' verifies version on update and review',()=>{
 const html=readFileSync(file,'utf8');
 assert.match(html,/update\(companyUpdate\).*eq\("updated_at",before.updated_at\)/);
 assert.match(html,/verifyBrief\(checked.data,companyUpdate\)/);
 assert.match(html,/register_official_inquiry/);
 assert.match(html,/mountReview\(.*profile.role==="owner"&&!crmReadOnly/);
});
