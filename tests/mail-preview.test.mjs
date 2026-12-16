import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {previewDocument} from '../assets/mail-preview.mjs';
import {renderer} from '../scripts/mail-preview-renderer.mjs';
const signature='Alex\nSales',quote='\n\n------------------ 原始邮件 ------------------\nHello';
const body='Reply\n\nBest regards,\nAlex\nWONLY International Sales Team\nwww.wonlyglobal.com'+quote;
test('mail preview and current SMTP and scheduler HTML sources remain in sync',()=>{
 assert.equal(readFileSync('assets/mail-preview-renderer.mjs','utf8'),renderer());
 assert.ok(readFileSync('supabase/functions/_shared/wonly-logo.ts','utf8').includes(readFileSync('assets/wonly-gold.png').toString('base64')));
});
test('only immediate signature is rendered with the CID logo and bold first line before the quoted text',async()=>{
 const msg=await previewDocument({body,signature});
 assert.match(msg,/Reply<\/div><div style="font:14px\/1.6 Arial;.*width="190".*<strong>Alex<\/strong><br>Sales.*原始邮件/);
 assert.doesNotMatch(msg,/International Sales Team|cid:/);
 const signed=await previewDocument({body:'Reply\n\n'+signature+quote,signature});
 assert.doesNotMatch(signed,/<img/);
 assert.equal(signed.split('Alex').length,2);
});
test('scheduled mail previews the text actually queued, legacy logo only when untracked',async()=>{
 const doc=await previewDocument({body,signature,scheduled:true});
 assert.ok(doc.includes('Reply<br><br>Alex<br>Sales<br><br>'));
 assert.doesNotMatch(doc,/<img/);
 const team=await previewDocument({body,signature:'',scheduled:true});
 assert.match(team,/width="210"/);
 assert.doesNotMatch(team,/letter.foreverdoodle.com/);
});
test('untrusted markup is escaped, preview uses no real tracking URL, pixel or remote images',async()=>{
 for(const scheduled of [false,true]){
  const html=await previewDocument({body:'<img src="x"> https://www.wonlyglobal.com/door\n'+quote,scheduled,track:true,signature:''});
  assert.match(html,/&lt;img/);
  assert.match(html,/<a href="#">https:\/\/www.wonlyglobal.com\/door<\/a>/);
  assert.doesNotMatch(html,/<img|#preview-|mail-event/);
 }
});
test('both composers provide an isolated non-submit preview with no send or upload API',()=>{
 for(const page of ['index.html','grace.html']){
  const file=readFileSync(page,'utf8');
  assert.match(file,/id="preview-mail-compose" type="button"/);
  assert.match(file,/mail-preview.css\?v=/);
  assert.match(file,/import\("\.\/assets\/mail-preview.mjs\?v=/);
 }
 const module=readFileSync('assets/mail-preview.mjs','utf8');
 assert.match(module,/<iframe sandbox=""/);
 assert.doesNotMatch(module,/fetch\(|supabase|mail-event|\.invoke\(|\.rpc\(|\.submit\(|requestSubmit/);
});
