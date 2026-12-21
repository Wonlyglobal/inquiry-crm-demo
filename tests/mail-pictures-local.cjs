// Isolated local render test. No live network, storage or email transport.
const {chromium}=require('playwright'),fs=require('node:fs'),assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});
 try{
 for(const file of ['index.html','grace.html'])for(const width of [1440,375]){
  const context=await browser.newContext({viewport:{width,height:900}});
  const p=await context.newPage(),errors=[];
  p.setDefaultTimeout(4500);p.on('pageerror',e=>errors.push(e.message));
  const s=fs.readFileSync(file,'utf8');
  const modal=s.slice(s.indexOf('<div id="mail-compose-modal"'),s.indexOf('</form>',s.indexOf('<form id="mail-compose-form"'))+7).replace('modal-backdrop hidden','modal-backdrop')+'</div></div>';
  const css=[...s.matchAll(/<style[^>]*>([\s\S]*?)<\/style>|<link[^>]+href="(?:\.\/)?(assets\/[\w.-]+\.css)[^"]*"/gi)].map(m=>m[1]||(m[2]?fs.readFileSync(m[2],'utf8'):'')).join('\n');
  const closeHandler=s.slice(s.indexOf('["#close-mail-compose","#cancel-mail-compose"].forEach'),s.indexOf('$("#mail-compose-language").addEventListener("change",syncMailComposerDirection)'));
  const handlers=s.slice(s.indexOf('$("#preview-mail-compose").onclick'),s.indexOf('$("#connect-shared-inquiry").addEventListener',s.indexOf('$("#preview-mail-compose").onclick')));
  await context.route('**/*',r=>{
   const u=new URL(r.request().url());
   if(u.origin==='https://fixture.invalid'){
    if(u.pathname==='/')return r.fulfill({contentType:'text/html',body:'<!doctype html><meta charset="utf-8"><style>'+css+'</style>'+modal});
    if(/^\/assets\/mail-[\w-]+\.mjs$/.test(u.pathname))return r.fulfill({path:'.'+u.pathname,contentType:'text/javascript'});
   }
   return r.abort();
  });
  await p.goto('https://fixture.invalid/');
  await p.addScriptTag({type:'module',content:`
   import {pictureEditor} from './assets/mail-picture-editor.mjs';
   import {mailNotes,withSignature,signatureContact,storeMailPictures} from './assets/mail-notes.mjs';
   const $=s=>document.querySelector(s),profile={full_name:'Test'},selectedMaterialAttachments=[];
   $('#mail-compose-from').add(new Option('test@example.org','a'));
   const trackingChoice={sync:()=>true,reset(){}},mailAiDraftId=null,mailFactCheckState=null,mailComposerMessage=null;
   const runMailFactCheck=async()=>({ok:true}),MAIL_ATTACHMENT_COUNT_LIMIT=100,fileVersion=0,stageFiles=async()=>null;
   const filePlan=async()=>({linked:false,files:[],materials:[],count:0}),toast=m=>window.lastToast=m;
   const appConfirm=async m=>{window.confirmText=m;return true};
   const fmtDate=x=>x,loadModule=()=>{},$$=s=>document.querySelectorAll(s);
   let mailboxFolder;
   window.sets={};
   const supabase={rpc:async(name,params)=>{
    if(name==='schedule_mail_with_pictures'){window.queued=params;return {data:'job'}}
    const {note_key,operation,payload}=params;
    if(name!=='personal_mail_note')throw Error('unexpected RPC');
    if(note_key==='signature')return {data:{text:'Test\\nSales'}};
    if(operation==='save')window.draft=structuredClone(payload);
    if(operation==='delete')window.draft=null;
    return {data:window.draft};
   },functions:{invoke:async(name,args)=>{if(name==='mail-inline-pictures'){
     const {action,images,id,slot}=args.body;
     if(action==='read')return window.offline?{error:true}:{data:{images:structuredClone(sets[id].images)}};
     if(window.failUpload)return {error:true};
     const key=crypto.randomUUID();
     sets[key]={slot,images:structuredClone(images)};return {data:{id:key}};
    }
    window.sent=args.body;return {data:{}}}}};
   const mailPictures=window.pictures=pictureEditor($('#mail-compose-body'),$('#mail-compose-scheduled-at'));
   const composeNotes=window.notes=mailNotes(supabase,$,trackingChoice,()=>null,()=>{},()=>{},mailPictures);
   await composeNotes.start('new');
   $('#cancel-mail-compose').textContent='保存并关闭';
   ${closeHandler}
   ${handlers}
   window.ready=true;
  `});
  await p.waitForFunction(()=>window.ready);
  const tools=p.locator('.mail-pictures'),button=tools.locator('[data-insert-picture]'),body=p.locator('#mail-compose-body');
  const img=tools.locator('figure img'),status=tools.locator('[role=status]');
  const choose=async(target,path)=>{const [chooser]=await Promise.all([p.waitForEvent('filechooser'),target.click()]);await chooser.setFiles(path)};
  await p.fill('#mail-compose-to','customer@example.org');await p.fill('#mail-compose-subject','Feliz Navidad');
  await button.hover();await button.focus();
  await p.keyboard.press('Tab');assert.ok(await body.evaluate(el=>el===document.activeElement));
  await body.fill('¡Hola!Felices fiestas\n'+'x'.repeat(150));
  await body.evaluate(el=>el.setSelectionRange(6,6));
  await choose(button,{name:'bad.png',mimeType:'image/png',buffer:Buffer.from('<svg onload="x">')});
  await p.waitForFunction(()=>document.querySelector('.mail-pictures [role=status]').textContent.includes('请选择'));
  await choose(button,'assets/wonly-gold.png');
  await img.waitFor();
  assert.ok((await body.inputValue()).startsWith('¡Hola!【正文插图】Felices fiestas'));
  assert.ok(await tools.evaluate(el=>[el,...el.querySelectorAll('figure,textarea:not([hidden])')].every(x=>x.scrollWidth<=x.clientWidth+2)));
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await tools.evaluate(el=>el.scrollIntoView({block:'start'}));
  await p.waitForFunction(()=>document.querySelector('.mail-pictures').getBoundingClientRect().top>=document.querySelector('.modal-head').getBoundingClientRect().bottom-1);
  assert.ok(await button.isEnabled());
  if(process.env.PICTURE_QA)await tools.screenshot({path:process.env.PICTURE_QA+'/'+file+'-'+width+'.png'});
  const last=tools.locator('[data-picture-body] textarea').last();
  async function add(kind){
   await last.focus();
   await last.evaluate((el,kind)=>{
    const canvas=document.createElement('canvas');canvas.width=80;canvas.height=30;
    const bytes=Uint8Array.from(atob(canvas.toDataURL().split(',')[1]),c=>c.charCodeAt(0));
    const dt=new DataTransfer();dt.items.add(new File([bytes],'screen.png',{type:'image/png'}));
    el.dispatchEvent(kind==='paste'?new ClipboardEvent('paste',{clipboardData:dt,bubbles:true,cancelable:true}):new DragEvent('drop',{dataTransfer:dt,bubbles:true,cancelable:true}));
   },kind);
  }
  await p.evaluate(()=>{
   const decode=Image.prototype.decode;
   Image.prototype.decode=function(){
    Image.prototype.decode=decode;
    return new Promise(resolve=>window.resumeImage=()=>resolve(decode.call(this)));
   };
  });
  await add('paste');
  await p.waitForFunction(()=>!!window.resumeImage);
  assert.ok(await button.isDisabled());
  await p.evaluate(()=>window.resumeImage());await img.nth(1).waitFor();
  await add('drop');await img.nth(2).waitFor();
  await tools.getByText('移除图片 2').click();
  assert.equal(await img.count(),2);
  await p.click('#cancel-mail-compose');
  await p.locator('#mail-compose-modal.hidden').waitFor({state:'attached'});
  await p.evaluate(()=>{document.querySelector('#mail-compose-body').value='';document.querySelector('#mail-compose-modal').classList.remove('hidden')});
  assert.ok(await p.evaluate(()=>draft.body.includes('【正文插图】')&&!JSON.stringify(draft).includes('base64')));
  await p.evaluate(()=>{window.offline=true;return notes.start('new')});
  assert.equal(await img.count(),0);
  await p.click('#send-mail-compose');
  assert.match(await status.innerText(),/补齐/);
  await p.evaluate(()=>{window.offline=false;return notes.start('new')});
  assert.equal(await img.count(),2);
  assert.ok(await p.evaluate(()=>sets[draft.picture_set].images.every((v,i)=>v===pictures.read().images[i])));
  const ref=await p.evaluate(()=>draft.picture_set);
  await last.fill('nuevo texto');
  await p.evaluate(()=>notes.persist());
  assert.equal(await p.evaluate(()=>draft.picture_set),ref);
  await tools.getByText('移除图片 2').click();
  await p.evaluate(()=>window.failUpload=true);
  await p.click('#cancel-mail-compose');
  assert.ok(await p.locator('#mail-compose-modal').isVisible());
  assert.match(await p.locator('.mail-draft-status').innerText(),/保存失败/);
  assert.equal(await p.evaluate(()=>draft.picture_set),ref);
  await p.evaluate(()=>{window.failUpload=false;return notes.persist()});
  assert.notEqual(await p.evaluate(()=>draft.picture_set),ref);
  const saved=await p.evaluate(()=>draft.picture_set);
  await p.evaluate(()=>{document.querySelector('#mail-compose-body').value='';return notes.start('new')});
  await img.waitFor();
  assert.equal(await last.inputValue(),'nuevo texto');
  if(width===375){
   await p.evaluate(()=>{
    const field=document.querySelector('#mail-compose-scheduled-at'),future=new Date(Date.now()+86400000);
    field.value=new Date(future.getTime()-future.getTimezoneOffset()*60000).toISOString().slice(0,16);
    field.dispatchEvent(new Event('input',{bubbles:true}));
   });
   assert.match(await status.innerText(),/定时邮件/);
   await p.evaluate(()=>window.failUpload=true);
   await p.click('#send-mail-compose');
   assert.ok(await p.evaluate(()=>!window.queued&&!!draft&&lastToast.includes('正文图片保存失败')));
   await p.evaluate(()=>window.failUpload=false);
  }
  if(process.env.PICTURE_QA){
   await p.locator('#send-mail-compose').evaluate(el=>el.scrollIntoView({block:'center'}));
   await p.screenshot({path:process.env.PICTURE_QA+'/'+file+'-'+width+'-actions.png'});
  }
  await p.click('#preview-mail-compose');
  const frame=p.frameLocator('.recipient-mail iframe');
  await frame.locator('img').nth(1).waitFor();
  assert.equal(await frame.locator('img').count(),2);
  assert.ok(await frame.locator('img').first().evaluate(el=>el.naturalWidth>0));
  await p.click('.preview-bottom [data-back]');
  await p.click('#send-mail-compose');
  if(width===375){
   await p.waitForFunction(()=>window.queued);
   assert.ok(await p.evaluate(ref=>queued.picture_id!==ref&&sets[queued.picture_id].slot===null&&
    sets[queued.picture_id].images[0]===sets[ref].images[0]&&queued.enabled&&queued.mail_body.includes('【正文插图】')&&
    !queued.inline_images&&!window.sent&&!draft,saved));
  }else{
   await p.waitForFunction(()=>window.sent);
   assert.ok(await p.evaluate(()=>sent.inline_images.length===1&&sent.track&&sent.body.startsWith('¡Hola!【正文插图】nuevo texto')&&confirmText.includes('正文图片 · 1 张')));
  }
  assert.deepEqual(errors,[]);
  console.log(file,width,'OK');
  await context.close();
 }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
