import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {memberCreateRequestAllowed,emptyMemberWorkspace} from '../assets/member-account-access.mjs';
import {customerImportRequestAllowed,emptyImportWorkspace} from '../assets/customer-table-import.mjs';
import {withReadOnlyGuard} from '../supabase/functions/_shared/read-only.ts';

test('edge guard checks verified metadata before side effects and fails closed', async () => {
  const originalFetch=globalThis.fetch;
  globalThis.Deno={env:{get:name=>({SUPABASE_URL:'https://example.test',SUPABASE_ANON_KEY:'anon',SUPABASE_SERVICE_ROLE_KEY:'service'})[name]}};
  let calls=0;
  const handler=withReadOnlyGuard(async()=>{calls++;return new Response('ok')});
  const request=()=>new Request('https://example.test/send',{method:'POST',headers:{Authorization:'Bearer user'}});
  try {
    globalThis.fetch=async()=>Response.json({role:'crm_marketing_readonly',app_metadata:{}});
    assert.equal((await handler(request())).status,403);assert.equal(calls,0);
    globalThis.fetch=async()=>Response.json({role:'authenticated',app_metadata:{crm_read_only:true}});
    assert.equal((await handler(request())).status,403);assert.equal(calls,0);
    globalThis.fetch=async()=>Response.json({role:'authenticated',app_metadata:{},user_metadata:{crm_read_only:true}});
    assert.equal((await handler(request())).status,200);assert.equal(calls,1);
    globalThis.fetch=async()=>new Response('invalid',{status:401});
    assert.equal((await handler(request())).status,401);assert.equal(calls,1);
    globalThis.fetch=async()=>{throw new Error('offline')};
    assert.equal((await handler(request())).status,503);assert.equal(calls,1);
    assert.equal((await handler(new Request('https://example.test',{headers:{Authorization:'Bearer service'}}))).status,200);
    assert.equal((await handler(new Request('https://example.test',{method:'OPTIONS'}))).status,200);
  } finally {globalThis.fetch=originalFetch;delete globalThis.Deno;}
});

test('browser read-only boundary retains viewing and password change but rejects mutations',async()=>{
  const html=await readFile(new URL('../index.html',import.meta.url),'utf8');
  const source=html.slice(html.indexOf('      function readOnlyRequestAllowed'),html.indexOf('      function readOnlyMutationControl'));
  const context=vm.createContext({URL,location:{href:'https://crm.example.test'},memberCreateRequestAllowed,memberAccountWorkspace:emptyMemberWorkspace(),customerImportRequestAllowed,customerImportWorkspace:emptyImportWorkspace()});
  vm.runInContext(source,context);
  const allowed=(path,method)=>context.readOnlyRequestAllowed('https://api.example.test'+path,method);
  assert.equal(allowed('/rest/v1/inquiries?select=*','GET'),true);
  assert.equal(allowed('/rest/v1/inquiries','PATCH'),false);
  assert.equal(allowed('/rest/v1/rpc/triage_email_intakes','POST'),false);
  assert.equal(allowed('/graphql/v1','POST'),false);
  assert.equal(allowed('/storage/v1/object/avatars/test','POST'),false);
  assert.equal(allowed('/functions/v1/mailbox-send','POST'),false);
  assert.equal(allowed('/functions/v1/mailbox-send','GET'),false);
  assert.equal(allowed('/rest/v1/rpc/get_shared_inquiry_mailbox_status','POST'),true);
  assert.equal(allowed('/rest/v1/rpc/get_inquiry_channel_origins','POST'),true);
  assert.equal(allowed('/rest/v1/rpc/company_export_workspace','POST'),true);
  assert.equal(allowed('/rest/v1/rpc/create_export_request','POST'),false);
  assert.equal(allowed('/rest/v1/rpc/finish_initial_password_change','POST'),true);
  assert.equal(allowed('/rest/v1/rpc/finish_readonly_initial_password_change','POST'),true);
  assert.equal(allowed('/storage/v1/object/sign/customer-documents/test','POST'),true);
  assert.equal(allowed('/storage/v1/object/upload/sign/customer-documents/test','POST'),false);
  assert.equal(allowed('/auth/v1/user','PUT'),true);
  assert.equal(allowed('/rest/v1/rpc/commit_customer_table_import','POST'),false);context.customerImportWorkspace={can_import:true};assert.equal(allowed('/rest/v1/rpc/commit_customer_table_import','POST'),true);assert.equal(allowed('/rest/v1/rpc/assign_inquiry_to_sales','POST'),false);
});

