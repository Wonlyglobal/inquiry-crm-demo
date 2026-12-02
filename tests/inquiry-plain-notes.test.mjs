import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';
for(const file of ['index.html','grace.html'])test(file+' pending review saves plain notes without first-contact or task arguments',async()=>{
 const s=fs.readFileSync(new URL('../'+file,import.meta.url),'utf8'),start=s.indexOf('      $("#add-follow").addEventListener("click", async () => {'),end=s.indexOf('      async function refreshFollowAssistant',start),fields=new Map(),calls=[];
 const $=key=>{if(!fields.has(key))fields.set(key,{value:'',checked:false,disabled:false,addEventListener:(event,fn)=>{fields.get(key).handler=fn}});return fields.get(key)};
 const c=vm.createContext({$,profile:{id:'sales',role:'sales'},currentInquiry:{id:'inquiry',owner_id:'sales',validity:'valid',invalid_review_status:'pending',status:'received'},crmReadOnly:false,toast:()=>{},loadTimeline:async()=>{},fmtDate:()=>"date",setDetailTab:()=>{},supabase:{rpc:async(name,args)=>{calls.push({name,args});return {error:null}}}});
 vm.runInContext(s.slice(start,end),c);$('#follow-content').value='已通过邮件联系，等待反馈';$('#follow-method').value='email';$('#follow-first-contact').checked=true;
 await $('#add-follow').handler();assert.equal(calls.length,1);assert.equal(calls[0].name,'record_inquiry_note');assert.deepEqual(Object.keys(calls[0].args).sort(),['customer_response','follow_content','follow_method','target_inquiry_id']);
 calls.length=0;c.currentInquiry.owner_id='someone-else';$('#follow-content').value='不允许';await $('#add-follow').handler();assert.equal(calls.length,0);
});
