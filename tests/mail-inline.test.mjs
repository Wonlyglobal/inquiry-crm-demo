import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {prepareInline,marker,checkSizes,imageFormat,maxBytes} from '../supabase/functions/_shared/mail-inline.mjs';
import {previewDocument} from '../assets/mail-preview.mjs';
import {signedParts,finishHtml,plainHtml} from '../assets/mail-signature.mjs';
import {decorateMail} from '../assets/mail-preview-renderer.mjs';
const png=readFileSync('assets/wonly-gold.png').toString('base64');
const gif='R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==';
const body='Hola, <img src="x">\nhttps://www.wonlyglobal.com/product'+marker+'¡Feliz Navidad!'+marker+'\n---------- 原始邮件 ----------\nHello';
test('CID images retain order through signature, tracking, reply and offline preview',async()=>{
 for(const track of [false,true])for(const signature of ['Example Rep\nSales','']){
  const images=[png,gif], inline=prepareInline(body,images);
  const parts=signedParts(body,signature);
  const tracked=await decorateMail(inline.separate(parts.core),'#test-',async k=>k);
  assert.deepEqual(Object.values(tracked.links),['https://www.wonlyglobal.com/product']);
  const html=inline.render(finishHtml(track?tracked.content:plainHtml(parts.core),parts,'logo'));
  assert.doesNotMatch(html,/【正文插图】|<img src="x"|;base64/);
  assert.equal(inline.plain(parts.text).split('[图片]').length,3);
  assert.deepEqual(inline.attachments.map(f=>f.content),images);
  assert.deepEqual(inline.attachments.map(f=>f.contentType),['image/png','image/gif']);
  const [a,b]=inline.attachments.map(f=>{
   assert.equal(f.contentDisposition,'inline');
   assert.equal(f.encoding,'base64');
   assert.ok(html.includes('cid:'+f.cid));
   return html.indexOf('cid:'+f.cid);
  });
  assert.ok(a<html.indexOf('¡Feliz')&&b>html.indexOf('¡Feliz')&&b<html.indexOf('原始邮件'));
  const doc=await previewDocument({body,images,signature,track});
  assert.ok(doc.includes('data:image/gif;base64,'+gif));
  assert.ok(doc.includes('data:image/png;base64,'+png));
  assert.doesNotMatch(doc,/cid:|<img src="x"|【正文插图】|mail-event/);
 }
});
test('fail closed on missing images, markup, mismatched type, size, count and lost placeholders',()=>{
 for(const input of ['data:image/png;base64,'+png,'invalid"',btoa('<svg onload="x">'),null,{path:'file:///tmp/a'}])
  assert.throws(()=>imageFormat(input));
 assert.throws(()=>prepareInline(marker));
 assert.throws(()=>prepareInline('',[gif]));
 assert.throws(()=>prepareInline(marker.repeat(11),Array(11).fill(gif)));
 assert.throws(()=>checkSizes(1,maxBytes+1));
 assert.throws(()=>prepareInline(marker+'x'.repeat(50000),[gif]));
 assert.throws(()=>prepareInline(marker,[gif]).render('missing'));
 assert.equal(prepareInline('plain').render('plain'),'plain');
});
test('same validation and rendering on both pages and edge, no inline bytes in scheduled RPC',()=>{
 const read=f=>readFileSync(f,'utf8');
 assert.equal(read('assets/mail-inline.mjs'),read('supabase/functions/_shared/mail-inline.mjs'));
 for(const file of ['index.html','grace.html']){
  const s=read(file);
  assert.match(s,/data-insert-picture/);
  assert.match(s,/inline_images:images/);
  assert.match(s,/pictureVersion===mailPictures.version/);
  assert.doesNotMatch(s.split('supabase.rpc(bundle?"schedule_mail_with_files"')[1].split('button.disabled=false')[0],/inline_images/);
 }
 const edge=read('supabase/functions/mailbox-compose-send/index.ts');
 assert.match(edge,/inline\.render\(finishHtml/);
 assert.match(edge,/inline\.plain\(parts.text\)/);
 assert.match(edge,/inline\.bytes\)>50\*1024\*1024/);
 assert.match(edge,/\.\.\.inline.attachments/);
});
