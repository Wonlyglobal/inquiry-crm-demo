// Isolated stream, no real storage, CRM or external library.
import assert from 'node:assert/strict';
let handler,uploaded=0,logs=0,length=120;
Deno.serve=h=>handler=h;
Deno.env.get=k=>({SUPABASE_URL:'https://db.example.invalid',SUPABASE_SERVICE_ROLE_KEY:'fake-admin',SUPABASE_ANON_KEY:'fake-anon',MATERIAL_LIBRARY_URL:'https://assets.example.invalid',MATERIAL_LIBRARY_SECRET:'test'})[k];
globalThis.fetch=async(url,opts)=>{
 const path=new URL(url).pathname;
 if(path==='/auth/v1/user')return Response.json({id:'test',role:'authenticated'});
 if(path==='/rest/v1/profiles')return Response.json({role:'sales',active:true,id:'test'});
 if(path==='/rest/v1/rpc/mail_material_target')return Response.json({asset:'abc',bundle:'bundle',bytes:120*1048576,name:'Doors & Locks 画册.pdf'});
 if(path==='/api/integrations/crm/assets/abc/download'){
   assert.equal(opts.headers['X-CRM-User-ID'],'test');
   let remaining=length;
   return new Response(new ReadableStream({pull(controller){
    if(remaining--===0)controller.close();else controller.enqueue(new Uint8Array(1048576));
   }}),{headers:{'content-disposition':"attachment; filename*=UTF-8''"+encodeURIComponent('Doors & Locks 画册.pdf')}});
 }
 if(path==='/storage/v1/object/mail-files/bundle/file'){
   assert.ok(opts.body instanceof ReadableStream);
   for await(const chunk of opts.body)uploaded+=chunk.length;
   return Response.json({Key:'bundle/file'});
 }
 if(path==='/rest/v1/audit_logs'){logs++;return Response.json({})}
 throw Error('Unexpected endpoint '+path);
};
await import('../supabase/functions/material-library/index.ts');
const stage=()=>handler(new Request('https://example.invalid',{method:'POST',headers:{Authorization:'Bearer mock'},body:JSON.stringify({action:'stage-mail-file',file_id:'file'})}));
const r=await stage();
assert.equal(r.status,200,await r.text());assert.equal(uploaded,120*1048576);assert.equal(logs,1);
length=119;assert.equal((await stage()).status,400);assert.equal(logs,1);
console.log('PASS material endpoint · streaming 120 MiB, caller context, audit, reject truncated source');
