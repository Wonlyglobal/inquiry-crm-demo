import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import {readFileSync} from 'node:fs';
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
test('core metrics retain filtered period, unassigned count and pending validity distinctions',()=>{const nodes=new Map();const $=key=>{if(!nodes.has(key))nodes.set(key,{value:'',textContent:''});return nodes.get(key)};
 const context=vm.createContext({$,fmtDate:v=>new Date(v).toISOString(),updateDashboardMergeSummary:()=>{},dashboardRange:()=>({type:'month',start:new Date('2026-11-01T00:00:00Z'),end:new Date('2026-11-30T23:59:59Z')}),inRange:(v,a,b)=>v&&new Date(v)>=a&&new Date(v)<=b,pct:(a,b)=>b?a/b:'—',mins:v=>Number.isNaN(v)?'—':v});
 const begin=html.indexOf('      function renderDashboardInquiryMetrics('),end=html.indexOf('      function renderDashboard(rows',begin);vm.runInContext(html.slice(begin,end),context);
 context.rows=[{id:1,created_at:'2026-11-03',validity:'pending',status:'received',source:'email'},{id:2,created_at:'2026-11-02',owner_id:'a',validity:'valid',status:'pending_assignment',source:'website'},{id:3,created_at:'2026-10-10',validity:'valid',status:'pending_assignment',source:'website'},{id:4,created_at:'2026-11-04',owner_id:'b',validity:'valid',status:'won',won_at:'2026-11-04',source:'email'}].map(x=>({...x,screenedInquiry:true}));context.people=[{id:'a',team:'A'},{id:'b',team:'B'}];vm.runInContext('renderDashboardInquiryMetrics(rows,people)',context);assert.equal($('#kpi-total').textContent,3);assert.equal($('#kpi-pending').textContent,2);assert.equal($('#kpi-valid-rate').textContent,1);$('#dashboard-team').value='A';vm.runInContext('renderDashboardInquiryMetrics(rows,people)',context);assert.equal($('#kpi-total').textContent,1);$('#dashboard-source').value='website';vm.runInContext('renderDashboardInquiryMetrics(rows,people)',context);assert.equal($('#kpi-total').textContent,1)});
test('independent base reads start together and core paints before any slow intake read',async()=>{const started=[];let release;const gate=new Promise(r=>release=r),query=table=>{started.push(table);const promise=gate.then(()=>({data:table==='profiles'?[{id:'a'}]:[]}));return new Proxy({}, {get:(_,name)=>name==='then'?promise.then.bind(promise):()=>queryChain});};let queryChain;const supabase={from(table){const result=query(table);queryChain=result;return result}};const context=vm.createContext({profile:{id:"a"},businessRows:new WeakMap(),supabase,loadAllDashboardInquiries:()=>{started.push('inquiries');return gate.then(()=>({data:[]}))},loadAllDashboardInquiryFields:()=>{started.push('fields');return gate.then(()=>({data:[]}))},loadAllStageHistory:()=>{started.push('history');return gate.then(()=>({data:[]}))},dashboardChannelRows:async rows=>rows,renderSalesAmountRankingEarly:()=>started.push('ranking'),renderDashboardInquiryMetrics:()=>started.push('core'),setDashboardLoadState:()=>{}});
 const begin=html.indexOf('      async function loadInquiriesUnsafe()'),end=html.indexOf('        const emailInquiryIds =',begin);vm.runInContext(html.slice(begin,end)+'return true;}',context);const run=vm.runInContext('loadInquiriesUnsafe()',context);assert.deepEqual(started,['inquiries','fields','profiles','sales_target_people','exchange_rates','history']);release();await run;assert.deepEqual(started.slice(-2),['ranking','core'])});
test('logo uses existing navigation and its unsaved daily-report guard',()=>{assert.match(html,/<button id="dashboard-home"[^>]*aria-label="进入经营看板"/);assert.match(html,/\$\("#dashboard-home"\)\.addEventListener\("click",\(\)=>\$\("\.nav\[data-view=\\"dashboard\\"\]"\)\?\.click\(\)\)/);assert.match(html,/dailyReportController.canLeave\(\)/)});

