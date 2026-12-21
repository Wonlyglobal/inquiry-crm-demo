import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {receiveP7} from '../mail-sync/src/p7.mjs';

const file = path => readFile(new URL('../'+path,import.meta.url),'utf8');
test('worker build preserves P7 and both consumers share the restricted RPC', async()=>{
  for(const name of ['index','p7','website-form'])
    assert.equal(await file('mail-sync/src/'+name+'.mjs'),await file('supabase/functions/mail-sync-worker/runtime/'+name+'.mjs'));
  assert.match(await file('mail-sync/src/index.mjs'),/await receiveP7\(/);
  assert.match(await file('supabase/functions/website-inquiry-intake/index.ts'),/rpc\("wonly_p7_receive"/);
  const sql=await file('supabase/migrations/20261221041500_p7_receipt.sql');
  assert.match(sql,/revoke all on function public.wonly_p7_receive\(jsonb,jsonb\) from public,anon,authenticated/);
  assert.match(sql,/pg_advisory_xact_lock/);
});
test('matching receipts link once, uncertain identities stay in review and legacy mail passes through',async()=>{
  const sid=randomUUID(), lead=randomUUID(), reviews=[];
  const fields={name:'Project QA',submission_id:sid,form_version:'p7_1',source:'quote_modal',email:'example@example.invalid',message:'Line one\nLine two',entry_channel:'organic_search',landing_page:'/projects/'};
  const mail={direction:'inbound',sender_email:'notify@web3forms.com',message_id:randomUUID(),subject:'WONLY Enquiry',body_text:Object.entries(fields).map(([k,v])=>k+'  : '+v).join('\n')};
  const box={mailbox_kind:'shared_inquiry',email:'inquiry@wonlyglobal.com'};
  let calls=0;
  const db={rpc:async(name,{payload})=>{
    assert.equal(name,'wonly_p7_receive');
    assert.equal(payload.submission_id,sid);
    calls++;
    return {data:{status:'duplicate',submission_id:sid,inquiry_id:lead}};
  },from:name=>({upsert:async(row,options)=>{
    assert.equal(name,'email_intake');assert.equal(options.ignoreDuplicates,true);reviews.push(row);return {};
  }})};
  assert.equal((await receiveP7(db,mail,box)).id,lead);
  assert.equal(await receiveP7(db,{...mail,direction:'outbound'},box),null);
  assert.equal(await receiveP7(db,{...mail,body_text:mail.body_text.replace('p7_1','p5_1')},box),null);
  assert.equal((await receiveP7(db,{...mail,body_text:mail.body_text+'\nemail: other@example.invalid'},box)).id,null);
  assert.equal(calls,1);
  assert.equal(reviews.length,1);
  assert.equal(reviews[0].processing_status,'pending_review');
});
