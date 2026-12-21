import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {mailCriteria,rankCatalog,planFiles,stageFiles,uploadFile,MB} from '../assets/mail-files.mjs';
import {prepareFiles,activateFiles,redactMailFiles,clearExpiredFiles} from '../mail-sync/src/mail-files.mjs';
const local=size=>({name:'Catalog.pdf',size:size*MB,slice:(start,end)=>({start,end})});
const asset={name:'图册.pdf',id:'library1',sizeBytes:110*MB};
const client={auth:{getSession:async()=>({data:{session:{access_token:'mock'}}})}};
test('direct delivery, compression fallback and explicit or scheduled links',async()=>{
 assert.equal((await planFiles([local(50)],[],false,false,7)).linked,false);
 assert.equal((await planFiles([local(1)],[],true,false,7)).linked,true);
 assert.equal((await planFiles([local(1)],[],false,true,30)).linked,true);
 const smaller=await planFiles([local(100)],[],false,false,30,async()=>[local(4)]);
 assert.equal(smaller.linked,false);
 assert.equal(smaller.files[0].size,4*MB);
 await assert.rejects(planFiles([local(90)],[],false,false,90,async()=>[local(80)]),/物料库/);
 await assert.rejects(planFiles([local(120)],[],false,false,30),/物料库/);
 assert.equal((await planFiles([],[asset],false,false,30)).linked,true);
 await assert.rejects(planFiles([],[asset],true,false,90),/30 天/);
 await assert.rejects(planFiles([local(4096)],[asset],false,false,7),/4 GB/);
 await assert.rejects(planFiles(Array(101).fill(local(1)),[],false,false,7),/100/);
 await assert.rejects(planFiles([{name:'bad.exe',size:1}],[],false,false,7),/不支持/);
 await assert.rejects(planFiles([],[],false,false,0),/有效期/);
});
test('120 MiB PDF uses 6 MiB chunks and a confirmed offset after a lost response',async()=>{
 let offset=0,patches=0,head=0,last=0;
 const response=headers=>({ok:true,headers:new Headers(headers)});
 await uploadFile(client,local(120),'bundle/file',n=>last=n,async(url,{method,body,headers})=>{
  if(method==='POST')return response({Location:url+'/test'});
  if(method==='HEAD'){head++;return response({'Upload-Offset':offset})}
  assert.equal(method,'PATCH');
  assert.equal(headers['Upload-Offset'],String(offset));
  assert.equal(body.start,offset);
  offset+=6*MB;
  assert.equal(body.end,offset);
  if(++patches===5)throw Error('lost');
  return response({'Upload-Offset':offset});
 });
 assert.deepEqual([last,patches,head],[120*MB,20,1]);
 await assert.rejects(uploadFile(client,local(120),'a/b',()=>{},async()=>response({Location:'https://example.org/upload'})),/地址异常/);
});
test('library files are transferred by ID, never base64; direct files skip staging',async()=>{
 const plan=await planFiles([],[asset],true,false,30);
 const store={rpc:async(name,p)=>{
  assert.equal(name,'start_mail_files');
  assert.equal(p.items[0].material,asset.id);
  return {data:{bundle:'b',files:[{id:'f'}]}};
 },functions:{invoke:async(name,{body})=>{
  assert.equal(name,'material-library');
  assert.deepEqual(body,{action:'stage-mail-file',file_id:'f'});
  return {data:{ready:true}};
 }}};
 assert.equal(await stageFiles(store,plan,()=>{},()=>true),'b');
 await assert.rejects(stageFiles(store,plan,()=>{},()=>false),/变化/);
 assert.equal(await stageFiles({}, {linked:false}),null);
});
test('safe links in both MIME alternatives and redacted quoted messages',async()=>{
 const key='a'.repeat(64);
 const mail=await prepareFiles({rpc:async()=>({data:{attempt:'a',days:7,files:[{name:'r&d.pdf',key,size:120*MB}]}})},'bundle');
 assert.match(mail.html,/r&amp;d.pdf/);
 assert.match(mail.text,/120.0 MB/);
 for(const body of [mail.text,mail.html,mail.html.replace('#','%23')]){
  assert.ok(body.includes(key));
  assert.ok(!redactMailFiles(body).includes(key));
 }
 let called=0;
 assert.equal(await activateFiles({rpc:async()=>({error:++called<3})},mail),true);
 assert.equal(called,3);
 assert.equal(await activateFiles({rpc:async()=>{throw Error()}},mail),false);
 const actions=[];
 await clearExpiredFiles({rpc:async op=>{actions.push(op);return {data:[{paths:['a'],bid:'b'}]}},storage:{from:()=>({remove:async()=>({error:true})})}});
 assert.deepEqual(actions,['expired_mail_files']);
});
test('both entrypoints and workers carry identical delivery rules',()=>{
 const read=f=>readFileSync(f,'utf8');
 for(const f of ['index.html','grace.html']){
  const code=read(f);
  assert.match(code,/bundle\?"schedule_mail_with_files"/);
  assert.match(code,/if\(!bundle\)attachments=await/);
  assert.match(code,/mail_bundle_id:bundle/);
  assert.match(code,/if\(composeSending\)return/);
  assert.ok(code.indexOf('if(!await appConfirm(confirmation+')<code.indexOf('await stageFiles('));
 }
 for(const path of ['_shared','mail-sync-worker/runtime'])assert.equal(read('supabase/functions/'+path+'/mail-files.mjs'),read('mail-sync/src/mail-files.mjs'));
 assert.equal(read('supabase/functions/mail-sync-worker/runtime/index.mjs'),read('mail-sync/src/index.mjs'));
});
test('Spanish product, file intent and exact model matching stay independent of quoted emails',()=>{
 const item=(name,language='西班牙语')=>({name,language,sizeBytes:123,type:'文档'});
 const a=mailCriteria('Re: Consulta','Hola, le enviamos el catálogo de puertas cortafuego.\n---------- 原始邮件 ----------\nSmart lock S922','English');
 assert.deepEqual(a.topics,['防火门']);assert.equal(a.language,'西班牙语');assert.deepEqual(a.models,[]);
 const preferred=item('防火门产品画册.pdf');
 const rows=rankCatalog([item('智能锁画册.pdf'),preferred,item('防火门画册.pdf','英语'),item('防火门安装说明.pdf'),item('防火门画册.psd')],a);
 assert.equal(rows[0].name,preferred.name);assert.equal(rows.length,2);
 const b=mailCriteria('S922','Hola, adjunto la ficha técnica de la cerradura inteligente.','English');
 const selected=rankCatalog([item('S922 智能锁.pdf'),item('S9220 智能锁.pdf'),item('G90 智能锁.pdf'),item('S922 木门.pdf'),item('S922 智能锁.pdf','英语')],b);
 assert.deepEqual(selected.map(r=>r.name),['S922 智能锁.pdf']);
 assert.equal(rankCatalog([preferred],mailCriteria('','Muchísimas gracias','English')).length,0);
 assert.equal(mailCriteria('','Please see our wooden doors.','Spanish').language,'英语');
});
