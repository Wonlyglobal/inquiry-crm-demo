import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {matrix,conversionBook,beijing,escapeText,dimensions} from '../assets/outreach-conversion.mjs';
import {filterTickets} from '../assets/operations-review.mjs';
import {scored} from '../assets/sales-usage.mjs';

const row={label:'=1+1',sent:7,contacts:3,first_contacts:1,tracked:4,opened:2,linked:2,clicked:1,matchable:5,replies:1,responders:1,
 identifiable:6,bounces:2,failed:1,rejected:0,bad_address:1,leads:2,projects:2,converted:1,quoted:2,sampled:0,won:1,
 revenue:{USD:100,EUR:50},unlinked:1,explicit_links:4,lead_links:2,multi:1,inferred:6};
const report={role:'owner',rows:[row],totals:row,dimension:'staff',ref:'demo',actor:'example',at:'2026-01-31T16:00:00Z'};
const asMap=data=>{const [h,r]=matrix(data);assert.equal(h.length,r.length);return Object.fromEntries(h.map((k,i)=>[k,r[i]]))};
test('不同分母、未知和零分开，金额不跨币种相加',()=>{
 const m=asMap(report);
 assert.equal(m.回复率,'20.0%');assert.equal(m.打开率,'50.0%');assert.equal(m.点击率,'50.0%');assert.equal(m.成交率,'50.0%');
 assert.equal(m.送达率,'未知');assert.equal(m.待核退信,1);assert.equal(m.成交金额,'EUR 50 · USD 100');
 const no=asMap({...report,totals:{...row,matchable:0,linked:0,tracked:1,opened:0}});
 assert.equal(no.回复率,'—');assert.equal(no.点击率,'—');assert.equal(no.打开率,'0.0%');
 assert.equal(beijing(report.at),'2026-02-01 00:00');
 assert.equal(escapeText('<b>&'), '&lt;b&gt;&amp;');
});
test('按导出权限生成 Excel，工作簿可读且分组名不执行公式',()=>{
 const lib={};vm.runInNewContext(readFileSync('assets/vendor/xlsx-0.20.3.full.min.js','utf8'),lib);
 const {XLSX}=lib;
 for(const role of ['owner','sales_manager','marketing']){
  const src={...report,role};
  const book=conversionBook(XLSX,src,{start_day:'2026-01-01',end_day:'2026-01-30',historical:true});
  const output=XLSX.read(XLSX.write(book,{type:'array',bookType:'xlsx'}),{type:'array'});
  const s=output.Sheets['开发信转化'];
  assert.equal(s.A3.f,undefined);assert.equal(s.A3.v,'=1+1');
  assert.equal(s.F2.v,'20.0%');assert.equal(s.B2.v,7);
  assert.equal(JSON.stringify(s).includes('USD'),role!=='marketing');
  assert.equal(output.Sheets['统计口径'].B2.v,'期间实际发信人');
 }
});
test('督办按人员、状态和事项交叉筛选，同类按时间排列，不改原序',()=>{
 const items=['purchase','reply','contact','reply','idle'].map((kind,i)=>({uid:i===4?'b':'a',kind,state:i?'new':'reviewed',due:'2026-01-0'+(5-i),i}));
 assert.deepEqual(filterTickets(items,{person:'a',state:'new'}).map(x=>x.i),[3,1,2]);
 assert.deepEqual(filterTickets(items,{kind:'idle',person:'a'}),[]);
 assert.equal(items[0].i,0);
});
test('督办无业务操作口径与当前使用评分一致，转化分组前后端一致',()=>{
 const ops=readFileSync('supabase/migrations/20261228101000_operations_review.sql','utf8');
 const events=ops.split("r->>'k' in (")[1].split(')')[0].match(/[a-z_]+/g);
 assert.deepEqual(new Set(events),scored);
 const sql=readFileSync('supabase/migrations/20261228100500_outreach_conversion.sql','utf8');
 assert.deepEqual(sql.split('dimension not in (')[1].split(')')[0].match(/[a-z]+/g),Object.keys(dimensions));
});
for(const file of ['index.html','grace.html'])test(file+' 独立督办页签及只读边界',()=>{
 const s=readFileSync(file,'utf8');
 assert.match(s,/data-view="operations-review"/);
 assert.match(s,/view!=="operations-review"\)clearOperations\(\)/);
 const check={isGraceApp:()=>false,crmReadOnly:false,profile:{role:'owner'},canReview:()=>true};
 const can=vm.runInNewContext('('+s.slice(s.indexOf('function canAccessView('),s.indexOf('function renderRoleGuideLive('))+')',check);
 assert.ok(can('operations-review'));
 for(const r of ['marketing','sales','sales_manager'])assert.equal(can('operations-review',r),false);
 check.crmReadOnly=true;assert.equal(can('operations-review'),false);
 check.crmReadOnly=false;check.canReview=()=>false;assert.equal(can('operations-review'),false);
 check.canReview=()=>true;check.isGraceApp=()=>true;assert.equal(can('operations-review'),false);
 const allowed=vm.runInNewContext('('+s.slice(s.indexOf('function readOnlyRequestAllowed('),s.indexOf('function readOnlyMutationControl('))+')',{memberCreateRequestAllowed:()=>false,memberAccountWorkspace:{},customerImportRequestAllowed:()=>false,customerImportWorkspace:{},profile:{role:'marketing'},URL,location:{href:'https://example.invalid/'}});
 for(const op of ['outreach_conversion','operations_review','outreach_letter_result'])
  for(const operation of ['read','xlsx','letter','follow'])
   assert.equal(allowed('/rest/v1/rpc/'+op,'POST',{body:JSON.stringify({operation})}),op==='outreach_conversion'&&['read','xlsx'].includes(operation));
});
