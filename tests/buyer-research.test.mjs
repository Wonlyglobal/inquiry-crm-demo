import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {reportFromPages,collectResearch,summaryText} from '../supabase/functions/company-research-partial/research.mjs';
import {prepareRefresh,datedFacts,choosePages} from '../supabase/functions/company-research-partial/depth.mjs';
import {researchView} from '../assets/research-desk.mjs';
import {assessIntent,classifyText} from '../assets/purchase-intent.mjs';
import {insights} from '../assets/mail-insights.mjs';

const stamp='2026-12-28T09:00:00Z',now=Date.parse(stamp);
const company={name:'Example Hardware',domain:'example.com',country:'UK'};
const page=(body,path='',date='2026-12-01')=>({url:'https://example.com/'+path,html:`<title>Example Hardware</title><meta property="article:published_time" content="${date}"><p>${body}</p>`});
const make=pages=>reportFromPages({company,now:stamp,domainMatched:true,pages});
const view=(report,c={})=>researchView({...company,research_sales_brief:{public_research:report},...c},now);
test('官网按主题分配抓取位置，避免重复路径，保留失败状态和实际出处',async()=>{
 const urls=['/about','/about2','/about3','/products','/project','/noticias','/supplier','/distributors','/contact','/logout/about','https://different.example.com/news'];
 const home=page('Example Hardware supplies hardware and security doors.').html+urls.map(x=>'<a href="'+x+'">Site</a>').join('');
 const seen=[];
 const report=await collectResearch(company,{now:stamp,fetcher:async url=>{
  seen.push(url);
  if(url.endsWith('supplier'))throw Error('offline');
  return new Response(url.endsWith('/')?home:page('Example Hardware has opened a new showroom for a hotel project.').html,{headers:{'content-type':'text/html'}});
 }});
 assert.equal(seen.length,7);
 assert.deepEqual(seen.slice(1).map(x=>new URL(x).pathname),['/about','/products','/project','/noticias','/distributors','/supplier']);
 assert.equal(view(report).failed,1);
 assert.equal(report.candidates.filter(x=>x.selected).length,0);
 assert.ok(report.facts.every(x=>x.fact.length>=10&&x.fact.length<=1200&&x.accessed_at===stamp));
 assert.equal(view(report).sites,1);
 assert.equal(choosePages([],page('').url).length,0);
});
test('非登记域名即使同名也只能作为候选',()=>{
 const report=make([{...page('Example Hardware is a distributor of door hardware.'),url:'https://other.example.org/'}]);
 assert.ok(report.facts.every(x=>x.verification==='public_candidate'));
 assert.ok(view(report).pending);
 assert.equal(view(report,{name:'Other Hardware'}).total,0);
});
test('网页发布日期、查阅日期和项目时间分开，过期、缺失、未来及异常日期不计近期',()=>{
 for(const [date,recent] of [['2026-04-18',true],['2025-10-17',false],['',false],['2026-02-31',false],['2027-01-01',false]]){
  const report=make([page('Example Hardware opened its first local showroom in a new market.', 'news',date)]);
  assert.equal(view(report).dated.length>0,recent,date);
  assert.equal(report.facts[0].event_date,null);
  assert.equal(/官网于/.test(summaryText(report)),recent);
  assert.equal(view(report,{research_status:'company_match_required'}).dated.length,0);
 }
 assert.equal(datedFacts('', ['Contact person@example.com for a new project.'],stamp).length,0);
});
test('产品和经营模式独立归档，风险与项目不混用',()=>{
 const report=make([page('Example Hardware is a distributor of smart locks and door hardware.')]);
 const groups=view(report,{risks_counterevidence:[{text:'Synthetic risk information.',source_url:'https://example.org/risk'}]}).groups;
 for(const key of ['products','company_type','risk'])assert.equal(groups.find(g=>g.key===key).entries.length,1,key);
 assert.ok(!report.facts.some(f=>f.field!=='profile'&&f.topic));
});
test('同一条不能膨胀为多个证据，摘要保留细节与来源缺口，人数不能按订单推导',()=>{
 const a=page('Example Hardware serves institutional customers in the United Kingdom with a dedicated installation team for smart locks and steel doors.');
 const report=make([a,a,page('Example Hardware distributes 12000 doors to 500 buildings.','products')]);
 assert.ok(report.facts.length<=12);
 assert.equal(new Set(report.facts.map(x=>x.fact)).size,report.facts.length);
 assert.ok(report.facts.some(x=>x.fact.includes('dedicated installation team')));
 assert.ok(report.gaps.some(x=>x.field==='employees'));
 assert.match(summaryText(report),/智能锁/);
 const v=view(report,{confirmed_facts:[...report.facts,{fact:'test',source_url:'javascript:alert(1)'}]});
 assert.equal(v.total,report.facts.length);
});
test('无证据、降级和主体冲突不得覆盖旧版，人工总结与手工核实记录可保留',()=>{
 const previous=make([page('Example Hardware is a distributor of hardware.')]);
 previous.summary='人工核对版本';previous.source_checks=[{url:'https://example.com/legal',status:'checked_found'}];
 const c={...company,research_sales_brief:{sync_version:{summary:previous.summary},public_research:previous}};
 assert.throws(()=>prepareRefresh(c,make([]),'empty'));
 assert.throws(()=>prepareRefresh({...c,name:'changed'},make([page('Example Hardware is a distributor of locks.')]),'new'));
 const result=prepareRefresh(c,make([page('Example Hardware is a distributor of steel doors.')]),'new');
 assert.equal(result.summary,'人工核对版本');
 assert.equal(result.source_checks.length,1);
 assert.equal(previous.source_checks.length,1);
 assert.equal(prepareRefresh(company,make([]),'generated').summary,'generated');
});
const ctx={role:'sales',actorId:'s',inquiry:{id:'i',owner_id:'s',status:'received'},ownEmails:['seller@example.com'],customerEmails:['buyer@example.com'],available:true};
const letter=(id,text,other={})=>({id,inquiry_id:'i',association_status:'matched',sender_email:'buyer@example.com',direction:'inbound',at:'2026-12-'+id+'T00:00:00Z',body_text:text,...other});
const kinds=body=>classifyText(body).map(x=>x.kind);
test('中文、西英法葡常见采购表述及多意图',()=>{
 for(const [body,type] of [
  ['请发形式发票','order'],['El proyecto está en pausa.','pause'],['We accept your quote.','order'],['Confirmamos el pedido.','order'],['Estamos listos para hacer un pedido.','order'],['Nous sommes prêts à passer une commande.','order'],
  ['Estamos prontos para fazer um pedido.','order'],['We are ready to place an order.','order'],['El precio es demasiado alto.','price'],
  ['Could you send a sample?','sample'],['请告知交期和运费','delivery'],['Please send certifications.','spec'],
  ['Solicitamos una cotización.','quote'],['¿Podrían enviarnos más información?','info']
 ])assert.ok(kinds(body).includes(type),body);
 assert.deepEqual(kinds('¿Podrían enviar muestras, precios y plazo de entrega?'),['sample','quote','delivery']);
});
test('排除旧引用、否定、身份核实、自动回复、错项目、残缺正文和多联系人',()=>{
 for(const body of ['Thanks\n> Please send a quote','No necesitamos muestras','We are not ready to place an order','If we are ready to order, we will call','Thanks\nEl jueves escribió:\nSolicitamos una cotización','Does Mike work at your company? Please send a quote.','If you wish to unsubscribe, click here.'])assert.ok(!kinds(body).includes('order')&&!kinds(body).includes('sample')&&!kinds(body).includes('quote')&&!kinds(body).includes('stop'),body);
 for(const change of [{inquiry_id:'x'},{sender_email:'x@example.com'},{direction:'outbound'},{association_status:'unmatched'},{at:'2029-01-01'},{subject:'Automatic Reply'},{body_truncated:true},{historical:true},{raw_headers:{'auto-submitted':'auto-replied'}}])
  assert.equal(assessIntent([letter(20,'Please send a quote',change)],ctx,now).events.length,0);
 for(const change of [{role:'marketing'},{actorId:'x'},{available:false},{readOnly:true}])assert.equal(assessIntent([],{...ctx,...change},now),null);
 assert.ok(assessIntent([],{...ctx,customerEmails:['a','b']},now).ambiguous);
});
test('按时间去重，暂停取代旧下单意愿，退订优先，过期或结案仅回顾',()=>{
 const rows=[letter(21,'Project is on hold.'),letter(20,'We are ready to order.'),letter(20,'We are ready to order.')];
 const result=assessIntent(rows,ctx,now);
 assert.equal(result.lead.kind,'pause');assert.equal(result.events.length,2);
 assert.equal(insights(rows,ctx,now).length,0);
 rows.push(letter(22,'Please unsubscribe.'),letter(23,'Please quote.'));
 assert.equal(assessIntent(rows,ctx,now).lead.kind,'stop');
 assert.equal(assessIntent(rows,ctx,now+60*86400000).stale,true);
 assert.equal(assessIntent(rows,{...ctx,inquiry:{...ctx.inquiry,status:'won'}},now).closed,true);
});
for(const file of ['index.html','grace.html'])test(file+' 受控入口与刷新路径',()=>{
 const html=readFileSync(file,'utf8');
 assert.equal(html.match(/id="research-desk"/g).length,1);
 assert.match(html,/!crmReadOnly&&\["owner","sales_manager","sales"\].includes\(profile\?\.role\)/);
 assert.match(html,/currentInquiry\.companies=company;\s*renderPartialReport\(panel,company\.research_sales_brief\.public_research\)/);
 assert.equal(html.match(/refreshResearchDesk\((?:company|saved)\);/g).length,3);
});
