import test from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';import vm from 'node:vm';
import {canConfigureSharedMailbox} from '../supabase/functions/mailbox-connect/shared-mailbox-policy.mjs';
test('shared mailbox extension is limited to the two approved addresses and existing administrators',()=>{
 for(const email of ['inquiry@wonlyglobal.com','wonlyglobal@wonly.net',' WONLYGLOBAL@WONLY.NET ']){assert.equal(canConfigureSharedMailbox(email,true),true);assert.equal(canConfigureSharedMailbox(email,false),false)}
 for(const email of ['owner@wonly.net','wonlyglobal@wonly.net.attacker.com','other@example.com',''])assert.equal(canConfigureSharedMailbox(email,true),false);
});
test('central connection opens exact shared mailbox without altering the existing inquiry connection',async()=>{
 for(const file of ['index.html','grace.html']){
  const s=await readFile(new URL('../'+file,import.meta.url),'utf8');const line=s.split('\n').find(l=>l.includes('$("#connect-central-inquiry").addEventListener'));let handler,args;
  vm.runInNewContext(line,{$:()=>({addEventListener:(_,h)=>handler=h}),profile:{id:'owner'},openMailboxBinding:(...a)=>{args=a}});handler();assert.deepEqual(Array.from(args),['owner',true,true,'wonlyglobal@wonly.net']);
  assert.match(s,/mailboxEmailValue = sharedInquiry \? sharedEmail/);assert.match(s,/mailbox-email"\)\.readOnly = sharedInquiry/);
 }
 const source=await readFile(new URL('../supabase/functions/mailbox-connect/index.ts',import.meta.url),'utf8');assert.match(source,/!canConfigureSharedMailbox\(email,canManageOthers\)/);assert.match(source,/eq\("email", email\)\.maybeSingle/);
});
