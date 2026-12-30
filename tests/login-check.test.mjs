import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";

const source = readFileSync(new URL("../login-check.html", import.meta.url),"utf8");
const script = source.split("<script>")[1].split("</script>")[0].replace(/runChecks\(\);\s*$/,"");
function fixture(overrides={}) {
  const storage=new Map([["preexisting","untouched"]]);
  const nodes={}, calls=[];
  const context=vm.createContext({
    document:{getElementById(id){return nodes[id]??={dataset:{},addEventListener(){}};}},
    localStorage:{setItem:(k,v)=>storage.set(k,v),getItem:k=>storage.get(k),removeItem:k=>storage.delete(k)},
    navigator:{locks:{query:async()=>({held:[]})}},
    fetch:async(url,opts)=>{
      calls.push([url,opts]);
      if(url.startsWith("./index.html"))return new Response('<div id="session-reload"></div> function restoreLoginSession()');
      if(url.startsWith("./assets/"))return new Response("signInWithPassword createClient");
      return new Response(null,{status:401,headers:{"content-type":"application/json"}});
    },
    AbortController,clearTimeout,setTimeout,...overrides
  });
  vm.runInContext(script,context);
  return {context,nodes,storage,calls};
}
test("self-check limits requests to public files and credentialless HEAD; retries don't overlap",async()=>{
  const {context,nodes,storage,calls}=fixture();
  const run=context.runChecks();
  assert.equal(nodes.retry.disabled,true);
  await context.runChecks();
  await run;
  assert.equal(calls.length,4);
  assert.equal(nodes.retry.disabled,false);
  assert.deepEqual([...storage],[["preexisting","untouched"]]);
  for(const [url,opts] of calls) {
    assert.equal(opts.credentials,"omit");
    assert.equal(opts.referrerPolicy,"no-referrer");
    assert.equal(opts.redirect,"error");
    assert.equal(opts.body,undefined);
    assert.equal(opts.headers,undefined);
    if(url.startsWith("https:")){
      assert.equal(opts.method,"HEAD");
      assert.ok(["/auth/v1/health","/rest/v1/profiles?select=id&limit=0"].includes(url.slice(new URL(url).origin.length)));
    }else assert.equal(opts.method,"GET");
  }
  assert.equal(nodes.summary.textContent,"基础连接正常");
  assert.doesNotMatch(script,/sendBeacon|sessionStorage|document\.cookie|navigator\.userAgent|\.innerHTML|locks\.request/);
  assert.doesNotMatch(source,/<input|<form/);
});
test("old pages, blocked storage and gateway failures are distinguished without leaking raw errors",async()=>{
  const {context,nodes}=fixture({
    localStorage:{setItem(){throw Error("private details")},removeItem(){}},
    fetch:async url=>{
      if(url.startsWith("./index"))return new Response('<form id="login-form">');
      if(url.includes("/auth/"))throw Error("private details");
      return new Response(null,{status:503});
    },
    navigator:{}
  });
  await context.runChecks();
  assert.match(nodes.page.textContent,/旧版/);
  assert.equal(nodes.auth.textContent,"连接失败");
  assert.equal(nodes.data.dataset.state,"warn");
  assert.equal(nodes.store.textContent,"不可用");
  assert.equal(nodes.lock.dataset.state,"skip");
  assert.doesNotMatch(JSON.stringify(nodes),/private details/);
  assert.equal(nodes.retry.disabled,false);
});
test("busy lock is read only, timeouts release controls, and a later check can succeed",async()=>{
  let busy=true;
  const {context,nodes}=fixture({
    navigator:{locks:{query:async()=>({held:busy?[{name:"lock:sb-plhverjihjilnuhlhlxi-auth-token"}]:[]})}},
    setTimeout:(fn,ms)=>setTimeout(fn,ms===1500?0:50)
  });
  const fetch=context.fetch;
  context.fetch=()=>new Promise(()=>{});
  await context.runChecks();
  assert.equal(nodes.auth.textContent,"超时");
  assert.equal(nodes.lock.dataset.state,"warn");
  assert.equal(nodes.retry.disabled,false);
  busy=false;
  context.fetch=fetch;
  await context.runChecks();
  assert.equal(nodes.summary.textContent,"基础连接正常");
  assert.equal(nodes.lock.dataset.state,"ok");
});
