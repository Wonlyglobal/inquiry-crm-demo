import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {initialLeadFollowup,followupAction} from '../assets/lead-entry-followup.mjs';
import {leadInformationHtml} from '../assets/lead-detail-ui.mjs';
test('manual entry can save no first followup, note alone, or note and Beijing due time',()=>{
 assert.deepEqual(initialLeadFollowup({}),{note:'',next_due_at:null});
 assert.deepEqual(initialLeadFollowup({progress_note:' 已联系客户确认规格 '}),{note:'已联系客户确认规格',next_due_at:null});
 assert.deepEqual(initialLeadFollowup({progress_note:'已联系客户确认规格',followup_due:'2026-12-05T09:30'}),{note:'已联系客户确认规格',next_due_at:'2026-12-05T01:30:00.000Z'});
 for(const v of [{followup_due:'2026-12-05T09:30'},{progress_note:'短'},{progress_note:'a'.repeat(2001)},{progress_note:'合成跟进备注',followup_due:'2026-02-30T09:30'}])assert.throws(()=>initialLeadFollowup(v));
 assert.equal(followupAction('','2026-12-05T09:30'),'跟进客户');assert.equal(followupAction('核对规格','2026-12-05T09:30'),'核对规格');assert.equal(followupAction('',''),'');
});
test('saved followup and next date are visible without opening another panel, and escaped',()=>{
 const options={actor:{role:'sales',id:'s'},names:{s:'业务员'},sources:{}};
 const lead={id:'x',sales_id:'s',company:'合成客户',demand:'钢门需求',progress_note:'<script>bad()</script>',next_due_at:'2026-12-05T01:30:00Z'};
 const html=leadInformationHtml(lead,options);assert.match(html,/预计下次跟进/);assert.match(html,/2026/);assert.doesNotMatch(html,/<script>/);assert.match(html,/&lt;script&gt;/);
 assert.match(leadInformationHtml({...lead,next_done_at:'2026-12-04T01:30:00Z'},options),/上次计划已完成/);
 const {next_due_at,...withoutDue}=lead;assert.doesNotMatch(leadInformationHtml(withoutDue,options),/lead-next-followup/);
});
test('entry fields follow basic demand and single save uses atomic RPC, without changing Excel import',()=>{
 const html=readFileSync(new URL('../sales-leads.html',import.meta.url),'utf8'),page=readFileSync(new URL('../assets/sales-leads-page.mjs',import.meta.url),'utf8');
 assert.ok(html.indexOf('name="progress_note"')>html.indexOf('name="demand"'));assert.ok(html.indexOf('name="followup_due"')<html.indexOf('保存客户与跟进'));
 assert.match(page,/rpc\('record_sales_lead_with_activity',\{lead_row:\{\.\.\.row,request_id:requestId\},\.\.\.followup,customer_grade:values.customer_grade\|\|''\}\)/);
 const migration=readFileSync(new URL('../supabase/migrations/20261204150000_lead_entry_followup.sql',import.meta.url),'utf8');
 assert.match(migration,/security invoker/);assert.match(migration,/public.record_sales_leads/);assert.match(migration,/public.record_personal_lead_activity/);assert.doesNotMatch(migration,/create policy|alter table|set_config|update private\./);
});

import {bindLeadNoteRequirement} from '../assets/lead-entry-followup.mjs';
test('note requirement follows restored, cleared and reset due times',async()=>{
 const form=new EventTarget(),due=new EventTarget(),note={},label={},choice=new EventTarget(),custom={};
 form.elements={progress_choice:choice,progress_note:note,followup_due:due};
 form.ownerDocument={defaultView:new EventTarget()};
 form.querySelector=s=>s==='[data-note-label]'?label:custom;
 due.value='2026-12-17T09:00';
 bindLeadNoteRequirement(form);
 assert.equal(choice.required,true);assert.doesNotMatch(label.textContent,/选填/);
 due.value='';due.dispatchEvent(new Event('input'));
 assert.equal(choice.required,false);assert.match(label.textContent,/选填/);
 due.value='2026-12-17T09:00';due.dispatchEvent(new Event('change'));
 assert.equal(choice.required,true);
 choice.value='custom';choice.dispatchEvent(new Event('change'));
 assert.equal(custom.hidden,false);assert.equal(note.required,true);assert.equal(note.disabled,false);
 choice.value='尚未联系';choice.dispatchEvent(new Event('change'));
 assert.equal(custom.hidden,true);assert.equal(note.disabled,true);assert.equal(note.required,false);
 form.dispatchEvent(new Event('reset'));due.value='';await Promise.resolve();
 assert.equal(choice.required,false);assert.match(label.textContent,/选填/);
});
test('preset or custom text is saved without leaking a stale draft or custom marker',()=>{
 const html=readFileSync(new URL('../sales-leads.html',import.meta.url),'utf8');
 const options=html.match(/<select name="progress_choice">([\s\S]*?)<\/select>/)[1];
 assert.match(options,/value="custom"/);
 for(const [,progress_choice] of options.matchAll(/<option>([^<]+)<\/option>/g))
  assert.equal(initialLeadFollowup({progress_choice,progress_note:'旧的自定义内容',followup_due:'2026-12-17T09:00'}).note,progress_choice);
 assert.equal(initialLeadFollowup({progress_choice:'custom',progress_note:' 约好明天回电 '}).note,'约好明天回电');
 assert.throws(()=>initialLeadFollowup({progress_choice:'custom',progress_note:'    '}));
 assert.throws(()=>initialLeadFollowup({progress_choice:'',followup_due:'2026-12-17T09:00'}));
});
