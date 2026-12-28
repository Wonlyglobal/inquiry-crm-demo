import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {libraryDocument, mountCompetitors} from '../assets/competitor-library.mjs';

const read = path => readFileSync(new URL('../'+path,import.meta.url),'utf8');
const mock = {profiles:[{id:'D01',name:'</script><img src=x>',tags:'test',group:'test',related:[],sources:[{url:'https://example.test'}]}],advice:[]};
for(const entry of ['index.html','grace.html']){
  test(entry+' exposes one knowledge-scoped view, cleaned up on exit',()=>{
    const src=read(entry);
    assert.equal(src.match(/data-view="competitors"/g).length,1);
    assert.match(src,/views:\["knowledge","competitors"/);
    assert.match(src,/if\(view!=="competitors"\)clearCompetitors\(\)/);
    assert.match(src,/competitorSession\.abort\(\)/);
    const check=vm.runInNewContext(src.slice(src.indexOf('const roleViewAccess ='),src.indexOf('const sidebarNavigationGroups'))+
      src.slice(src.indexOf('      function canAccessView('),src.indexOf('      function renderRoleGuideLive('))+';canAccessView',{isGraceApp:()=>false});
    for(const role of ['sales','sales_manager','marketing','owner','unknown'])
      assert.equal(check('competitors',role),check('knowledge',role));
  });
}
test('snapshot is isolated, script data encoded and links validated',()=>{
  const s=libraryDocument(mock);
  assert.ok(!s.includes('</script><img'));
  new vm.Script(s.split('<script>')[1].split('</script>')[0]);
  assert.throws(()=>libraryDocument({...mock,profiles:mock.profiles.concat(mock.profiles)}));
  assert.throws(()=>libraryDocument({...mock,profiles:[{...mock.profiles[0],sources:[{url:'javascript:void(0)'}]}]}));
});
test('stale request after leaving cannot mount private data',async()=>{
  const ac=new AbortController();
  await mountCompetitors(null,{functions:{invoke:async()=>{ac.abort();return {data:mock}}}},ac.signal);
});
const handler=read('supabase/functions/competitor-library/index.ts').replace(/^import catalog .*;$/m,'').replace(/: (number|string)/g,'');
const id='00000000-0000-4000-8000-000000000001';
async function run(user={},controls={},method='POST',auth=true){
  let fn;
  const context={catalog:mock,Response,AbortSignal,Deno:{serve:h=>fn=h,env:{get:()=> 'https://example.test'}},
    fetch:async (url,opts)=>{
      assert.equal(opts.headers.authorization,'Bearer synthetic');
      if(url.endsWith('/user'))return Response.json({id});
      if(url.includes('profiles?')&&url.endsWith('eq.'+id))return Response.json([{id,active:true,data_environment:'production',is_test_data:false,role:'sales',...user}]);
      if(url.endsWith('/get_my_risk_controls'))return Response.json({download_suspended:false,export_suspended:false,sensitive_reveal_suspended:false,...controls});
      throw Error('unexpected path');
    }};
  vm.runInNewContext(handler,context);
  const res=await fn(new Request('https://example.test',{method,headers:auth?{Authorization:'Bearer synthetic'}:{}}));
  assert.match(res.headers.get('cache-control'),/no-store/);
  if(res.status===200)assert.deepEqual(await res.json(),mock);
  else assert.doesNotMatch(await res.text(),/profiles/);
  return res.status;
}
test('only active production business roles with clear controls',async()=>{
  for(const role of ['sales','sales_manager','owner','marketing'])assert.equal(await run({role}),200);
  for(const patch of [{active:false},{is_test_data:true},{role:'other'},{data_environment:'demo'},{id:'other'}])
    assert.equal(await run(patch),403);
  for(const patch of [{download_suspended:true},{export_suspended:true},{sensitive_reveal_suspended:true},{export_suspended:null}])
    assert.equal(await run({},patch),403);
  assert.equal(await run({}, {}, 'POST',false),401);
  assert.equal(await run({}, {}, 'GET'),405);
  assert.equal(await run({}, {}, 'OPTIONS',false),204);
});
test('refresh snapshot tolerates legacy records and keeps appendix content inert',()=>{
  const input=structuredClone(mock);
  input.refreshInfo={date:'2027-01-01',added:['D01'],updated:[]};
  input.profiles[0].research={identity:'</script><img src=x>'};
  const page=libraryDocument(input);
  assert.ok(!page.includes('</script><img'));
  assert.match(page,/2027-01-01/);
  assert.doesNotMatch(page,/扩展 38 个对象|2026\.12\.28/);
  new vm.Script(page.split('<script>')[1].split('</script>')[0]);
  for(const entry of ['index.html','grace.html'])assert.match(read(entry),/competitor-library\.mjs\?v=20261228-2/);
});
