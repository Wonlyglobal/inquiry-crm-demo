import test from 'node:test';
import assert from 'node:assert/strict';
import {fetchByUid,checkReceipts} from '../mail-sync/src/p9.mjs';

test('a deleted message separates sequence numbers from UIDs',()=>{
  const mailbox=[...Array.from({length:445},(_,i)=>i+2),447,448];
  const client={fetch(range,fields,options){
    const start=Number(range.split(':')[0]);
    assert.equal(fields.uid,true);
    return mailbox.filter((uid,i)=>(options?.uid?uid:i+1)>=start);
  }};
  assert.deepEqual(client.fetch('447:*',{uid:true}),[448]);
  assert.deepEqual(fetchByUid(client,447),[447,448]);
});
test('alert failures are propagated to optional stage handler',async()=>{
  await assert.rejects(checkReceipts({rpc:async()=>({error:new Error('unavailable')})}),/unavailable/);
});

import {receiveP7} from '../mail-sync/src/p7.mjs';
const sid='00000000-0000-4000-8000-000000000001';
const connection={email:'inquiry@wonlyglobal.com',mailbox_kind:'shared_inquiry'};
const row={direction:'inbound',sender_email:'notify@web3forms.com',message_id:'synthetic',
  body_text:`name: QA
email: test@example.invalid
source: quote_modal
submission_id: ${sid}
form_version: p7_1
landing_page: /projects/
message: Product details`};
for(const [status,count,id] of [['review',1,null],['invalid',1,null],['failed',2,'fixture'],['unknown',1,null]]){
  test('bounded retry for '+status,async()=>{
    let calls=0,pending;
    const db={rpc:async(name,{payload,envelope})=>{
      assert.equal(payload.submission_id,sid);
      assert.equal(envelope.message_id,row.message_id);
      return {data:++calls===1?{status}:{status:'duplicate',submission_id:sid,inquiry_id:'fixture'}};
    },from:()=>({upsert:async r=>{pending=r;return {}}})};
    assert.equal((await receiveP7(db,row,connection)).id,id);
    assert.equal(calls,count);
    if(id)assert.equal(pending,undefined);
    else assert.equal(pending.parsed_data.review_code,status==='unknown'?'unconfirmed':status);
  });
}
