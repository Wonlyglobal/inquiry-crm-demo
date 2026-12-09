import test from 'node:test';
import assert from 'node:assert/strict';
import {exportDateRange,mountCompanyExportButton} from '../assets/company-export-ui.mjs';
test('one authorized claim exposes an explicit local save link and keeps it when records refresh',async()=>{
 const old=globalThis.document,ids=new Map(),downloads=[],saved=[];let claims=0,open,markup,failClaim=true,pickerCalls=0;
 const oldPicker=globalThis.showSaveFilePicker;
 globalThis.showSaveFilePicker=async()=>{pickerCalls++;throw Error('Initial download must not open a native picker');};
 const make=()=>({appendChild(a){downloads.push(a);this.firstChild={textContent:this.textContent}},click(){saved.push(this);this.onclick?.()},remove(){},textContent:'',className:''});
 const downloadButton={dataset:{download:'request'},disabled:false};
 globalThis.document={body:{appendChild(){}},getElementById:id=>ids.get(id)||null,createElement:()=>make(),querySelectorAll:sel=>sel==='[data-download]'?[downloadButton]:[]};
 const data={enabled:true,requester:false,requests:[{id:'request',counts:{},status:'approved',can_download:true,events:[]},{id:'expired',counts:{},status:'approved',can_download:true,download_expires_at:'2020-01-01T00:00:00Z',events:[]}]};
 try{
 await mountCompanyExportButton({client:{async rpc(_,args){if(args.action==='download'){claims++;assert.equal(args.args.format,'xlsx_snapshot');if(failClaim)return {error:{message:'领取失败'}};return {data:{filename:'monthly.xlsx',records:{opportunities:[{id:'op',title:'测试工作簿',quantity:0}]},trace:'synthetic trace'}}}return {data}}},anchor:{classList:{contains:()=>false},parentElement:{insertBefore:b=>{open=b}}},escapeHtml:String,saveFile:(...x)=>saved.push(x),openModal:(_,html)=>{markup=html;ids.set('company-export-refresh',make());ids.set('company-export-message',make())}});
 await open.onclick();
 assert.match(markup,/<article class="import-history-card">/);
 assert.match(markup,/<div class="import-history-actions">.*data-download="request"/);
 assert.doesNotMatch(markup,/<table/);
 assert.match(markup,/已过期，请重新申请/);
 assert.doesNotMatch(markup,/data-(?:download|revoke)="expired"/);
 await downloadButton.onclick();
 assert.equal(saved.length,0);assert.equal(pickerCalls,0);
 assert.match(ids.get('company-export-message').textContent,/下载未完成：领取失败/);
 failClaim=false;await downloadButton.onclick();
 assert.equal(claims,2);assert.equal(saved.length,1);assert.equal(pickerCalls,0);
 const link=downloads.at(-1);
 assert.equal(link.download,'monthly.xlsx');assert.match(link.href,/^blob:/);
 const bytes=new Uint8Array(await (await fetch(link.href)).arrayBuffer());
 assert.ok(bytes.length>4);assert.deepEqual([...bytes.slice(0,4)],[80,75,3,4]);
 assert.match(ids.get('company-export-message').firstChild.textContent,/已请求浏览器下载/);
 await ids.get('company-export-refresh').onclick();assert.equal(claims,2);
 assert.equal(downloads.at(-1).textContent,'重新下载 Excel');assert.equal(downloads.at(-1).href,link.href);
 URL.revokeObjectURL(link.href);
 }finally{globalThis.document=old;globalThis.showSaveFilePicker=oldPicker}
});
import {companyExportXlsx,workbookTables} from '../assets/company-export-workbook.mjs';
test('long monthly followups split into lossless continuation rows without repeating financial totals',()=>{
 const csv=['类别,记录ID,字段,值,导出追踪标识'];
 const add=(kind,id,key,value)=>csv.push([kind,id,key,value,'trace'].map(x=>'"'+x.replaceAll('"','""')+'"').join(','));
 add('opportunities','op','id','op');add('opportunities','op','title','项目');add('opportunities','op','estimated_amount','123');
 for(let i=0;i<5;i++){add('followups','f'+i,'inquiry_id','op');add('followups','f'+i,'content','第'+i+'条'+('跟进😀'.repeat(2500)))}
 const text=csv.join('\n'),table=workbookTables(text)[0];
 assert.ok(table.rows.length>1);assert.ok(table.rows.every(row=>row.every(v=>String(v).length<=32767)));assert.equal(table.rows.filter(r=>r[9]==='123').length,1);
 const joined=table.rows.map(r=>r[20]).join('');for(let i=0;i<5;i++)assert.ok(joined.includes('第'+i+'条'+('跟进😀'.repeat(2500))));
 assert.ok(companyExportXlsx(text).length>10000);
});

test('export presets follow the Beijing day and cross month and year boundaries',()=>{
 const now=new Date('2026-12-08T16:00:00Z');
 assert.deepEqual(exportDateRange('month',now),['2026-12-01','2026-12-09']);
 assert.deepEqual(exportDateRange('week',now),['2026-12-03','2026-12-09']);
 assert.deepEqual(exportDateRange('previous',new Date('2026-12-31T16:00:00Z')),['2026-12-01','2026-12-31']);
 assert.deepEqual(exportDateRange('clear',now),['','']);
});
