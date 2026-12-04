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
test('central forwarded website copies enter original-link triage and never create another inquiry',async()=>{
 const vm=await import('node:vm');const source=await readFile(new URL('../mail-sync/src/index.mjs',import.meta.url),'utf8');
 const start=source.indexOf('async function createInquiryFromShared('),end=source.indexOf('\nfunction ruleSummary(',start);let inserted;
 const db={from(table){if(table==='email_intake')return {insert(row){inserted=row;return {select:()=>({single:async()=>({data:{id:'triage'}})})}}};if(table==='profiles')return {select(){return {eq(){return this},then(done){return Promise.resolve({data:[]}).then(done)}}}};throw Error('unexpected auto-create '+table)}};
 const context=vm.createContext({db,isCentralMailbox:c=>c.email==='wonlyglobal@wonly.net',parseWebsiteFormMessage:()=>({email:'buyer@example.com',companyName:'Synthetic Buyer',product:'Doors'}),console});
 vm.runInContext(source.slice(start,end),context);const r=await context.createInquiryFromShared({direction:'inbound',sender_email:'inquiry@wonlyglobal.com',subject:'Fw: New WONLY Contact Enquiry',body_text:'Forwarded website form'},{mailbox_kind:'shared_inquiry',email:'wonlyglobal@wonly.net',created_by:'synthetic-owner'});
 assert.equal(r.id,null);assert.equal(r.intakeId,'triage');assert.equal(r.method,'shared_mailbox_pending_triage');assert.equal(inserted.inquiry_id,null);
});
