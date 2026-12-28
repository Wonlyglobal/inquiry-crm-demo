import {prepareRefresh} from './depth.mjs';
import {createClient} from 'npm:@supabase/supabase-js@2.57.4';
import {withReadOnlyGuard} from '../_shared/read-only.ts';
import {collectResearch,summaryText,privateClaimKind,companyResearchTarget,companyWebsiteCandidate} from './research.mjs';
import {publicCompanySearch,publicSearchProvider} from './public-search.mjs';
import {mailCompanyIdentity} from '../_shared/mail-company-identity.mjs';
const cors={'Access-Control-Allow-Origin':'https://crm.foreverdoodle.com','Access-Control-Allow-Headers':'authorization,apikey,content-type,x-client-info','Content-Type':'application/json'};
const key=(group:string,legacy:string)=>{try{return JSON.parse(Deno.env.get(group)||'{}').default||Deno.env.get(legacy)||''}catch{return Deno.env.get(legacy)||''}};
Deno.serve(withReadOnlyGuard(async(req:Request)=>{
 if(req.method==='OPTIONS')return new Response('ok',{headers:cors});
 if(req.method!=='POST')return new Response(JSON.stringify({error:'method_not_allowed'}),{status:405,headers:cors});
 try{
  const client=createClient(Deno.env.get('SUPABASE_URL')||'',key('SUPABASE_PUBLISHABLE_KEYS','SUPABASE_ANON_KEY'),{global:{headers:{Authorization:req.headers.get('Authorization')||''}}});
  const {data:{user},error:authError}=await client.auth.getUser();if(authError||!user)return new Response(JSON.stringify({error:'authentication_required'}),{status:401,headers:cors});
  const {data:actor}=await client.from('profiles').select('id,role,active,is_test_data,data_environment').eq('id',user.id).single();
  if(!actor?.active||actor.is_test_data||actor.data_environment!=='production'||!['owner','marketing','sales'].includes(actor.role))throw Error('actor_not_allowed');
  const input=await req.json();if(!/^[a-f\d-]{36}$/i.test(input.company_id||''))throw Error('company_required');
  const {data:company,error}=await client.from('companies').select('id,name,domain,country,updated_at,is_test_data,data_environment,research_sales_brief,research_evidence_sources').eq('id',input.company_id).single();
  if(error||!company||company.is_test_data||company.data_environment!=='production')throw Error('company_not_visible');
  const admin=createClient(Deno.env.get('SUPABASE_URL')||'',key('SUPABASE_SECRET_KEYS','SUPABASE_SERVICE_ROLE_KEY'),{auth:{persistSession:false}});
  const recent=await admin.from('audit_logs').select('id',{count:'exact',head:true}).eq('actor_id',user.id).eq('action','company_partial_research_requested').gte('created_at',new Date(Date.now()-60000).toISOString());
  if(recent.error||recent.count===null||recent.count>=20)return new Response(JSON.stringify({error:'rate_limited',retry_after:61}),{status:429,headers:cors});
  const requestId=crypto.randomUUID();
  const audit=await admin.from('audit_logs').insert({actor_id:user.id,entity_type:'company',entity_id:company.id,action:'company_partial_research_requested',after_data:{request_id:requestId,public_query_fields:['company_name','country','domain']},reason:'用户授权背调补空；仅公开公司标识检索，无原邮件/联系人/附件外发，外部AI仅在专用授权开关下传公司名和国家，不发送邮件'});
  if(audit.error)throw Error('audit_unavailable');
  // Private claims stay on inquiry-scoped history, never in a broader company/public report.
  const claimsResult=await client.from('inquiries').select('id,source,original_message,target_country,product_category,quantity,demand_summary').eq('company_id',company.id).eq('excluded_from_dashboard',false).is('archived_at',null).limit(30);
  if(claimsResult.error)throw Error('claims_read_unavailable');
  let claimsSaved=0;const identities:Array<{company:string;location:string}>=[];
  for(const inquiry of claimsResult.data||[]){
   const identity=mailCompanyIdentity(inquiry.original_message||'');if(identity.company)identities.push({company:identity.company,location:identity.location||''});
   const kind=privateClaimKind(inquiry);
   const claims={record_kind:kind,company:identity.company||null,companies:identity.companies,location:identity.location||null,original_excerpt:String(inquiry.original_message||'').slice(0,1800),registered_context:{product:inquiry.product_category||null,quantity:inquiry.quantity||null,demand:inquiry.demand_summary||null,verification:'crm_record_not_independent_evidence'},source:kind==='customer_claim'?'customer_original_message':'crm_registered_record',source_record:inquiry.id,verification:kind};
   const recordId=crypto.randomUUID();
   const saved=await admin.from('inquiry_research_attempts').insert({id:recordId,inquiry_id:inquiry.id,actor_id:user.id,company_claim:identity.company?.slice(0,120)||'原文未明确唯一公司名称',location_claim:(identity.location||'').slice(0,160),status:'completed',result:{schema:'partial-research-v1',request_id:requestId,claims,source_checks:[{source:claims.source,status:'checked_found'}],candidates:[],verification:kind,accessed_at:new Date().toISOString()}});
   if(saved.error)throw Error('claims_save_failed');const check=await client.from('inquiry_research_attempts').select('id').eq('id',recordId).single();if(check.error||check.data?.id!==recordId)throw Error('claims_readback_unconfirmed');claimsSaved++;
  }
  const {target,fromClaim}=companyResearchTarget(company,claimsResult.data||[],identities);
  const websiteCandidate=!company.domain?companyWebsiteCandidate(company,claimsResult.data||[]):null;
  if(websiteCandidate)target.domain=websiteCandidate.domain;
  const report=await collectResearch(target,{discover:async(company:any)=>publicCompanySearch({company,policy:Deno.env.get('COMPANY_PUBLIC_SEARCH_POLICY'),key:Deno.env.get('DASHSCOPE_API_KEY'),provider:publicSearchProvider,audit:async(action:string,after_data:unknown)=>{const r=await admin.from('audit_logs').insert({actor_id:user.id,entity_type:'company',entity_id:company.id||input.company_id,action,after_data,reason:'用户授权公开公司标识联网检索；只传公司名和国家给现有北京qwen-plus，不含CRM编号/名单、原邮件、联系人、报价或附件；返回网址仅为候选，必须再读取原页'});if(r.error)throw Error('search_audit_unavailable')}}),resolve:async(host:string)=>{try{return await Deno.resolveDns(host,'A')}catch{return []}}});
  report.company_registered={name:company.name,country:company.country||'',domain:company.domain||''};
  if(websiteCandidate)report.candidates.unshift({url:'https://'+websiteCandidate.domain+'/',title:'已提供的候选官网',verification:'search_lead_unverified',source:websiteCandidate.source});
  if(fromClaim||websiteCandidate){report.status='company_match_required';report.facts=report.facts.map((f:any)=>({...f,verification:'public_candidate',relation:'candidate_relation_unverified'}));}
  prepareRefresh(company,report,summaryText(report));
  const saved=await client.rpc('save_partial_company_research',{target_company:company.id,expected_updated_at:company.updated_at,report,request_id:requestId});
  if(saved.error)throw Error('report_save_failed:'+saved.error.message);
  const check=await client.from('companies').select('id,research_sales_brief,main_business,ai_summary,updated_at').eq('id',company.id).single();
  if(check.error||check.data?.research_sales_brief?.public_research?.request_id!==requestId||check.data?.research_sales_brief?.public_research?.summary!==report.summary)throw Error('report_readback_unconfirmed');
  return new Response(JSON.stringify({saved:true,readback_verified:true,company_id:company.id,request_id:requestId,claims_saved:claimsSaved,report:check.data.research_sales_brief.public_research,company:check.data}),{headers:cors});
 }catch(e){const message=e instanceof Error?e.message:'research_failed';return new Response(JSON.stringify({error:message}),{status:400,headers:cors})}
}));
