import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';
import {prepareTableImport,detectImportMapping,parseImportCsv,customerImportRequestAllowed,importResultCsv} from '../assets/customer-table-import.mjs';
const headers=['公司名称','联系人','客户邮箱','电话','WhatsApp','国家/地区','来源渠道','渠道明细','需求摘要','产品品类','数量','商机标题','预计金额','币种','预计采购日期'];
const row=['示例工程','张总','','WX','34910000000','示例国家','老客户提供','','客户确认中','钢质门','1000','新项目','80','','2027-01-03 00:00:00'];
test('old Excel-shaped data retains unknown currency and source text without invented assignments or amount',()=>{const p=prepareTableImport([headers,row]);assert.equal(p.errors.length,0);const r=p.rows[0];assert.equal(r.estimated_value,'');assert.equal(r.source,'customer_referral');assert.match(r.source_detail,/原预计金额：80/);assert.match(r.source_detail,/原电话单元格：WX/);assert.equal(r.raw['预计金额'],'80');assert.equal(r.expected_purchase_date,'2027-01-03');assert.equal(r.whatsapp,'34910000000');assert.equal(r.owner_id,undefined)});
test('field mapping handles reordered aliases and rejects ambiguous duplicate mappings',()=>{assert.deepEqual(detectImportMapping(['国家','客户名称','未知列']),['country','company','']);assert.throws(()=>prepareTableImport([['公司名称','公司','国家'],['a','b','c']]),/同一字段/);const p=prepareTableImport([['国家','客户名称','自定义字段'],['示例国','客户甲','原始内容']]);assert.equal(p.rows[0].raw['自定义字段'],'原始内容');});
test('CSV preserves quoted newline/comma and flags broken quotes',()=>{assert.deepEqual(parseImportCsv('a,b\r\n"x,y","z\nq"'),[['a','b'],['x,y','z\nq']]);assert.throws(()=>parseImportCsv('a,b\n"broken'),/引号/)});
test('1509 rows are supported, missing required fields and invalid amounts/emails remain actionable',()=>{const p=prepareTableImport([headers,...Array.from({length:1509},()=>row)]);assert.equal(p.rows.length,1509);assert.equal(p.errors.length,0);assert.throws(()=>prepareTableImport([headers,...Array.from({length:2001},()=>row)]),/2000/);const bad=[...row];bad[5]='';bad[2]='broken';bad[12]='bad';assert.equal(prepareTableImport([headers,bad]).errors.length,3)});
test('readonly exception exposes exactly dedicated import and own history downloads, never original writes or exports',()=>{const w={can_import:true};for(const n of ['preview','commit'])assert.equal(customerImportRequestAllowed('/rest/v1/rpc/'+n+'_customer_table_import','POST',w),true);assert.equal(customerImportRequestAllowed('/rest/v1/rpc/download_customer_table_import','POST',w),true);assert.equal(customerImportRequestAllowed('/rest/v1/rpc/assign_inquiry_to_sales','POST',w),false);assert.equal(customerImportRequestAllowed('/rest/v1/companies','PATCH',w),false);assert.equal(customerImportRequestAllowed('/rest/v1/rpc/commit_customer_table_import','POST',{can_import:false}),false)});
test('result CSV escapes formulas and retains per-row result/inquiry number',()=>{const text=importResultCsv([{row_number:2,status:'created',company:'=1+1',inquiry_no:12,row:{company:'=1+1',phone:'+12345678'}}]);assert.match(text,/'=1\+1/);assert.match(text,/'\+12345678/);assert.match(text,/#000012/)});
test('same-origin pinned Excel reader roundtrips typed date and long phones in synthetic workbook',()=>{const ctx={};vm.createContext(ctx);vm.runInContext(fs.readFileSync(new URL('../assets/vendor/xlsx-0.20.3.full.min.js',import.meta.url),'utf8'),ctx);const X=ctx.XLSX;const book=X.utils.book_new();X.utils.book_append_sheet(book,X.utils.aoa_to_sheet([headers,row]),'客户');const saved=X.write(book,{type:'array',bookType:'xlsx'});const read=X.read(saved,{type:'array'});const matrix=X.utils.sheet_to_json(read.Sheets['客户'],{header:1,defval:'',raw:false});const p=prepareTableImport(matrix);assert.equal(p.rows.length,1);assert.equal(p.rows[0].whatsapp,'34910000000');});
test('actual readonly button and request guards permit only verified import capability',()=>{const html=fs.readFileSync(new URL('../index.html',import.meta.url),'utf8');const body=html.match(/function readOnlyMutationControl\(button\) \{([\s\S]*?)\n      function applyReadOnlyControls/)[1].replace(/}\s*$/,'');const fn=new Function('button','customerImportWorkspace','memberAccountWorkspace',body);const button={id:'customer-import',dataset:{crmReadOnlyDisabled:true},disabled:true,matches:s=>s.includes('#customer-import,'),closest:()=>null,textContent:'导入现有客户'};assert.equal(fn(button,{can_import:true},{can_create:false}),false);assert.equal(button.disabled,false);assert.equal(fn({...button,dataset:{}},{can_import:false},{can_create:false}),true);assert.match(html,/requestUrl[\s\S]*commit\|preview/);assert.match(html,/customer-import-history/);});

 test('local file reader times out, aborts, and recovers with native reader',async()=>{const {readCustomerImportFile}=await import('../assets/customer-table-import.mjs');let aborted=false;class Hung{readAsArrayBuffer(){}abort(){aborted=true}};await assert.rejects(readCustomerImportFile({}, {Reader:Hung,timeoutMs:5}),/读取超时/);assert.equal(aborted,true);class Good{readAsArrayBuffer(){this.result=new Uint8Array([80,75]).buffer;queueMicrotask(()=>this.onload())}}assert.deepEqual([...await readCustomerImportFile({}, {Reader:Good})],[80,75]);await assert.rejects(readCustomerImportFile({arrayBuffer:()=>new Promise(()=>{})},{Reader:null,timeoutMs:5}),/读取超时/);});

test('read percentage reports byte progress and only completes on successful load',async()=>{const {readCustomerImportFile}=await import('../assets/customer-table-import.mjs');const seen=[];class Reader{readAsArrayBuffer(){this.onprogress({lengthComputable:true,loaded:1,total:2});this.result=new Uint8Array([1,2]).buffer;this.onload()}};await readCustomerImportFile({}, {Reader,onProgress:(n,t)=>seen.push([n,t])});assert.deepEqual(seen,[[1,2],[2,2]]);const failed=[];class Broken{readAsArrayBuffer(){this.onprogress({lengthComputable:true,loaded:1,total:2});this.onerror()}}await assert.rejects(readCustomerImportFile({},{Reader:Broken,onProgress:(n,t)=>failed.push([n,t])}));assert.deepEqual(failed,[[1,2]]);});

test('batch dashboard isolates records, excludes skips/errors from new customer distributions, and escapes labels',async()=>{const {importBatchDashboard,importBatchDashboardHtml}=await import('../assets/customer-table-import.mjs');const rows=[{status:'created',row:{country:'印度',raw:{来源渠道:'展会'}}},{status:'created',row:{country:'印度',source:'email'}},{status:'skip',row:{country:'中国'}},{status:'error',row:{country:'中国'}}];const d=importBatchDashboard(rows);assert.deepEqual([d.total,d.created,d.skip,d.error],[4,2,1,1]);assert.deepEqual(d.countries,[{label:'印度',count:2}]);assert.equal(importBatchDashboard([{status:'created',row:{country:'英国'}}]).countries[0].label,'英国');const html=importBatchDashboardHtml([{status:'created',row:{country:'<script>alert(1)</script>'}}],'<img src=x>');assert.ok(html.includes('&lt;img'));assert.ok(!html.includes('<script>'));assert.match(html,/width:0%;background:#dc7d78/);});

test('downloaded results preserve the specific saved skip reason for every skipped row',()=>{const rows=[{row_number:4,status:'skip',reason:'已有客户匹配，仅跳过，不覆盖资料或负责人'},{row_number:8,status:'skip',reason:'文件内客户重复，仅保留首条新增'}];const csv=importResultCsv(rows);assert.match(csv,/处理原因/);for(const row of rows)assert.ok(csv.includes(row.reason));assert.equal(rows[0].reason,'已有客户匹配，仅跳过，不覆盖资料或负责人');});

test('legacy progress titles cannot silently become project names, valid titles remain intact',()=>{
 for(const progress of ['项目已立项或设计阶段','已出量单已报价','已出量单未报价','总包已中标','未中标']){
  const p=prepareTableImport([headers,row.with(11,progress)]);
  assert.equal(p.errors.length,1);assert.equal(p.errors[0].row,2);
  assert.match(p.errors[0].message,/进度/);assert.equal(p.rows[0].raw.商机标题,progress);
 }
 const p=prepareTableImport([['合作方','项目名称','国家'],['甲公司','机场工程','中国']]);
 assert.equal(p.errors.length,0);assert.equal(p.rows[0].company,'甲公司');assert.equal(p.rows[0].title,'机场工程');
});
test('a company-only record warns without blocking or inventing a project',()=>{
 const p=prepareTableImport([['公司名称','国家','需求摘要'],['甲公司','中国','样品咨询']]);
 assert.equal(p.errors.length,0);assert.ok(p.warnings.some(w=>w.row===2&&w.message.includes('项目名称为空')));
 assert.equal(p.rows[0].title,undefined);
});

test('import permission alone cannot archive an opportunity',()=>{
 const path='/rest/v1/rpc/archive_imported_opportunity',w={can_import:true,can_archive_imported:true};
 assert.equal(customerImportRequestAllowed(path,'POST',{can_import:true}),false);
 assert.equal(customerImportRequestAllowed(path,'POST',w),true);
 assert.equal(customerImportRequestAllowed(path,'PATCH',w),false);
 assert.equal(customerImportRequestAllowed('/rest/v1/rpc/archive_inquiry','POST',w),false);
});

import {customerSheetRows} from '../assets/customer-table-import.mjs';
import {partnerRows} from '../assets/partner-import.mjs';
import {createRequire} from 'node:module';
const sheetReader=createRequire(import.meta.url)('../assets/vendor/xlsx-0.20.3.full.min.js');
test('formatting across the full Excel grid does not hide preview or alter original row numbers',()=>{
 const sheet=sheetReader.utils.aoa_to_sheet([['商机编号','项目名称','公司名称','数量'],[],['#000123','项目甲','合作方甲',0]]);
 sheet['!ref']='A1:XFD1048576';
 sheet.XFD1048576={t:'z',s:1};
 sheet.XFC1048575={t:'s',v:'   '};
 sheet.A65536={t:'s',v:''};
 const rows=customerSheetRows(sheetReader,sheet);
 assert.equal(rows.length,3);
 assert.equal(rows[0].length,4);
 assert.equal(sheet['!ref'],'A1:XFD1048576');
 const [item]=partnerRows(rows,'Sheet1',undefined,true);
 assert.equal(item.row_number,3);
 assert.equal(item.quantity,'0');
 assert.equal(item.no,'#000123');
});
test('no silent truncation of far values, errors or formulas with an empty result',()=>{
 for(const cell of [{t:'n',v:0},{t:'b',v:false},{t:'s',v:'客户'},{t:'e',v:0},{f:'A1',v:''},{F:'XFD1048576:XFD1048576'}]){
  assert.throws(()=>customerSheetRows(sheetReader,{'!ref':'A1:XFD1048576',A1:{t:'s',v:'公司名称'},XFD1048576:cell}),/XFD1048576/);
 }
 assert.throws(()=>customerSheetRows(sheetReader,{'!ref':'A1',A10002:{t:'n',v:1}}),/A10002/);
 assert.throws(()=>customerSheetRows(sheetReader,{'!ref':'A1',IR1:{t:'n',v:1}}),/IR1/);
 assert.deepEqual(customerSheetRows(sheetReader,{'!ref':'A1:XFD1048576',XFD1048576:{t:'z'}}),[]);
});
test('ordinary import uses the same trimmed worksheet without changing phone text or dropping zero',()=>{
 const sheet=sheetReader.utils.aoa_to_sheet([['公司名称','联系人','国家/地区','电话','数量'],['甲公司','小王','中国','001234567',0]]);
 sheet['!ref']='A1:XFD1048576';
 const [item]=prepareTableImport(customerSheetRows(sheetReader,sheet)).rows;
 assert.equal(item.phone,'001234567');
 assert.equal(item.quantity,'0');
});

import {withProjectOwners} from '../assets/customer-table-import.mjs';
test('named import uses original sheet rows, without enabling ownership in ordinary imports',()=>{
 const matrix=[['公司名称','国家/地区',' 项目负责人 ','创建人'],['甲','中国',' 王甲 ','忽略'],[],['乙','中国','','陈乙']];
 const {rows}=prepareTableImport(matrix);
 const named=withProjectOwners(rows,matrix,new Map([[4,'chosen']]));
 assert.deepEqual(named.map(r=>[r.row_number,r.project_owner,r.owner_choice]),[[2,'王甲',undefined],[4,'','chosen']]);
 assert.ok(rows.every(r=>!('project_owner' in r)&&!('owner_choice' in r)&&!('项目负责人' in r.raw)&&!('创建人' in r.raw)));
 assert.throws(()=>withProjectOwners(rows,[headers,row]),/项目负责人/);
 assert.throws(()=>prepareTableImport([['公司名称','国家','项目负责人','项目负责人'],row]),/重复/);
});
test('import receipt distinguishes spreadsheet owner, actual recipient and manual selection',()=>{
 const csv=importResultCsv([{row_number:4,status:'created',sheet_owner:'=1',owner_name:'王甲',manual_owner:true,row:{raw:{}}}]);
 assert.match(csv,/表内项目负责人.*新增商机负责人.*人工指定/);
 assert.ok(csv.includes('"\'=1","王甲","是"'));
});
