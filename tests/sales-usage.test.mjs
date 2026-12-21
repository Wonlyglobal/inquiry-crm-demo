import test from 'node:test';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {actions,canReview,dayCN,featureStats,range,report,scorecard,scored,summarize,trackEntry} from '../assets/sales-usage.mjs';
const since='2026-12-01',end='2026-12-07';
const people=['a','b','c','d','e','f','g'].map(id=>({id,name:id,since,account:true,login:id==='a'||id==='c'?end:null}));
const event=(p,k,d=since,n=1)=>({p,k,d,n,last:d+' 10:30:00'});
const rows=[event('a','lead_recorded',since,511),event('a','lead_grade_updated'),event('a','manual_follow'),event('a','manual_follow',end),
 event('b','research_auto'),event('b','partial_company_research_saved'),event('d','open:mailbox'),event('e','lead_workspace_read'),event('f','workspace_seen')];

test('Beijing period, midnight boundaries and inclusive window',()=>{
 assert.equal(dayCN(Date.parse('2026-11-30T15:59:59Z')),'2026-11-30');
 assert.deepEqual(range(7,Date.parse('2026-12-06T16:00:00Z')),[since,end]);
});
test('scores count days and features once, ignore clicks, imports by volume and automated activity',()=>{
 const get=(data)=>Object.fromEntries(scorecard(data,since,end).map(card=>[card.id,card]));
 const cards=get({people,rows});
 assert.deepEqual(cards.a.pts,[16,20,6]);assert.equal(cards.a.score,42);
 assert.equal(cards.a.features,2);assert.equal(cards.a.days,2);assert.equal(cards.a.multi,1);
 assert.equal(cards.b.state,'仅有其他记录');assert.equal(cards.c.state,'仅登录或打开');
 assert.equal(cards.d.state,'有页面操作');assert.equal(cards.e.state,'有读取记录');
 assert.equal(cards.f.state,'仅登录或打开');assert.equal(cards.g.state,'从未登录');
 for(const id of 'bcdefg')assert.equal(cards[id].score,0);
 const fresh=get({people:[{...people[0],since:end},{...people[1],since:'2026-12-08'}],rows:[...rows,...[...scored].map(k=>event('a',k,end))]});
 assert.equal(fresh.a.score,100);assert.equal(fresh.a.target,1);assert.equal(fresh.b,undefined);
});
test('feature table, individual detail and filters reconcile',()=>{
 const data={people,rows};
 assert.equal(summarize(data,'a','sales-leads','result').totals.result,512);
 assert.equal(summarize(data,'a','sales-leads','result').rows.length,2);
 assert.equal(summarize(data,'b','mailbox').rows.length,0);
 const stats=featureStats(data);
 assert.equal(stats.find(s=>s.key==='research').people.size,0);
 assert.equal(stats.find(s=>s.key==='sales-leads').total,513);
 assert.equal(stats.find(s=>s.key==='sales-leads').people.size,1);
 assert.equal(stats.find(s=>s.key==='mailbox').people.size,1);
});
test('no customer text, forged outcomes, inactive access or synthetic click attribution',async()=>{
 const calls=[],client={rpc:(op,data)=>{calls.push({op,data});return {data:true}}};
 const p={id:'p',role:'sales',active:true};
 for(const key of ['unknown','__proto__','research_auto_saved','lead_workspace_read',...scored])await report(client,p,key);
 await report(client,{...p,active:false},'research_run');assert.equal(calls.length,0);
 assert.equal(await report(client,p,'research_run'),true);
 assert.deepEqual(calls[0],{op:'record_sales_usage',data:{event_code:'research_run',expected_actor:'p'}});
 assert.equal(await report({rpc(){throw Error()}},p,'research_run'),false);
 assert.equal(canReview({...p,role:'owner'}),false);
 trackEntry({isTrusted:false},()=>assert.fail(),()=>true,false,false);
 const sql=readFileSync(new URL('../supabase/migrations/20261221110000_sales_usage.sql',import.meta.url),'utf8');
 const accepted=[...sql.split('event_code not in (')[1].split(') then')[0].matchAll(/'([^']+)'/g)].map(m=>m[1]);
 const update=readFileSync(new URL('../supabase/migrations/20261221120000_sales_behavior.sql',import.meta.url),'utf8');
 assert.match(update,/workspace_seen.*login_success/);accepted.push('login_success');
 for(const [key,[,kind]] of Object.entries(actions))assert.equal(accepted.includes(key),!['read','result'].includes(kind)&&key!=='research_auto_saved',key);
 for(const name of ['index','grace']){
  const doc=readFileSync(new URL('../'+name+'.html',import.meta.url),'utf8');
  const views=JSON.parse(doc.match(/sales: new Set\((\[.*?\])\)/)[1]);
  for(const view of views)assert.ok(actions['open:'+view],view);
 }
});

