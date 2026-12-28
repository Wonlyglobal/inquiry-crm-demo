import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {aggregate,exportBook,feedback} from '../assets/outreach-board.mjs';
const data={people:[{uid:'a',label:'=example'},{uid:'b',label:'B'}],daily:[
 {uid:'a',day:'2026-01-01',sent:2,instant:1,scheduled:1,tracked:2,opens:4,opened:1,clicked:1,clicks:2,linked:1,inferred:1,synced:0},
 {uid:'b',day:'2026-01-02',sent:1,tracked:0,opens:null,clicks:null,synced:1,instant:0,scheduled:0,linked:0,inferred:1}
],meta:{start:'2026-01-01',end:'2026-01-02',actor:'test',ref:'abc'}};
test('Beijing summary, coverage, blank vs zero, filtered workbook',()=>{
 const lib={};vm.runInNewContext(readFileSync('assets/vendor/xlsx-0.20.3.full.min.js','utf8'),lib);
 const {XLSX}=lib;
 assert.equal(aggregate(data).total.sent,3);
 assert.equal(aggregate(data,'a').total.opens,4);
 assert.equal(aggregate(data,'missing').rows.length,0);
 for(const person of [null,'a','b']){
  const book=exportBook(XLSX,{...data,meta:{...data.meta,person}});
  const result=XLSX.read(XLSX.write(book,{type:'array',bookType:'xlsx'}),{type:'array'});
  const sh=result.Sheets['业务员汇总'];
  assert.equal(sh.A2.f,undefined);
  assert.equal(sh.K2.v,person==='b'?'—':'50.0%');
  assert.equal(sh.O2.v,person==='b'?'—':'100.0%');
  assert.equal(Boolean(sh.A3),!person);
  assert.equal(Boolean(result.Sheets['每日明细'].A3),!person);
 }
 assert.match(feedback({body:'martket'}).join(),/拼写/);
});
for(const file of ['index.html','grace.html'])test(file+' board route and readonly boundary',()=>{
 const s=readFileSync(file,'utf8');
 assert.ok(s.includes('data-view="outreach-board"'));
 assert.ok(s.includes('mountBoard(page,supabase,loadCustomerImportXlsx)'));
 const can=vm.runInNewContext('('+s.slice(s.indexOf('function canAccessView('),s.indexOf('function renderRoleGuideLive('))+')',{isGraceApp:()=>false,crmReadOnly:false});
 assert.equal(can('outreach-board','sales'),false);
 for(const role of ['owner','marketing','sales_manager'])assert.equal(can('outreach-board',role),true);
 const request=vm.runInNewContext('('+s.slice(s.indexOf('function readOnlyRequestAllowed('),s.indexOf('function readOnlyMutationControl('))+')',{profile:{role:'marketing'},URL,location:{href:'https://example.invalid/'}});
 for(const operation of ['read','xlsx','letter','print','queue'])assert.equal(request('/rest/v1/rpc/outreach_board','POST',{body:JSON.stringify({operation})}),['read','xlsx'].includes(operation));
});

import {connection,reviewMail} from '../assets/outreach-board.mjs';
test('case selection, evidence, language and safe fallbacks',()=>{
 for(const [body,id,example] of [
  ['Warehouse doors','A',/pedestrian/],['For villa renovations','B',/frame/],
  ['Could we have an online meeting to discuss smart locks?','C',/one-page/],
  ['¿Puertas para hospital? ¿Qué proyecto?','D',/prefieren/],
  ['Retomo mi mensaje sobre puertas','E',/resumen/],
  ['智能锁安装的技术要求','A',/加装/]
 ]){
  const result=reviewMail({body});
  assert.equal(result.id,id);assert.match(result.items.at(-1)[1],example);
  assert.ok(body.includes(result.items[0][1]));
 }
 assert.equal(reviewMail({body:'Please call',repeated:true}).id,'E');
 assert.equal(reviewMail({body:''}).id,null);
 assert.match(feedback({subject:'Proposal for Aaa',body:'Plan for Bbb with UL and 15% CAGR'}).join(),/名称不同.*地区.*证书/);
});
test('mail coverage is distinct from sent counts and login state',()=>{
 assert.equal(connection({sales_connected:true}),'Sales 待同步');
 assert.equal(connection({has_mail:false}),'未绑定个人邮箱');
 assert.equal(connection({other_connected:true}),'仅连其他邮箱');
 const rows=aggregate({...data,people:[...data.people,{uid:'z',label:'Z',has_mail:false}]}).rows;
 assert.equal(rows[2].sent,0);assert.equal(rows.length,3);
});

test('unknown coverage never renders as zero in either sheet',()=>{
 const lib={};vm.runInNewContext(readFileSync('assets/vendor/xlsx-0.20.3.full.min.js','utf8'),lib);
 const book=exportBook(lib.XLSX,{...data,people:[{uid:'unlinked',label:'No Mail',has_mail:false}]});
 assert.equal(book.Sheets['业务员汇总'].B2.v,'—');
 assert.equal(book.Sheets['邮箱接入'].D2.v,'—');
 assert.equal(book.Sheets['业务员汇总'].T2.v,'未绑定个人邮箱');
});
