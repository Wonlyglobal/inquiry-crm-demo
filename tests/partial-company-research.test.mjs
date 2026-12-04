import test from 'node:test';import assert from 'node:assert/strict';
import {publicUrl,publicIp,fetchHtml,matchesCompany,searchResults,collectResearch,reportFromPages,summaryText,privateClaimKind,publicSearchName,companyResearchTarget,companyWebsiteCandidate,preferredCandidate} from '../supabase/functions/company-research-partial/research.mjs';
import {needsResearch,runResearchBatch,reportCounts,researchOne,workingResearchFields,fillWorkingResearchFields} from '../assets/partial-company-research-ui.mjs';
const company={id:'one',name:'Example Hardware Ltd',domain:'example.com',country:'UK'};
const html='<title>Example Hardware</title><meta name="description" content="Example Hardware supplies residential doors and architectural hardware in the United Kingdom."><a href="/about">About</a>';
test('company fetch rejects providers, credentials, local addresses and redirect SSRF',async()=>{
 for(const u of ['http://example.com','https://127.0.0.1','https://[::1]','https://user:pass@example.com','https://gmail.com','https://x.web3forms.com','https://example.com:8888'])assert.throws(()=>publicUrl(u));
 for(const ip of ['127.0.0.1','10.1.1.1','100.64.1.1','192.168.1.3','169.254.169.254','::1','224.1.1.1'])assert.equal(publicIp(ip),false);
 let fetched=0;await assert.rejects(()=>fetchHtml('example.com',{resolve:async()=>['10.0.0.1'],fetcher:async()=>{fetched++;}}));assert.equal(fetched,0);
 await assert.rejects(()=>fetchHtml('example.com',{fetcher:async()=>new Response(null,{status:302,headers:{location:'https://127.0.0.1'}})}));
});
test('short names require actual name tokens and generic search matches are excluded',()=>{
 assert.equal(matchesCompany('MSB Company','Money Services Business (MSB) registration'),false); // Generic financial acronyms are not company identities
 assert.equal(matchesCompany('Example Hardware Ltd','Example Door Supplies'),false);
 assert.deepEqual(searchResults('<rss><item><title>FinCEN registration</title><link>https://example.com/</link><description>Money services businesses</description></item></rss>','MSB Company'),[]);
});
test('partial website findings survive independent checks and employee gaps',async()=>{
 const seen=[];const r=await collectResearch(company,{now:'2026-12-02T05:00:00Z',fetcher:async url=>{seen.push(url);return new Response(html,{headers:{'content-type':'text/html'}})}});
 assert.equal(r.status,'partial');assert.ok(r.facts.length);assert.ok(r.facts.every(f=>f.verification==='official_self_report'));assert.equal(r.independently_verified_facts.length,0);assert.ok(r.gaps.some(g=>g.field==='employees'));assert.ok(seen.includes('https://example.com/about'));assert.ok(!seen.some(u=>u.includes('bing')));assert.match(summaryText(r),/独立核验0条/);
});
test('missing website searches quoted company and country; opened candidates never become confirmed identity',async()=>{
 const seen=[];const r=await collectResearch({...company,domain:''},{fetcher:async url=>{seen.push(url);return String(url).includes('bing.com')?new Response('<rss><item><title>Example Hardware</title><link>https://example.com/</link><description>Example Hardware suppliers UK</description></item></rss>'):new Response(html,{headers:{'content-type':'text/html'}})}});
 assert.match(decodeURIComponent(seen[0]),/"Example Hardware Ltd" UK/);assert.equal(r.status,'company_match_required');assert.ok(r.facts.length);assert.ok(r.facts.every(f=>f.verification==='public_candidate'));assert.equal(reportCounts(r).official,0);
});
test('employee extraction ignores unrelated orders and preserves only explicit organization disclosure',()=>{
 let r=reportFromPages({company,pages:[{url:'https://example.com/',html:html+'<p>Our order is 2400 doors, for 50 buildings.</p>'}],domainMatched:true});assert.ok(!r.facts.some(f=>/^employee/.test(f.field)));
 r=reportFromPages({company,pages:[{url:'https://example.com/',html:html+'<script type="application/ld+json">{"@type":"Organization","name":"Example Hardware","numberOfEmployees":{"minValue":11,"maxValue":50}}</script>'}],domainMatched:true});assert.ok(r.facts.some(f=>f.field==='employee_range'&&f.min===11&&f.max===50&&f.event_date===null));
});
test('failed pages retain actual failure and matching gaps without inventing business',async()=>{
 const r=await collectResearch(company,{fetcher:async()=>{throw Error('offline')}});assert.equal(r.facts.length,0);assert.equal(r.source_checks.length,2);assert.ok(r.source_checks.every(x=>x.status==='access_failed'));assert.match(summaryText(r),/未取得/);
});
test('batch isolates failures, confirms persisted response, preserves scope and can stop',async()=>{
 const seen=[],saved=[],client={functions:{invoke:async(fn,{body})=>{seen.push([fn,body]);return body.company_id==='bad'?{error:{message:'down'}}:{data:{readback_verified:true,company_id:body.company_id,report:{facts:[]}}}}}};
 const results=await runResearchBatch({client,companies:[{id:'one'},{id:'bad'},{id:'two'}],wait:async()=>{},onSaved:async c=>saved.push(c.id)});
 assert.deepEqual(results.map(r=>r.status),['saved','failed','saved']);assert.deepEqual(saved,['one','two']);assert.ok(seen.every(([fn,body])=>fn==='company-research-partial'&&Object.keys(body).join()==='company_id'));
 assert.equal(needsResearch({ai_summary:'manual',main_business:'manual'}),false);assert.equal(needsResearch({ai_summary:''}),true);assert.equal(needsResearch({research_sales_brief:{public_research:{schema:'partial-research-v1',facts:[{fact:'candidate'}]}}}),false);assert.equal(needsResearch({research_sales_brief:{public_research:{facts:[{verification:'public_candidate'}]}}}),true);assert.equal(needsResearch({research_sales_brief:{public_research:{schema:'partial-research-v1',facts:[]}}}),true);
});

