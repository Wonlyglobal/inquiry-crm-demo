import test from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';import vm from 'node:vm';
for(const file of ['index.html','grace.html'])test(file+' keeps real public research alive beyond ordinary save timeout',async()=>{
 const html=await readFile(new URL('../'+file,import.meta.url),'utf8');const source=html.slice(html.indexOf('async function resilientFetch('),html.indexOf('async function edgeFunctionErrorMessage('));const waits=[];
 const context=vm.createContext({crmReadOnly:false,Request,Response,AbortController,AbortSignal,fetch:async()=>new Response('{}',{headers:{'Content-Type':'application/json'}}),setTimeout:(_fn,ms)=>{waits.push(ms);return 1},clearTimeout:()=>{}});vm.runInContext(source,context);
 for(const [url,method] of [['https://example.org/functions/v1/company-research-partial','POST'],['https://example.org/rest/v1/rpc/save_note','POST'],['https://example.org/rest/v1/companies','GET'],['https://example.org/functions/v1/inquiry-qualification-ai','POST']])await context.resilientFetch(url,{method});
 assert.deepEqual(waits,[150000,20000,12000,60000]);
});