test('only the delegated recycle form may submit for a read-only importer',async()=>{
 const html=await readFile(new URL('../index.html',import.meta.url),'utf8');
 const start=html.indexOf('document.addEventListener("submit", event => {');
 const workspace={can_import:true};
 let handler;
 vm.runInNewContext(html.slice(start,html.indexOf('async function resilientFetch',start)),{
  crmReadOnly:true,document:{addEventListener:(_,fn)=>{handler=fn}},toast(){},
  customerImportWorkspace:workspace,memberAccountWorkspace:emptyMemberWorkspace()
 });
 const blocked=id=>{let result=false;handler({target:{id},preventDefault(){result=true},stopImmediatePropagation(){}});return result};
 assert.ok(html.includes('<form id="import-recycle-form">'));
 assert.equal(blocked('import-recycle-form'),true);
 workspace.can_archive_imported=true;
 assert.equal(blocked('import-recycle-form'),false);
 assert.equal(blocked('edit-inquiry-form'),true);
 workspace.can_import=false;
 assert.equal(blocked('import-recycle-form'),true);
});

test('recycle reason presets and custom text reach confirmation and the audit RPC unchanged',async()=>{
  const html=await readFile(new URL('../index.html',import.meta.url),'utf8');
  const code=html.slice(html.indexOf('      function addImportRecycleForm('),html.indexOf('      async function openCustomerTableImporter('));
  const why={value:''},otherReason={value:''},extra={},button={},status={},calls=[],prompts=[];
  const form={
    elements:{namedItem:key=>({why,otherReason,number:{value:'模拟工程'},match:{parentElement:{},replaceChildren(){}}})[key]},
    querySelector:key=>key==='button'?button:key==='[data-other-reason]'?extra:status,
    reset(){why.value='';otherReason.value=''}
  };
  let confirm=true,reads=0;
  const query={select(){return this},eq(){return this},is(){return this},order(){return this},async limit(){
    reads++;return {data:[{inquiry_no:12,id:'local-sample',title:'模拟工程',updated_at:'v1'}]}
  }};
  const ctx=vm.createContext({
    document:{createElement:()=>({querySelector:()=>form})},
    profile:{role:"marketing"},crmReadOnly:true,customerImportWorkspace:{can_import:true,can_archive_imported:true},
    FormData:class{get(key){return key==='number'?'#000012':null}},
    appConfirm:async text=>{prompts.push(text);return confirm},
    activeModuleView:'customers',loadModule:()=>{},
    supabase:{from:()=>query,rpc:async(name,payload)=>{calls.push([name,payload.reason]);return {error:null}}}
  });
  vm.runInContext(code,ctx);
  let markup;
  ctx.addImportRecycleForm({prepend:panel=>{markup=panel.innerHTML}});
  const options=[...markup.matchAll(/<option>([^<]+)<\/option>/g)].map(match=>match[1]);
  assert.equal(options.length,5);
  const select=value=>{why.value=value;why.onchange()};
  const submit=()=>form.onsubmit({preventDefault(){}});
  await submit();assert.equal(reads,0);
  select('other');assert.equal(otherReason.required,true);assert.equal(extra.hidden,false);
  otherReason.value='       太短       ';await submit();assert.equal(reads,0);
  otherReason.value='  项目已经合并到原有记录  ';
  confirm=false;await submit();assert.equal(calls.length,0);
  confirm=true;await submit();
  assert.equal(calls[0][1],'项目已经合并到原有记录');
  assert.equal(extra.hidden,true);assert.equal(otherReason.required,false);
  for(const preset of options){
    select('other');otherReason.value='不应提交这条旧说明';select(preset);
    assert.equal(otherReason.disabled,true);assert.equal(extra.hidden,true);
    await submit();
    assert.deepEqual(calls.at(-1),['archive_imported_opportunity',preset]);
    assert.ok(prompts.at(-1).includes(preset));
    assert.equal(why.value,'');
  }
  assert.equal(calls.length,6);
});

for(const page of ['index.html','grace.html'])test(page+' owner can archive only a verified import through the existing owner RPC',async()=>{
  const html=await readFile(new URL('../'+page,import.meta.url),'utf8');
  const code=html.slice(html.indexOf('      function addImportRecycleForm('),html.indexOf('      async function openCustomerTableImporter('));
  const why={value:'同一商机重复导入'},button={},calls=[],item={id:'test-id',inquiry_no:123,updated_at:'t',title:'测试'};
  const form={elements:{namedItem:key=>key==='why'?why:{value:key==='number'?'#000123':'',parentElement:{},replaceChildren(){}}},querySelector:key=>key==='button'?button:{},reset(){}};
  let proof=false,confirmed=false,fresh=false,shown=0;
  const ctx=vm.createContext({profile:{role:'sales'},crmReadOnly:false,customerImportWorkspace:{can_import:true},
    document:{createElement:()=>({querySelector:()=>form})},FormData:class{get(){return '123'}},
    appConfirm:async()=>confirmed,activeModuleView:'customers',loadModule(){},
    supabase:{from(table){return {select(){return this},is(){return this},eq(k){if(k==='updated_at')this.recheck=true;return this},
      order(){return this},async limit(){return {data:[item]}},async maybeSingle(){return {data:table==='audit_logs'?(proof?{after_data:{row_number:'2',source_sha256:'a'.repeat(64)}}:null):this.recheck&&!fresh?null:item}}}},
      async rpc(name,args){calls.push([name,args.target_inquiry_id,args.archive_reason]);return {error:null}}}});
  vm.runInContext(code,ctx);
  const mount=()=>ctx.addImportRecycleForm({prepend(){shown++}});
  mount();ctx.profile.role='owner';ctx.crmReadOnly=true;mount();assert.equal(shown,0);
  ctx.crmReadOnly=false;mount();assert.equal(shown,1);
  const submit=()=>form.onsubmit({preventDefault(){}});
  confirmed=fresh=true;await submit();proof=true;confirmed=false;await submit();
  confirmed=true;fresh=false;await submit();assert.equal(calls.length,0);
  fresh=true;await submit();assert.deepEqual(calls,[['archive_inquiry','test-id','同一商机重复导入']]);
});