test('usage is a dedicated management view with the same account gate for navigation, shortcut and direct links',()=>{
 const reviewer={id:'c43bd3c2-6e3a-4228-99c7-dc95f33643f2',role:'owner',active:true};
 for(const file of ['index','grace']){
  const html=readFileSync(new URL('../'+file+'.html',import.meta.url),'utf8');
  assert.match(html,/class="nav hidden" data-view="sales-usage"/);
  assert.match(html,/key:"management".*?"sales-usage"/);
  assert.match(html,/id="sales-usage-page" class="page hidden"/);
  assert.match(html,/view!=="settings"\|\|!canAccessView\("sales-usage"\)/);
  assert.match(html,/if \(canAccessView\(initialView\[1\]\)\) await switchView/);
  const gate=html.slice(html.indexOf('function canAccessView('),html.indexOf('function renderRoleGuideLive('));
  const allowed=(profile,crmReadOnly=false)=>vm.runInNewContext(gate+';canAccessView("sales-usage")',
   {profile,canReview,crmReadOnly,isGraceApp:()=>file==='grace'});
  assert.equal(allowed(reviewer),file==='index');
  assert.equal(allowed(reviewer,true),false);
  for(const change of [{id:'another'},{role:'sales'},{role:'marketing'},{role:'sales_manager'},{active:false}]){
   assert.equal(allowed({...reviewer,...change}),false);
  }
  assert.equal(allowed(null),false);
 }
});

import {analyze,dimensions,combine,flags,renderBehavior,rate} from '../assets/sales-behavior.mjs';
test('behavior summary uses account-level ratios, scope and no inference from absent data',()=>{
 const sample={people,rows:[...rows,event('a','login_success'),event('a','research_run'),event('d','outreach_error')],
  business:{people:{a:{leads:30,contacted:3,quotes:2,quote_won:1,generated_projects:5,mailed_projects:0,unanswered:2},b:{leads:4,contacted:4}}}};
 const list=analyze(sample,scorecard(sample,since,end),end,actions);
 const a=list.find(x=>x.id==='a');
 assert.equal(a.gap,0);
 assert.equal(a.days,2);assert.equal(a.usesAI,true);
 assert.equal(a.axes[0].value,10);assert.equal(a.axes[4].value,50);
 assert.equal(a.axes[1].value,null);
 assert.equal(combine(list).m.leads,34);
 assert.equal(combine(list).issues,1);
 assert.deepEqual(a.alerts.map(t=>t.key),['unanswered','contact','draft']);
 assert.equal(list.find(x=>x.id==='g').gap,null);
 assert.ok(dimensions(combine([]).m).every(x=>x.value===null));
 assert.deepEqual(flags({m:{leads:29,contacted:0,generated_projects:5,mailed_projects:1},issues:2,events:{}}),[]);
 const ui=renderBehavior({pane:'profile',rows:[{...a,name:'<img onerror=alert(1)>'}],person:'a',choices:'',meta:{loginSince:since}});
 assert.doesNotMatch(ui,/<img/);assert.match(ui,/数据不足/);
});

test('nonzero ratios stay distinct from zero, complete and missing samples',()=>{
 assert.equal(rate(1,206),'0.49%');
 assert.equal(rate(1,30000),'不足 0.01%');
 assert.equal(rate(29999,30000),'超过 99.99%');
 assert.equal(rate(0,3),'0%');
 assert.equal(rate(0,0),'数据不足');
 assert.equal(rate(3,3),'100%');
});
