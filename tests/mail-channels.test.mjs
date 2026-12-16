import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareScheduledTracking,activateTracking} from '../mail-sync/src/scheduled-tracking.mjs';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
test('worker preserves callback and destination restrictions',()=>{
 const canonical=stripTypeScriptTypes(readFileSync('supabase/functions/_shared/mail-engagement.ts','utf8')).replace(/\s/g,'');
 assert.equal(readFileSync('mail-sync/src/mail-engagement.mjs','utf8').replace(/\s/g,''),canonical);
});
test('scheduled CC tracking activates after acceptance only, no silent opt-in',async()=>{
 const job={sender_user_id:'user',source_lead_id:'lead',cc_emails:['copy@example.org'],recipient_email:'customer@example.org',body_text:'https://www.wonlyglobal.com/door'};
 let row;
 const db={from(){return this},insert(x){row=x;return this},update(x){Object.assign(row,x);return this},select(){return this},eq(){return this},single(){return {data:{id:'unique'}}}};
 assert.equal(await prepareScheduledTracking(db,job,{},''),null);
 job.track_interactions=true;
 const prepared=await prepareScheduledTracking(db,job,{id:'box'},'https://example.org');
 assert.equal(row.has_cc,true);
 assert.equal(row.source_lead_id,'lead');
 assert.equal(row.sent_at,undefined);
 assert.match(prepared.content,/mail-event/);
 assert.equal(await activateTracking(db,prepared,'2026-12-16','mid'),true);
 assert.equal(row.message_id,'mid');
});
test('edge scheduling consumes only new opted-in queue rows under the worker lease',()=>{
 const src=readFileSync('mail-sync/src/index.mjs','utf8');
 assert.match(src.slice(src.indexOf('export async function runEdgeCycle')),/runWithEdgeWorkerLease[\s\S]*processOutbox\(true\)/);
 for(const status of ['sending','pending'])assert.ok(src.includes(".eq('edge_scheduled',edge).eq('status','"+status+"')"));
 assert.ok(src.includes("if(accepted)"));
});
