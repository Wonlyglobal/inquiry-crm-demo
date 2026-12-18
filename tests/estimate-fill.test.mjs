import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {canFillEstimate,estimateInput,fillEstimate} from '../assets/estimate-fill.mjs';

const inquiry={id:'example',owner_id:'sales-a',status:'received',validity:'pending',estimated_amount:null,currency:null,invalid_review_status:null};
const seller={role:'sales',id:'sales-a'};

test('blank pending received opportunity can be filled by the assigned salesperson or owner',()=>{
 assert.ok(canFillEstimate(inquiry,seller,false));
 assert.ok(canFillEstimate(inquiry,{role:'owner',id:'admin'},false));
 for(const profile of [{...seller,id:'b'},{...seller,role:'sales_manager'},{...seller,role:'marketing'},{}]){
  assert.equal(canFillEstimate(inquiry,profile,false),false);
 }
 assert.equal(canFillEstimate(inquiry,seller,true),false);
 for(const patch of [{estimated_amount:0},{estimated_amount:'0.00'},{estimated_amount:12},{owner_id:null},{invalid_review_status:'pending'},{validity:'invalid'},{status:'qualified'},{status:'won',validity:'valid'},{status:'lost',validity:'valid'}]){
  assert.equal(canFillEstimate({...inquiry,...patch},seller,false),false);
 }
 assert.ok(canFillEstimate({...inquiry,status:'qualified',validity:'valid'},seller,false));
});

test('amount and currency are explicit and decimal strings remain exact',()=>{
 assert.deepEqual(estimateInput(' ０ ','cny'),{estimated_amount:'0',currency:'CNY'});
 assert.equal(estimateInput('1,000,200.05','usd').estimated_amount,'1000200.05');
 for(const v of ['',null,undefined,'-100','1.001','12345678901234567','1e3','NaN','Infinity','10,00','34元']){
  assert.throws(()=>estimateInput(v,'CNY'));
 }
 for(const v of ['','人民币','X','123','other'])assert.throws(()=>estimateInput('100',v));
});

