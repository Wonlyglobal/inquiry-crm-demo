import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const text=path=>readFileSync(path,'utf8');

test('both composers load the same shared controls and signature module',()=>{
 const versions=['index.html','grace.html'].map(file=>{
  const html=text(file);
  const controls=html.match(/assets\/crm-inputs\.css\?v=[^"]+/)?.[0];
  const notes=html.match(/assets\/mail-notes\.mjs\?v=[^"]+/)?.[0];
  assert.ok(controls && notes);
  assert.match(html,/<input[^>]+id="mail-track"[^>]+class="crm-switch"/);
  return [controls,notes];
 });
 assert.deepEqual(versions[0],versions[1]);
});

test('signature editor keeps styled, non-submit actions and accessible feedback',()=>{
 const js=text('assets/mail-notes.mjs'),css=text('assets/crm-inputs.css');
 assert.match(js,/class="crm-control-actions"/);
 assert.match(js,/<button type="button" class="primary" data-save>/);
 assert.match(js,/<button type="button" class="secondary" data-clear>/);
 assert.match(js,/aria-describedby="signature-tip signature-feedback"/);
 assert.match(js,/id="signature-feedback" data-feedback role="status"/);
 assert.match(css,/\.crm-control-actions button:focus-visible/);
 assert.match(css,/@container signature[^{]+\{[\s\S]*\.crm-control-actions button/);
});