// Shared runtime copy stays byte-identical to the client parser; the deployed bundle stays inside functions/.
test('server and UI company-claim parsers use the same rules',async()=>{const {readFile}=await import('node:fs/promises');assert.equal(await readFile(new URL('../assets/mail-company-identity.mjs',import.meta.url),'utf8'),await readFile(new URL('../supabase/functions/_shared/mail-company-identity.mjs',import.meta.url),'utf8'))});

test('website scripts, templates and comments cannot become extracted paragraph facts',()=>{const contaminated=html+'<script>const template="<p>";let n={__proto__:null};const a=()=>{};</script><p>Example Hardware supplies quality architectural hardware and interior doors.</p><template><p>Invisible template text is not evidence.</p></template><!-- <p>Comment text is not evidence.</p> -->';const r=reportFromPages({company,pages:[{url:'https://example.com/',html:contaminated}],domainMatched:true});assert.ok(r.facts.some(f=>f.fact.includes('interior doors')));assert.ok(!r.facts.some(f=>/__proto__|=>|Invisible template|Comment text/.test(f.fact)))});

test('internal lead registration is not misrepresented as a customer email claim',()=>{assert.equal(privateClaimKind({source:'manual',original_message:'Door locks and handles'}),'crm_record_unverified');assert.equal(privateClaimKind({source:'email',original_message:'We are Synthetic Hardware Ltd.'}),'customer_claim');assert.equal(privateClaimKind({source:'website',original_message:'Company: Synthetic Hardware'}),'customer_claim');assert.equal(privateClaimKind({source:'email',original_message:'业务员导入登记记录'}),'crm_record_unverified')});

test('a person registered in the company-name field is not sent to public search',async()=>{assert.equal(publicSearchName('John Doe'),false);assert.equal(publicSearchName('Example Hardware Ltd'),true);assert.equal(publicSearchName('Schumacher Inovação e Desenvolvimento'),true);assert.equal(publicSearchName('Puertas y Cerraduras D-inox'),true);let calls=0;const r=await collectResearch({name:'John Doe',domain:'',country:'UK'},{fetcher:async()=>{calls++;throw Error()}});assert.equal(calls,0);assert.ok(r.source_checks.some(x=>x.status==='not_checked'))});

test('inquiry country constrains company search without overwriting registered identity',()=>{const c={name:'MSB Company',country:'',domain:''};const {target,fromClaim}=companyResearchTarget(c,[{target_country:'沙特阿拉伯'}],[]);assert.equal(target.country,'沙特阿拉伯');assert.equal(c.country,'');assert.equal(fromClaim,false);assert.equal(companyResearchTarget(c,[{target_country:'john@example.com'}],[]).target.country,'');assert.equal(companyResearchTarget(c,[{target_country:'UK'},{target_country:'US'}],[]).target.country,'')});

