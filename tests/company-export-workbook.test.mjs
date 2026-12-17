import test from 'node:test';import assert from 'node:assert/strict';
import {companyExportXlsx,exportRecords,workbookTables} from '../assets/company-export-workbook.mjs';
const cell=x=>'"'+String(x).replaceAll('"','""')+'"';
const csv=(rows)=>'类别,记录ID,字段,值,导出追踪标识\r\n'+rows.map(r=>[...r,'合成追踪'].map(cell).join(',')).join('\r\n');
const sample=csv([['customers','c1','id','c1'],['customers','c1','name','合成公司 & 门业'],['customers','c1','负责业务员姓名','合成业务员'],['contacts','p1','id','p1'],['contacts','p1','company_id','c1'],['contacts','p1','full_name','张三'],['contacts','p1','phone','0012345'],['leads','l1','id','l1'],['leads','l1','demand','门锁,门\n客户原话"保留"'],['opportunities','o1','id','o1'],['opportunities','o1','title','=HYPERLINK("bad")'],['opportunities','o1','status','received'],['opportunities','o1','estimated_amount','123.5'],['opportunities','o1','created_at','2026-11-12T07:00:00Z'],['followups','f1','id','f1'],['followups','f1','content','原始跟进']]);
function unzip(bytes){const files=new Map();const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);let p=0;while(v.getUint32(p,true)===0x04034b50){const size=v.getUint32(p+18,true),n=v.getUint16(p+26,true),e=v.getUint16(p+28,true);files.set(new TextDecoder().decode(bytes.subarray(p+30,p+30+n)),new TextDecoder().decode(bytes.subarray(p+30+n+e,p+30+n+e+size)));p+=30+n+e+size}return files}
test('only one reference table is exported; blank contracts are not inferred from estimated values',()=>{const t=workbookTables(sample);assert.equal(t.length,1);assert.equal(t[0].name,'国际工程管控表');assert.equal(t[0].headers.length,34);const row=t[0].rows.find(r=>r[6]==='=HYPERLINK("bad")');assert.equal(row[9],'123.5');assert.equal(row[14],'');assert.ok(t[0].rows.some(r=>r[20].includes('门锁,门\n客户原话"保留"')))});
test('OOXML uses template blue, font, exact widths and heights, one frozen header and metadata audit trace',()=>{const files=unzip(companyExportXlsx(sample));assert.equal([...files.keys()].filter(k=>/^xl\/worksheets\//.test(k)).length,1);assert.match(files.get('xl/workbook.xml'),/name="国际工程管控表"/);const ws=files.get('xl/worksheets/sheet1.xml');assert.match(ws,/ySplit="1"/);assert.match(ws,/width="11.71875"/);assert.match(ws,/ht="12.75"/);assert.match(ws,/showGridLines="1"/);assert.doesNotMatch(ws,/autoFilter|hidden="1"|xSplit/);assert.match(ws,/t="n"[^>]*><v>123.5<\/v>/);assert.match(ws,/s="8"><v>/);assert.doesNotMatch(ws,/<f>/);assert.match(ws,/HYPERLINK/);const style=files.get('xl/styles.xml');assert.match(style,/FF0000FF/);assert.match(style,/微软雅黑/);assert.match(files.get('docProps/core.xml'),/合成追踪/)});
test('duplicate fields, invalid records and unclosed CSV never silently lose data',()=>{assert.throws(()=>exportRecords(sample+'\r\n'+['customers','c1','id','c1','合成追踪'].map(cell).join(',')),/字段重复/);assert.throws(()=>exportRecords('"unfinished'),/未完整结束/);assert.throws(()=>exportRecords(csv([['unknown','1','id','1']])),/格式异常/)});
test('compact 27-column grid stays uniform with long multiline descriptions',()=>{
 const demand='项目需求\n'+'完整保留'.repeat(120);
 const files=unzip(companyExportXlsx({trace:'test',records:{opportunities:[{id:'1',company:'示例',demand_summary:demand},{id:'2',company:'短名称'}]}},'customer'));
 const sheet=files.get('xl/worksheets/sheet1.xml'),styles=files.get('xl/styles.xml');
 assert.deepEqual([...sheet.matchAll(/<row r="\d+" ht="(\d+)"/g)].map(m=>m[1]),['28','22','22']);
 assert.ok(sheet.includes(demand));
 assert.match(sheet,/topLeftCell="E2"/);
 assert.match(sheet,/autoFilter ref="A1:AA3"/);
 assert.match(styles,/style="thin"/);
 assert.doesNotMatch(styles,/wrapText="1"/);
});