test('only amounts and timestamp are sent, stale fills and inaccessible rows never count as success',async()=>{
 const clauses={},calls=[];
 const client={
  from(t){assert.equal(t,'inquiries');return this},
  update(p){calls.push(p);return this},
  eq(k,v){clauses[k]=v;return this},
  is(k,v){assert.equal(v,null);clauses[k]=v;return this},
  select(){return this},
  maybeSingle(){return {data:this.response}}
 };
 await assert.rejects(fillEstimate(client,inquiry,'100','CNY'),/重新打开/);
 assert.deepEqual(clauses,inquiry);
 assert.deepEqual(Object.keys(calls[0]).sort(),['currency','estimated_amount','updated_at']);
 await assert.rejects(fillEstimate(client,{...inquiry,estimated_amount:0},'100','CNY'),/重复/);
 await assert.rejects(fillEstimate(client,{...inquiry,currency:'EUR'},'100','CNY'),/保留原有/);
 assert.equal(calls.length,1);
 client.response={id:'example',estimated_amount:0,currency:'USD'};
 assert.equal((await fillEstimate(client,inquiry,'0','USD')).estimated_amount,0);
 assert.equal(inquiry.estimated_amount,null);
});
for(const file of ['index.html','grace.html'])test(file+' includes one independent estimate form in the active view',()=>{
 const h=readFileSync(new URL('../'+file,import.meta.url),'utf8');
 assert.match(h,/class="form-body inquiry-glance".*id="detail-estimate"/);
 assert.match(h,/id="detail-followup-editor"[^\n]*\s*<div id="quick-estimate"/);
 assert.match(h,/showEstimateFill\(inquiry,fromCustomerList\)/);
 assert.match(h,/mountEstimate\(quick\?popup:main/);
 assert.match(h,/\$\("#detail-estimated-amount"\).value=data.estimated_amount/);
});

import {canCorrectEstimate,correctEstimate} from '../assets/estimate-fill.mjs';
const existing={...inquiry,estimated_amount:80,currency:'CNY',updated_at:'2026-01-01T00:00:00Z'};
test('correction is for the assignee, owner or verified import delegate only',()=>{
 const delegate={id:'delegate',role:'marketing'};
 assert.ok(canCorrectEstimate(existing,seller,false));
 assert.ok(canCorrectEstimate({...existing,estimated_amount:0},{id:'admin',role:'owner'},false));
 assert.ok(canCorrectEstimate(existing,delegate,true,true));
 assert.equal(canCorrectEstimate(existing,delegate,true,false),false);
 assert.equal(canCorrectEstimate(existing,{...seller,id:'other'},false,true),false);
 assert.equal(canCorrectEstimate(existing,seller,true,true),false);
 for(const patch of [{estimated_amount:null},{invalid_review_status:'pending'},{validity:'invalid'},{status:'lost'},{archived_at:'yesterday'},{merged_into_id:'other'}]){
  assert.equal(canCorrectEstimate({...existing,...patch},seller,false),false);
 }
});
test('correction sends exact decimal strings with a version, a reason and no stage fields',async()=>{
 const calls=[];
 const client={rpc(name,payload){
  calls.push({name,payload});
  return {data:{id:existing.id,estimated_amount:payload.new_amount,currency:payload.new_currency,updated_at:'new'}};
 }};
 await assert.rejects(correctEstimate(client,existing,'80.00','CNY','校正'),/未变化/);
 await assert.rejects(correctEstimate(client,existing,'12','CNY','  '),/原因/);
 await assert.rejects(correctEstimate(client,{...existing,status:'quoted'},'0','CNY','校正'),/大于零/);
 assert.equal(calls.length,0);
 await correctEstimate(client,existing,'9999999999999999.99','usd',' 核对报价 ');
 assert.deepEqual(calls,[{name:'correct_inquiry_estimate',payload:{target_inquiry_id:'example',previous_updated_at:existing.updated_at,
  previous_amount:'80',previous_currency:'CNY',new_amount:'9999999999999999.99',new_currency:'USD',change_reason:'核对报价'}}]);
 await assert.rejects(correctEstimate({rpc:()=>({error:{code:'P0001'}})},existing,'11','EUR','校正'),/重新打开/);
 assert.equal(existing.estimated_amount,80);
});

import vm from 'node:vm';
for(const file of ['index.html','grace.html'])test(file+' readonly exception is scoped to the verified importer and estimate form',()=>{
 const html=readFileSync(new URL('../'+file,import.meta.url),'utf8');
 const workspace={can_import:true,can_supplement_imported:false};
 const listeners={};
 const ctx=vm.createContext({customerImportWorkspace:workspace,crmReadOnly:true,memberAccountWorkspace:{},
  memberCreateRequestAllowed:()=>false,customerImportRequestAllowed:()=>false,URL,location:{href:'https://example.test'},
  document:{addEventListener:(evt,fn)=>{listeners[evt]=fn}},MutationObserver:class{observe(){}},toast(){}});
 vm.runInContext(html.slice(html.indexOf('      function readOnlyRequestAllowed'),html.indexOf('      async function resilientFetch')),ctx);
 const rpc=(path,verb='POST')=>ctx.readOnlyRequestAllowed('/rest/v1/rpc/'+path,verb);
 const submit=matches=>{
  let denied=false;
  listeners.submit({target:{matches:s=>matches&&s.includes('form.estimate-correction')},preventDefault(){denied=true},stopImmediatePropagation(){}});
  return !denied;
 };
 assert.equal(submit(true),false);
 assert.equal(rpc('correct_inquiry_estimate'),false);
 workspace.can_supplement_imported=true;
 assert.equal(submit(true),true);
 assert.equal(submit(false),false);
 assert.equal(rpc('can_correct_imported_estimate'),true);
 assert.equal(rpc('correct_inquiry_estimate'),true);
 assert.equal(rpc('correct_inquiry_estimate','PATCH'),false);
 assert.equal(ctx.readOnlyRequestAllowed('/rest/v1/inquiries','PATCH'),false);
 workspace.can_import=false;
 assert.equal(rpc('correct_inquiry_estimate'),false);
});
