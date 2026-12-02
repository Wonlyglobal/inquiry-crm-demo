export const PARTIAL_VERSION='20261202-partial1';
export function needsResearch(c){return !(c.research_sales_brief?.public_research?.facts?.length)&&(!c.ai_summary?.trim()||!c.main_business?.trim())}
export function reportCounts(report={}){const facts=report.facts||[];return {official:facts.filter(x=>x.verification==='official_self_report').length,candidate:facts.filter(x=>x.verification==='public_candidate').length,verified:(report.independently_verified_facts||[]).length}}
export function renderPartialReport(panel,report){
 panel.replaceChildren();if(!report)return;
 const title=document.createElement('h3');title.textContent='已保存的分项背调';panel.append(title);
 const counts=reportCounts(report),status=document.createElement('p');status.textContent=`官网披露 ${counts.official} · 候选资料 ${counts.candidate} · 已独立核验 ${counts.verified}`;panel.append(status);
 for(const [kind,label] of [['official_self_report','官网披露'],['public_candidate','候选公司资料（关联待确认）'],['independently_verified','已独立核验']]){
  const facts=kind==='independently_verified'?report.independently_verified_facts||[]:(report.facts||[]).filter(f=>f.verification===kind);if(!facts.length)continue;
  const h=document.createElement('h4');h.textContent=label;panel.append(h);
  for(const f of facts){const p=document.createElement('p');p.textContent=f.fact;const a=document.createElement('a');try{const u=new URL(f.source_url);if(u.protocol!=='https:')continue;a.href=u.href}catch{continue}a.target='_blank';a.rel='noopener noreferrer';a.textContent=' 查看来源';p.append(a);const small=document.createElement('small');small.textContent=` · 查阅 ${String(f.accessed_at||'').slice(0,10)} · 披露日期 ${f.event_date||'未标注'}`;p.append(small);panel.append(p)}
 }
 if(report.gaps?.length){const h=document.createElement('h4');h.textContent='下一步补充';panel.append(h);for(const gap of report.gaps){const p=document.createElement('p');p.textContent=gap.reason+'；'+gap.next_action;panel.append(p)}}
 const detail=document.createElement('details'),summary=document.createElement('summary');summary.textContent='检索记录';detail.append(summary);
 const names={checked_found:'已读取',checked_not_found:'未命中',access_failed:'访问失败',identity_conflict:'身份不匹配',not_checked:'未检查'};
 for(const c of report.source_checks||[]){const p=document.createElement('p');p.textContent=`${names[c.status]||c.status} · ${c.url}${c.query?' · '+c.query:''}`;detail.append(p)}panel.append(detail);
}
export async function researchOne(client,companyId){const response=await client.functions.invoke('company-research-partial',{body:{company_id:companyId}});if(response.error||response.data?.error){let code=response.data?.error||'';const context=response.error?.context;if(!code&&context?.clone)try{const body=await context.clone().json();code=body.error||(/^[A-Z_]{2,60}$/.test(body.code||'')?`服务未完成（HTTP ${Number(context.status)||0} · ${body.code}）`:'')}catch{}throw Error(code||(context?.status?`服务未完成（HTTP ${Number(context.status)}）`:'连接未确认，请重试'))}
 if(!response.data?.readback_verified||response.data.company_id!==companyId)throw Error('readback_unconfirmed');return response.data;
}
export async function runResearchBatch({client,companies,onProgress,onSaved,wait=ms=>new Promise(r=>setTimeout(r,ms)),stopped=()=>false}){
 const results=[];let cursor=0,first=true,gate=Promise.resolve();
 const slot=()=>{const next=gate.then(async()=>{if(!first)await wait(4200);first=false});gate=next.catch(()=>{});return next};
 async function worker(){while(cursor<companies.length&&!stopped()){
  const c=companies[cursor++];await slot();if(stopped())break;
  onProgress?.({company:c,done:results.length,total:companies.length,results});let result;
  try{result={id:c.id,name:c.name,status:'saved',data:await researchOne(client,c.id)};await onSaved?.(c,result.data)}catch(e){result={id:c.id,name:c.name,status:'failed',error:e.message}}
  results.push(result);onProgress?.({done:results.length,total:companies.length,results});
 }}
 // At most two in flight, starts globally spaced below the server's 20/minute cap.
 await Promise.all([worker(),worker()]);return results;
}
