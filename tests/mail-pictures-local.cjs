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
   import {mailNotes,withSignature,signatureContact} from './assets/mail-notes.mjs';
   const $=s=>document.querySelector(s),profile={full_name:'Test'},selectedMaterialAttachments=[];
   $('#mail-compose-from').add(new Option('test@example.org','a'));
   const trackingChoice={sync:()=>true,reset(){}},mailAiDraftId=null,mailFactCheckState=null,mailComposerMessage=null;
   const runMailFactCheck=async()=>({ok:true}),MAIL_ATTACHMENT_COUNT_LIMIT=100,fileVersion=0,stageFiles=async()=>null;
   const filePlan=async()=>({linked:false,files:[],materials:[],count:0}),toast=m=>window.lastToast=m;
   const appConfirm=async m=>{window.confirmText=m;return true};
   const supabase={rpc:async(name,{note_key,operation,payload})=>{
    if(name!=='personal_mail_note')throw Error('unexpected RPC');
    if(note_key==='signature')return {data:{text:'Test\\nSales'}};
    if(operation==='save')window.draft=payload;
    return {data:window.draft};
   },functions:{invoke:async(name,args)=>{window.sent=args.body;return {data:{}}}}};
   const mailPictures=window.pictures=pictureEditor($('#mail-compose-body'),$('#mail-compose-scheduled-at'));
   const composeNotes=window.notes=mailNotes(supabase,$,trackingChoice,()=>null,()=>{});
   await composeNotes.start('new');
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
  await p.evaluate(()=>notes.persist());
  assert.ok(await p.evaluate(()=>draft.body.includes('【正文插图】')&&!JSON.stringify(draft).includes('base64')));
  await p.evaluate(()=>notes.start('new'));
  assert.equal(await img.count(),0);
  await p.click('#send-mail-compose');
  assert.match(await status.innerText(),/补齐/);
  await choose(tools.getByText('重新插入图片 1'),'assets/wonly-gold.png');await img.waitFor();
  await tools.getByText('移除图片 2').click();
  await p.fill('#mail-compose-scheduled-at','2032-01-01T12:30');
  await p.click('#send-mail-compose');assert.match(await status.innerText(),/暂不支持/);
  assert.equal(await p.evaluate(()=>window.sent),undefined);
  await p.fill('#mail-compose-scheduled-at','');
  await p.click('#preview-mail-compose');
  const frame=p.frameLocator('.recipient-mail iframe');
  await frame.locator('img').nth(1).waitFor();
  assert.equal(await frame.locator('img').count(),2);
  assert.ok(await frame.locator('img').first().evaluate(el=>el.naturalWidth>0));
  await p.click('.preview-bottom [data-back]');
  await p.click('#send-mail-compose');
  if(!await p.evaluate(()=>!!window.sent))throw Error(JSON.stringify([errors,await p.evaluate(()=>[window.lastToast,window.confirmText,Array.from(document.querySelectorAll(':invalid')).map(e=>e.id)])]));
  assert.ok(await p.evaluate(()=>sent.inline_images.length===1&&sent.track&&sent.body.startsWith('¡Hola!【正文插图】Felices fiestas')&&confirmText.includes('正文图片 · 1 张')));
  assert.deepEqual(errors,[]);
  console.log(file,width,'OK');
  await context.close();
 }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
