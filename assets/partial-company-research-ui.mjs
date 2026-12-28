export const PARTIAL_VERSION='20261202-partial1';
export function needsResearch(c){const report=c.research_sales_brief?.public_research;return !(report?.facts?.length)&&(!c.ai_summary?.trim()||!c.main_business?.trim())||Boolean(report?.facts?.some(f=>f.verification==='public_candidate')&&!c.main_business?.trim())}
export function reportCounts(report={}){const facts=report.facts||[];return {official:facts.filter(x=>x.verification==='official_self_report').length,candidate:facts.filter(x=>x.verification==='public_candidate').length,verified:(report.independently_verified_facts||[]).length}}
export function renderPartialReport(panel,report){
 panel.replaceChildren();if(!report)return;
 const title=document.createElement('h3');title.textContent='背调画像';panel.append(title);
 const selected=report.candidates?.find(c=>c.selected);if(selected){const p=document.createElement('p');p.textContent='优先候选：'+selected.title+'（关联未独立核验）';panel.append(p)}
 const counts=reportCounts(report),status=document.createElement('p');status.textContent=`官网披露 ${counts.official} · 候选资料 ${counts.candidate} · 已独立核验 ${counts.verified}`;panel.append(status);
 for(const [kind,label] of [['official_self_report','官网披露'],['public_candidate','候选公司资料（关联待确认）'],['independently_verified','已独立核验']]){
  const facts=kind==='independently_verified'?report.independently_verified_facts||[]:(report.facts||[]).filter(f=>f.verification===kind);if(!facts.length)continue;
  const h=document.createElement('h4');h.textContent=label;panel.append(h);
  for(const f of facts){const p=document.createElement('p');p.textContent=f.fact;const a=document.createElement('a');try{const u=new URL(f.source_url);if(u.protocol!=='https:')continue;a.href=u.href}catch{continue}a.target='_blank';a.rel='noopener noreferrer';a.textContent=' 查看来源';p.append(a);const small=document.createElement('small');small.textContent=` · 查阅 ${String(f.accessed_at||'').slice(0,10)} · 网页发布 ${f.publication_date||'未标注'} · 事件日期 ${f.event_date||'未标注'}`;p.append(small);panel.append(p)}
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
// A saved candidate report can populate working fields without promoting its identity or overwriting manual data.
export function workingResearchFields(report={}){
 const all=report.facts||[],official=all.filter(f=>f.verification==='official_self_report'),host=url=>{try{return new URL(url).hostname}catch{return ''}},selectedHost=host(report.candidates?.find(c=>c.selected)?.url||all.find(f=>f.verification==='public_candidate')?.source_url),facts=official.length?official:all.filter(f=>f.verification==='public_candidate'&&host(f.source_url)===selectedHost),candidate=!official.length,kind=facts.find(f=>f.field==='company_type'),products=facts.find(f=>f.field==='products'),profile=facts.find(f=>f.field==='profile');
 const label=candidate?'候选资料：':'';
 return {type:kind?label+(kind.value||kind.fact):'',business:profile?label+profile.fact:'',summary:report.summary||'',sources:[...new Set(facts.map(f=>f.source_url).filter(Boolean))].join('\n'),likelyNeeds:products?'合作方向（推测）：'+products.fact+' 可询问供应合作、规格及采购计划。':'',whyNow:products?'根据已查公开品类开展合作沟通，采购意向以客户原文为准。':'',questions:products?'目标产品与规格是什么？\n预计数量及采购时间？\n适用认证与交货地点？':'',nextAction:products?'围绕上述品类确认需求、数量和采购节点。':'核对客户产品需求和公司关联。'};
}
export function fillWorkingResearchFields(query,report){
 const fields=workingResearchFields(report),ids={type:'type',business:'business',summary:'summary',sources:'sources',likelyNeeds:'likely-needs',whyNow:'why-now',questions:'questions',nextAction:'next-action'};
 for(const [key,id] of Object.entries(ids)){const node=query('#detail-research-'+id);if(node&&!String(node.value||'').trim()&&fields[key])node.value=fields[key];}
 return fields;
}
