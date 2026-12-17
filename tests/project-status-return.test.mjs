import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {cityHeaders,termHeaders,numberedHeaders,customerHeaders,previousHeaders,inputHeaders,originalHeaders} from '../assets/customer-template.mjs';
import {readReturns,identity} from '../assets/project-status-return.mjs';
import {milestones} from '../assets/project-nodes.mjs';
const X=createRequire(import.meta.url)('../assets/vendor/xlsx-0.20.3.full.min.js');
const row=(name,node='',type='')=>[name,...Array(14).fill(''),type,node];
function read(rows,headers=inputHeaders){
 const b=X.utils.book_new();
 X.utils.book_append_sheet(b,X.utils.aoa_to_sheet([headers,...rows]),'客户');
 return readReturns(X,X.write(b,{type:'array',bookType:'xlsx'}));
}
test('17 columns, all nodes, original order independent, no customer fields sent',async()=>{
 const rows=milestones.map((m,i)=>row('Project '+i,m));
 const {lines,items}=await read([row('empty'),...rows]);
 assert.equal(lines.length,16);
 assert.deepEqual(lines.slice(1).map(l=>l.type),[...Array(3).fill('田里'),...Array(6).fill('锅里'),...Array(6).fill('碗里')]);
 assert.equal(items.length,15);
 assert.deepEqual(items[0],{line:3,node:milestones[0],digest:await identity(row('Project 0'))});
 const reversed=await read(rows.reverse());
 assert.equal(reversed.items[14].digest,items[0].digest);
 assert.notEqual(await identity(row('changed')),items[0].digest);
});
test('reject invalid workbook layout, formula, type or status',async()=>{
 await assert.rejects(read([row('A')],customerHeaders.slice().reverse()),/表头/);
 await assert.rejects(read([row('A','成交')]),/15 个/);
 await assert.rejects(read([row('A','已送样','田里')]),/类型不符/);
 await assert.rejects(read([row({t:'n',f:'1+1',v:2})]),/公式/);
});
test('22 columns ignore all five audit values for matching, display and returned items',async()=>{
 const original=row('工程','已送样');
 const old=await read([original]);
 const withAudit=[...original,'甲','乙',40000,'丙',50000];
 const interim=await read([withAudit],originalHeaders);
 assert.deepEqual(interim.items,old.items);
 for(const headers of [cityHeaders,termHeaders,numberedHeaders,customerHeaders]){
  const data=headers.map(h=>h==='商机编号'?'#001818':h==='签约期限'?'9个月':withAudit[originalHeaders.indexOf(h)]);
  assert.deepEqual((await read([data],headers)).items,old.items);
 }
 const reorder=r=>customerHeaders.map(h=>r[originalHeaders.indexOf(h)]);
 const previous=await read([previousHeaders.map(h=>withAudit[originalHeaders.indexOf(h)])],previousHeaders);assert.deepEqual(previous.items,old.items);const current=await read([reorder(withAudit),reorder([...row(''),'丁'])],customerHeaders);
 assert.deepEqual(current.items,old.items);
 assert.deepEqual(current.lines,old.lines);
 await assert.rejects(read([original],customerHeaders.slice(0,21)),/17、22、23、24、25 或 27/);
 await assert.rejects(read([original],[...customerHeaders.slice(0,21),'错误']),/表头/);
});
test('return button stays visible, cannot submit without a ready preview and resets on file change',async t=>{
 const {mountReturns}=await import('../assets/project-status-return.mjs');
 const old=globalThis.document;
 t.after(()=>{globalThis.document=old});
 const element=()=>({style:{},insertRow(){return element()},before(){},append(){},replaceChildren(){},querySelector(){return element()},setAttribute(){},addEventListener(){}});
 globalThis.document={getElementById:()=>({}),createElement:element};
 const file=element(),box=element(),msg=element();
 let button;
 box.before=b=>button=b;
 const root={querySelector:s=>s==='input'?file:s==='[data-results]'?box:msg};
 const calls=[];
 mountReturns(root,{client:{rpc:async(_,payload)=>{calls.push(payload);return {data:{ready:1,rows:[],plan:'fake'}}}},loadXlsx:async()=>X});
 assert.equal(button.disabled,true);
 await button.onclick();
 assert.equal(calls.length,0);
 const b=X.utils.book_new();
 X.utils.book_append_sheet(b,X.utils.aoa_to_sheet([inputHeaders,row('测试工程','已送样')]),'客户');
 file.files=[{name:'test.xlsx',size:2048,arrayBuffer:async()=>X.write(b,{type:'array',bookType:'xlsx'})}];
 await file.onchange();
 assert.equal(button.disabled,false,msg.textContent);
 assert.equal(calls.length,1);
 assert.equal(calls[0].confirmed_plan,undefined);
 file.files=[];
 await file.onchange();
 assert.equal(button.disabled,true);
 await button.onclick();
 assert.equal(calls.length,1);
});
