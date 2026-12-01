import test from 'node:test';import assert from 'node:assert/strict';
import {employeeSize,demandInsight,companyResearchCoverage} from '../assets/dashboard-company-insights.mjs';
import {buildActionCharts} from '../assets/dashboard-action-charts.mjs';
const company=facts=>({id:'c',research_status:'ready',match_confidence:'high',confirmed_facts:facts.map(f=>({fact:f,source_url:'https://example.com/about',date:'2026-11-30',confidence:'high'}))});
test('employee bands respect boundaries and reject unsupported or ambiguous counts',()=>{
 for(const [n,label] of [[1,'1–10人'],[10,'1–10人'],[11,'11–50人'],[50,'11–50人'],[51,'51–200人'],[200,'51–200人'],[201,'201–500人'],[500,'201–500人'],[501,'501–1000人'],[1000,'501–1000人'],[1001,'1001人及以上']])assert.equal(employeeSize(company([`Employees: ${n}`])).label,label);
 assert.equal(employeeSize(company(['员工人数：11–50人'])).label,'11–50人');
 for(const fact of ['51–200 employees','营业额 500000，订单3000套','约200名员工','over 200 employees','员工人数：10–50人','集团员工 2000人']){if(fact==='51–200 employees'){assert.equal(employeeSize(company([fact])).label,'51–200人');continue}assert.equal(employeeSize(company([fact])).label,'规模待补充',fact)}
 assert.equal(employeeSize({...company(['100 employees']),match_confidence:'low'}).label,'规模待补充');
 assert.equal(employeeSize(company(['100 employees','1000 employees'])).label,'规模待核对');
 assert.equal(employeeSize(company(['100 employees']).confirmed_facts).label,'规模待补充');
 assert.equal(employeeSize(null).label,'规模待补充');
});
test('source and date are required; website links alone are not a complete profile',()=>{
 const c=company(['100 employees']);c.confirmed_facts[0].source_url='javascript:alert(1)';assert.equal(employeeSize(c).label,'规模待补充');
 assert.ok(companyResearchCoverage({id:'c',research_status:'ready',research_evidence_sources:['https://example.com']}).gaps.length>=2);
 assert.equal(companyResearchCoverage(company(['100 employees'])).gaps.length,0);
});
test('customer demands preserve local original evidence and do not infer seller quoting status',()=>{
 const d=demandInsight({original_message:'Please quote 13 security doors and send a catalogue and test reports. Lead time?'});assert.deepEqual(d.products,['安全门']);assert.deepEqual(d.labels,['产品目录','报价','认证及测试资料','交期']);
 assert.deepEqual(demandInsight({original_message:'We do not need fire doors.'}).labels,['需求待核对']);
 assert.deepEqual(demandInsight({demand_summary:'公司主营门窗'}).labels,['其他 / 需求待补充']);
});
test('company counts deduplicate by ID within provenance and each drilldown retains all exact records',()=>{
 const r=(id)=>({id,company_id:'c',companies:company(['100 employees']),owner_id:'s',created_at:'2026-11-20',original_message:'Please quote security doors',status:'received'});
 const result=buildActionCharts({inquiries:[r('a'),r('b'),r('p')],origins:new Map([['a','official'],['b','official'],['p','personal']]),profiles:[{id:'s'}],scope:{from:Date.parse('2026-11-01'),to:Date.parse('2026-12-01')},leads:[{id:'l',sales_id:'s',recorded_at:'2026-11-22',company:'Same',demand:'Please quote security doors'}]});
 const official=result.insights[0];assert.equal(official.sizes[0].count,1);assert.deepEqual(official.sizes[0].items.map(i=>i.id),['a','b']);assert.equal(official.demand[0].count,2);assert.equal(result.insights[1].sizes[0].count,1);assert.equal(result.insights[2].sizes[0].label,'公司未关联 / 规模待补充');assert.equal(result.insights[2].records[0].id,'l');
});
test('explicit registered product categories identify wooden doors without inventing demand from unrelated company business',()=>{
 assert.deepEqual(demandInsight({product_category:'Wooden Doors',original_message:'interests: Wooden Doors\nmessage: Tengo un proyecto y necesito 7 puertas'}).products,['木门']);assert.deepEqual(demandInsight({product_category:'Steel doors; Security doors',original_message:'Please quote steel doors and security doors.'}).products,['钢质门','安全门']);assert.deepEqual(demandInsight({product_category:'Fire doors',original_message:'We do not need fire doors.'}).products,['产品待归类']);assert.deepEqual(demandInsight({main_business:'Wooden Doors'}).products,['产品待归类']);
});

test('generic original demand cannot be upgraded to smart locks by an unsupported saved category',()=>{assert.deepEqual(demandInsight({product_category:'智能锁',original_message:'Please share your latest product catalogue and pricing.'}).products,['产品待归类'])});
