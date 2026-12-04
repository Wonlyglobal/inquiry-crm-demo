import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {stripTypeScriptTypes} from 'node:module';
import vm from 'node:vm';
import {websiteEvidence,generateWebsiteSummary} from '../supabase/functions/_shared/website-english-policy.mjs';
import {publicBodyExcerpts,summaryPageLinks} from '../supabase/functions/_shared/website-public-excerpts.mjs';
import {publicMarketQuery,PUBLIC_PRODUCT_TERMS} from '../assets/outreach-research-plan.mjs';
const source=stripTypeScriptTypes((await readFile(new URL('../supabase/functions/company-website-images/index.ts',import.meta.url),'utf8')).replace(/^import .*;\n/gm,''));
async function harness({loggedIn=true,visible=true,policyOn=false,summaryOnly=false,formal=true,discover=false,searchFails=false,saveFails=false,readbackFails=false}={}){
 let handler,savedAttempt;const requests=[],providerCalls=[],audits=[];
 const client={auth:{getUser:async()=>({data:{user:loggedIn?{id:'actor'}:null}})},from:table=>({select(){return this},eq(){return this},gte:async()=>({count:0,error:null}),insert:async record=>{audits.push(record);if(table==='inquiry_research_attempts'){if(saveFails)return {error:{message:'denied'}};savedAttempt=record;}return {error:null}},single:async()=>table==='inquiry_research_attempts'?{data:readbackFails?null:savedAttempt}:table==='profiles'?{data:{id:'actor',active:true,is_test_data:false,data_environment:formal?'production':'simulation'}}:visible?{data:{id:'inquiry'}}:{data:null,error:{message:'denied'}}})};
 vm.runInNewContext(source,{Deno:{env:{get:key=>policyOn?(key==='WEBSITE_ENGLISH_SUMMARY_POLICY'?'public-website-evidence-en-v1':key==='DASHSCOPE_API_KEY'?'synthetic':''):''},serve:fn=>{handler=fn}},withReadOnlyGuard:fn=>fn,createClient:()=>client,publicMarketQuery,PUBLIC_PRODUCT_TERMS,websiteEvidence,generateWebsiteSummary,publicBodyExcerpts,summaryPageLinks,crypto:globalThis.crypto,TextEncoder,TextDecoder,providerJson:async(url,body)=>{providerCalls.push({url,body});return {choices:[{finish_reason:'stop',message:{content:JSON.stringify({seo:[{summary:'The website highlights steel entrance doors.',evidence_ids:['E1','E2']}],projects:[]})}}]}},CHAT_URL:'https://provider.invalid',URL,Response,AbortSignal,fetch:async(url)=>{
 const u=String(url);requests.push(u);
 if(u.includes("www.bing.com"))return searchFails?new Response("blocked",{status:503}):new Response('<rss><item><title>MSB official candidate</title><link>https://msb.example.org/about</link><description>Riyadh business profile</description></item></rss>');
 if(u.includes('news.google.com'))return new Response('<rss><item><title>Construction market update</title><link>https://example.org/news</link><pubDate>Wed, 28 Oct 2026 00:00:00 GMT</pubDate></item></rss>');
 const links=['about','products/wood','products/fire','products/copper','products/steel'];
 return new Response('<title>Steel doors</title><meta name="description" content="Steel entrance doors">'+(u==='https://example.com/'?links.map(x=>'<a href="/'+x+'">Page</a>').join(''):''),{headers:{'Content-Type':'text/html'}});
 }});
 const response=await handler(new Request('https://service.invalid/',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({inquiry_id:'inquiry',...(discover?{action:'discover_company',location:'Riyadh, Saudi Arabia'}:{}),website:'https://example.com/',company_name:discover?'MSB Company':'Example',focus_category:'steel_door',market_code:'BY',summary_only:summaryOnly})}));
 return {response,requests,providerCalls,audits,data:await response.json()};
}
test('handler prioritizes requested product pages and returns bounded title leads separately',async()=>{
 const {response,requests,data}=await harness();assert.equal(response.status,200);
 assert.equal(requests[1],'https://example.com/products/steel');assert.equal(data.website_evidence.length,5);
 assert.equal(data.market_headlines.length,1);assert.match(data.market_limits,/未读取/);
 assert.ok(requests.some(x=>x.includes('q=Belarus%20steel%20doors')));
 assert.equal(Object.hasOwn(data,'product_facts'),false);
});
test('unauthenticated or invisible inquiry never triggers public retrieval',async()=>{
 for(const options of [{loggedIn:false},{visible:false}]){const {response,requests}=await harness(options);assert.ok(response.status>=400);assert.equal(requests.length,0)}
});

test('summary-only uses only public evidence after RLS and audit, without optional news retrieval',async()=>{const {response,requests,providerCalls,audits,data}=await harness({policyOn:true,summaryOnly:true});assert.equal(response.status,200);assert.equal(providerCalls.length,1);assert.equal(requests.some(u=>u.includes('news.google')),false);assert.equal(data.english_summary.status,'ready');assert.equal(data.seo_focus_categories[0],'The website highlights steel entrance doors.');assert.equal(audits.length,2);assert.ok(!JSON.stringify(providerCalls).includes('inquiry_id'));});
test('non-production profiles cannot retrieve website or call model',async()=>{const result=await harness({policyOn:true,formal:false});assert.ok(result.response.status>=400);assert.equal(result.requests.length,0);assert.equal(result.providerCalls.length,0)});

test('no-domain discovery returns unverified candidates without fetching them or sending raw email',async()=>{
 const {response,requests,data,providerCalls}=await harness({discover:true});assert.equal(response.status,200);assert.equal(data.status,'completed');assert.equal(data.saved,true);assert.ok(data.record_id);assert.equal(data.candidates.length,1);assert.equal(data.candidates[0].verification,'search_lead_unverified');assert.equal(data.verification,'company_match_required');assert.equal(requests.length,1);assert.equal(providerCalls.length,0);assert.equal(new URL(requests[0]).searchParams.get('q'),'MSB Company Riyadh, Saudi Arabia');
});
test('discovery authorization failure performs no search; outage cannot claim no company exists',async()=>{
 for(const options of [{loggedIn:false},{visible:false},{formal:false}]){const r=await harness({...options,discover:true});assert.ok(r.response.status>=400);assert.equal(r.requests.length,0)}
 const r=await harness({discover:true,searchFails:true});assert.equal(r.data.status,'unavailable');assert.equal(r.data.candidates.length,0);
});

test('search result never claims saved when persistence or scoped readback fails',async()=>{
 for(const option of [{saveFails:true},{readbackFails:true}]){const r=await harness({...option,discover:true});assert.ok(r.response.status>=400);assert.equal(r.data.saved,undefined);assert.match(r.data.error,/保存失败|回读未确认/)}
});
