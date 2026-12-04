import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {publicBodyExcerpts,summaryPageLinks,publicResearchPages} from '../supabase/functions/_shared/website-public-excerpts.mjs';
import {websiteEvidence,websiteSummaryBody,checkedWebsiteSummary} from '../supabase/functions/_shared/website-english-policy.mjs';
import {signalFieldText} from '../assets/website-english-signals.mjs';
test('fresh service and property paragraphs become bounded public evidence while forms and contact text do not',()=>{
 const html='<nav><p>Navigation that should not become research evidence.</p></nav><p>Ofrecemos intermediacion inmobiliaria y venta de propiedades residenciales en Lima.</p><p>Contact contact@example.com for details about our property services.</p><form><p>Private inquiry details should never be copied to evidence.</p></form>';
 const excerpts=publicBodyExcerpts(html);assert.equal(excerpts.some(x=>x.includes('Private inquiry')),false);
 const evidence=websiteEvidence([{url:'https://example.com/',title:'Real estate',excerpts}],'https://example.com/','now');
 assert.ok(evidence.some(x=>x.quote.includes('inmobiliaria')));assert.ok(!JSON.stringify(evidence).includes('contact@example.com'));
});
test('research reuses only same-site public source URLs, never saved facts or customer claims as model input',()=>{
 const company={research_sales_brief:{public_research:{facts:[{verification:'official_self_report',source_url:'https://example.com/inmuebles',fact:'PRIVATE CRM NOTE'},{verification:'customer_claim',source_url:'https://example.com/venta'},{verification:'official_self_report',source_url:'https://evil.example/properties'},{verification:'official_self_report',source_url:'https://example.com/venta?token=secret'}]}}};
 assert.deepEqual(publicResearchPages(company,'https://example.com/'),['https://example.com/inmuebles']);
 const links=summaryPageLinks('<a href="/nosotros">About</a><a href="/departamentos">Apartments</a><a href="https://evil.example/venta">No</a>','https://example.com/',company);
 assert.deepEqual(links,['https://example.com/inmuebles','https://example.com/nosotros','https://example.com/departamentos']);
 assert.ok(!JSON.stringify(links).includes('PRIVATE'));
});
test('evidence budget leaves room for supporting property pages instead of homepage monopolizing all excerpts',()=>{
 const pages=Array.from({length:5},(_,p)=>({url:'https://example.com/page'+p,title:'Page '+p,excerpts:Array.from({length:12},(_,i)=>`Public property business description ${p}-${i}`)}));
 const evidence=websiteEvidence(pages,'https://example.com/','now');assert.equal(evidence.length,20);assert.equal(new Set(evidence.map(x=>x.source_url)).size,5);
});
test('service scope and real-estate applications are supported without manufacturing or purchase claims',()=>{
 const evidence=websiteEvidence([{url:'https://example.com/',excerpts:['La inmobiliaria ofrece venta y alquiler de departamentos residenciales.']}],'https://example.com/','now');
 const body=websiteSummaryBody(evidence);assert.match(body.messages[0].content,/principal services/);assert.match(body.messages[0].content,/NOT evidence of construction work/);
 const payload={choices:[{finish_reason:'stop',message:{content:JSON.stringify({seo:[{summary:'The website offers residential property sales and leasing services.',evidence_ids:['E1']}],projects:[{kind:'application',summary:'The website positions its services for residential apartments, not a confirmed procurement project.',evidence_ids:['E1']}]})}}]};
 assert.equal(checkedWebsiteSummary(payload,evidence,{inputHash:'h',generatedAt:'now'}).seo[0].kind,'category');
});
test('UI distinguishes ungenerated summary from retrieved public-information gaps and refreshes after partial research',()=>{
 assert.equal(signalFieldText([],'seo'),'摘要尚未生成');assert.match(signalFieldText([{kind:'gap',name:'English gap'}],'seo'),/已读取官网/);
 const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');assert.match(html,/fillWorkingResearchFields\(\$,result.report\);\s*if\(\$\("#detail-research-domain"\).value.trim\(\)\)await refreshEnglishWebsiteSummary/);
 assert.match(html,/generation_failed:"英文摘要生成或校验失败"/);
 assert.doesNotMatch(html,/!company.research_sales_brief\?\.public_research&&!shouldRefreshResearch/);
});

test('English summaries retain Latin proper-name meaning without rejecting harmless accents',()=>{
 const evidence=[{id:'E1',quote:'CISA Inmobiliaria Perú ofrece servicios inmobiliarios.',source_url:'https://example.com/',accessed_at:'now'}];
 const payload={choices:[{finish_reason:'stop',message:{content:JSON.stringify({seo:[{summary:'The website offers real estate services in Perú.',evidence_ids:['E1']}],projects:[]})}}]};
 assert.equal(checkedWebsiteSummary(payload,evidence,{inputHash:'h',generatedAt:'now'}).seo[0].name,'The website offers real estate services in Peru.');
});
test('one format correction is audited and quota checked, without sending failed output back to the model',async()=>{
 const {generateWebsiteSummary,WEBSITE_SIGNALS_POLICY}=await import('../supabase/functions/_shared/website-english-policy.mjs');
 const evidence=[{id:'E1',quote:'Public property brokerage services.',source_url:'https://example.com/',accessed_at:'now'}];let calls=0,limits=0;const audits=[];
 const result=await generateWebsiteSummary({evidence,policy:WEBSITE_SIGNALS_POLICY,key:'synthetic',hash:async()=> 'h',limited:async()=>{limits++;return false},audit:async(a,d)=>audits.push([a,d]),provider:async body=>{calls++;assert.ok(!JSON.stringify(body).includes('PRIVATE FAILED OUTPUT'));return {choices:[{finish_reason:'stop',message:{content:calls===1?'PRIVATE FAILED OUTPUT':JSON.stringify({seo:[{summary:'The website offers property brokerage services.',evidence_ids:['E1']}],projects:[]})}}]}}});
 assert.equal(result.status,'ready');assert.equal(calls,2);assert.equal(limits,2);assert.equal(audits.filter(([a])=>a==='website_english_summary_requested').length,2);assert.equal(audits.find(([a])=>a==='website_english_summary_failed')[1].error_class,'summary_invalid_json');assert.ok(!JSON.stringify(audits).includes('PRIVATE FAILED OUTPUT'));
});

test('explicit property taxonomy fills application positioning without inventing an active project',async()=>{
 const {publicPropertyApplication}=await import('../supabase/functions/_shared/website-public-excerpts.mjs');
 const evidence=[{id:'E1',quote:'TIPO DE PROPIEDAD Todos los tipos Casa Departamento Local Oficina Terreno',source_url:'https://example.com/propiedades/',accessed_at:'now'}];
 const application=publicPropertyApplication(evidence);assert.match(application.summary,/houses, apartments, commercial premises, offices, land/);assert.match(application.summary,/no active development or procurement project is confirmed/);
 assert.equal(publicPropertyApplication([{id:'x',quote:'Our office is located in Lima.'}]),null);
 assert.equal(publicPropertyApplication([{id:'x',quote:'TIPO DE PROPIEDAD Todos los tipos'}]),null);
 const payload={choices:[{finish_reason:'stop',message:{content:JSON.stringify({seo:[],projects:[]})}}]};
 const result=checkedWebsiteSummary(payload,evidence,{inputHash:'h',generatedAt:'now'});assert.equal(result.projects[0].kind,'application');assert.equal(result.projects[0].evidence[0].quote,evidence[0].quote);
});
