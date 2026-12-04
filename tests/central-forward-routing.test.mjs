import test from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';
import {isCentralInternalForward,applyCentralForwardRoute,reconcileCentralForwardRoutes} from '../mail-sync/src/central-forward-routing.mjs';
const connection={id:'central',email:'WONLYGLOBAL@WONLY.NET',mailbox_kind:'shared_inquiry'};
const message={id:'mail',direction:'outbound',folder:'Sent',sender_email:'wonlyglobal@wonly.net',subject:'Fwd: Inquiry'};
test('only real central sent forwards are internal routing, never drafts or personal sender copies',()=>{
 assert.equal(isCentralInternalForward(message,connection),true);
 for(const patch of [{direction:'inbound'},{folder:'Drafts'},{folder:'Outbox'},{sender_email:'spoof@example.com'},{subject:'Re: Inquiry'}])assert.equal(isCentralInternalForward({...message,...patch},connection),false);
 assert.equal(isCentralInternalForward(message,{...connection,mailbox_kind:'personal'}),false);
});
test('routing uses stored message id only; failures stop cursor advancement; internal forwards bypass customer reply path',async()=>{
 const calls=[];const db={rpc:async(name,args)=>{calls.push({name,args});return {data:{kind:'assignment_forward',inquiry_id:'original'}}}};
 const r=await applyCentralForwardRoute(db,message,connection);assert.equal(r.internalForward,true);assert.equal(r.message.inquiry_id,'original');assert.deepEqual(calls[0].args,{target_message:'mail'});
 await reconcileCentralForwardRoutes(db,connection);assert.equal(calls[1].args.batch_size,25);
 await applyCentralForwardRoute(db,message,{...connection,email:'someone@example.com'});assert.equal(calls.length,2);
 await assert.rejects(()=>applyCentralForwardRoute({rpc:async()=>({error:Error('audit failure')})},message,connection),/audit failure/);
});
test('node and deployed edge routing sources match exactly',async()=>{for(const name of ['index.mjs','central-forward-routing.mjs'])assert.equal(await readFile(new URL('../mail-sync/src/'+name,import.meta.url),'utf8'),await readFile(new URL('../supabase/functions/mail-sync-worker/runtime/'+name,import.meta.url),'utf8'));});