test('explicit company website is used as a candidate without treating sender email as a domain',()=>{const c={name:'Synthetic Hardware'};assert.deepEqual(companyWebsiteCandidate(c,[{original_message:'Website: https://hardware.example.org/'}]),{domain:'hardware.example.org',source:'customer_website_field'});assert.equal(companyWebsiteCandidate(c,[{original_message:'Email: person@private.example.org'}]),null);assert.equal(companyWebsiteCandidate(c,[{original_message:'Website: https://one.example.org/\nWebsite: https://two.example.org/'}]),null);assert.equal(companyWebsiteCandidate({...c,research_evidence_sources:[{url:'https://synthetichardware.example.org/about'}]},[]).source,'saved_public_evidence')});

test('short company acronyms keep business suffix checks and single person names stay private',()=>{assert.equal(matchesCompany('MSB Company','MSB Holding Saudi Arabia'),true);assert.equal(matchesCompany('MSB Company','Money Services Business (MSB) registration'),false);assert.equal(publicSearchName('Hassan'),false);assert.equal(publicSearchName('Ryan'),false);assert.equal(publicSearchName('MSB'),true)});

test('gateway resource failures remain actionable without exposing response bodies',async()=>{
 const client={functions:{invoke:async()=>({error:{context:{status:546,clone:()=>({json:async()=>({code:'WORKER_LIMIT',message:'PRIVATE body'})})}}})}};
 await assert.rejects(()=>researchOne(client,'synthetic'),/HTTP 546.*WORKER_LIMIT/);
 client.functions.invoke=async()=>({error:{context:{status:500,clone:()=>({json:async()=>({message:'PRIVATE body'})})}}});
 await assert.rejects(()=>researchOne(client,'synthetic'),/HTTP 500/);
});

test('preferred candidate uses retrieved name/region evidence and never combines different company domains',()=>{
 const pages=[{url:'https://wrong.example/',html:'<title>Example Hardware</title><p>Example Hardware supplies wooden doors to another market.</p>'},{url:'https://uk.example/',html:'<title>Example Hardware UK</title><p>Example Hardware UK is a distributor of smart locks and door hardware.</p>'}];
 const r=reportFromPages({company:{...company,domain:''},pages});assert.equal(r.candidates[0].url,'https://uk.example/');assert.equal(r.candidates[0].selected,true);assert.ok(r.facts.every(f=>f.source_url==='https://uk.example/'&&f.verification==='public_candidate'));assert.deepEqual(r.independently_verified_facts,[]);assert.match(summaryText(r),/合作方向（推测）/);assert.ok(!r.facts.some(f=>/^employee/.test(f.field)));
 const working=workingResearchFields({...r,summary:summaryText(r)});assert.match(working.type,/候选资料/);assert.match(working.likelyNeeds,/推测/);const nodes=new Map();const query=id=>{if(!nodes.has(id))nodes.set(id,{value:id.endsWith('-business')?'manual business':''});return nodes.get(id)};fillWorkingResearchFields(query,{...r,summary:summaryText(r)});assert.equal(query('#detail-research-business').value,'manual business');assert.match(query('#detail-research-likely-needs').value,/推测/);
 assert.equal(preferredCandidate(company,[{url:'https://unrelated.example/',html:'<title>Completely Different Corporation</title>'}]),null);
});

test('Spanish construction evidence fills a Chinese candidate business type without claiming demand',()=>{
 const company={name:'CISA',country:'Lima, Perú',domain:''},r=reportFromPages({company,pages:[{url:'https://cisa.example/',html:'<title>CISA Ingeniería y Construcción</title><p>CISA es una empresa especializada como contratista general en Lima, Perú para proyectos de ingeniería y construcción.</p>'}]});assert.ok(r.facts.some(f=>f.field==='company_type'&&f.value.includes('承包商')&&f.verification==='public_candidate'));assert.match(summaryText(r),/工程\/施工服务/);assert.ok(r.candidates[0].selection_basis.includes('页面提及登记国家'));
});

test('business paragraph is extracted even when generic description and headings precede it',()=>{const r=reportFromPages({company:{name:'CISA',country:'Lima, Perú'},pages:[{url:'https://cisa.example/',html:'<title>CISA Ingeniería</title><meta name="description" content="Trayectoria y valores de la empresa CISA de Lima."><p>Más de veinte años desarrollando proyectos integrales.</p><h2>Especialistas en proyectos integrales</h2><p>CISA es una empresa especializada como contratista general en Lima, Perú.</p>'}]});assert.ok(r.facts.some(f=>f.field==='company_type'&&f.value.includes('承包商')));});

 test('ambiguous acronym ignores unrelated countries instead of filling an agency',()=>{
 const report=reportFromPages({company:{name:'CISA',country:'Lima, Perú'},pages:[{url:'https://cisa.gov/',html:'<title>CISA</title><p>Cybersecurity and Infrastructure Security Agency United States government.</p>'}]});
 assert.equal(report.facts.length,0);
 });
