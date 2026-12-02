import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';
import {manualNoteHistory,paintManualNotes} from '../assets/inquiry-note-history.mjs';
class Node{constructor(tag){this.tag=tag;this.children=[];this.textContent=''}append(...items){this.children.push(...items)}replaceChildren(){this.children=[]}setAttribute(k,v){this[k]=v}}
test('manual note history excludes synchronized emails and unknown source, latest first with complete original',()=>{
 const notes=[{id:'old',source:'manual',content:'客户暂未确认数量',created_at:'2026-11-01T00:00:00Z'},
 {id:'new',source:'manual',author_id:'sales',profiles:{full_name:'测试业务员'},method:'whatsapp',content:'准备报价，不代表已报价。<script>test</script>',customer_feedback:'需要确认运输条件',created_at:'2026-11-02T00:00:00Z',next_follow_up_at:'2026-11-03T00:00:00Z'},
 {id:'sync',source:'email_sync',content:'同步邮件',created_at:'2026-11-04T00:00:00Z'},
 {id:'unknown',content:'来源不明确',created_at:'2026-11-05T00:00:00Z'}];
 assert.deepEqual(manualNoteHistory(notes).map(x=>x.id),['new','old']);
 const previous=globalThis.document;globalThis.document={createElement:tag=>new Node(tag)};
 try{const host=new Node('div');paintManualNotes(host,notes,value=>value);assert.equal(host.children.length,2);
 const first=host.children[0];assert.equal(first['data-manual-note'],'new');assert.match(first.children[0].textContent,/测试业务员 · 手动备注 · WhatsApp/);
 assert.equal(first.children[3].children[1].textContent,notes[1].content);assert.match(first.children.at(-1).textContent,/下次跟进/);
 }finally{globalThis.document=previous}
});
for(const file of ['index.html','grace.html']){
 const source=fs.readFileSync(new URL('../'+file,import.meta.url),'utf8');
 const start=source.indexOf('      $("#add-follow").addEventListener('),end=source.indexOf('      async function refreshFollowAssistant',start);
 test(file+' successful note save stays on the editor and confirms database readback; failures preserve draft',async()=>{
  const fields=new Map(),calls=[];
  const $=key=>{if(!fields.has(key))fields.set(key,{value:'',checked:false,disabled:false,textContent:'',scrollIntoView:()=>calls.push('scroll'),addEventListener:(e,fn)=>fields.get(key).handler=fn});return fields.get(key)};
  const saved={id:'saved',source:'manual',content:'准备报价，尺寸待确认',author_id:'sales',created_at:'2026-12-02T02:00:00Z'};
  const context=vm.createContext({$,profile:{id:'sales',role:'sales'},currentInquiry:{id:'inquiry',owner_id:'sales',validity:'valid',invalid_review_status:'pending',status:'received'},crmReadOnly:false,fmtDate:v=>v,toast:()=>{},setDetailTab:value=>calls.push(value),loadTimeline:async id=>{calls.push(id);context.currentInquiry.manualNotes=[saved]},supabase:{rpc:async()=>({data:'saved',error:null})}});
  vm.runInContext(source.slice(start,end),context);$('#follow-content').value=saved.content;$('#follow-method').value='other';await $('#add-follow').handler();
  assert.equal($('#follow-content').value,'');assert.match($('#follow-save-status').textContent,/已保存 · 2026/);assert.deepEqual(calls,['inquiry','followup','scroll']);
  context.supabase.rpc=async()=>({error:{message:'denied'}});$('#follow-content').value='失败保留草稿';await $('#add-follow').handler();assert.equal($('#follow-content').value,'失败保留草稿');assert.match($('#follow-save-status').textContent,/保存未确认/);
  context.supabase.rpc=async()=>({data:'saved',error:null});context.loadTimeline=async()=>{};await $('#add-follow').handler();assert.match($('#follow-save-status').textContent,/回读未完成/);
 });
 test(file+' stage fields show transaction data only at relevant stages and keep locked stage closed',()=>{
  const a=source.indexOf('      function syncDetailedOutcomeVisibility(){'),b=source.indexOf('      async function saveQuickValidity',a),fields=new Map();
  const $=key=>{if(!fields.has(key))fields.set(key,{value:'received',classList:{toggle(){}},closest:()=>fields.get(key)});return fields.get(key)};
  const c=vm.createContext({$});vm.runInContext(source.slice(a,b),c);c.syncDetailedOutcomeVisibility();assert.equal($('#detail-won-amount').hidden,true);assert.equal($('#detail-estimated-amount').hidden,true);
  $('#detail-status').value='quoted';c.syncDetailedOutcomeVisibility();assert.equal($('#detail-won-amount').hidden,true);assert.equal($('#detail-estimated-amount').hidden,false);
  $('#detail-status').value='won';c.syncDetailedOutcomeVisibility();assert.equal($('#detail-won-amount').hidden,false);assert.equal($('#detail-won-evidence').hidden,false);
 });
}
for(const file of ['index.html','grace.html'])test(file+' retry reads records without changing the unsaved draft or writing',async()=>{
 const source=fs.readFileSync(new URL('../'+file,import.meta.url),'utf8'),a=source.indexOf('      $("#refresh-manual-notes").addEventListener('),b=source.indexOf('      $("#add-follow").addEventListener(',a),button={addEventListener:(e,fn)=>button.handler=fn},draft={value:'尚未保存的跟进内容'};let reads=0;
 const $=key=>key==='#refresh-manual-notes'?button:draft;
 vm.runInNewContext(source.slice(a,b),{$,currentInquiry:{id:'inquiry'},loadTimeline:async id=>{assert.equal(id,'inquiry');reads++}});
 await button.handler();assert.equal(reads,1);assert.equal(draft.value,'尚未保存的跟进内容');assert.equal(button.disabled,false);assert.equal(button.textContent,'重新读取');
});
