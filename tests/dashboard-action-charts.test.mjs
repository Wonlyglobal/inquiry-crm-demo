import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {buildActionCharts,mountActionCharts} from '../assets/dashboard-action-charts.mjs';
const now=Date.parse('2026-11-30T04:00:00Z'),scope={from:Date.parse('2026-11-01T00:00:00+08:00'),to:now};
const profiles=[{id:'s',full_name:'业务员甲',team:'工程'},{id:'other',full_name:'业务员乙',team:'业务'}];
const row=(id,extra={})=>({id,owner_id:'s',title:id,status:'quoted',validity:'valid',created_at:'2026-11-02T00:00:00Z',...extra});
test('provenance, period, team, archives and lead conversions stay distinct without duplicate business rows',()=>{
 const inquiries=[row('official'),row('personal'),row('unknown'),row('archived',{archived_at:'2026-11-20'}),row('foreign',{owner_id:'other'}),row('old',{created_at:'2025-01-01'})];
 const result=buildActionCharts({inquiries,profiles,scope:{...scope,team:'工程'},origins:new Map([['official','official'],['personal','personal']]),leads:[{id:'l',sales_id:'s',recorded_at:'2026-11-02'}, {id:'l',sales_id:'s',recorded_at:'2026-11-02'}, {id:'converted',sales_id:'s',recorded_at:'2026-11-02',inquiry_id:'personal'}],now});
 assert.equal(result.distribution.length,1);const d=result.distribution[0];assert.equal(d.official.length,1);assert.equal(d.personal.length,1);assert.equal(d.unknown.length,1);assert.equal(d.lead.length,1);
 assert.equal(result.due.flatMap(x=>x.items).length,4);assert.equal(result.stagnation.at(-1).items.length,4);
});
test('Shanghai due buckets are exclusive and closed or invalid opportunities never remind',()=>{
 const result=buildActionCharts({profiles,scope,inquiries:[row('past',{next_follow_up_at:'2026-11-30T03:00:00Z'}),row('today',{next_follow_up_at:'2026-11-30T10:00:00Z'}),row('week',{next_follow_up_at:'2026-12-03T00:00:00Z'}),row('later',{next_follow_up_at:'2026-12-20T00:00:00Z'}),row('missing'),row('won',{status:'won'}),row('invalid',{validity:'invalid'})],now});
 assert.deepEqual(result.due.map(x=>x.items.map(r=>r.id)),[['past'],['today'],['week'],['later'],['missing']]);
});
test('latest actual entry to the current stage sets age, never updated_at, creation date, other-stage or future history',()=>{
 const result=buildActionCharts({profiles,scope,inquiries:[row('a',{updated_at:'2026-11-30'}),row('b')],history:[{inquiry_id:'a',to_status:'quoted',entered_at:'2026-10-01'},{inquiry_id:'a',to_status:'quoted',entered_at:'2026-11-22T04:00:00Z'},{inquiry_id:'a',to_status:'quoted',entered_at:'2027-01-01'},{inquiry_id:'b',to_status:'contacted',entered_at:'2026-11-01'}],now});
 assert.equal(result.stagnation[1].items[0].days,8);assert.equal(result.stagnation[4].items[0].id,'b');
});
test('unsupported lead filters never imply lead zero, and selected member excludes unassigned rows',()=>{
 const result=buildActionCharts({profiles,scope:{...scope,sales:'s',product:'door'},inquiries:[row('unassigned',{owner_id:null,product_category:'door'}),row('a',{product_category:'door'})],leads:[{id:'l',sales_id:'s',recorded_at:'2026-11-02'}],now});
 assert.equal(result.leadFilterUnsupported,true);assert.equal(result.distribution.length,1);assert.equal(result.distribution[0].lead.length,0);
});
class N{constructor(tag){this.tag=tag;this.children=[];this.style={};this.classList={add(){}}}append(...x){this.children.push(...x)}insertBefore(n,b){this.children.splice(this.children.indexOf(b),0,n)}replaceChildren(...x){this.children=x}setAttribute(k,v){this[k]=v}}
const walk=n=>[n,...n.children.flatMap(walk)];
test('real controller rejects stale async results, renders safe text and opens exact detail IDs only on user click',async()=>{
 const old=globalThis.document;globalThis.document={createElement:t=>new N(t),createElementNS:(_,t)=>new N(t)};
 try{const host=new N('main');let selected={...scope},resolve,opens=[];const controller=mountActionCharts(host,{getScope:()=>selected,load:()=>new Promise(r=>resolve=r),onInquiry:id=>opens.push(id)});controller.update();const pending=controller.refresh();selected={...scope,sales:'other'};controller.update();resolve({profiles,inquiries:[row('stale')],origins:new Map(),history:[],leads:[]});await pending;assert.equal(walk(host).some(n=>n.textContent==='stale'),false);
 const good=mountActionCharts(host,{getScope:()=>scope,load:async()=>({profiles,inquiries:[row('<script>bad</script>')],origins:new Map(),history:[],leads:[]}),onInquiry:id=>opens.push(id)});await good.refresh();assert.deepEqual(opens,[]);const bar=walk(host).find(n=>n['aria-label']?.includes('来源待核对'));bar.onclick();const detailButton=walk(host).find(n=>n.textContent==='查看商机');detailButton.onclick();assert.deepEqual(opens,['<script>bad</script>']);assert.equal(walk(host).some(n=>n.tag==='script'),false);
 }finally{globalThis.document=old}
});
test('both entrypoints reuse existing RLS/provenance and bounded lead RPC; no new widget preference key, writes or network AI',()=>{
 for(const f of ['index.html','grace.html']){const s=fs.readFileSync(new URL('../'+f,import.meta.url),'utf8');assert.match(s,/mountActionCharts/);assert.match(s,/sales_lead_workspace/);assert.match(s,/scope.to-scope.from>366/);assert.match(s,/\.is\("archived_at",null\)/);assert.doesNotMatch(s,/data-dashboard-widget="customer-actions"/)}
 const s=fs.readFileSync(new URL('../assets/dashboard-action-charts.mjs',import.meta.url),'utf8');assert.doesNotMatch(s,/innerHTML|fetch\(|\.update\(|\.insert\(|sendMail|localStorage/);
});
test('lead drilldown carries original recorded day; owner/manager uses existing visible lead view without conversion or writes',()=>{
 for(const f of ['index.html','grace.html']){const s=fs.readFileSync(new URL('../'+f,import.meta.url),'utf8');assert.match(s,/sales-leads.html\?lead=.*&recorded=/)}
 const s=fs.readFileSync(new URL('../assets/sales-leads-page.mjs',import.meta.url),'utf8');assert.match(s,/if\(personalWorkflow\)await personalWorkflow.open\(requestedLead\);else if\(data.leads.some/);assert.match(s,/toISOString\(\).slice\(0,10\)===recorded/);assert.match(s,/\$\('#from'\).value=recorded/);
});

test('country distribution canonicalizes aliases, deduplicates company IDs but never names, and separates lead provenance',async()=>{
 const {buildCountryDistribution,formatEstimate}=await import('../assets/dashboard-action-charts.mjs');
 const data=buildActionCharts({profiles,scope,inquiries:[row('a',{company_id:'c',target_country:'Saudi Arabia',estimated_amount:100,currency:'USD'}),row('b',{company_id:'c',target_country:'沙特',estimated_amount:200,currency:'CNY'}),row('c',{target_country:null,estimated_amount:0,currency:'USD'}),row('old',{target_country:'Brazil',created_at:'2025-01-01'})],origins:new Map([['a','official'],['b','official'],['c','personal']]),leads:[{id:'l',sales_id:'s',company:'same name',country:'沙特阿拉伯',recorded_at:'2026-11-02',estimated_amount:50,currency:'USD'},{id:'converted',sales_id:'s',country:'Brazil',recorded_at:'2026-11-02',inquiry_id:'a'}],now});
 const sa=data.countries.find(c=>c.label==='沙特阿拉伯');assert.equal(sa.groups.length,2);const official=sa.groups.find(g=>g.origin==='官方询盘');assert.equal(official.customers,1);assert.equal(official.count,2);assert.equal(formatEstimate(official.items),'CNY 200；USD 100');assert.equal(sa.groups.find(g=>g.origin==='未转化潜客').unlinked,1);assert.equal(data.countries.length,2);assert.equal(formatEstimate(data.countries.find(c=>c.key==='__missing').groups[0].items),'USD 0');
 assert.equal(buildCountryDistribution([{id:'1',kind:'lead',origin:'未转化潜客',title:'same'},{id:'2',kind:'lead',origin:'未转化潜客',title:'same'}])[0].groups[0].customers,0);
 assert.match(formatEstimate([{amount:null,currency:'USD'},{amount:-1,currency:'USD'},{amount:2,currency:null}]),/3条/);
});
test('country row drilldown matches counts and retains country, original amount and exact record identity',async()=>{
 const old=globalThis.document;globalThis.document={createElement:t=>new N(t),createElementNS:(_,t)=>new N(t)};
 try{const host=new N('main');let opened;const control=mountActionCharts(host,{getScope:()=>scope,load:async()=>({profiles,inquiries:[row('sa',{company_id:'c',target_country:'Saudi Arabia',estimated_amount:123,currency:'USD'})],origins:new Map([['sa','official']]),leads:[]}),onInquiry:id=>opened=id});await control.refresh();const b=walk(host).find(n=>n['aria-label']==='沙特阿拉伯 官方询盘 1条，查看明细');assert.ok(b);b.onclick();assert.ok(walk(host).some(n=>n.textContent==='USD 123'));walk(host).find(n=>n.textContent==='查看商机').onclick();assert.equal(opened,'sa');}finally{globalThis.document=old}
});

test('country charts separate types, size bars by record count, expose hover/focus metrics and preserve click drilldown',async()=>{
 const old=globalThis.document;globalThis.document={createElement:t=>new N(t),createElementNS:(_,t)=>new N(t)};
 try{const host=new N('main');const control=mountActionCharts(host,{getScope:()=>scope,load:async()=>({profiles,inquiries:[row('a',{company_id:'c',target_country:'Saudi Arabia',estimated_amount:100,currency:'USD'}),row('b',{company_id:'c',target_country:'沙特',estimated_amount:200,currency:'CNY'})],origins:new Map([['a','official'],['b','official']]),leads:[{id:'l',sales_id:'s',recorded_at:'2026-11-02',country:'沙特',estimated_amount:10,currency:'CNY'}]})});await control.refresh();
 const all=walk(host);assert.ok(all.some(n=>n['aria-label']==='官方询盘国家分布'));assert.ok(all.some(n=>n['aria-label']==='未转化潜客国家分布'));const official=all.find(n=>n['aria-label']==='沙特阿拉伯 官方询盘 2条，查看明细');assert.match(official['aria-description'],/客户数：1家/);assert.match(official['aria-description'],/CNY 200；USD 100/);const lead=all.find(n=>n['aria-label']==='沙特阿拉伯 未转化潜客 1条，查看明细');assert.match(lead['aria-description'],/商机数：0条（未转化）/);assert.ok(walk(official).some(n=>n.style.width==='100%'));official.onclick();assert.ok(walk(host).some(n=>n.textContent==='沙特阿拉伯 / 官方询盘 · 2条'));
 const css=fs.readFileSync(new URL('../assets/dashboard-action-charts.css',import.meta.url),'utf8');assert.match(css,/:hover \.country-chart-tooltip/);assert.match(css,/:focus-visible \.country-chart-tooltip/);assert.match(css,/\.country-chart-grid\{grid-template-columns:1fr/);
 }finally{globalThis.document=old}
});
test('company insight source switch isolates panels and exact drilldown safely expands original evidence',async()=>{
 const old=globalThis.document;globalThis.document={createElement:t=>new N(t),createElementNS:(_,t)=>new N(t)};
 try{const host=new N('main'),opens=[];const controller=mountActionCharts(host,{getScope:()=>scope,load:async()=>({profiles,history:[],leads:[],inquiries:[row('o',{original_message:'Please quote security doors. <script>private</script>'}),row('p',{original_message:'Please send a catalogue.'})],origins:new Map([['o','official'],['p','personal']])}),onInquiry:id=>opens.push(id)});await controller.refresh();
 walk(host).find(n=>n.tag==='button'&&n.textContent==='公司规模与需求').onclick();const select=walk(host).find(n=>n['aria-label']==='公司规模与需求数据类型');assert.equal(select.value,'官方询盘');
 const panels=walk(host).filter(n=>n.className==='action-chart-card');const official=panels.find(n=>n.children.some(x=>x.textContent==='具体需求 · 官方询盘'));const personal=panels.find(n=>n.children.some(x=>x.textContent==='具体需求 · 个人商机'));assert.equal(official.hidden,false);assert.equal(personal.hidden,true);
 walk(official).find(n=>n.tag==='button').onclick();assert.ok(walk(host).some(n=>n.tag==='pre'&&n.textContent.includes('<script>private</script>')));assert.equal(walk(host).some(n=>n.tag==='script'),false);walk(host).filter(n=>n.textContent==='查看商机').at(-1).onclick();assert.deepEqual(opens,['o']);
 select.value='个人商机';select.onchange();assert.equal(official.hidden,true);assert.equal(personal.hidden,false);assert.ok(walk(host).find(n=>n.className==='action-chart-detail').hidden);
 }finally{globalThis.document=old}
});
test('businessperson master/detail shows one selected profile and keeps each provenance drilldown separate',async()=>{
 const old=globalThis.document;globalThis.document={createElement:t=>new N(t),createElementNS:(_,t)=>new N(t)};
 try{const host=new N('main'),controller=mountActionCharts(host,{getScope:()=>scope,load:async()=>({profiles,history:[],leads:[],inquiries:[row('o'),row('p',{owner_id:'other'})],origins:new Map([['o','official'],['p','personal']]),targetCards:[]})});await controller.refresh();
 const selector=walk(host).find(n=>n['aria-label']==='选择业务员查看数据');assert.equal(selector.children.length,2);const cards=()=>walk(host).filter(n=>n.className==='staff-card');assert.equal(cards().length,1);assert.ok(walk(cards()[0]).some(n=>n.textContent==='业务员甲'));selector.children[1].onclick();assert.equal(cards().length,1);assert.ok(walk(cards()[0]).some(n=>n.textContent==='业务员乙'));assert.ok(walk(host).some(n=>n['aria-label']==='业务员乙 个人商机 1条，查看明细'));assert.ok(walk(cards()[0]).some(n=>n.textContent==='目标未设置'));
 }finally{globalThis.document=old}
});
test('owner chart paginates ten people, labels each person once per plot and shares exact underlying rows with table mode',async()=>{
 const old=globalThis.document;globalThis.document={createElement:t=>new N(t),createElementNS:(_,t)=>new N(t)};
 try{const host=new N('main'),ps=Array.from({length:11},(_,i)=>({id:'p'+i,full_name:'业务员'+i})),rows=ps.map(p=>row(p.id,{owner_id:p.id}));const controller=mountActionCharts(host,{getScope:()=>scope,load:async()=>({profiles:ps,history:[],leads:[],inquiries:rows,origins:new Map(rows.map(r=>[r.id,'official']))})});await controller.refresh();const panel=walk(host).find(n=>n.className?.includes('owner-distribution'));assert.equal(walk(panel).filter(n=>n.tag==='rect').length,10);const next=walk(panel).find(n=>n.textContent==='下一页业务员');next.onclick();assert.equal(walk(panel).filter(n=>n.tag==='rect').length,1);walk(panel).find(n=>n.textContent==='查看表格').onclick();assert.equal(walk(panel).find(n=>n.tag==='table').hidden,false);assert.equal(walk(panel).find(n=>n.tag==='svg').style.display,'none');
 }finally{globalThis.document=old}
});
test('compact view switches themes, preserves selected staff and shows saved identity with distinct current metrics',async()=>{
 const old=globalThis.document;globalThis.document={createElement:t=>new N(t),createElementNS:(_,t)=>new N(t)};try{const host=new N('main'),controller=mountActionCharts(host,{getScope:()=>scope,load:async()=>({profiles:[{id:'s',full_name:'甲',english_name:'Yuna',job_title:'客户经理'},{id:'other',full_name:'乙'}],targetPeople:[{profile_id:'s',sales_region:'中亚',note:'7月入职 2026-09-21用户区域表'}],inquiries:[row('a')],origins:new Map([['a','official']]),history:[],leads:[]})});await controller.refresh();const panel=walk(host).find(n=>n.className==='staff-overview'||n.className?.includes('staff-overview'));assert.equal(panel.hidden,false);const country=walk(host).find(n=>n.className?.includes('country-distribution'));assert.equal(country.hidden,true);assert.ok(walk(panel).some(n=>n.textContent==='Yuna'));assert.ok(walk(panel).some(n=>n.textContent==='7月入职（源表备注，具体日期待补充）'));assert.ok(walk(panel).some(n=>n.textContent==='当前报价阶段'));walk(host).find(n=>n['aria-label']==='查看乙的数据').onclick();await controller.refresh();assert.ok(walk(host).find(n=>n.className==='staff-selected').children[0].children.some(n=>walk(n).some(x=>x.textContent==='乙')));walk(host).find(n=>n.tag==='button'&&n['aria-label']==='国家分布').onclick();assert.equal(walk(host).find(n=>n.className?.includes('country-distribution')).hidden,false);assert.equal(walk(host).find(n=>n.className?.includes('staff-overview')).hidden,true)}finally{globalThis.document=old}
});
test('inactive employees are omitted from current operating staff views without deleting source records',()=>{
 const inquiries=[row('former',{owner_id:'former'}),row('current')],ps=[...profiles,{id:'former',full_name:'已离职',active:false}];const result=buildActionCharts({inquiries,profiles:ps,scope,origins:new Map([['former','official'],['current','official']])});assert.equal(result.distribution.some(g=>g.key==='former'),false);assert.equal(inquiries.length,2);assert.equal(inquiries[0].owner_id,'former');
});
test('country product chips open only exact same-country same-provenance records and retain phone evidence as unverified',async()=>{
 const old=globalThis.document;globalThis.document={createElement:t=>new N(t),createElementNS:(_,t)=>new N(t)};try{const host=new N('main'),controller=mountActionCharts(host,{getScope:()=>scope,load:async()=>({profiles,inquiries:[row('a',{target_country:'Saudi Arabia',original_message:'Please quote fire doors.'}),row('b',{target_country:'Saudi Arabia',original_message:'Please quote smart locks.'}),row('p',{target_country:'Saudi Arabia',original_message:'Please quote fire doors.'}),row('unknown',{original_message:'Please quote fire doors.\nTel: +44 7700 900123'})],origins:new Map([['a','official'],['b','official'],['p','personal'],['unknown','official']]),history:[],leads:[]})});await controller.refresh();walk(host).find(n=>n.tag==='button'&&n['aria-label']==='国家分布').onclick();const chip=walk(host).find(n=>n['aria-label']==='沙特阿拉伯 官方询盘 防火门 1条，查看产品明细');assert.ok(chip);chip.onclick();assert.ok(walk(host).some(n=>n.tag==='h3'&&n.textContent==='沙特阿拉伯 / 官方询盘 / 防火门 · 1条'));const detail=walk(host).find(n=>n.className==='action-chart-detail');assert.ok(walk(detail).some(n=>n.tag==='td'&&n.textContent==='a'));assert.equal(walk(detail).some(n=>n.tag==='td'&&n.textContent==='p'),false);assert.ok(walk(host).some(n=>n.className==='country-number-clue'&&n.textContent.includes('所在地仍需核实')))}finally{globalThis.document=old}
});
test('regional pie precedes country detail and exact sector drilldown never mixes provenance',async()=>{
 const old=globalThis.document;globalThis.document={createElement:t=>new N(t),createElementNS:(_,t)=>new N(t)};try{const host=new N('main'),controller=mountActionCharts(host,{getScope:()=>scope,load:async()=>({profiles,history:[],leads:[],inquiries:[row('middle',{target_country:'Saudi Arabia'}),row('europe',{target_country:'波兰'}),row('personal',{target_country:'Saudi Arabia'})],origins:new Map([['middle','official'],['europe','official'],['personal','personal']])})});await controller.refresh();walk(host).find(n=>n['aria-label']==='国家分布').onclick();const regional=walk(host).find(n=>n.className?.includes('regional-share')&&n.tag==='section'&&!n.hidden);assert.equal(regional.hidden,false);const sector=walk(regional).find(n=>n['aria-label']==='官方询盘 中东 1条 50.0%，查看区域明细');assert.ok(sector);sector.onclick();const detail=walk(host).find(n=>n.className==='action-chart-detail');assert.ok(walk(detail).some(n=>n.tag==='td'&&n.textContent==='middle'));assert.equal(walk(detail).some(n=>n.tag==='td'&&n.textContent==='personal'),false);const select=walk(regional).find(n=>n['aria-label']==='区域占比来源类型');select.value='个人商机';select.onchange();assert.ok(walk(regional).some(n=>n['aria-label']==='个人商机 中东 1条 100.0%，查看区域明细'));await controller.refresh();assert.equal(walk(host).find(n=>n['aria-label']==='区域占比来源类型').value,'个人商机')}finally{globalThis.document=old}
});

test('distribution date controls keep Beijing boundaries, table and drill-down aligned',async()=>{
 const old=globalThis.document;
 globalThis.document={createElement:t=>new N(t),createElementNS:(_,t)=>new N(t)};
 try{
  const host=new N('main'),opened=[];
  const inquiries=[row('before',{created_at:'2026-11-01T15:59:59.999Z'}),row('start',{created_at:'2026-11-01T16:00:00Z'}),row('end',{created_at:'2026-11-02T15:59:59.999Z'}),row('after',{created_at:'2026-11-02T16:00:00Z'})];
  const controller=mountActionCharts(host,{getScope:()=>scope,load:async()=>({profiles,inquiries,origins:new Map(inquiries.map(r=>[r.id,'official'])),leads:[],history:[]}),onInquiry:id=>opened.push(id)});
  await controller.refresh();
  const panel=walk(host).find(n=>n.className==='action-chart-card owner-distribution');
  const [from,to]=walk(panel).filter(n=>n.type==='date');
  const count=()=>walk(panel).find(n=>n.className==='owner-count owner-count-official');
  assert.equal(count().textContent,'4');
  from.value=to.value='2026-11-02';from.onchange();
  assert.equal(count().textContent,'2');
  walk(panel).find(n=>n.textContent==='查看表格').onclick();
  count().onclick();
  walk(host).filter(n=>n.textContent==='查看商机').forEach(n=>n.onclick());
  assert.deepEqual(opened,['start','end']);
  to.value='2026-11-01';to.onchange();
  assert.equal(count().textContent,'2');
  walk(panel).find(n=>n.textContent==='恢复看板周期').onclick();
  assert.equal(count().textContent,'4');
 }finally{globalThis.document=old}
});