test('screened volume, receipt ledger and details agree across Shanghai boundaries',async()=>{
 const {dashboardChannelRows,inquiryOrigins}=await import('../assets/official-inquiries.mjs');
 const {buildActionCharts}=await import('../assets/dashboard-action-charts.mjs');
 const {ledgerItems,compactFollowup}=await import('../assets/dashboard-inquiry-ledger.mjs');
 const {detailRowHtml}=await import('../assets/official-inquiry-details.mjs');
 const start=new Date('2026-11-30T16:00:00Z'),end=new Date('2026-12-31T15:59:59.999Z');
 const data=Array.from({length:53},(_,i)=>({id:String(i),inquiry_no:i,created_at:start.toISOString(),validity:i<44?'invalid':i<47?'pending':'valid',owner_id:i>=50?'s':null,source:'website'}));
 data.push({...data[51],id:'early',created_at:new Date(+start-1).toISOString()},{...data[52],id:'late',created_at:new Date(+end+1).toISOString()});
 data[52].created_at=end.toISOString();
 const rpc=async(name,{target_ids})=>{
  assert.equal(name,'get_dashboard_inquiry_origins');
  return {data:target_ids.map(id=>({id,origin:+id<50&&id!=='46'?'intake':'official'}))};
 };
 await assert.rejects(dashboardChannelRows(data,async()=>({error:{message:'offline'}})),/offline/);
 const rows=await dashboardChannelRows(data,rpc),origins=await inquiryOrigins(data,rpc,{dashboard:true});
 const profiles=[{id:'s',full_name:'Sample',team:'A',active:true}];
 const nodes=new Map(),$=k=>{if(!nodes.has(k))nodes.set(k,{value:''});return nodes.get(k)};
 let detail;
 const ctx=vm.createContext({$,rows,profiles,mins:String,fmtDate:String,updateDashboardMergeSummary(){},dashboardRange:()=>({type:'month',start,end}),inRange:(v,a,b)=>v&&new Date(v)>=a&&new Date(v)<=b,pct:(a,b)=>b?a/b:null,openOfficialInquiryDetails:r=>{detail=r}});
 for(const file of ['index.html','grace.html']){
  const source=readFileSync(new URL('../'+file,import.meta.url),'utf8');
  vm.runInContext(source.slice(source.indexOf('      function renderDashboardInquiryMetrics('),source.indexOf('      let actionChartsController')),ctx);
  for(const [team,sales,country,expected] of [['','','',4],['A','','',3],['','s','',3],['','','none',0],['','','',4]]){
   $('#dashboard-team').value=team;$('#dashboard-sales').value=sales;$('#dashboard-country').value=country;
   vm.runInContext('renderDashboardInquiryMetrics(rows,profiles)',ctx);
   $('#kpi-total').onclick();
   const model=buildActionCharts({inquiries:data,origins,profiles,scope:{from:+start,to:+end,team,sales,country}});
   const ledger=ledgerItems(model);
   assert.equal($('#kpi-total').textContent,expected);
   assert.equal(ledger.length,expected);
   assert.deepEqual(ledger.map(r=>r.id).sort(),Array.from(detail,r=>r.id).sort());
   assert.equal(model.distribution.flatMap(g=>g.unknown).length,0);
   if(expected===4){
    assert.equal($('#kpi-valid-rate').textContent,6/50);
    assert.match($('#screened-pending-count').textContent,/1 条待确认有效性/);
    assert.match(compactFollowup(ledger.find(x=>x.id==='46')),/待确认有效性/);
    assert.match(detailRowHtml(data[46],[],{items:[]}),/待确认有效性/);
   }else assert.equal($('#screened-pending-count').textContent,'');
  }
 }
});

