import {partnerRows,hasPartnerNumbers} from '../assets/partner-import.mjs';
import {systemHeaders,inputHeaders,originalHeaders} from '../assets/customer-template.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {projectNode,projectFields,milestones} from '../assets/project-nodes.mjs';
import {customerTemplateXlsx,companyExportXlsx,workbookTables} from '../assets/company-export-workbook.mjs';
import {prepareTableImport,detectImportMapping} from '../assets/customer-table-import.mjs';
const X=createRequire(import.meta.url)('../assets/vendor/xlsx-0.20.3.full.min.js');
test('all nodes, ambiguous statuses and legacy terms',()=>{
 assert.equal(milestones.length,15);
 milestones.forEach((s,i)=>assert.deepEqual(projectNode(s),{type:i<3?'田里':i<9?'锅里':'碗里',number:i+1,status:s}));
 assert.equal(projectNode('总包已中标').number,2);
 assert.equal(projectNode('分包已中标').number,3);
 for(const x of ['已报价','收到询盘','已收质保金','合同签订中','received','won','尚未中标的项目'])assert.equal(projectNode(x),null);
});
test('27 columns round trip through actual xlsx and import parser',()=>{
 const source={trace:'synthetic',records:{customers:[{id:'c',name:'测试公司',city:'金华'}],contacts:[{id:'p',company_id:'c',email:'test@example.com',phone:'00123',whatsapp:'+123',full_name:'测试'}],opportunities:milestones.map((title,i)=>({id:String(i),inquiry_no:1818+i,company_id:'c',contact_id:'p',title,project_name:'工程'+i,target_country:'中国',status:'received',source:'outbound',source_detail:'展会资料',quantity:'20套',product_category:'门',demand_summary:'需求记录',estimated_amount:0,currency:'CNY',expected_close_date:'2026-12-20'}))}};
 const book=X.read(companyExportXlsx(source,'customer'),{type:'array'});
 const matrix=X.utils.sheet_to_json(book.Sheets[book.SheetNames[0]],{header:1,defval:''});
 const blank=X.read(customerTemplateXlsx(),{type:'array'});
 const template=X.utils.sheet_to_json(blank.Sheets[blank.SheetNames[0]],{header:1});
 assert.deepEqual(template,[matrix[0]]);
 assert.deepEqual(matrix[0],['商机编号','线索编号','记录类型','公司名称','合作方所在城市','工程 / 项目名称（商机标题）','联系人','客户邮箱（选填）','电话','WhatsApp','国家/地区','产品品类','数量','预计金额','币种','预计采购日期','类型','项目状态','签约期限','项目负责人','创建人','创建时间','修改人','修改时间','来源渠道','渠道明细','需求摘要']);
 for(const file of ['index.html','grace.html'])assert.match(readFileSync(file,'utf8'),/new Blob\(\[customerTemplateXlsx\(\)\]/);
 assert.equal(matrix.length,16);
 assert.deepEqual(matrix[1].map(String),['#001818','','商机','测试公司','金华','工程0','测试','test@example.com','00123','+123','中国','门','20套','0','CNY','2026-12-20','田里','立项/设计','','','','','','','outbound','展会资料','需求记录']);
 assert.equal(hasPartnerNumbers(matrix),true);
 const partners=partnerRows(matrix);
 assert.equal(partners[0].no,'#001818');
 assert.equal(partners[0].title,'工程0');
 assert.equal(partners[0].country,'中国');
 const out=prepareTableImport(matrix);assert.deepEqual(out.errors,[]);assert.deepEqual(out.warnings,[]);
 out.rows.forEach((r,i)=>{const f=projectFields(r);assert.equal(f.node.number,i+1);assert.equal(f.demand,'需求记录');assert.equal(f.title,'工程'+i);assert.equal(f.node.type,r.raw.类型)});
 assert.equal(workbookTables(source)[0].rows[0][8],'田里');
});
import {registrationLabel,customerRecordTitle} from '../assets/customer-directory.mjs';
test('only official provenance indicates an inbound inquiry',()=>{
 assert.equal(registrationLabel('personal'),'个人登记');
 assert.equal(registrationLabel('official'),'收到询盘');
 assert.equal(registrationLabel(undefined),'已登记');
 assert.equal(customerRecordTitle({title:'总包已中标',project_name:'酒店工程',source:'website'},'personal'),'商机 · 酒店工程 · 田里 · 总包中标');
});
test('missing, conflicting and unknown fields do not manufacture milestones',()=>{
 const parse=(type,status)=>prepareTableImport([['合作方','项目名称','国家','类型','项目状态'],['公司','工程','中国',type,status]]);
 assert.equal(parse('','总包已中标').rows[0].project_status,'总包中标');
 assert.equal(parse('','').rows[0].project_status,undefined);
 for(const [type,status] of [['田里','已签合同'],['碗里',''],['','已报价'],['锅里','收到询盘']]){
  assert.equal(parse(type,status).errors[0].row,2);
 }
 assert.equal(projectFields({project_status:'待评估',title:'已签合同'}).node,null);
 assert.equal(projectFields({status:'won',title:'普通工程',demand_summary:'已签合同'}).node,null);
 assert.equal(projectFields({project_status:'未中标',title:'总包已中标'}).node.type,'锅里');
});
test('both self-service forms parse the same 27, 17 and 15 columns',()=>{
 const book=X.read(customerTemplateXlsx(),{type:'array'});
 const [headers]=X.utils.sheet_to_json(book.Sheets[book.SheetNames[0]],{header:1});
 const cells=['客户','联系人','','00123','','中国','outbound','','产品需求','门','1','工程','25.50','CNY','2026-12-20','锅里','未中标'];
 for(const file of ['index.html','grace.html']){
  const html=readFileSync(file,'utf8');
  const parse=new Function("systemHeaders",html.slice(html.indexOf('      const customerImportKeys='),html.indexOf('      function downloadCustomerImportTemplate'))+'; return mapCustomerImportRows;')(systemHeaders);
  assert.throws(()=>parse([headers,['#001818']]),/已有编号/);
  const [record]=parse([headers,headers.map(h=>["商机编号","线索编号","记录类型"].includes(h)?"":h==="签约期限"?"9个月":cells[originalHeaders.indexOf(h)]??'不要写入')]);
  assert.deepEqual(record,{...parse([inputHeaders,cells])[0],signing_term:'9个月'});
  assert.equal(record.project_type,'锅里');assert.equal(record.project_status,'未中标');
  assert.equal(record.title,'工程');assert.equal(record.company,'客户');
  const [old]=parse([inputHeaders.slice(0,15),cells.slice(0,15)]);
  assert.equal(old.expected_purchase_date,'2026-12-20');assert.equal(old.project_status,undefined);
 }
});
test('project status dropdown has the three groups and updates the type independently',async t=>{
 const {bindProjectSelector}=await import('../assets/project-nodes.mjs');
 class Element{
  children=[];
  append(child){this.children.push(child)}
  replaceChildren(...children){this.children=children}
 }
 globalThis.document={createElement:()=>new Element()};
 globalThis.Option=class{constructor(text,value){this.text=text;this.value=value}};
 t.after(()=>{delete globalThis.document;delete globalThis.Option});
 const select=new Element(),label={},record={title:'项目名称',project_status:'已签合同',status:'received'};
 bindProjectSelector(select,label,record);
 assert.deepEqual(select.children.slice(1).map(g=>[g.label,g.children.length]),[['田里',3],['锅里',6],['碗里',6]]);
 assert.equal(select.value,'已签合同');assert.match(label.textContent,/碗里/);
 select.value='未中标';select.onchange();assert.match(label.textContent,/锅里/);
 select.value='分包中标';select.onchange();assert.match(label.textContent,/田里/);
 assert.equal(record.status,'received');assert.equal(record.project_status,'已签合同');
});
test('previous template prefix migrates to separate columns without guessing from notes',()=>{
 const marker='【类型：锅里；项目状态：已送样】';
 const demand=marker+'\n只保留这段需求';
 const {rows,errors}=prepareTableImport([['公司名称','国家','需求摘要'],['客户','中国',demand]]);
 assert.deepEqual(errors,[]);
 assert.equal(rows[0].project_status,'已送样');
 assert.equal(rows[0].demand,'只保留这段需求');
 assert.equal(rows[0].raw.需求摘要,demand);
 const f=projectFields({demand_summary:demand});
 assert.equal(f.node.number,6);assert.equal(f.demand,rows[0].demand);
 assert.equal(projectFields({demand_summary:'备注'+marker}).node,null);
});
test('actual XLSX audit names and Beijing times are distinct, never mapped or guessed',()=>{
 const base={project_name:'工程',target_country:'中国','关联公司名称':'客户',source:'other',demand_summary:'项目需求'};
 const records={opportunities:[{...base,id:'1','负责业务员姓名':'甲','记录人姓名':'乙','修改人姓名':'丙',created_at:'2026-12-15T16:01:02Z',updated_at:'2026-12-16T02:04:05+00:00'},{...base,id:'2','外部负责人姓名':'丁'}]};
 const b=X.read(companyExportXlsx({records,trace:'test'},'customer'),{type:'array'});
 const matrix=X.utils.sheet_to_json(b.Sheets[b.SheetNames[0]],{header:1,raw:false,defval:''});
 assert.deepEqual(matrix[1].slice(19,24),['甲','乙','2026-12-16 00:01:02','丙','2026-12-16 10:04:05']);
 assert.deepEqual(matrix[2].slice(19,24),['丁','','','','']);
 const old=matrix.map(r=>inputHeaders.map(h=>r[matrix[0].indexOf(h)]));
 assert.deepEqual(prepareTableImport(matrix),prepareTableImport(old));
 const mapping=detectImportMapping(matrix[0]);
 matrix[0].forEach((h,i)=>{if(systemHeaders.includes(h))mapping[i]='company'});
 assert.deepEqual(prepareTableImport(matrix,mapping),prepareTableImport(old));
});
test('customer grid has a blue header and one pale green fill including amounts and timestamps',()=>{
 const source={trace:'test',records:{opportunities:['a','b'].map(id=>({id,company:'公司',project_name:'工程',estimated_amount:30,created_at:'2026-12-15T16:01:02Z'}))}};
 const b=X.read(companyExportXlsx(source,'customer'),{type:'array',cellStyles:true});
 const sheet=b.Sheets[b.SheetNames[0]];
 for(const col of ['A','B','K','R','W']){
  assert.equal(sheet[col+'1'].s.fgColor.rgb,'1E4DA3');
  for(const row of [2,3])assert.equal(sheet[col+row].s.fgColor.rgb,'E1F3E7');
 }
});
test('fixed-height customer layout retains full notes, text identifiers and all 27 columns',()=>{
 const notes='原始文字\n'+'较长的客户需求'.repeat(80);
 const data={trace:'local',records:{opportunities:[{id:'x',company:'示例',phone:'00123456',estimated_amount:12,source_detail:notes},{id:'y',company:'其他'}]}};
 const bytes=companyExportXlsx(data,'customer');
 const sheet=X.read(bytes,{type:'array',cellStyles:true}).Sheets['CRM客户导入模板'];
 assert.equal(sheet.Z2.v,notes);
 assert.equal(sheet.I2.v,'00123456');
 assert.equal(sheet.N2.v,12);
 assert.equal(sheet['!ref'],'A1:AA3');
 const xml=new TextDecoder().decode(bytes);
 assert.equal(xml.match(/ht="22" customHeight="1"/g)?.length,2);
 assert.match(xml,/xSplit="4" ySplit="1"/);
 assert.match(xml,/autoFilter ref="A1:AA3"/);
 assert.match(xml,/borderId="1".*applyBorder="1"/);
 assert.match(xml,/sqref="S2:S1048576"/);
 assert.match(xml,/3个月,6个月,9个月,1年,2年/);
 assert.match(xml,/sqref="R2:R1048576"/);
 assert.match(new TextDecoder().decode(customerTemplateXlsx()),/defaultRowHeight="22"/);
});

test('only an exported opportunity may supply the first column, never a UUID or lead number',()=>{
 const records={opportunities:[{id:'uuid1',inquiry_no:'1234567'},{id:'uuid2'}],leads:[{id:'l1',inquiry_no:25}],contacts:[{id:'p'}],customers:[{id:'c'}]};
 const table=workbookTables({records,trace:'example'},'customer')[0];
 assert.deepEqual(table.rows.map(r=>r[0]),['#1234567','','','','']);
 assert.equal(hasPartnerNumbers([table.headers,...table.rows.slice(1)]),false);
});

test('lead numbers follow exact conversions only and non-opportunities never enter partner supplements',()=>{
 const records={opportunities:[{id:'o',inquiry_no:1818,project_name:'A',company:'同名'}],
 leads:[{id:'l1',lead_no:'L000123',company:'同名',inquiry_id:'o'},{id:'l2',lead_no:'L000124',company:'同名'},
 {id:'l3',lead_no:'L000125',company:'同名',inquiry_id:'outside'}],contacts:[{id:'p',full_name:'联系人'}],customers:[{id:'c',name:'同名'}]};
 const [table]=workbookTables({records,trace:'demo'},'customer');
 assert.deepEqual(table.rows.map(r=>r.slice(0,3)),[['#001818','L000123','商机'],['','L000124','客户线索'],['','L000125','客户线索（已转化）'],['','','联系人'],['','','客户公司']]);
 assert.equal(partnerRows([table.headers,...table.rows]).length,1);
 const [detail]=workbookTables({records,trace:'demo'},'detail');
 assert.deepEqual(detail.rows.find(r=>r[0]==='1818').slice(-2),['L000123','商机']);
 const [limited]=workbookTables({records:{opportunities:records.opportunities},trace:'demo'},'customer');
 assert.equal(limited.rows[0][1],'');
});

import vm from 'node:vm';
import {saveProjectFields} from '../assets/project-editor.mjs';
test('project data writes compare only submitted values and reject stale saves',async()=>{
 const record={id:'p',project_status:'已送样',signing_term:null};
 const calls=[];
 const client={
  from(table){assert.equal(table,'inquiries');return this},
  update(v){calls.push(v);return this},
  eq(k,v){calls.push([k,v]);return this},
  is(k,v){calls.push([k,v]);return this},
  select(){return this},maybeSingle(){return {data:null}}
 };
 await assert.rejects(saveProjectFields(client,record,{signing_term:'1年'}),/已变化/);
 assert.deepEqual(calls,[{signing_term:'1年'},['id','p'],['signing_term',null]]);
 assert.equal(record.signing_term,null);
});
for(const file of ['index.html','grace.html']){
 test(file+' creates with optional term, no invented project status, and explicit zero',async()=>{
  const html=readFileSync(new URL('../'+file,import.meta.url),'utf8');
  const start=html.indexOf('      async function createInquiry({');
  const end=html.indexOf('      $("#manual-form").addEventListener',start);
  const calls=[];
  const ctx=vm.createContext({supabase:{rpc:async(name,args)=>{calls.push({name,args});return {data:{inquiry_id:'one'}}}}});
  vm.runInContext(html.slice(start,end),ctx);
  await ctx.createInquiry({signingTerm:'9个月',estimatedValue:0,estimatedCurrency:'CNY'});
  await ctx.createInquiry({signingTerm:'6个月',projectStatus:'已送样'});
  await ctx.createInquiry({projectStatus:'已送样'});
  await ctx.createInquiry({});
  assert.deepEqual(calls.map(c=>c.name),['create_project_with_term','create_project_with_term','create_project_opportunity','create_customer_opportunity']);
  assert.equal(calls[0].args.estimated_value,0);
  assert.equal(calls[0].args.estimated_currency,'CNY');
  assert.equal(calls[0].args.selected_node,null);
  assert.equal(calls[0].args.selected_term,'9个月');
  assert.equal(calls[1].args.selected_node,'已送样');
  assert.equal(calls[3].args.estimated_value,null);
 });
}

test('27 columns preserve business data, distinguish identity fields and supplement-only city',()=>{
 const row={id:'i',company_id:'c',contact_id:'p',inquiry_no:900,source:'outbound',source_detail:'展会',demand_summary:'要求确认五金',product_category:'门',quantity:'0',estimated_amount:0,currency:'CNY',expected_close_date:'2027-01-09',project_status:'分包中标',signing_term:'9个月',title:'示例项目',target_country:'中国','负责业务员姓名':'示例业务','记录人姓名':'甲','修改人姓名':'乙',updated_at:'2026-12-01T20:00:00Z',created_at:'2026-11-01T20:00:00Z'};
 const records={opportunities:[row],customers:[{id:'c',name:'模拟公司',city:'金华'}],contacts:[{id:'p',company_id:'c',full_name:'乙',email:'example@example.test',phone:'+8612345678',whatsapp:'012345678'}],leads:[]};
 const book=X.read(companyExportXlsx({records,trace:'test'},'customer'),{type:'array'});
 const m=X.utils.sheet_to_json(book.Sheets[book.SheetNames[0]],{header:1,defval:'',raw:false});
 assert.deepEqual(m[1],['#000900','','商机','模拟公司','金华','示例项目','乙','example@example.test','+8612345678','012345678','中国','门','0','0','CNY','2027-01-09','田里','分包中标','9个月','示例业务','甲','2026-11-02 04:00:00','乙','2026-12-02 04:00:00','outbound','展会','要求确认五金']);
 const [fill]=partnerRows(m,'Sheet',undefined,true);
 assert.equal(fill.city,'金华');
 assert.equal(fill.signing_term,'9个月');
 assert.equal(fill.expected_close_date,'2027-01-09');
 assert.equal(fill.estimated_amount,'0');
 assert.equal(fill.owner_id,undefined);
 m[1].fill('',0,3);
 const out=prepareTableImport(m);
 assert.deepEqual(out.errors,[]);
 assert.equal(out.rows[0].signing_term,'9个月');
 assert.equal(out.rows[0].estimated_value,'0');
 assert.equal(out.rows[0].city,undefined);
 assert.equal(out.rows[0].whatsapp,'012345678');
});
