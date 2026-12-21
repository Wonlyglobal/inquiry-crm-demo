import {createClient} from "npm:@supabase/supabase-js@2.57.4";
const headers={
 "Access-Control-Allow-Origin":"https://crm.foreverdoodle.com",
 "Access-Control-Allow-Methods":"POST, OPTIONS","Access-Control-Allow-Headers":"content-type",
 "Cache-Control":"private, no-store","Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff"
};
const unavailable=(status=410)=>new Response(null,{status,headers});
Deno.serve(async request=>{
 if(request.method==="OPTIONS")return new Response(null,{status:204,headers});
 if(request.method!=="POST"||Number(request.headers.get("content-length")||64)!==64)return unavailable(404);
 try{
  const reader=request.body?.getReader();
  if(!reader)return unavailable();
  let secret="";
  while(true){
   const chunk=await reader.read();
   if(chunk.done)break;
   if(chunk.value.byteLength>64-secret.length){await reader.cancel();return unavailable()}
   secret+=String.fromCharCode(...chunk.value);
  }
  if(!/^[0-9a-f]{64}$/.test(secret))return unavailable();
  const key=JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS")||"{}").default||Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const admin=createClient(Deno.env.get("SUPABASE_URL")!,key,{auth:{persistSession:false}});
  const target=await admin.rpc("mail_download_target",{secret,record_request:false});
  if(target.error)return unavailable(503);
  if(!target.data?.path||target.data.ttl<1)return unavailable();
  const ref=target.data;
  let download:URL;
  if(ref.material){
    const service=Deno.env.get("MATERIAL_LIBRARY_URL")?.replace(/\/$/,"");
    if(!service||!Deno.env.get("MATERIAL_LIBRARY_SECRET"))return unavailable(503);
    const res=await fetch(service+"/api/integrations/crm/catalog",{
      method:"POST",redirect:"error",signal:AbortSignal.timeout(15000),
      headers:{Authorization:"Bearer "+Deno.env.get("MATERIAL_LIBRARY_SECRET"),"Content-Type":"application/json"},
      body:JSON.stringify({op:"ticket",id:ref.material,email:ref.email,name:ref.name,bytes:ref.bytes,version:ref.version,ttl:ref.ttl})});
    if(!res.ok)return unavailable(res.status>=500?503:410);
    const {token}=await res.json();
    if(!/^[a-zA-Z0-9_-]{43}$/.test(token)||!/^[-a-f0-9]{36}$/.test(ref.material))return unavailable();
    download=new URL("https://file.foreverdoodle.com:8088/api/shares/"+token+"/assets/"+ref.material+"/download");
  }else{
    const {data,error}=await admin.storage.from("mail-files").createSignedUrl(ref.path,ref.ttl);
    if(error||!data?.signedUrl)return unavailable(503);
    download=new URL(data.signedUrl);
    download.searchParams.set("download",ref.name);
  }
  // Recheck revocation after signing. No tracking on preview, failed signing or opt-out.
  const confirmed=await admin.rpc("mail_download_target",{secret,record_request:!/bot|crawler|spider|scanner|preview/i.test(request.headers.get("user-agent")||"")});
  if(confirmed.error||confirmed.data?.path!==target.data.path)return unavailable();
  return Response.json({url:download.href},{headers});
 }catch{return unavailable(503)}
});
