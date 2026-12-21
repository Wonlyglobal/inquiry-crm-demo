import test from 'node:test';
import assert from 'node:assert/strict';
import {recoverWebMail} from '../src/web-recovery.mjs';
import {chooseEdgeMailboxes} from '../src/edge-cycle.mjs';

const connection={id:'box',status:'connected',sync_enabled:true,mailbox_kind:'shared_inquiry',email:'inquiry@wonlyglobal.com'};
test('process both shared mailboxes, exclude manually synced box',()=>{
  const all=[{...connection,id:'other'},connection];
  assert.equal(chooseEdgeMailboxes(all).length,2);
  assert.deepEqual(chooseEdgeMailboxes(all,{skipConnectionId:'other'}),[connection]);
});
test('inspect gaps only, UID not sequence, never replay normal intake',async()=>{
  const calls=[],sender_email='notify@web3forms.com';
  const db={
    from(){return this},select(){return this},eq(){return this},gte(){return this},
    lte(){return {data:[{uid:11},{uid:'13'}]}},
    rpc(name,{item}){assert.equal(name,'recover_web_receipt');calls.push(item.uid);return {data:'linked'}}
  };
  const client={mailbox:{uidValidity:2n},async *fetch(range,fields,opt){
    assert.equal(range,'1,2,3,4,5,6,7,8,9,10,12');assert.equal(opt.uid,true);assert.ok(!fields.source);
    for(const uid of [9,10,12,13])yield {uid,size:2100,envelope:{from:[{address:uid===9?'other':sender_email}]}};
  },fetchOne(id,fields,opt){assert.equal(opt.uid,true);return {uid:Number(id),source:'fixture'}}};
  const args={db,client,connection,folder:'INBOX',uidValidity:'2',last:13,deadline:Infinity,
    parse:({uid})=>({uid,sender_email,body_text:'form_version : p7_1\r\n'})};
  for(const overrides of [{uidValidity:'1'},{folder:'Junk'},{last:0},{connection:{...connection,mailbox_kind:'personal'}},{deadline:0}])
    await recoverWebMail({...args,...overrides});
  assert.deepEqual(calls,[]);
  await recoverWebMail(args);
  assert.deepEqual(calls,[10,12]);
  const stages=[];
  await recoverWebMail({...args,report:s=>stages.push(s),db:{...db,rpc(name,{item}){
    return item.uid===10?{error:{code:'42501'}}:db.rpc(name,{item});
  }}});
  assert.deepEqual(calls,[10,12,12]);
  assert.ok(stages.includes('42501') && stages.includes('linked'));
});
