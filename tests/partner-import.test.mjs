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
import {hasPartnerNumbers} from '../assets/partner-import.mjs';
test('blank ID columns allow creation and unnumbered supplements retain country',()=>{
 const rows=[['公司名称','国家/地区','工程 / 项目名称（商机标题）'],['公司A','法国','工程一']];
 const blank=rows.map((r,i)=>[i?' ':'商机编号',...r]);
 assert.equal(hasPartnerNumbers(blank),false);
 assert.equal(hasPartnerNumbers(sheet),true);
 assert.deepEqual(partnerRows(blank),partnerRows(rows));
 assert.equal(partnerRows(rows)[0].country,'法国');
 assert.throws(()=>partnerRows(rows,'',(r,c)=>c===1),/公式/);
});

import {customerHeaders} from '../assets/customer-template.mjs';
test('existing opportunity fill reads the 27-column template by name, only opportunities and no protected metadata',()=>{
 const values={'商机编号':'#000123','记录类型':'商机','公司名称':'甲公司','合作方所在城市':'上海','工程 / 项目名称（商机标题）':'一期',
  '电话':'+86123456789','WhatsApp':'001234567','客户邮箱（选填）':'a@example.test','联系人':'甲','预计金额':'1,200.00',
  '产品品类':'钢门','预计采购日期':'2028/2/29','来源渠道':'展会','渠道明细':'区域展','需求摘要':'门锁\n新型号','币种':'USD','数量':0,'项目负责人':'乙','签约期限':'1年','项目状态':'已中标'};
 const rows=['商机','客户公司','线索','联系人'].map(kind=>customerHeaders.map(h=>h==='记录类型'?kind:values[h]??''));
 assert.deepEqual(partnerRows([customerHeaders,...rows],'表一',undefined,true),[{
  sheet:'表一',row_number:2,no:'#000123',title:'一期',company:'甲公司',city:'上海',contact:'甲',country:'',phone:'+86123456789',
  whatsapp:'001234567',email:'a@example.test',estimated_amount:'1200.00',currency:'USD',quantity:'0',project_status:'已中标',signing_term:'1年',
  product_category:'钢门',expected_close_date:'2028-02-29',source:'exhibition',source_detail:'区域展',demand_summary:'门锁\n新型号'}]);
});
test('fill permits partial templates, rejects duplicate and formula columns, keeps prior mode separate',()=>{
 const minimal=[['项目名称','电话'],['示例','0012345']];
 assert.equal(partnerRows(minimal,'',undefined,true)[0].phone,'0012345');
 assert.throws(()=>partnerRows(minimal),/合作方/);
 assert.throws(()=>partnerRows([['项目名称','电话','手机号']],'',undefined,true),/重复/);
 assert.throws(()=>partnerRows(minimal,'',(r,c)=>c===1,true),/公式/);
 assert.throws(()=>partnerRows([['线索编号','项目名称','电话'],['L01','示例','12345']],'',undefined,true),/商机/);
 const path='/rest/v1/rpc/supplement_imported_opportunities';
 for(const opts of [{},{can_import:true},{can_supplement_imported:true}])assert.equal(customerImportRequestAllowed(path,'POST',opts),false);
 const opts={can_import:true,can_supplement_imported:true};
 assert.equal(customerImportRequestAllowed(path,'POST',opts),true);assert.equal(customerImportRequestAllowed(path,'GET',opts),false);
 const csv=importResultCsv([{kind:'partner',multi:true,row:{title:'示例',email:'ignored@example.test'},changes:{city:'上海'},notes:{email:'保留'},status:'filled'}]);
 assert.match(csv,/城市 上海/);assert.match(csv,/邮箱 保留/);assert.doesNotMatch(csv,/ignored@example/);
});

test('supplement recognizes partial sheets, preserves formatted dates and never infers unknown channels',()=>{
 const sheet=[['项目名称','预计采购日期','来源','来源明细','需求','产品'],['一期','2027年1月2日','销售自主开发','现场','跟进','防盗门'],['二期','2027-02-29','未核实渠道']];
 const items=partnerRows(sheet,'示例',undefined,true);
 assert.equal(items[0].expected_close_date,'2027-01-02');
 assert.equal(items[0].source,'outbound');
 assert.equal(items[1].source,'未核实渠道');
 assert.equal(items[1].expected_close_date,'2027-02-29');
 assert.equal(items[0].source_detail,'现场');
 assert.equal(items[0].product_category,'防盗门');
 assert.equal(items[0].demand_summary,'跟进');
 assert.throws(()=>partnerRows(sheet,'示例',(r,c)=>r===1&&c===4,true),/公式/);
 assert.throws(()=>partnerRows([['项目名称','需求摘要','需求']],'',undefined,true),/重复/);
 assert.equal(partnerRows(sheet,'示例',undefined,true,()=>({y:2028,m:2,d:29}))[0].expected_close_date,'2028-02-29');
 const csv=importResultCsv([{kind:'partner',multi:true,row:items[0],changes:items[0],notes:{},status:'filled'}]);
 for(const s of ['产品品类 防盗门','预计采购日期 2027-01-02','来源渠道 销售自主开发','渠道明细 现场','需求摘要 跟进'])assert.ok(csv.includes(s));
});

test('existing opportunity normalizes legacy status and validates its type without assigning a type independently',()=>{
 const h=['项目名称','类型','项目状态','签约期限'];
 const check=(type,status)=>partnerRows([h,['示例',type,status,'9个月']],'表',undefined,true)[0];
 const r=check('田里','分包已中标');
 assert.equal(r.project_status,'分包中标');
 assert.equal(r.signing_term,'9个月');
 assert.throws(()=>check('碗里','分包已中标'),/类型与项目状态不符/);
 assert.throws(()=>check('锅里',''),/补充项目状态/);
 assert.throws(()=>partnerRows([h,['示例','','','1年']],'表',(r,c)=>c===3,true),/公式/);
});
