import {signedParts,scheduledParts,signatureHtml,finishHtml,plainHtml} from '../assets/mail-signature.mjs';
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
test('one identical signed footer for immediate, scheduled, pre-signed and quoted mail',async()=>{
 const sig='WONLY GROUP\n\nAlex 🌻\nSales\nEmail: alex@example.org\nwww.wonlyglobal.com';
 for(const track of [false,true])for(const scheduled of [false,true]){
  const msg=await previewDocument({body,signature:sig,track,scheduled});
  assert.match(msg,/width="190".*src="data:image\/png;base64,.*<strong>WONLY GROUP<\/strong><br><br>Alex 🌻/);
  assert.match(msg,/href="mailto:alex@example.org"/);
  assert.match(msg,/href="https:\/\/www.wonlyglobal.com\/"/);
  assert.doesNotMatch(msg,/International Sales Team|cid:|mail-event/);
  const signed=signedParts(body,sig);
  const saved=scheduledParts({body_text:signed.text,signature_chars:Array.from(sig).length});
  assert.deepEqual(saved,signed);
  assert.equal(await previewDocument({body:signed.text,signature:sig,track,scheduled}),msg);
  assert.equal(msg.split('<img').length,2);
  assert.ok(msg.indexOf('Alex')<msg.indexOf('原始邮件'));
 }
});
test('editor and both transports use the same signature HTML and embedded image',()=>{
 const shared=readFileSync('supabase/functions/_shared/mail-signature.mjs','utf8');
 for(const dir of ['assets','mail-sync/src','supabase/functions/mail-sync-worker/runtime']){
  assert.equal(readFileSync(dir+'/mail-signature.mjs','utf8'),shared);
  if(dir!=='assets')assert.equal(readFileSync(dir+'/wonly-logo.mjs','utf8'),readFileSync('supabase/functions/_shared/wonly-logo.ts','utf8'));
 }
 const parts=signedParts(body,signature);
 const content=finishHtml(plainHtml(parts.core),parts,'demo');
 assert.ok(content.includes(signatureHtml(signature,'cid:demo')));
 assert.equal(scheduledParts({body_text:body}).signature,'');
 assert.throws(()=>scheduledParts({body_text:'abc',signature_chars:42}));
});
test('no untrusted HTML, unsafe protocols or injected attributes',()=>{
 const markup=signatureHtml('<a> javascript:alert(42)\nhttps://user:pass@example.org\nwww.example.org/a?one=1&two=2.\nAlex+1@example.org','cid:test');
 assert.equal((markup.match(/href=/g)||[]).length,2);
 assert.match(markup,/href="https:\/\/www.example.org\/a\?one=1&amp;two=2"/);
 assert.match(markup,/href="mailto:Alex\+1@example.org"/);
 assert.doesNotMatch(markup,/<a>|href="javascript:|href="https:\/\/user/);
});
test('legacy untracked scheduled mail retains the existing team logo',async()=>{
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
 assert.match(module,/<iframe sandbox="allow-popups allow-popups-to-escape-sandbox"/);
 assert.doesNotMatch(module,/fetch\(|supabase|mail-event|\.invoke\(|\.rpc\(|\.submit\(|requestSubmit/);
});
