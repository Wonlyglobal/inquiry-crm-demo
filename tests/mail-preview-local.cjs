// Isolated fixture. Local files only, with synthetic addresses and documents.
const {chromium}=require('playwright'), fs=require('node:fs'), assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
 for(const file of ['index.html','grace.html']){
  const html=fs.readFileSync(file,'utf8');
  const form=html.match(/<form[^>]*id="mail-compose-form"[^>]*>[\s\S]*?<\/form>/)[0];
  const css=[...html.matchAll(/<style>([\s\S]*?)<\/style>/g)].map(m=>m[1]).join('\n')+fs.readFileSync('assets/crm-inputs.css','utf8')+fs.readFileSync('assets/mail-preview.css','utf8');
  const script=html.slice(html.indexOf('$("#preview-mail-compose").onclick'),html.indexOf('$("#mail-compose-form").addEventListener("submit"'));
  for(const width of [375,929]){
   const context=await browser.newContext({viewport:{width,height:860},hasTouch:width===375});
   const p=await context.newPage();
   p.setDefaultTimeout(4000);
   const blocked=[];
   await p.context().route('**/*',route=>{
    const u=new URL(route.request().url());
    if(u.href==='https://www.wonlyglobal.com/')return route.fulfill({contentType:'text/html',body:'<title>Fixture</title>'});
    if(u.origin==='https://fixture.invalid'){
     if(u.pathname==='/')return route.fulfill({contentType:'text/html',body:'<!doctype html><meta charset="utf-8"><style>'+css+'</style><div id="mail-compose-modal">'+form+'</div>'});
     if(['/assets/mail-inline.mjs','/assets/mail-signature.mjs','/assets/wonly-gold.png','/assets/mail-notes.mjs','/assets/mail-preview.mjs','/assets/mail-preview-renderer.mjs'].includes(u.pathname))
      return route.fulfill({path:'.'+u.pathname,contentType:u.pathname.endsWith('.png')?'image/png':'text/javascript'});
    }
    blocked.push(u.href);return route.abort();
   });
   await p.goto('https://fixture.invalid/');
   await p.addScriptTag({content:`
   const $=s=>document.querySelector(s),profile={full_name:'Alex Chen'},selectedMaterialAttachments=[{name:'Product catalog.pdf'}];
   const composeNotes={signature:()=>'WONLY GROUP\\n\\nAlex Chen\\nInternational Sales  |  WONLY GROUP\\nEmail: alex@example.org\\nwww.wonlyglobal.com',checkSignature:()=>''};
   const mailPictures={read:()=>({images:[]})};
   const filePlan=async()=>({files:[],linked:!!$('#mail-compose-scheduled-at').value});
   let submits=0;
   $('#mail-compose-form').onsubmit=e=>{e.preventDefault();submits++};
   $('#mail-compose-from').add(new Option('alex@example.org','a'));
   const toast=msg=>{throw Error(msg)};
   `+script});
   const original='Dear Taylor,\n\nThank you for your interest in our steel entry doors. I have attached the catalog for your review.\n\nCould you share the sizes and finishes you need?\nhttps://www.wonlyglobal.com/doors\n\nBest regards,';
   await p.fill('#mail-compose-subject','Steel entry doors · Product catalog');
   await p.fill('#mail-compose-to','taylor@example.org');
   await p.fill('#mail-compose-body',original);
   await p.click('#preview-mail-compose');
   const dialog=p.locator('dialog.mail-preview');
   await dialog.waitFor();
   assert.equal(await dialog.getAttribute('data-view'),width===375?'phone':'desktop');
   for(const kind of ['desktop','phone']){
    await p.click('[data-device='+kind+']');
    assert.equal(await p.locator('.recipient-mail').evaluate(e=>e.offsetWidth),kind==='phone'?375:720);
    assert.ok(await p.locator('.preview-viewport').evaluate(e=>e.scrollWidth<=e.clientWidth+1));
    assert.match(await dialog.innerText(),/Product catalog.pdf/);
    const preview=p.frameLocator('.recipient-mail iframe');
    assert.equal(await preview.locator('img').count(),1);
    assert.equal(await preview.locator('html').evaluate(el=>el.clientWidth),kind==='phone'?375:720);
    assert.deepEqual(await preview.locator('a').evaluateAll(links=>links.map(a=>a.getAttribute('href'))),['#','mailto:alex@example.org','https://www.wonlyglobal.com/']);
    const email=preview.locator('a[href^="mailto:"]');
    await email.click({trial:true}); // Never launch a system mail client.
    const website=preview.locator('a[href^="https:"]');
    // Resolve the real website URL only against the local route fixture.
    await website.scrollIntoViewIfNeeded();
    // Activate the anchor directly in scaled iframes, which use different pointer coordinates.
    const [popup]=await Promise.all([context.waitForEvent('page',{timeout:3000}), width===929?website.click():website.evaluate(a=>a.click())]);
    await popup.waitForLoadState();
    assert.equal(await popup.title(),'Fixture');
    assert.ok(await popup.evaluate(()=>window.opener===null));
    await popup.close();
    await p.bringToFront();
    assert.equal(await website.evaluate(a=>a.href),'https://www.wonlyglobal.com/');
    assert.ok(await website.evaluate(a=>a.target==='_blank'&&a.relList.contains('noopener')));
    await p.mouse.move(0,0);
    assert.ok(await preview.locator('img').evaluate(e=>e.decode().then(()=>e.naturalWidth>0)));
    if(file==='index.html' && process.env.UI_PROOF && width===929)
     await dialog.screenshot({path:process.env.UI_PROOF+'/'+kind+'.png'});
   }
   await p.locator('.preview-toolbar [data-back]').focus();
   await p.keyboard.press('Escape');
   await dialog.waitFor({state:'detached'});
   assert.equal(await p.inputValue('#mail-compose-body'),original);
   await p.fill('#mail-compose-scheduled-at','2026-12-17T01:03');
   await p.fill('#mail-compose-body','<img src="https://example.org/tracker">\n'+'x'.repeat(200));
   await p.click('#preview-mail-compose');
   await dialog.waitFor();
   const inside=p.frameLocator('.recipient-mail iframe');
   assert.equal(await inside.locator('img').count(),1);
   assert.equal(await inside.locator('a').count(),2);
   assert.ok(await inside.locator('img').evaluate(e=>e.decode().then(()=>e.naturalWidth>0)));
   assert.match(await dialog.innerText(),/将在正文上方附上下载链接/);
   assert.match(await inside.locator('body').innerText(),/International Sales/);
   assert.ok(await p.locator('.recipient-mail').evaluate(e=>e.scrollWidth<=e.clientWidth+1));
   await p.click('.preview-bottom [data-back]');
   assert.equal(await p.evaluate(()=>submits),0);
   assert.deepEqual(blocked,[]);
   console.log(file,width,'OK');
   await context.close();
  }
 }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
