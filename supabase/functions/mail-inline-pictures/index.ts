import {createClient} from "npm:@supabase/supabase-js@2.57.4";
import {withReadOnlyGuard} from "../_shared/read-only.ts";
import {prepareInline,marker,maxImages} from "../_shared/mail-inline.mjs";

const headers={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Cache-Control":"no-store","Content-Type":"application/json"};
const reply=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers});
function key(group:string,legacy:string){
 return JSON.parse(Deno.env.get(group)||"{}").default||Deno.env.get(legacy)||"";
}
function validate(images:unknown){
 if(!Array.isArray(images)||!images.length||images.length>maxImages)throw Error();
 prepareInline(marker.repeat(images.length),images);
}

Deno.serve(withReadOnlyGuard(async req=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers});
 if(req.method!=="POST"||!req.headers.get("Authorization"))return reply({error:"请登录"},401);
 try{
  const url=Deno.env.get("SUPABASE_URL")||"";
  const client=createClient(url,key("SUPABASE_PUBLISHABLE_KEYS","SUPABASE_ANON_KEY"),
   {global:{headers:{Authorization:req.headers.get("Authorization")!}}});
  const {data:{user},error:authError}=await client.auth.getUser();
  if(authError||!user)return reply({error:"请重新登录"},401);
  const {action,box,slot,id,images}=await req.json();
  const read=action==="read";
  if(read){
   if(!slot||!id)throw Error();
  }else if(action==="store")validate(images);
  else throw Error();
  // The caller may not supply an object path. Only a current draft may be read.
  const {data:ref,error}=await client.rpc("mail_picture_access",{
   box_id:box,note_key:slot??null,picture_id:read?id:null,picture_count:read?null:images.length
  });
  if(error||!ref||(read&&ref!==id))return reply({error:"邮箱或图片不可用"},403);
  const bucket=createClient(url,key("SUPABASE_SECRET_KEYS","SUPABASE_SERVICE_ROLE_KEY"),
   {auth:{autoRefreshToken:false,persistSession:false}}).storage.from("mail-files");
  const path="inline/"+ref;
  if(read){
   const file=await bucket.download(path);
   if(file.error||!file.data)throw Error();
   const saved=JSON.parse(await file.data.text());
   validate(saved);
   return reply({images:saved});
  }
  const result=await bucket.upload(path,new TextEncoder().encode(JSON.stringify(images)),
   {contentType:"application/octet-stream",cacheControl:"0",upsert:false});
  if(result.error)throw Error();
  return reply({id:ref});
 }catch{return reply({error:"正文图片处理失败，请重试"},400)}
}));
