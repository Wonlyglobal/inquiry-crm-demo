import { createClient } from "npm:@supabase/supabase-js@2.57.4";
function envKey(grouped:string,standard:string){const value=Deno.env.get(grouped);if(value){try{return JSON.parse(value).default||""}catch{}}return Deno.env.get(standard)||""}
async function sha256(value:string){const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value));return [...new Uint8Array(bytes)].map(x=>x.toString(16).padStart(2,"0")).join("")}
import {allowedLink} from "../_shared/mail-engagement.ts";
const gif=Uint8Array.from(atob("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"),c=>c.charCodeAt(0));
Deno.serve(async req=>{
  const token=new URL(req.url).pathname.split("/").pop()||"";
  if(!["GET","HEAD"].includes(req.method)||!(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/).test(token))return new Response(null,{status:404});
  const headers={"Cache-Control":"private, no-store","Referrer-Policy":"no-referrer"};
  const count=req.method==="GET" && !/bot|crawler|spider|scanner|preview/i.test(req.headers.get("user-agent")||"");
  const admin=createClient(Deno.env.get("SUPABASE_URL")!,envKey("SUPABASE_SECRET_KEYS","SUPABASE_SERVICE_ROLE_KEY"),{auth:{persistSession:false}});
  const {data,error}=await admin.rpc("record_mail_event",{digest_key:await sha256(token),count_hit:count});
  if(error)return new Response(null,{status:503,headers});
  if(data && allowedLink(data))return new Response(null,{status:302,headers:{...headers,Location:new URL(data).href}});
  return new Response(req.method==="HEAD"?null:gif,{headers:{...headers,"Content-Type":"image/gif"}});
});
