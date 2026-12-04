// Read only fresh, public website text. Saved research contributes URLs, never CRM facts or mail.
const pagePath=/product|catalog|solution|project|about|company|empresa|producto|puerta|door|lock|service|servicio|nosotros|propiedad|inmueble|departamento|vivienda|alquiler|venta|portfolio|proyecto/i;
export function publicResearchPages(company,website){
 const base=new URL(website),facts=company?.research_sales_brief?.public_research?.facts;
 return [...new Set((Array.isArray(facts)?facts:[]).filter(f=>f.verification==='official_self_report').map(f=>f.source_url).filter(url=>{
  try{const u=new URL(url);return u.origin===base.origin&&!u.username&&!u.password&&!u.search&&!u.hash&&pagePath.test(u.pathname)}catch{return false}
 }))].slice(0,4);
}
export function summaryPageLinks(html,website,company){
 const base=new URL(website),links=[];
 for(const m of String(html).matchAll(/<a\b[^>]*\bhref=["']([^"'#]+)["']/gi)){
  try{const u=new URL(m[1].replace(/&amp;/g,'&'),base);if(u.origin===base.origin&&!u.username&&!u.password&&!u.search&&!u.hash&&pagePath.test(u.pathname))links.push(u.href)}catch{}
 }
 return [...new Set([...publicResearchPages(company,website),...links])].filter(u=>u!==base.href).slice(0,16);
}
export function publicBodyExcerpts(html){
 const cleaned=String(html).slice(0,900000).replace(/<(script|style|noscript|form|nav|footer|header)\b[^>]*>[\s\S]*?<\/\1>/gi,' ');
 const texts=[];
 for(const m of cleaned.matchAll(/<(?:p|li|h[4-6])\b[^>]*>([\s\S]*?)<\/(?:p|li|h[4-6])>/gi)){
  const text=m[1].replace(/<[^>]+>/g,' ').replace(/&nbsp;|&#160;/g,' ').replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/\s+/g,' ').trim();
  if(text.length>=30&&text.length<=480&&!texts.includes(text))texts.push(text);
  if(texts.length>=12)break;
 }
 return texts;
}

// An explicit property-type taxonomy is application positioning, never a project or purchase claim.
export function publicPropertyApplication(evidence){
 const refs=(evidence||[]).filter(e=>/tipo(?:s)? de propiedad|property types|tipos de inmueble/i.test(e.quote||'')).slice(0,2);
 if(!refs.length)return null;
 const text=refs.map(e=>e.quote).join(' ').normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase();
 const labels=[[/\bcasas?\b|\bhouses?\b/,'houses'],[/\bdepartamentos?\b|\bapartamentos?\b|\bapartments?\b/,'apartments'],[/\blocal(?:es)?\b|commercial premises/,'commercial premises'],[/\boficinas?\b|\boffices?\b/,'offices'],[/\bterrenos?\b|\bland\b/,'land']].filter(([pattern])=>pattern.test(text)).map(([,label])=>label);
 if(!labels.length)return null;
 return {summary:'Website application positioning: real-estate services for '+labels.join(', ')+'; no active development or procurement project is confirmed.',evidence_ids:refs.slice(0,2).map(e=>e.id),kind:'application'};
}
