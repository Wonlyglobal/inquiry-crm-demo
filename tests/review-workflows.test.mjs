import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {compareFields,correctionSheet,partnerRows} from '../assets/partner-import.mjs';
import {customerImportRequestAllowed} from '../assets/customer-table-import.mjs';
import {quality,qualityView} from '../assets/business-quality.mjs';
import {range,scorecard} from '../assets/sales-usage.mjs';
const x=createRequire(import.meta.url)('../assets/vendor/xlsx-0.20.3.full.min.js');
const raw={no:'#001203',company:'示例',title:'=A1',country:'UK',sheet:'示例',row_number:9,phone:'+447700900000',estimated_amount:'0',currency:'CNY',source:'social_media',project_status:'已中标',signing_term:'9个月'};
const item={multi:true,row:raw,bucket:'fill',changes:{estimated_amount:'0',currency:'CNY'},notes:{company:'保留'},before:{company:'system-only',estimated_amount:null,phone:'masked'}};
test('字段改动、零金额、保留项和整行跳过独立判断',()=>{
 const fields=compareFields(item);
 const amount=fields.find(x=>x.label==='预计金额');
 assert.equal(amount.result,'0');assert.equal(amount.before,'空白');
 assert.equal(fields.find(x=>x.label==='合作方').result,'保留原值');
 assert.ok(compareFields({...item,bucket:'conflict'}).every(x=>x.result==='整行不写入'));
 assert.ok(compareFields({...item,before:undefined}).some(x=>x.before==='原值未展示'));
});
test('待修正表仅回填用户表格字段，Excel 序号、电话、来源、金额、状态可重新读取，公式文本不执行',()=>{
 const rows=correctionSheet([item,{...item,notes:{}},{...item,bucket:'missing',notes:{}}]);
 assert.equal(rows.length,3);
 assert.doesNotMatch(JSON.stringify(rows),/system-only|masked/);
 const w=x.utils.book_new();x.utils.book_append_sheet(w,x.utils.aoa_to_sheet(rows),'核对');
 const s=x.read(x.write(w,{type:'buffer',bookType:'xlsx'})).Sheets['核对'];
 assert.equal(s.B2.f,undefined);
 const [out]=partnerRows(x.utils.sheet_to_json(s,{header:1}),'核对',()=>false,true);
 for(const k of Object.keys(raw).filter(k=>!['sheet','row_number'].includes(k)))assert.equal(out[k],raw[k],k);
});
const m={leads:10,missing:2,contacted:6,studied:4,filled:3,answered:4,incoming:5,quotes:3,followed:2};
test('五项独立复算，登录次数无关，缺失、异常和过小样本不计分',()=>{
 assert.equal(quality(m).score,Math.round((80+60+75+80+200/3)/5));
 assert.equal(quality({...m,login_success:10000}).score,72);
 assert.equal(quality({}).score,null);
 assert.equal(quality({...m,missing:12,quotes:0,incoming:2}).score,null);
 assert.equal(quality({...m,missing:null,answered:undefined}).used,3);
 assert.equal(quality({...m,filled:0,answered:0,followed:0,contacted:0,missing:10}).score,0);
});
test('北京时间边界、开户日、人员筛选、空结果和html转义',()=>{
 const dates=range(7,Date.parse('2026-12-27T16:00:00Z'));
 assert.deepEqual(dates,['2026-12-22','2026-12-28']);
 const roster=scorecard({people:[{id:'a',name:'<b>',since:dates[1]},{id:'b',name:'Other',since:dates[0]},{id:'c',name:'Later',since:'2026-12-29'}],rows:[]},...dates);
 assert.equal(roster.length,2);
 const all=qualityView(roster,{a:m},'','');
 assert.match(all,/72 分/);assert.match(all,/样本不足/);assert.doesNotMatch(all,/Later/);
 assert.doesNotMatch(qualityView(roster,{a:m},'a',''),/Other|<b><\/strong>/);
 assert.match(qualityView([],{},'',''),/没有可核对/);
});
for(const file of ['index.html','grace.html'])test(file+' 双入口使用同一权限边界',()=>{
 const html=readFileSync(file,'utf8');
 assert.match(html,/profile\?\.role!=="owner"\|\|crmReadOnly\|\|member.role!=="sales"/);
 assert.match(html,/第三方客户端密码仅用于连接邮箱/);
 assert.match(html,/if\(form.dataset\?.reviewBatch\)/);
 assert.match(html,/review-workflows\.css/);
 assert.match(html,/ownerReview:profile\.role==="owner"&&!crmReadOnly/);
});
test('委托只读请求仅允许有归档权限的本人批次核对',()=>{
 const path='/rest/v1/rpc/review_import_impact';
 assert.equal(customerImportRequestAllowed(path,'POST',{can_import:true,can_archive_imported:true}),true);
 for(const scope of [{can_import:true},{can_archive_imported:true},{}])assert.equal(customerImportRequestAllowed(path,'POST',scope),false);
});
