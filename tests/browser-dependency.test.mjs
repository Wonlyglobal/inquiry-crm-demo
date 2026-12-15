import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {createHash} from 'node:crypto';import vm from 'node:vm';
import {loadBrowserScript} from '../assets/browser-dependency.mjs';
function fakeDoc(callback){const removed=[];let script;return {removed,get script(){return script},createElement(){script={remove(){removed.push(script)}};return script},head:{appendChild(node){callback(node)}}}}
test('local SDK script resolves once, checks client API and clears handlers',async()=>{const client={createClient(){}};let checks=0;const doc=fakeDoc(s=>queueMicrotask(()=>s.onload()));assert.equal(await loadBrowserScript('/fixed.js',{document:doc,select:()=>{checks++;return client}}),client);assert.equal(checks,1);assert.equal(doc.script.onload,null);assert.equal(doc.script.onerror,null);assert.equal(doc.removed.length,0)});
test('failed, timed-out or malformed dependencies reject and remove script instead of stalling',async()=>{const failed=fakeDoc(s=>queueMicrotask(()=>s.onerror()));await assert.rejects(()=>loadBrowserScript('/fixed.js',{document:failed}),/无法读取/);assert.equal(failed.removed.length,1);const malformed=fakeDoc(s=>queueMicrotask(()=>s.onload()));await assert.rejects(()=>loadBrowserScript('/fixed.js',{document:malformed,select:()=>null}),/未就绪/);const stalled=fakeDoc(()=>{});await assert.rejects(()=>loadBrowserScript('/fixed.js',{document:stalled,timeoutMs:5}),/超时/);assert.equal(stalled.script.onload,null)});
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
test('startup tries the exact same-origin SDK before external CDNs and never raw unresolved package modules',()=>{assert.ok(html.indexOf('loadBrowserScript("./assets/vendor/supabase-2.57.4.js"')<html.indexOf('importWithTimeout("https://esm.sh'));assert.match(html,/<script src="\.\/assets\/vendor\/lucide-0.468.0.min.js" defer><\/script>/);assert.doesNotMatch(html,/importWithTimeout\("https:\/\/unpkg.com[^"\n]*dist\/module/);assert.ok(html.indexOf('window.crmBoot=')<html.indexOf('<script type="module">'))});
test('vendored browser dependencies retain verified official fixed-version bytes',()=>{for(const [file,sha] of [['supabase-2.57.4.js','7e94b62086deecef8c0ba3b38f514e2a1944ff6c81d92fb3ff967828c406c38f'],['lucide-0.468.0.min.js','3411692820cb8d47543f69496aa25fd603a358f4498046f41c508a5a3342210e']]){assert.equal(createHash('sha256').update(readFileSync(new URL('../assets/vendor/'+file,import.meta.url))).digest('hex'),sha)}});
function guard(){let errorHandler,timer;const box={classList:{contains:()=>false},replaceChildren(){this.children=[]},querySelector:()=>null,append(child){this.children.push(child)}};const createElement=()=>({append(...children){this.children=children}});const context=vm.createContext({window:{addEventListener:(name,fn)=>errorHandler=fn},document:{querySelector:()=>box,createElement},location:{href:'https://crm.example.test/',origin:'https://crm.example.test',pathname:'/',reload(){}},URL,setTimeout:fn=>{timer=fn;return 1},clearTimeout(){}});const start=html.indexOf('      // This guard runs'),end=html.indexOf('    </script>',start);vm.runInContext(html.slice(start,end),context);return {context,box,event:e=>errorHandler(e),timeout:()=>timer()}}
test('pre-module startup guard surfaces missing modules, ignores optional assets and never inserts error HTML',()=>{const g=guard();g.event({target:{tagName:'IMG'}});assert.equal(g.box.children,undefined);g.event({target:{tagName:'SCRIPT',type:'module'}});assert.match(g.box.children[0].children[2].textContent,/page_resource/);const evil='<img src=x onerror=alert(1)>';const xss=guard();xss.context.window.crmBoot.fail('application',evil);assert.equal(xss.box.children[0].children[1].textContent,evil);g.context.window.crmBoot.fail('application');assert.match(g.box.children[0].children[2].textContent,/page_resource/)});
test('completed startup ignores later failures and the timeout has a safe actionable message',()=>{const g=guard();g.context.window.crmBoot.stage('session');g.timeout();assert.match(g.box.children[0].children[2].textContent,/恢复登录状态/);const done=guard();done.context.window.crmBoot.ready();done.event({filename:'https://crm.example.test/'});done.timeout();assert.equal(done.box.children,undefined)});
test('optional web fonts do not block first paint and the local auth script can load early',()=>{
 const font=html.match(/<link[^>]*fonts\.googleapis\.com[^>]*>/)?.[0];
 assert.match(font,/media="print"/);
 assert.match(font,/this\.media='all'/);
 assert.match(html,/<link rel="preload" as="script" href="\.\/assets\/vendor\/supabase-2\.57\.4\.js"/);
});

test('import reader shares preloading, retries a slow first load once and recovers from two failures',async()=>{
 for(const name of ['index.html','grace.html']){
  const page=readFileSync(new URL('../'+name,import.meta.url),'utf8');
  const code=page.slice(page.indexOf('let customerImportXlsxPromise'),page.indexOf('function addImportRecycleForm'));
  let attempts=0;
  const xlsx={read(){},utils:{sheet_to_json(){}}};
  const context=vm.createContext({window:{},loadBrowserScript:async(url,options)=>{
   assert.equal(url,'./assets/vendor/xlsx-0.20.3.full.min.js');
   assert.equal(options.timeoutMs,20000);
   attempts++;
   if(attempts<4)throw Error('timeout');
   context.window.XLSX=xlsx;
   return options.select();
  }});
  vm.runInContext(code,context);
  const pending=context.loadCustomerImportXlsx();
  assert.equal(pending,context.loadCustomerImportXlsx());
  await assert.rejects(pending,/重试/);
  assert.equal(attempts,2);
  assert.equal(await context.loadCustomerImportXlsx(),xlsx);
  assert.equal(await context.loadCustomerImportXlsx(),xlsx);
  assert.equal(attempts,4);
 }
});
