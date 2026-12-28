// Same-site research only. Dates belong to the page, never a guessed purchase date.
const sections=[
 /about|company|empresa|nosotros|somos|societe|quem-somos|关于|简介/,
 /product|solution|service|catalog|produit|produto|servicio|产品/,
 /project|portfolio|proyecto|obra|projet|案例|工程/,
 /news|press|noticia|actualit|novidad|novedad|新闻|动态/,
 /dealer|distribut|tienda|store|location|branch|showroom|经销|网点/,
 /supplier|import|procurement|proveedor|fornecedor|certific|quality|采购|认证/
];
export function choosePages(urls,base,limit=6){
 const links=Array.from(new Set(urls.filter(u=>u&&u.href!==base&&u.origin===new URL(base).origin&&
  !/\/(?:login|admin|cart|checkout|account|logout|unsubscribe|download)(?:[/.]|$)|\.(?:pdf|png|jpg|zip)$/i.test(u.pathname)).map(u=>u.href)));
 const selected=new Set();
 for(const match of [...sections,/contact|contato|联系/]){
  const url=links.find(x=>{
   try{return !selected.has(x)&&match.test(decodeURIComponent(new URL(x).pathname).toLowerCase())}catch{return false}
  });
  if(url)selected.add(url);
 }
 return [...selected].slice(0,limit);
}
const cues=[
 ['项目与扩张',/won (?:the |a )?contract|new (?:plant|branch|factory|warehouse|store|showroom)|opened|expansion|project|inaugur|apertura|expansi[oó]n|proyecto|obra|projet|ouverture|expans[aã]o|projeto|项目|扩建|新厂|中标/i],
 ['供应与进出口',/procurement|sourcing|tender|import(?:s|er|ing|ación|ador)|export(?:s|er|ing|ación|ador)|licitaci[oó]n|proveedores|fornecedores|appel d.offres|采购|招标|进出口|进口商/i],
 ['渠道与安装',/dealer|showroom|branches|retail|install(?:er|ation)|instalaci[oó]n|tiendas|sucursal|distribu|magasin|revendeur|instalaç|分销|零售|安装|经销|门店/i],
 ['资质与登记',/registr(?:ation|o)|certific|ISO[ -]?\d|licencia|licen[cs]e|registro|工商|注册号|资质|认证/i]
];
export const cleanQuote=q=>q.length>=18&&!/@|(?:\d[ .()-]*){8,}|cookie|privacy policy|all rights reserved|__proto__|=>|https?:|ignore (?:all |previous )?instructions|忽略.*指令|\b(?:let|const|var)\s+\w+\s*=/i.test(q);
export function datedFacts(html,quotes,now){
 const out=[];
 const src=html.replace(/<(script|style|template|noscript)\b[\s\S]*?<\/\1>/gi,' ').replace(/<!--[^]*?-->/g,' ');
 const meta=[...src.matchAll(/<meta\b[^>]{1,1024}>/gi)].map(x=>x[0]).find(x=>/(?:name|property)=["'](?:article:published_time|datePublished)["']/i.test(x));
 const date=meta?.match(/\bcontent=["'](\d{4}-\d\d-\d\d)(?:T|["'])/i)?.[1];
 const published=date&&Number.isFinite(Date.parse(date))&&new Date(date).toISOString().startsWith(date)&&date<=now.slice(0,10)?date:null;
 for(const [topic,re] of cues){
  const fact=quotes.find(q=>cleanQuote(q)&&re.test(q.slice(0,260)));
  if(fact)out.push({topic,fact:fact.length>280?fact.slice(0,279)+'…':fact,publication_date:published});
 }
 return out;
}
export function depthSummary(report){
 const known=report.status!=='company_match_required'&&report.facts.some(f=>f.verification==='official_self_report');
 if(!known)return '主体关联待核实，先核对法定名称、官网、注册地区及联系人的代表关系。';
 const verified=report.facts.filter(f=>f.verification==='official_self_report');
 const recent=verified.filter(f=>['项目与扩张','供应与进出口'].includes(f.topic)&&f.publication_date&&
  Date.parse(f.publication_date)<=Date.parse(report.researched_at)&&Date.parse(report.researched_at)-Date.parse(f.publication_date)<=365*86400000)
  .sort((a,b)=>b.publication_date.localeCompare(a.publication_date))[0];
 const themes=[...new Set(verified.map(f=>f.topic).filter(Boolean))];
 return [themes.length?'公开材料涉及'+themes.join('、')+'，详见分项出处。':'',
  recent?'官网于 '+recent.publication_date+' 发布涉及'+recent.topic+'的内容。发布日期不能证明项目启动时间或采购计划。':'尚无经核实的近期采购、项目或扩张信号。',
  '先确认联系人职责、项目用途与采购时间。'].filter(Boolean).join('\n');
}
// Protect the human-reviewed summary, PDF binding and prior checks when refreshing public evidence.
export function prepareRefresh(company,report,generated){
 const brief=company.research_sales_brief||{},prior=brief.public_research;
 const reviewed=brief.sync_version?.summary||(/^(候选企业，身份待核实|企业背调\n)/.test(prior?.summary||'')?prior.summary:null);
 if(prior?.facts?.length&&!report.facts.length)throw Error('未取得新证据，保留上次报告');
 if(prior?.facts?.some(x=>x.verification==='official_self_report')&&!report.facts.some(x=>x.verification==='official_self_report'))
  throw Error('既有官网与本次证据不一致，请先核对主体');
 if(reviewed){
  if(!prior||!['name','country','domain'].every(k=>(prior.company_registered?.[k]||'')===(company[k]||''))||
     (report.status==='company_match_required')!==(prior.status==='company_match_required')||
     reviewed!==prior.summary)throw Error('资料已核对，请先复核主体和总结版本');
  const existing=Array.isArray(prior.source_checks)?prior.source_checks:[];
  const seen=new Set(report.source_checks.map(c=>c.url+'|'+c.status));
  report.source_checks.push(...existing.filter(c=>!seen.has(c.url+'|'+c.status)));
  report.summary=reviewed;
 }else report.summary=generated;
 return report;
}
