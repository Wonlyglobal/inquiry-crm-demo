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
  assert.doesNotMatch(s.split('supabase.rpc(pictureId?"schedule_mail_with_pictures"')[1].split('button.disabled=false')[0],/inline_images/);
 }
 const edge=read('supabase/functions/mailbox-compose-send/index.ts');
 assert.match(edge,/inline\.render\(finishHtml/);
 assert.match(edge,/inline\.plain\(parts.text\)/);
 assert.match(edge,/inline\.bytes\)>50\*1024\*1024/);
 assert.match(edge,/\.\.\.inline.attachments/);
});

import {scheduledPictures,clearRetiredPictures} from '../mail-sync/src/mail-pictures.mjs';
import {scheduledParts} from '../mail-sync/src/mail-signature.mjs';
import {prepareScheduledTracking} from '../mail-sync/src/scheduled-tracking.mjs';

test('scheduled worker embeds private images in order, separate from signature and tracking',async()=>{
 const db={
  rpc(name,args){assert.equal(name,'sending_picture_set');assert.deepEqual(args,{job_id:'job'});return {data:'set'}},
  storage:{from(name){assert.equal(name,'mail-files');return {download(path){
   assert.equal(path,'inline/set');return {data:new Blob([JSON.stringify([gif,png])])};
  }}}},
  from(){return this},insert(){return this},select(){return this},single(){return {data:{id:'event'}}}
 };
 for(const signature of ['','Test\nSales'])for(const track of [true,false]){
  const job={id:'job',body_text:signedParts(body,signature).text,signature_chars:signature.length,track_interactions:track};
  const parts=scheduledParts(job),pictures=await scheduledPictures(db,job);
  const event=await prepareScheduledTracking(db,{...job,body_text:pictures.separate(parts.core)},{id:'box'},'https://example.org');
  const html=pictures.render(finishHtml(event?.content||plainHtml(parts.core),parts,'logo'));
  assert.equal(html.includes('mail-event/'),track);
  assert.equal(html.includes('cid:logo'),!!signature);
  assert.equal((html.match(/cid:/g)||[]).length,signature?3:2);
  assert.deepEqual(pictures.attachments.map(a=>a.content),[gif,png]);
  assert.doesNotMatch(html,/【正文插图】|data:image/);
  assert.doesNotMatch(pictures.plain(job.body_text),/【正文插图】/);
  const preview=await previewDocument({body,signature,scheduled:'later',track,images:[gif,png]});
  assert.ok(preview.includes('data:image/gif;base64,'+gif));
 }
 for(const file of ['mail-pictures.mjs','mail-inline.mjs','index.mjs']){
  assert.equal(readFileSync('mail-sync/src/'+file,'utf8'),readFileSync('supabase/functions/mail-sync-worker/runtime/'+file,'utf8'));
 }
 assert.equal(readFileSync('mail-sync/src/mail-inline.mjs','utf8'),readFileSync('assets/mail-inline.mjs','utf8'));
});
test('scheduled delivery rejects missing and malformed objects without logging image data',async()=>{
 assert.equal((await scheduledPictures(null,{body_text:'ordinary'})).attachments.length,0);
 const job={id:'job',body_text:marker};
 await assert.rejects(scheduledPictures({rpc:()=>({data:null})},job),/未发送/);
 for(const result of [{error:true},{data:new Blob(['private content'])},{data:new Blob(['[]'])}]){
  const db={rpc:()=>({data:'set'}),storage:{from:()=>({download:()=>result})}};
  await assert.rejects(scheduledPictures(db,job),e=>/未发送/.test(e.message)&&!e.message.includes('private'));
 }
});
test('cleanup only confirms storage deletion after success',async()=>{
 let removed=false,fail=true;
 const db={rpc(name,args){
  if(name==='retire_mail_pictures')return {data:['old']};
  assert.equal(name,'finish_mail_picture_cleanup');assert.deepEqual(args,{removed:['old']});removed=true;return {};
 },storage:{from:()=>({remove(paths){assert.deepEqual(paths,['inline/old']);return {error:fail}}})}};
 await assert.rejects(clearRetiredPictures(db));assert.ok(!removed);
 fail=false;await clearRetiredPictures(db);assert.ok(removed);
});
