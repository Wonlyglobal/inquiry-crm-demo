import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {projectNode,projectFields,milestones} from '../assets/project-nodes.mjs';
import {companyExportXlsx,workbookTables} from '../assets/company-export-workbook.mjs';
import {prepareTableImport} from '../assets/customer-table-import.mjs';
const X=createRequire(import.meta.url)('../assets/vendor/xlsx-0.20.3.full.min.js');
test('all nodes, ambiguous statuses and legacy terms',()=>{
 assert.equal(milestones.length,15);
 milestones.forEach((s,i)=>assert.deepEqual(projectNode(s),{type:i<3?'田里':i<9?'锅里':'碗里',number:i+1,status:s}));
 assert.equal(projectNode('总包已中标').number,2);
 assert.equal(projectNode('分包已中标').number,3);
 for(const x of ['已报价','收到询盘','已收质保金','合同签订中','received','won','尚未中标的项目'])assert.equal(projectNode(x),null);
});
test('15 columns round trip through actual xlsx and import parser',()=>{
 const source={trace:'synthetic',records:{customers:[{id:'c',name:'测试公司'}],contacts:[{id:'p',company_id:'c',email:'test@example.com',phone:'00123',whatsapp:'+123',full_name:'测试'}],opportunities:milestones.map((title,i)=>({id:String(i),company_id:'c',contact_id:'p',title,project_name:'工程'+i,target_country:'中国',status:'received',source:'outbound',source_detail:'展会资料',quantity:'20套',product_category:'门',demand_summary:'需求记录',estimated_amount:0,currency:'CNY',expected_close_date:'2026-12-20'}))}};
 const book=X.read(companyExportXlsx(source,'customer'),{type:'array'});
 const matrix=X.utils.sheet_to_json(book.Sheets[book.SheetNames[0]],{header:1,defval:''});
 for(const file of ['index.html','grace.html'])assert.deepEqual(matrix[0],JSON.parse(readFileSync(file,'utf8').match(/const customerImportColumns=(\[.*?\]);/)[1]));
 assert.equal(matrix.length,16);
 assert.deepEqual(matrix[1].map(String),['测试公司','测试','test@example.com','00123','+123','中国','outbound','展会资料','【类型：田里；项目状态：立项/设计】\n需求记录','门','20套','工程0','0','CNY','2026-12-20']);
 const out=prepareTableImport(matrix);assert.deepEqual(out.errors,[]);assert.deepEqual(out.warnings,[]);
 out.rows.forEach((r,i)=>{const f=projectFields({title:r.title,demand_summary:r.demand});assert.equal(f.node.number,i+1);assert.equal(f.demand,r.demand)});
 assert.equal(workbookTables(source)[0].rows[0][8],'田里');
});
import {registrationLabel,customerRecordTitle} from '../assets/customer-directory.mjs';
test('only official provenance indicates an inbound inquiry',()=>{
 assert.equal(registrationLabel('personal'),'个人登记');
 assert.equal(registrationLabel('official'),'收到询盘');
 assert.equal(registrationLabel(undefined),'已登记');
 assert.equal(customerRecordTitle({title:'总包已中标',project_name:'酒店工程',source:'website'},'personal'),'商机 · 酒店工程 · 田里 · 总包中标');
});
