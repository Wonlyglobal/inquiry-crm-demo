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
  const {data,error}=await admin.storage.from("mail-files").createSignedUrl(target.data.path,target.data.ttl);
  if(error||!data?.signedUrl)return unavailable(503);
  // Recheck revocation after signing. No tracking on preview, failed signing or opt-out.
  const confirmed=await admin.rpc("mail_download_target",{secret,record_request:!/bot|crawler|spider|scanner|preview/i.test(request.headers.get("user-agent")||"")});
  if(confirmed.error||confirmed.data?.path!==target.data.path)return unavailable();
  // Pass the original name as one encoded parameter, including &, + and #.
  const download=new URL(data.signedUrl);
  download.searchParams.set("download",target.data.name);
  return Response.json({url:download.href},{headers});
 }catch{return unavailable(503)}
});
