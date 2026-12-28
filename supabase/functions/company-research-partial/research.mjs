import {choosePages,datedFacts,cleanQuote,depthSummary} from './depth.mjs';
// Public company evidence only. No mail text, contacts, pricing or model calls.
export const VERSION='partial-research-v1';
export const text=(v,n=1200)=>String(v||'').replace(/\s+/g,' ').trim().slice(0,n);
export function plain(v,n=1200){return text(String(v||'').replace(/<script\b[\s\S]*?(?:<\/script>|$)/gi,' ').replace(/<style\b[\s\S]*?<\/style>/gi,' ').replace(/<[^>]+>/g,' ').replace(/&amp;/g,'&').replace(/&nbsp;|&#160;/g,' ').replace(/&quot;/g,'"').replace(/&#39;/g,"'"),n)}
export function publicUrl(value){
 const u=new URL(/^https?:\/\//i.test(value)?value:'https://'+value);
 const h=u.hostname.toLowerCase().replace(/^www\./,'');
 if(u.protocol!=='https:'||u.username||u.password||u.port&&u.port!=='443'||!h.includes('.')||/[:\[\]]/.test(h)||/^\d+\./.test(h)||/\.(?:local|internal|localhost|test|invalid)$/.test(h)||/(^|\.)(?:gmail.com|googlemail.com|hotmail.com|outlook.com|live.com|yahoo.com|icloud.com|qq.com|163.com|126.com|proton.me|mail.ru|sltnet.lk|prodigy.net.mx|web3forms.com|wonlyglobal.com)$/.test(h))throw Error('invalid_public_company_url');
 u.hash='';u.search='';return u;
}
export function publicIp(ip){return !/^(?:0\.|10\.|127\.|169\.254\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|192\.0\.|198\.(?:18|19)\.|22[4-9]\.|2[3-5]\d\.)/.test(ip)&&/^\d{1,3}(?:\.\d{1,3}){3}$/.test(ip)}
export async function fetchHtml(value,{fetcher=fetch,resolve}={}){
 let url=publicUrl(value);
 for(let hop=0;hop<3;hop++){
  if(resolve){const ips=await resolve(url.hostname);if(!ips.length||ips.some(ip=>!publicIp(ip)))throw Error('blocked_address')}
  const r=await fetcher(url.href,{redirect:'manual',headers:{'User-Agent':'WONLY-CRM-Research/2.0',Accept:'text/html'},signal:AbortSignal.timeout(7000)});
  if([301,302,303,307,308].includes(r.status)){url=publicUrl(new URL(r.headers.get('location')||'',url).href);continue}
  if(!r.ok||!r.headers.get('content-type')?.includes('text/html'))throw Error('page_unavailable');
  const reader=r.body?.getReader();if(!reader)throw Error('page_unavailable');let size=0;const chunks=[];
  try{while(true){const x=await reader.read();if(x.done)break;size+=x.value.length;if(size>900000){chunks.push(x.value.slice(0,x.value.length-(size-900000)));size=900000;break}chunks.push(x.value)}}finally{await reader.cancel().catch(()=>{})}
  const bytes=new Uint8Array(size);let p=0;for(const c of chunks){bytes.set(c,p);p+=c.length}return {url:url.href,html:new TextDecoder().decode(bytes)};
 }throw Error('redirect_limit');
}
const legal=new Set(['ltd','limited','llc','plc','pvt','inc','company','co','group','holding','holdings','trading','sarl','gmbh']);
const businessQualifier=v=>/alumin|doors?|locks?|windows?|glaz|hardware|construction|engineering|security|门|五金/i.test(v)&&!/@|https?:|\.(?:com|lk|net|org)\b/i.test(v);
export function searchCompanyLabel(v){return text(v,200).replace(/\(([^)]*)\)|（([^）]*)）/g,(_,a,b)=>businessQualifier(a||b)?' '+(a||b)+' ':' ').replace(/(?:产品里面|备注[：:]|联系人[：:]|需求[：:]).*$/,'').replace(/\s+/g,' ').trim().slice(0,120)}
function tokens(v){return String(v||'').slice(0,30000).normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').split(' ').filter(x=>x.length>2&&!legal.has(x)).map(x=>x.length>5?x.replace(/s$/,''):x)}
export function matchesCompany(name,page){
 const variants=[searchCompanyLabel(name),...String(name).matchAll(/\(([^)]{5,})\)|（([^）]{5,})）/g)].map(v=>typeof v==='string'?v:businessQualifier(v[1]||v[2])?'':v[1]||v[2]).filter(Boolean);
 const hay=tokens(page).join(' '),compact=hay.replace(/ /g,'');
 return variants.some(v=>{const ts=tokens(v);if(!ts.length||/待核实|待确认|未提供|unknown/i.test(v))return false;
  if(ts.length===1&&ts[0].length<=3)return new RegExp('(?:^| )'+ts[0]+' (?:company|holding|group|system|limited|ltd)(?: |$)','i').test(String(page).normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' '));
  return ts.slice(0,4).every(t=>new RegExp('(?:^| )'+t+'(?: |$)','u').test(hay))||compact.includes(ts.slice(0,4).join(''));
 });
}
function relatedCompany(name,page){const generic=new Set(['hotel','hotels','management','managements','hardware','door','doors','solution','solutions','service','services','international','exclusive']);const ts=tokens(searchCompanyLabel(name)).filter(t=>t.length>=4&&!generic.has(t));const hay=tokens(page).join(' ');return ts.length>=2&&ts.slice(0,2).every(t=>hay.includes(t))}

const decode=v=>String(v||'').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,'$1').replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>');
export function searchResults(xml,name){const out=[];for(const m of xml.matchAll(/<item>([\s\S]*?)<\/item>/gi)){const field=k=>decode(new RegExp('<'+k+'[^>]*>([\\s\\S]*?)<\\/'+k+'>','i').exec(m[1])?.[1]);try{const u=publicUrl(field('link').replace(/^http:/i,'https:'));const title=plain(field('title'),240);if(!/FinCEN|money services business|MySchoolBucks|MSB Technology/i.test(title)&&matchesCompany(name,title+' '+plain(field('description')))&&!out.some(x=>new URL(x.url).hostname===u.hostname))out.push({title,url:u.href,summary:plain(field('description'),400),verification:'search_lead_unverified'});}catch{}if(out.length===3)break}return out}
function pageEvidence(page,now){
 const html=page.html.replace(/<script\b[\s\S]*?(?:<\/script>|$)/gi,' ').replace(/<style\b[\s\S]*?<\/style>/gi,' ').replace(/<!--[^]*?-->/g,' ').replace(/<(?:noscript|template)\b[\s\S]*?<\/(?:noscript|template)>/gi,' '),title=plain(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1],200);
 const description=plain(/<meta[^>]+(?:name|property)=["'](?:description|og:description)["'][^>]+content=["']([^"']+)/i.exec(html)?.[1]||/<meta[^>]+content=["']([^"']+)["'][^>]+(?:name|property)=["'](?:description|og:description)/i.exec(html)?.[1],900);
 const paragraphs=[...html.matchAll(/<(?:p|h[1-3])\b[^>]*>([\s\S]*?)<\/(?:p|h[1-3])>/gi)].map(x=>plain(x[1],700)).filter(x=>x.length>=25&&!/@|cookie|privacy policy|all rights reserved|__proto__|=>|\b(?:let|const|var)\s+\w+\s*=/i.test(x));
 return {source_url:page.url,title,description,quotes:[...new Set([description,...paragraphs].filter(cleanQuote))].slice(0,36),accessed_at:now,event_date:null};
}
// Rank only actual retrieved company pages; selection is a working hypothesis, never identity verification.
export function preferredCandidate(company,pages=[],candidates=[]){
 const ranked=[];
 for(const page of pages){let url;try{url=publicUrl(page.url)}catch{continue}
  const evidence=pageEvidence(page,''),body=evidence.title+' '+evidence.description+' '+plain(page.html,30000);
  if(!matchesCompany(company.name,body)&&!relatedCompany(company.name,body))continue;
  const nameMatch=matchesCompany(company.name,evidence.title+' '+evidence.description),country=tokens(company.country),countryMatch=country.length>0&&country.every(token=>tokens(body).includes(token));
  if(/^[A-Z0-9]{2,4}$/.test(company.name)&&country.length&&!country.some(token=>tokens(body).includes(token)))continue;
  const source=candidates.find(c=>{try{return new URL(c.url).hostname===url.hostname}catch{return false}});
  ranked.push({url:url.href,title:evidence.title||source?.title||company.name,verification:'search_lead_unverified',selected:true,selection_basis:[nameMatch?'公司名称与页面标题/介绍相符':'公司名称与页面内容相符',countryMatch?'页面提及登记国家':'地区关联未独立核验'],score:(nameMatch?4:2)+(countryMatch?2:0),source:source?.source||'retrieved_public_page'});
 }
 ranked.sort((a,b)=>b.score-a.score||a.url.localeCompare(b.url));
 if(!ranked.length)return null;const {score,...selected}=ranked[0];return selected;
}
function sameSite(url,domain){
 try{return publicUrl(url).hostname.replace(/^www\./,'')===publicUrl(domain).hostname.replace(/^www\./,'')}catch{return false}
}
export function reportFromPages({company,pages=[],checks=[],candidates=[],now=new Date().toISOString(),domainMatched=false}){
 const selected=domainMatched?null:preferredCandidate(company,pages,candidates);
 const selectedHost=selected?new URL(selected.url).hostname:'';
 const activePages=domainMatched?pages:pages.filter(p=>{try{return new URL(p.url).hostname===selectedHost}catch{return false}});
 const facts=[];
 for(const p of activePages){const ev=pageEvidence(p,now);const strict=matchesCompany(company.name,ev.title+' '+ev.description+' '+plain(p.html,30000));if(!strict&&!relatedCompany(company.name,ev.title+' '+ev.description+' '+plain(p.html,30000)))continue;const verifiedSite=domainMatched&&strict&&sameSite(p.url,company.domain);
  const disclosures=datedFacts(p.html,ev.quotes,now);
  const businessQuote=ev.quotes.find(quote=>/manufacturer|distributor|retailer|contractor|fabricante|fabricaci[oó]n|distribuidor|contratista general|empresa constructora/i.test(quote));
  for(const quote of [...new Set([businessQuote,...ev.quotes].filter(q=>q&&!disclosures.some(d=>d.fact===q)))].slice(0,2))facts.push({field:'profile',fact:quote,source_url:ev.source_url,accessed_at:now,event_date:null,verification:verifiedSite?'official_self_report':'public_candidate',subject:company.name,relation:verifiedSite?'registered_domain_name_match':'candidate_relation_unverified'});
  for(const entry of disclosures)facts.push({field:'profile',...entry,source_url:p.url,accessed_at:now,event_date:null,
   verification:verifiedSite?'official_self_report':'public_candidate',subject:company.name,
   relation:verifiedSite?'registered_domain_name_match':'candidate_relation_unverified'});
  // Accept only structured employee disclosure, not order quantities or an inferred count.
  for(const match of p.html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi))try{
   const queue=[JSON.parse(match[1])];while(queue.length){const item=queue.shift();if(!item||typeof item!=='object')continue;if(Array.isArray(item)){queue.push(...item);continue}
    if(/Organization|Corporation|LocalBusiness/.test(String(item['@type']))&&matchesCompany(company.name,item.name||'')){
     const n=item.numberOfEmployees,value=typeof n==='number'?n:n?.value,min=n?.minValue,max=n?.maxValue;
     if(Number.isInteger(value)&&value>0&&value<10000000)facts.push({field:'employee_count',fact:`${verifiedSite?'官网':'候选公开页面'}结构化数据披露员工人数：${value}`,value,subject:item.name,source_url:p.url,accessed_at:now,event_date:null,verification:verifiedSite?'official_self_report':'public_candidate',relation:verifiedSite?'registered_domain_name_match':'candidate_relation_unverified'});
     else if(Number.isInteger(min)&&Number.isInteger(max)&&min>0&&max>=min)facts.push({field:'employee_range',fact:`${verifiedSite?'官网':'候选公开页面'}结构化数据披露员工人数区间：${min}–${max}`,min,max,subject:item.name,source_url:p.url,accessed_at:now,event_date:null,verification:verifiedSite?'official_self_report':'public_candidate',relation:verifiedSite?'registered_domain_name_match':'candidate_relation_unverified'});
    }queue.push(...Object.values(item).filter(x=>x&&typeof x==='object'));
   }
  }catch{}
 }
 const categories=[[/smart locks?|digital locks?|cerraduras? inteligentes?/i,'智能锁'],[/fire[- ](?:rated )?doors?|puertas? cortafuego/i,'防火门'],[/security doors?|steel doors?|puertas? de seguridad/i,'钢质/安全门'],[/wooden doors?|timber doors?/i,'木门'],[/architectural hardware|door hardware|ironmongery/i,'建筑/门用五金'],[/windows?|glazing|ventanas?/i,'门窗/玻璃系统'],[/engineering and construction|ingenier[ií]a|construcci[oó]n/i,'工程/施工服务']];
 const baseFacts=[...facts];
 for(const f of baseFacts.filter(x=>x.field==='profile')){
  const names=categories.filter(([re])=>re.test(f.fact)).map(([,label])=>label);
  if(names.length&&!facts.some(x=>x.field==='products'&&x.source_url===f.source_url))facts.push({...f,field:'products',fact:'公开业务介绍涉及：'+names.join('、')+'。原文：'+f.fact.slice(0,450)});
  const types=[[/\b(?:manufacturer|manufacturing company|manufacture and supply|manufactures|fabricante|fabricaci[oó]n)\b/i,'制造商'],[/\b(?:distributor|distribution company|distribuidor|distribuci[oó]n)\b/i,'分销商'],[/\b(?:retailer|retail store)\b/i,'零售商'],[/\b(?:contractor|contracting company|contratista general|empresa constructora)\b/i,'承包商']].filter(([re])=>re.test(f.fact)).map(([,label])=>label);
  if(types.length&&!facts.some(x=>x.field==='company_type'))facts.push({...f,field:'company_type',value:types.join('、')+(f.verification==='official_self_report'?'（官网披露）':'（候选资料）'),fact:'业务模式披露：'+types.join('、')+'。原文：'+f.fact.slice(0,450)});
 }
 for(const f of facts){
  if(f.field==='profile'&&f.fact.length>280)f.fact=f.fact.slice(0,279)+'…';
  if(['products','company_type'].includes(f.field)){
   delete f.topic;
   f.fact=f.fact.split('。原文：')[0]+'。';
  }
 }
 // Preserve a spread of topics within the existing 12-fact persistence contract.
 const ordered=facts.filter(f=>f.fact.length>=10).sort((a,b)=>
  Number(b.verification==='official_self_report')-Number(a.verification==='official_self_report')||
  Number(b.field!=='profile')-Number(a.field!=='profile')||
  (b.publication_date||'').localeCompare(a.publication_date||''));
 const typesSeen=new Set(),texts=new Set(),first=[],rest=[];
 for(const f of ordered){
  if(texts.has(f.fact))continue;
  texts.add(f.fact);
  const key=f.topic||f.field;
  (typesSeen.has(key)?rest:first).push(f);typesSeen.add(key);
 }
 const unique=[...first,...rest].slice(0,12),official=unique.filter(f=>f.verification==='official_self_report');
 const gaps=[];if(!official.length)gaps.push({field:'identity',reason:'尚未对应到可核对的公司官网；候选资料单独保留',next_action:'核对完整公司名称、官网或登记号，再确认候选归属'});
 if(!official.some(f=>/^employee/.test(f.field)))gaps.push({field:'employees',reason:pages.length?'已读取的页面未取得可分档人数披露':'公开页面读取未完成',next_action:'补查公司年报或官方企业主页；仍未披露时向客户确认人数区间'});
 gaps.push({field:'registration',reason:'尚未完成独立工商登记核验',next_action:'用完整法定名及国家查询当地官方登记机构'});
 return {schema:VERSION,request_id:null,researched_at:now,status:official.length?'partial':'company_match_required',company_registered:{name:company.name,country:company.country||'',domain:company.domain||''},facts:unique,independently_verified_facts:[],source_checks:checks,candidates:selected?[selected,...candidates.filter(c=>{try{return new URL(c.url).hostname!==selectedHost}catch{return false}})]:candidates,gaps};
}
export function publicSearchName(name){
 if(/待核实|待确认|未提供|unknown|web3forms|@|https?:|\d{7,}|[\r\n]/i.test(name))return false;
 // A registration field can contain a person's name. Do not publish that as a search query.
 const words=text(name).split(/\s+/);if(words.length<2)return /^[A-Z0-9]{2,12}$/.test(name)||/[a-z][A-Z]/.test(name)||/hardware|doors?|locks?|windows?|systems?|solutions?|technolog|company|holding|公司|集团|五金|门业/i.test(name);
 return /hardware|doors?|locks?|windows?|systems?|solutions?|technolog|construct|engineer|develop|propert|residen|hotel|trading|traders?|enterprise|agenc|industr|limited|\bltd\b|\bllc\b|\bpvt\b|\bplc\b|\bco[ .,(]|company|group|holding|brothers?|\bsons?\b|network|alumin|glass|security|electric|furniture|suppl|craft|exclusive|store|desenvolv|inova[cç]|com[eé]rcio|puertas?|cerraduras?|distribu|ferrament|portes?|soci[eé]t[eé]|\b(?:sarl|sas|srl|bv|ag)\b|двер|замк|\bgmbh\b|公司|集团|五金|门业|建材|شركة|ابواب|الابواب/i.test(name)||/[a-z][A-Z]/.test(name);
}
export async function collectResearch(company,{fetcher=fetch,resolve,now=new Date().toISOString(),allowSearch=true,discover}={}){
 const pages=[],checks=[],candidates=[];let domainMatched=false;
 if(company.domain)try{
  const p=await fetchHtml(company.domain,{fetcher,resolve});pages.push(p);domainMatched=sameSite(p.url,company.domain)&&matchesCompany(company.name,pageEvidence(p,now).title+' '+plain(p.html,30000));checks.push({url:p.url,status:domainMatched?'checked_found':'identity_conflict'});
  if(domainMatched){
   const links=[...p.html.matchAll(/<a[^>]+href=["']([^"'#]+)["']/gi)].slice(0,300).map(m=>{try{return publicUrl(new URL(m[1],p.url).href)}catch{return null}});
   const selected=choosePages(links,p.url);
   const supporting=await Promise.all(selected.map(async u=>{
    try{
     const x=await fetchHtml(u,{fetcher,resolve});
     if(!sameSite(x.url,company.domain)){checks.push({url:u,status:'identity_conflict'});return null}
     checks.push({url:x.url,status:'checked_found'});return x;
    }catch{checks.push({url:u,status:'access_failed'});return null}
   }));pages.push(...supporting.filter(Boolean));
  }
 }catch(e){checks.push({url:String(company.domain),status:'access_failed',reason:String(e.message||'page_unavailable').slice(0,100)})}
 if(!domainMatched&&allowSearch&&publicSearchName(company.name)){
  const query='"'+searchCompanyLabel(company.name)+'" '+text(company.country,80);
  try{const r=await fetcher('https://www.bing.com/search?format=rss&q='+encodeURIComponent(query),{redirect:'error',signal:AbortSignal.timeout(7000)});if(!r.ok)throw Error();const xml=(await r.text()).slice(0,300000);if(!/<rss\b/i.test(xml))throw Error();candidates.push(...searchResults(xml,company.name));checks.push({url:'https://www.bing.com/search',query,status:candidates.length?'checked_found':'checked_not_found'});
   for(const c of candidates.slice(0,2))try{const p=await fetchHtml(c.url,{fetcher,resolve});pages.push(p);checks.push({url:p.url,status:'checked_found',relation:'candidate'})}catch{checks.push({url:c.url,status:'access_failed'})}
  }catch{checks.push({url:'https://www.bing.com/search',query,status:'access_failed'})}
  if(!preferredCandidate(company,pages,candidates)&&discover)try{
   const found=await discover(company);candidates.push(...found);checks.push({url:'https://dashscope.aliyuncs.com/',status:found.length?'checked_found':'checked_not_found',provider:'bailian_beijing_public_search'});
   const fetched=await Promise.all(found.slice(0,3).map(async c=>{try{const p=await fetchHtml(c.url,{fetcher,resolve});checks.push({url:p.url,status:'checked_found',relation:'candidate'});return p}catch(e){checks.push({url:c.url,status:'access_failed',reason:String(e.message||'page_unavailable').slice(0,100)});return null}}));pages.push(...fetched.filter(Boolean));
  }catch(e){checks.push({url:'https://dashscope.aliyuncs.com/',status:'access_failed',reason:String(e.message||'search_unavailable').slice(0,100)})}
 }
 if(!domainMatched&&!publicSearchName(company.name))checks.push({url:'',status:'not_checked',reason:'登记名称无法明确作为公开公司标识；需补公司全称或官网，不外传疑似个人姓名'});
 if(!domainMatched&&pages.length){
  const preferred=preferredCandidate(company,pages,candidates),page=pages.find(p=>p.url===preferred?.url);
  if(page){const host=new URL(page.url).hostname,urls=[...page.html.matchAll(/<a[^>]+href=["']([^"'#]+)["']/gi)].map(m=>{try{return publicUrl(new URL(m[1],page.url).href)}catch{return null}}).filter(u=>u&&u.hostname===host&&/about|company|product|project|service|empresa|nosotros|servicio/i.test(u.pathname));
   const extra=[...new Set(urls.map(u=>u.href))].filter(url=>!pages.some(p=>p.url===url)).slice(0,2);
   const fetched=await Promise.all(extra.map(async url=>{try{const p=await fetchHtml(url,{fetcher,resolve});checks.push({url:p.url,status:'checked_found',relation:'candidate'});return p}catch{checks.push({url,status:'access_failed'});return null}}));pages.push(...fetched.filter(Boolean));
  }
 }
 return reportFromPages({company,pages,checks,candidates,now,domainMatched});
}
export function summaryText(report){
 const official=report.facts.filter(f=>f.verification==='official_self_report'),candidate=report.facts.filter(f=>f.verification==='public_candidate'),selected=report.candidates?.find(c=>c.selected),usable=official.length?official:candidate;
 const profile=usable.find(f=>f.field==='profile'),products=usable.find(f=>f.field==='products'),kind=usable.find(f=>f.field==='company_type'),employees=usable.find(f=>/^employee/.test(f.field));
 return [selected?`优先研究对象（候选）：${selected.title}；${selected.selection_basis.join('；')}。`:'',official.length?`官网披露（未作独立工商核验）：${(profile||official[0]).fact}`:candidate.length?`候选公司公开资料（与客户关联待确认）：${(profile||candidate[0]).fact}`:'本次未取得可采用的公开公司画像。',kind?`业务类型：${kind.value}`:'',products?products.fact:'',employees?employees.fact:'规模方面，本次未取得可核实的员工人数。',products&&!official.length?'合作方向（推测）须在主体确认后另行评估。':products?'合作方向（推测）：围绕上述品类询问供应合作、规格与采购计划；不代表客户已确认采购。':'合作方向：先核实客户询盘的产品、用途和采购计划。',depthSummary(report),`已保存${official.length}条官网披露、${candidate.length}条候选资料；独立核验${report.independently_verified_facts.length}条。`].filter(Boolean).join('\n');
}

export function privateClaimKind(inquiry){return ['email','website'].includes(inquiry.source)&&!/业务员导入|批量导入|Excel导入|登记记录/i.test(String(inquiry.original_message||''))?'customer_claim':'crm_record_unverified'}

export function companyResearchTarget(company,inquiries,identities){
 const names=[...new Set(identities.map(x=>x.company).filter(Boolean))],countries=[...new Set(inquiries.map(x=>String(x.target_country||'').trim()).filter(x=>x.length<=80&&/^[\p{L} .,'’/-]+$/u.test(x)))];
 const fromClaim=/待核实|待确认|未提供|unknown/i.test(company.name)&&names.length===1;
 return {fromClaim,target:{...company,name:fromClaim?names[0]:company.name,country:company.country||(countries.length===1?countries[0]:'')}};
}
// Use explicitly supplied company websites and related saved public sources as candidates.
// Never infer a website from an email address, or follow arbitrary mail/attachment links.
export function companyWebsiteCandidate(company,inquiries){
 const candidates=[];const add=(raw,origin)=>{try{const u=publicUrl(raw);if(/(^|\.)(facebook\.com|linkedin\.com|instagram\.com|youtube\.com|google\.com|bing\.com|aliyun\.com|alimail\.com)$/.test(u.hostname))return;candidates.push({domain:u.hostname,source:origin})}catch{}};
 for(const i of inquiries)for(const m of String(i.original_message||'').matchAll(/(?:^|\n)\s*(?:company[ _](?:website|domain)|website(?:[ _]url)?|官网|公司官网)\s*[:：]\s*(\S+)/gi))add(m[1].replace(/^http:\/\//i,'https://').replace(/[),.;，。；]+$/g,''),'customer_website_field');
 const explicit=[...new Map(candidates.map(c=>[c.domain,c])).values()];if(explicit.length===1)return explicit[0];if(explicit.length>1)return null;
 const words=tokens(company.name);
 for(const s of company.research_evidence_sources||[]){const url=typeof s==='string'?s:s.url||s.source_url||'';try{const u=publicUrl(url);if(words.some(w=>u.hostname.replace(/[-.]/g,'').includes(w)))add(u.origin,'saved_public_evidence')}catch{}}
 const saved=[...new Map(candidates.map(c=>[c.domain,c])).values()];return saved.length===1?saved[0]:null;
}
