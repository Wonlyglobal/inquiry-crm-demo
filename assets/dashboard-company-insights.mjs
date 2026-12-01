import {chineseInquirySummary} from './official-inquiry-summary-zh.mjs';
const bands=[[1,10,'1–10人'],[11,50,'11–50人'],[51,200,'51–200人'],[201,500,'201–500人'],[501,1000,'501–1000人'],[1001,Infinity,'1001人及以上']];
const url=v=>{try{return ['https:','http:'].includes(new URL(v).protocol)}catch{return false}};
// Only dated, sourced employee facts about a matched company can enter a size band.
export function employeeSize(company={}){
 company=company||{};
 if(company.research_status==='company_match_required'||!['high','medium'].includes(company.match_confidence))return {label:'规模待补充',reason:'公司身份尚未完成匹配'};
 const facts=(Array.isArray(company.confirmed_facts)?company.confirmed_facts:[]).filter(f=>f&&url(f.source_url)&&Number.isFinite(Date.parse(f.date))&&['high','medium','高','中'].includes(f.confidence));
 const results=[];
 for(const f of facts){const text=String(f.fact||'');if(/\d[\d,]*\s*\+|以上|以下|至少|不超过|可能|估计|约|超过|多于|少于|集团|母公司|旗下|approximately|about|over|more than|less than|at least|up to|or more|集团|group|parent|subsidiar|candidate|候选/i.test(text))continue;
  const m=text.match(/(?:员工(?:人数|数量)?|雇员|employees?|headcount|staff)\s*[:：为有]?\s*(\d[\d,]*)(?:\s*[-–—至]\s*(\d[\d,]*))?\s*(?:人|名)?/i)||text.match(/(\d[\d,]*)(?:\s*[-–—至]\s*(\d[\d,]*))?\s*(?:名?员工|employees?|staff)/i);
  if(!m)continue;const low=Number(m[1].replaceAll(',','')),high=Number((m[2]||m[1]).replaceAll(',',''));if(!Number.isSafeInteger(low)||high<low)continue;const band=bands.find(([a,b])=>low>=a&&high<=b);if(band)results.push({label:band[2],reason:text,source:f.source_url,date:f.date});
 }
 if(!results.length)return {label:'规模待补充',reason:'缺少可追溯、可明确分档的员工人数；不以营收或订单数量推算'};
 if(new Set(results.map(r=>r.label)).size>1)return {label:'规模待核对',reason:'员工人数证据分档不一致，需核对日期与公司主体'};
 return results[0];
}
export function demandInsight(row){
 const summary=chineseInquirySummary(row);const review=summary.source==='需人工核对';
 const text=summary.text;const requested=text.match(/(?:需提供|需要)[：:]?([^；。]+)/)?.[1]||'';const labels=review?[]:['产品目录','报价','技术资料','认证及测试资料','图纸','交期','起订量','运输安排','付款及采购条款'].filter(v=>requested.split('、').includes(v));
 const registered=review?[]:String(row.product_category||'').split(/[;；,，、]/).map(value=>{const rules=[[/fire|防火|耐火/i,'防火门'],[/security|安全|防盗/i,'安全门'],[/smart|智能|指纹/i,'智能锁'],[/wooden|wood doors?|木门/i,'木门'],[/acoustic|隔声|隔音/i,'隔声门'],[/steel|钢质/i,'钢质门'],[/metal door|金属门/i,'金属门']];const evidence=String(row.original_message||'').split(/\n\s*(?:journey|user_journey|page_url|source)\s*[:：]/i)[0];return rules.find(([pattern])=>pattern.test(value)&&(!evidence||pattern.test(evidence)))?.[1]||''}).filter(Boolean);
 const products=registered.length?[...new Set(registered)]:review?[]:(text.match(/产品[：:]([^；。]+)/)?.[1]||'').split('、').filter(Boolean);
 return {summary:registered.length?'登记产品：'+registered.join('、')+'；'+text:text,source:summary.source,products:products.length?products:['产品待归类'],labels:labels.length?labels:[review?'需求待核对':'其他 / 需求待补充']};
}
export function companyResearchCoverage(company={}){
 company=company||{};
 const facts=Array.isArray(company.confirmed_facts)?company.confirmed_facts:[];
 const gaps=[];if(!company.id)gaps.push('尚未关联公司');
 if(!['high','medium'].includes(company.match_confidence)||company.research_status==='company_match_required')gaps.push('公司身份待核验');
 if(!facts.some(f=>url(f?.source_url)&&Number.isFinite(Date.parse(f?.date))))gaps.push('缺少带日期和来源的结构化事实');
 if(employeeSize(company).label.startsWith('规模待'))gaps.push('员工人数待补充或核对');
 return {label:gaps.length?'背调资料待完善':'已有可追溯画像（非独立工商核验）',gaps};
}
export function buildCompanyInsights(items){
 const origins=['官方询盘','个人商机','未转化潜客','来源待核对'];
 return origins.map(origin=>{const unique=new Map(items.filter(i=>i.origin===origin).map(i=>[i.kind+':'+i.id,i]));const records=[...unique.values()];
  const companies=new Map();for(const item of records){const key=item.companyId||item.kind+':'+item.id;if(!companies.has(key))companies.set(key,[]);companies.get(key).push(item)}
  const sizes=new Map();for(const linked of companies.values()){const item=linked[0],label=item.companyId?item.employeeSize.label:'公司未关联 / 规模待补充';if(!sizes.has(label))sizes.set(label,[]);sizes.get(label).push(...linked)}
  const products=new Map();for(const item of records)for(const label of item.demand.products){if(!products.has(label))products.set(label,[]);products.get(label).push(item)}
  const demand=new Map();for(const item of records)for(const label of item.demand.labels){if(!demand.has(label))demand.set(label,[]);demand.get(label).push(item)}
  return {origin,records,products:[...products].map(([label,items])=>({label,items,count:items.length})),sizes:[...sizes].map(([label,items])=>({label,items,count:new Set(items.map(i=>i.companyId||i.kind+':'+i.id)).size})),demand:[...demand].map(([label,items])=>({label,items,count:items.length})),incomplete:records.filter(i=>i.research.gaps.length)};
 });
}
