import test from "node:test";
import vm from "node:vm";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const html = await readFile(new URL("../index.html", import.meta.url), "utf8");

test("editing login credentials clears stale authentication feedback", () => {
  assert.match(html, /\["login-email", "login-password"\]\.forEach/);
  assert.match(html, /addEventListener\("input"/);
  assert.match(html, /errorBox\.textContent = ""/);
  assert.match(html, /errorBox\.style\.removeProperty\("color"\)/);
});

test("login feedback distinguishes credentials, throttling, and connectivity failures", () => {
  assert.match(html, /function formatLoginError\(error\)/);
  assert.match(html, /invalid_credentials/);
  assert.match(html, /登录尝试过于频繁，请稍后再试/);
  assert.match(html, /认证服务暂时无法连接，请检查网络后重试/);
  assert.match(html, /登录失败，请稍后重试；如持续出现请联系管理员/);
});

test("login submission always re-enables the submit button", () => {
  assert.match(html, /finally \{\s*btn\.disabled = false;/);
});

test("a transient profile fetch failure preserves the authenticated session", () => {
  assert.match(html, /await loadProfileWithRetry\(data\.user\)/);
  assert.match(html, /else showSessionRetry\(\);/);
  assert.match(html, /登录状态仍保留，账号资料暂时加载失败/);
  assert.match(html, /if \(permanentProfileFailure\) await supabase\.auth\.signOut\(\)/);
});

for (const page of ["index.html", "grace.html"]) {
  test(`${page} normalizes only the login email, preserving password case`, async () => {
    const source = await readFile(new URL(`../${page}`, import.meta.url), "utf8");
    assert.match(source, /email: \$\("#login-email"\)\.value\.trim\(\)\.toLowerCase\(\)/);
    assert.match(source, /password: \$\("#login-password"\)\.value,/);
  });
}

for (const page of ["index.html", "grace.html"]) {
  test(page + " retries only the profile, starts access checks concurrently and opens once", async () => {
    const source = await readFile(new URL("../" + page, import.meta.url), "utf8");
    const fragment = source.slice(source.indexOf("async function readLoginProfile"), source.indexOf("async function loadMyRiskControls"));
    const user = { id: "sales" };
    let attempts = 0, opened = 0;
    const checks = [], pending = [], signals = [];
    const waitForCheck = name => () => new Promise(resolve => {
      checks.push(name);
      pending.push(resolve);
    });
    const query = {
      select() { return this; }, eq() { return this; },
      abortSignal(signal) { signals.push(signal); return this; },
      single() { return ++attempts === 1 ? { error: new Error("temporary") } : { data: { ...user, active: true } }; },
    };
    const noop = () => {};
    const context = vm.createContext({
      AbortController, setTimeout: fn => fn(), withTimeout: async value => value,
      supabase: { from: () => query }, profile: null, clearOutreachBoard: noop, clearOperations: noop,
      clearCompetitors: noop, clearUsagePage: noop, emptyMemberWorkspace: () => ({}),
      $: () => ({removeAttribute: noop}), showApp: () => opened++,
      loadMemberCreationWorkspace: waitForCheck("member"), loadCustomerImportWorkspace: waitForCheck("import"),
      loadGraceMemberAccess: waitForCheck("grace"),
    });
    vm.runInContext(fragment, context);
    const run = context.loadProfileWithRetry(user);
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(checks, ["member", "import", "grace"]);
    assert.ok(signals[0].aborted && !signals[1].aborted);
    assert.equal(opened, 0);
    pending.forEach(resolve => resolve());
    await run;
    assert.equal(opened, 1);
    assert.equal(attempts, 2);
    query.single = () => ({ error: { code: "PGRST116" } });
    await assert.rejects(context.loadProfileWithRetry(user), /PGRST116/);
    assert.equal(signals.length, 3);
    assert.equal(opened, 1);
  });
}
