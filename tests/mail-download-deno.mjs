// Offline Deno test. Replace network and environment with fixtures before importing the handler.
import assert from 'node:assert/strict';
let library=false,handler,checks=[],invalid=false,changed=false;
Deno.serve=h=>handler=h;
Deno.env.get=k=>k==='MATERIAL_LIBRARY_SECRET'?'fake':k==='MATERIAL_LIBRARY_URL'?'https://example.invalid':k==='SUPABASE_URL'?'https://example.invalid':k==='SUPABASE_SERVICE_ROLE_KEY'?'local-test':undefined;
globalThis.fetch=async(url,opts)=>{
 if(String(url).endsWith('/rpc/mail_download_target')){
  const data=JSON.parse(opts.body);
  assert.equal(data.secret,'a'.repeat(64));
  checks.push(data.record_request);
  return Response.json(invalid||changed&&checks.length===2?null:{path:'folder/abc',material:library?'a'.repeat(36):null,ttl:59,name:'Doors & Locks 画册.pdf'});
 }
 if(String(url).endsWith('/api/integrations/crm/catalog')){
  assert.equal(JSON.parse(opts.body).op,'ticket');
  return Response.json({token:'a'.repeat(43)});
 }
 if(String(url).endsWith('/object/sign/mail-files/folder/abc')){
  assert.equal(JSON.parse(opts.body).expiresIn,59);
  return Response.json({signedURL:'/object/sign/mail-files/folder/abc?token=example'});
 }
 throw Error('unexpected endpoint')
};
await import('../supabase/functions/mail-download/index.ts');
const send=(ua='browser',body='a'.repeat(64))=>handler(new Request('https://example.invalid',{method:'POST',body,headers:{'user-agent':ua}}));
assert.equal((await handler(new Request('https://example.invalid'))).status,404);
assert.equal((await send('browser','a'.repeat(65))).status,410);
assert.deepEqual(checks,[]);
const r=await send();assert.equal(r.status,200);assert.deepEqual(checks,[false,true]);
const link=new URL((await r.json()).url);
assert.equal(link.searchParams.get('download'),'Doors & Locks 画册.pdf');
checks=[];assert.equal((await send('Preview')).status,200);assert.deepEqual(checks,[false,false]);
checks=[];changed=true;assert.equal((await send()).status,410);
checks=[];invalid=true;assert.equal((await send()).status,410);assert.deepEqual(checks,[false]);
console.log('PASS download endpoint · method, malformed, Unicode, signed storage URL, scanner, revoked during request, expired');

invalid=changed=false;library=true;checks=[];
const shared=await send();
assert.equal(new URL((await shared.json()).url).origin,'https://file.foreverdoodle.com:8088');
assert.deepEqual(checks,[false,true]);
