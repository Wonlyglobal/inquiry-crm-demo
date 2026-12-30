import vm from "node:vm";
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const html = await readFile(new URL("../index.html", import.meta.url), "utf8");

test("CRM startup has a CDN fallback and bounded dependency loading", () => {
  assert.match(html, /importWithTimeout/);
  assert.match(html, /esm\.sh\/@@?supabase|esm\.sh\/\@supabase/);
  assert.match(html, /cdn\.jsdelivr\.net\/npm\/\@supabase\/supabase-js/);
  assert.match(html, /unpkg\.com\/\@supabase\/supabase-js/);
  assert.match(html, /unpkg\.com\/\@supabase\/supabase-js@2\.57\.4\/dist\/umd\/supabase\.js/);
  assert.match(html, /Supabase 客户端加载失败/);
});

for (const entry of ["index.html", "grace.html"]) {
  test(entry + " waits for the original session and handles late success and failure", async () => {
    const source = await readFile(new URL("../" + entry, import.meta.url), "utf8");
    const start = source.indexOf("async function restoreLoginSession()");
    const end = source.indexOf("let session = null;", start);
    assert.ok(start > 0 && end > start);
    let fireHint, resolve, reject, retry, calls = 0, hidden = true, reloads = 0;
    const wait = {classList: {remove() { hidden = false; }, add() { hidden = true; }}};
    const reload = {
      addEventListener(event, fn) { retry = fn; },
      removeEventListener(event, fn) { if (retry === fn) retry = null; },
    };
    const ctx = vm.createContext({
      $: selector => selector === "#session-wait" ? wait : reload,
      location: {reload() { reloads++; }},
      supabase: {auth: {getSession() {
        calls++;
        return new Promise((ok, fail) => { resolve = ok; reject = fail; });
      }}},
      setTimeout(fn) { fireHint = fn; return 1; },
      clearTimeout() { fireHint = null; },
    });
    vm.runInContext(source.slice(start, end), ctx);
    const pending = ctx.restoreLoginSession();
    assert.ok(hidden);
    fireHint();
    assert.equal(hidden, false);
    const result = {data: {session: {user: {id: "synthetic"}}}};
    resolve(result);
    assert.equal(await pending, result);
    assert.ok(hidden && !fireHint && !retry);
    assert.equal(calls, 1);
    assert.equal(reloads, 0);
    const failed = ctx.restoreLoginSession();
    fireHint();
    retry();
    assert.equal(reloads, 1);
    assert.equal(reload.disabled, true);
    reject(new Error("synthetic failure"));
    await assert.rejects(failed, /synthetic failure/);
    assert.ok(hidden && !fireHint && !retry);
    assert.match(ctx.sessionFailureMessage({code:"session_expired"}), /已失效/);
    assert.match(ctx.sessionFailureMessage({status:429}), /频繁/);
    assert.match(ctx.sessionFailureMessage(new Error("PGRST116")), /未找到账号档案/);
    assert.doesNotMatch(ctx.sessionFailureMessage(new Error("private details")), /private details|检查网络/);
    assert.match(source, /const sessionResult = await restoreLoginSession\(\);/);
    assert.match(source, /恢复登录状态超时/);
    assert.doesNotMatch(source, /querySelector\('#boot'\)\.textContent=/);
    assert.doesNotMatch(source, /数据服务暂时无法连接，请检查网络后重试/);
  });
}

test("CRM startup retries transient profile failures without clearing a valid session", () => {
  assert.match(html, /const withTimeout = \(promise, timeoutMs, message\)/);
  assert.match(html, /async function loadProfileWithRetry\(user, attempts = 3\)/);
  assert.match(html, /await loadProfileWithRetry\(session\.user\)/);
  assert.match(html, /preservedSessionFailure = true/);
  assert.match(html, /登录状态仍保留，账号资料暂时加载失败/);
  assert.match(html, /id="session-retry"/);
  assert.match(html, /无需再次输入密码/);
});

test("CRM startup only clears sessions for permanent disabled or missing profiles", () => {
  assert.match(html, /permanentProfileFailure = \/管理员禁用\|PGRST116\|0 rows\/i/);
  assert.match(html, /withTimeout\(supabase\.auth\.signOut\(\), 5000, "登录状态清理超时"\)/);
});

test("CRM startup converts unexpected bootstrap errors into a reloadable state", () => {
  assert.match(html, /const showBootFailure = \(message = "页面初始化失败，请刷新后重试"\)/);
  assert.match(html, /window\.addEventListener\("error"/);
  assert.match(html, /window\.addEventListener\("unhandledrejection"/);
  assert.match(html, /CRM 暂时无法打开/);
});