// Optional PostgreSQL fixture. Set PGLITE_MODULE to a local PGlite module path.
if(process.env.PGLITE_MODULE) test('screening evidence, role scoping and grants in PostgreSQL',async()=>{
const {PGlite}=await import(process.env.PGLITE_MODULE);
const db=new PGlite();
const sql=file=>readFileSync(new URL('../supabase/migrations/'+file+'.sql',import.meta.url),'utf8');
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const ids=Array.from({length:12},(_,n)=>id(n+1));
const user=id(99);
try{
 await db.exec(`
 create schema auth;create schema private;create role authenticated;create role anon;create role service_role;create role crm_marketing_readonly;
 create function auth.uid() returns uuid language sql stable as $$select '${user}'::uuid$$;
 create function private.crm_manager_covers_inquiry(uuid,uuid) returns boolean language sql as $$select false$$;
 create table profiles(id uuid,role text,active boolean,is_test_data boolean,data_environment text);
 insert into profiles values('${user}','owner',true,false,'production');
 create table inquiries(id uuid primary key,source text,owner_id uuid,validity text default 'pending',archived_at timestamptz,merged_into_id uuid,excluded_from_dashboard boolean default false,is_test_data boolean default false,data_environment text default 'production');
 create table audit_logs(entity_type text,entity_id uuid,action text,actor_id uuid,after_data jsonb,reason text);
 create table private.sales_leads(inquiry_id uuid);
 create table private.official_social_corrections(inquiry_id uuid,revoked_at timestamptz);
 create table email_intake(id uuid,inquiry_id uuid,triage_label text,triaged_by uuid,triaged_at timestamptz,processing_status text,trashed_at timestamptz);
 insert into inquiries(id,source) select unnest(array['${ids.join("','")}']::uuid[]),'email';
 update inquiries set source='social_media' where id='${id(1)}';
 insert into private.official_social_corrections values('${id(1)}',null);
 update inquiries set validity='invalid' where id='${id(2)}';
 update inquiries set validity='valid',source='website' where id in ('${id(3)}','${id(4)}');
 insert into audit_logs select 'inquiry',id,'update',case when id='${id(3)}' then auth.uid() end,'{"validity":"valid"}','确认询盘有效' from inquiries where source='website';
 insert into email_intake select gen_random_uuid(),id,'real',auth.uid(),now(),'converted',case when id='${id(7)}' then now() end from inquiries where source='email';
 insert into audit_logs select 'email_intake',id,case when inquiry_id='${id(6)}' then 'central_forward_original_converted' else 'convert_email_to_inquiry' end,auth.uid(),jsonb_build_object('inquiry_id',inquiry_id),null from email_intake;
 insert into private.sales_leads values('${id(8)}');
 update inquiries set merged_into_id='${id(1)}' where id='${id(9)}';
 update inquiries set is_test_data=true where id='${id(10)}';
 update inquiries set archived_at=now() where id='${id(11)}';
 update email_intake set triage_label='warmup' where inquiry_id='${id(12)}';
 update inquiries set owner_id=auth.uid() where id='${id(3)}';
 `);
 await db.exec(sql('20261029190000_inquiry_channel_origins'));
 await db.exec(sql('20261228223000_dashboard_screening'));
 const query=async(input=ids)=>(await db.query('select * from public.get_dashboard_inquiry_origins($1::uuid[]) order by id',[input])).rows.map(r=>[ids.indexOf(r.id)+1,r.origin]);
 assert.deepEqual(await query(),[[1,'official'],[2,'intake'],[3,'official'],[4,'intake'],[5,'official'],[6,'intake'],[7,'intake'],[8,'personal'],[12,'intake']]);
 await assert.rejects(query(Array(201).fill(id(1))),/200/);
 for(const r of ['anon','service_role','authenticated','crm_marketing_readonly'])assert.equal((await db.query("select has_function_privilege($1,'public.get_dashboard_inquiry_origins(uuid[])','execute') allowed",[r])).rows[0].allowed,['authenticated','crm_marketing_readonly'].includes(r));
 await db.exec("update profiles set role='sales'");
 assert.deepEqual(await query(),[[3,'official']]);
 await db.exec("update profiles set role='sales_manager'");
 assert.deepEqual(await query(),[]);
 await db.exec("update profiles set active=false");
 await assert.rejects(query(),/账号/);
 console.log('Screening evidence, revoked access, roles, personal and closed rows verified');
}finally{await db.close()}
});
