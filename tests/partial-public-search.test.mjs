import test from 'node:test';import assert from 'node:assert/strict';
import {publicSearchBody,searchedCandidates,publicCompanySearch,PUBLIC_SEARCH_POLICY} from '../supabase/functions/company-research-partial/public-search.mjs';
import {matchesCompany,searchCompanyLabel,collectResearch} from '../supabase/functions/company-research-partial/research.mjs';
test('provider body contains exactly public identifiers and enforces actual network-search usage',()=>{
 const b=publicSearchBody({id:'PRIVATE_ID',name:'Colombo Net Solutions (CNS)',country:'Sri Lanka',original_message:'PRIVATE BODY',email:'private@example.org'});const txt=JSON.stringify(b);for(const v of ['PRIVATE_ID','PRIVATE BODY','private@example.org'])assert.ok(!txt.includes(v));assert.deepEqual(JSON.parse(b.input.messages[1].content),{company_name:'Colombo Net Solutions',country:'Sri Lanka'});assert.equal(b.parameters.enable_search,true);assert.equal(b.parameters.search_options.forced_search,true);
 assert.throws(()=>searchedCandidates({choices:[{finish_reason:'stop',message:{content:'{"candidates":[{"url":"https://invented.example.org"}]}'}}]}),/not_confirmed/);
 assert.throws(()=>publicSearchBody({name:'John Doe',country:'UK'}));
});
test('aliases and internal notes do not contaminate the public company name',()=>{assert.equal(searchCompanyLabel('Colombo Net Solutions (CNS)'),'Colombo Net Solutions');assert.equal(searchCompanyLabel('Unidos General Trading LLC 产品里面有智能锁'),'Unidos General Trading LLC');assert.equal(matchesCompany('Colombo Net Solutions (CNS)','Colombo Net Solutions Pvt Ltd'),true)});
test('new provider gate, pre-audit and returned URLs are bounded',async()=>{
 let called=0;const provider=async()=>{called++;return {output:{search_info:{search_results:[{title:'Official',url:'https://cns.lk/'},{title:'bad',url:'https://127.0.0.1/'}]}},usage:{plugins:{search:{count:1}}}}};;
 await assert.rejects(()=>publicCompanySearch({company:{name:'Colombo Net Solutions',country:'Sri Lanka'},policy:'other',key:'synthetic',provider,audit:async()=>{}}));assert.equal(called,0);
 await assert.rejects(()=>publicCompanySearch({company:{name:'Colombo Net Solutions',country:'Sri Lanka'},policy:PUBLIC_SEARCH_POLICY,key:'synthetic',provider,audit:async()=>{throw Error('audit')}}));assert.equal(called,0);
 const seen=[];const out=await publicCompanySearch({company:{name:'Colombo Net Solutions',country:'Sri Lanka'},policy:PUBLIC_SEARCH_POLICY,key:'synthetic',provider,audit:async x=>seen.push(x)});assert.equal(out.length,1);assert.equal(out[0].url,'https://cns.lk/');assert.equal(seen.length,2);
});
test('provider candidates are read as pages and never adopted as independently verified facts',async()=>{
 const r=await collectResearch({name:'Colombo Net Solutions (CNS)',country:'Sri Lanka',domain:''},{discover:async()=>[{title:'CNS',url:'https://cns.lk/'}],fetcher:async url=>String(url).includes('bing')?new Response('<rss></rss>'):new Response('<title>Colombo Net Solutions</title><p>Colombo Net Solutions provides networking and access control services in Sri Lanka.</p>',{headers:{'content-type':'text/html'}})});
 assert.ok(r.facts.length);assert.ok(r.facts.every(f=>f.verification==='public_candidate'));assert.equal(r.independently_verified_facts.length,0);
});

test('business qualifiers prevent unrelated same-name brands from becoming company evidence',()=>{
 assert.equal(searchCompanyLabel('Lumin (Aluminium Doors & Windows)'),'Lumin Aluminium Doors & Windows');
 assert.equal(matchesCompany('Lumin (Aluminium Doors & Windows)','Lumin creates premium men skincare products'),false);
 assert.equal(matchesCompany('Lumin (Aluminium Doors & Windows)','Lumin PDF agreement drafting sidekick'),false);
 assert.equal(matchesCompany('Lumin (Aluminium Doors & Windows)','Lumin Aluminium Doors & Windows Sri Lanka'),true);
 assert.deepEqual(JSON.parse(publicSearchBody({name:'Lumin (Aluminium Doors & Windows)',country:'Sri Lanka'}).input.messages[1].content),{company_name:'Lumin Aluminium Doors & Windows',country:'Sri Lanka'});
});
