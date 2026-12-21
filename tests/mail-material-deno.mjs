// Isolated stream, no real storage, CRM or external library.
import assert from 'node:assert/strict';
let handler,checked=0,denied=false;
Deno.serve=h=>handler=h;
Deno.env.get=k=>({SUPABASE_URL:'https://db.example.invalid',SUPABASE_SERVICE_ROLE_KEY:'fake-admin',SUPABASE_ANON_KEY:'fake-anon',MATERIAL_LIBRARY_URL:'https://assets.example.invalid',MATERIAL_LIBRARY_SECRET:'test'})[k];
globalThis.fetch=async(url,opts)=>{
 const path=new URL(url).pathname;
 if(path==='/auth/v1/user')return Response.json({id:'test',role:'authenticated',email:'sales@example.invalid',email_confirmed_at:'confirmed'});
 if(path==='/rest/v1/profiles')return Response.json({role:'sales',active:true,id:'test'});
 if(path==='/rest/v1/rpc/mail_material_target')return Response.json({asset:'abc',bundle:'bundle',bytes:120*1048576,name:'Doors & Locks 画册.pdf'});
 if(path==='/api/integrations/crm/catalog'){
  const data=JSON.parse(opts.body);
  assert.equal(data.email,'sales@example.invalid');
  if(denied)return new Response(null,{status:403});
  if(data.op==='mine')return Response.json({assets:[{id:'abc',mine:true}]});
  assert.equal(data.op,'check');
  assert.equal(data.bytes,120*1048576);
  return Response.json({version:'a'.repeat(64)});
 }
 if(path==='/rest/v1/rpc/confirm_mail_material'){
  const data=JSON.parse(opts.body);
  assert.equal(data.actor,'test');checked++;return Response.json(true);
 }
 throw Error('Unexpected endpoint '+path);
};
await import('../supabase/functions/material-library/index.ts');
const stage=()=>handler(new Request('https://example.invalid',{method:'POST',headers:{Authorization:'Bearer mock'},body:JSON.stringify({action:'stage-mail-file',file_id:'file'})}));
const r=await stage();assert.equal(r.status,200,await r.text());assert.equal(checked,1);
const browse=()=>handler(new Request('https://example.invalid',{method:'POST',headers:{Authorization:'Bearer mock'},body:JSON.stringify({action:'catalog',email:'wrong@example.org',tab:'mine'})}));
assert.equal((await (await browse()).json()).assets[0].mine,true);
denied=true;assert.equal((await stage()).status,400);assert.equal(checked,1);
console.log('PASS 120 MiB reference only · verified sender, no file copy, permission denied');
