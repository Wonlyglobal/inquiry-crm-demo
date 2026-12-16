import test from 'node:test';
import assert from 'node:assert/strict';
import {partnerHeader,partnerRows} from '../assets/partner-import.mjs';
import {importResultCsv,importBatchDashboard,customerImportRequestAllowed} from '../assets/customer-table-import.mjs';
const sheet=[[],['标题'],['统计'],[],['商机编号','负责人','合作方','核对状态','预计金额','币种','项目名称'],
 ['#000123','甲','  示例公司 ','公式',42,'CNY','酒店一期'],[],['127','乙','','',80,'USD','酒店二期']];
test('review files preserve original sheet offsets and ignore non-input formulas',()=>{
 const rows=partnerRows(sheet,'示例',(r,c)=>r===2||c===3);
 assert.deepEqual(rows[0],{row_number:6,sheet:'示例',no:'#000123',company:'示例公司',title:'酒店一期'});
 assert.equal(rows[1].row_number,8);
 assert.throws(()=>partnerRows(sheet,'示例',(r,c)=>r===5&&c===2),/公式/);
 assert.throws(()=>partnerRows([['ID','商机编号','合作方','项目名称']]),/唯一/);
 assert.equal(partnerHeader([['合作方','项目名称']]),null);
 assert.equal(partnerRows([['ID','项目名称','合作方'],[123,'酒店','公司']])[0].no,'123');
});
test('supplements are not new customers and preserve row evidence in safe CSV',()=>{
 const rows=[{kind:'partner',status:'filled',row:partnerRows(sheet,'示例')[0],row_number:6},
 {kind:'partner',status:'skip',reason:'项目冲突',row:{title:'=2+2',no:'123'}}];
 const board=importBatchDashboard(rows);
 assert.deepEqual([board.created,board.filled,board.skip],[0,1,1]);
 const report=importResultCsv(rows);
 for(const s of ['已补录','项目冲突','示例公司',"'=2+2",'#000123'])assert.ok(report.includes(s));
 const path='/rest/v1/rpc/import_project_partners';
 assert.ok(customerImportRequestAllowed(path,'POST',{can_import:true}));
 assert.ok(!customerImportRequestAllowed(path,'POST',{}));
 assert.ok(!customerImportRequestAllowed(path,'PATCH',{can_import:true}));
});
import {partnerRepairRows,partnerRepairWorkbook} from '../assets/partner-import.mjs';
import {createRequire} from 'node:module';
test('repair locally retains project and partner only, never guesses an ID',()=>{
 const X=createRequire(import.meta.url)('../assets/vendor/xlsx-0.20.3.full.min.js');
 const rows=[['公司名称','合作方所在城市','工程 / 项目名称（商机标题）','电话'],['公司A','杭州','工程一','001'],['','金华','工程二','002']];
 const repaired=partnerRepairRows(rows);
 assert.deepEqual(repaired,[['商机编号','项目名称','合作方'],['','工程一','公司A'],['','工程二','']]);
 assert.throws(()=>partnerRepairRows(rows,(r,c)=>r===1&&c===2),/公式/);
 assert.equal(partnerRepairRows(sheet),null);
 const wb=X.read(partnerRepairWorkbook(X,repaired),{type:'array'});
 const data=X.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]],{header:1,defval:''});
 assert.deepEqual(data,repaired);
 data[1][0]='000123';
 assert.equal(partnerRows(data)[0].no,'000123');
});