test('status-return panel and request both require dedicated permission',async()=>{
 const path='/rest/v1/rpc/return_project_statuses';
 for(const page of ['index.html','grace.html']){
  const html=await readFile(new URL('../'+page,import.meta.url),'utf8');
  const src=html.slice(html.indexOf('      function readOnlyMutationControl'),html.indexOf('      function applyReadOnlyControls'));
  const workspace={can_import:true,can_archive_imported:true};
  const ctx=vm.createContext({customerImportWorkspace:workspace,memberAccountWorkspace:{}});
  vm.runInContext(src,ctx);
  const open={id:'project-return-open'};
  const confirm={textContent:'确认补填 1 条项目状态',closest:s=>s==='#project-return-panel'};
  for(const [imp,cap,ok] of [[true,undefined,false],[true,false,false],[false,true,false],[true,true,true]]){
   Object.assign(workspace,{can_import:imp,can_return_project_status:cap});
   assert.equal(ctx.readOnlyMutationControl(open),!ok);
   assert.equal(ctx.readOnlyMutationControl(confirm),!ok);
   assert.equal(customerImportRequestAllowed(path,'POST',workspace),ok);
   assert.equal(customerImportRequestAllowed(path,'PATCH',workspace),false);
   assert.equal(customerImportRequestAllowed('/rest/v1/inquiries','PATCH',workspace),false);
  }
  assert.match(html,/if\(!historyOnly&&customerImportWorkspace\.can_return_project_status===true\)/);
  assert.equal(ctx.readOnlyMutationControl({...confirm,id:'save-node-only',textContent:'仅保存项目状态',closest:()=>false,matches:()=>false}),true);
 }
});

for (const page of ['index.html','grace.html']) test(page+' only authorized import recycle may clear the shared confirmation read-only lock',async()=>{
 const html=await readFile(new URL('../'+page,import.meta.url),'utf8');
 const slice=(a,b)=>html.slice(html.indexOf(a),html.indexOf(b,html.indexOf(a)));
 const nodes=new Map();
 function $(key){
  if(!nodes.has(key))nodes.set(key,{id:key.slice(1),dataset:{},classList:{toggle(){},add(){},remove(){}},
    matches:()=>false,closest:()=>null,focus(){},setCustomValidity(){},addEventListener(){}});
  return nodes.get(key);
 }
 const button=$('#app-dialog-confirm');
 button.textContent='确认';
 const workspace={can_import:true,can_archive_imported:true};
 const ctx=vm.createContext({$,crmReadOnly:true,setTimeout:fn=>fn(),memberAccountWorkspace:{},customerImportWorkspace:workspace,document:{querySelectorAll:()=>[button]}});
 vm.runInContext(slice('function readOnlyMutationControl(','new MutationObserver(applyReadOnlyControls)')+
   slice('let appDialogResolve=null;', 'window.addEventListener("offline"'),ctx);
 ctx.applyReadOnlyControls();
 assert.equal(button.disabled,true);
 const show=()=>ctx.appConfirm('模拟核对',{confirmText:'移入回收站',importArchive:true});
 const first=show();ctx.applyReadOnlyControls();
 assert.equal(button.disabled,false);
 assert.equal(ctx.readOnlyMutationControl(button),false);
 workspace.can_archive_imported=false;ctx.applyReadOnlyControls();assert.equal(button.disabled,true);
 ctx.closeAppDialog(false);assert.equal(await first,false);
 assert.equal(button.dataset.importArchive,undefined);
 workspace.can_archive_imported=true;
 const other=ctx.appConfirm('普通确认');ctx.applyReadOnlyControls();assert.equal(button.disabled,true);
 ctx.closeAppDialog(false);await other;
 delete button.dataset.crmReadOnlyDisabled;
 const busy=show();assert.equal(button.disabled,true);ctx.closeAppDialog(false);await busy;
});
