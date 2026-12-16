// Offline Chrome check. Run from the repo root with Playwright on NODE_PATH.
const { chromium } = require('playwright');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const fixture = `const $=s=>document.querySelector(s);
const source=$('#mail-compose-from');
source.add(new Option('alex@example.org','example'));
let stored=null,writes=0,fail=false;
const client={
 async rpc(_,args){
  if(args.operation==='read')return {data:stored};
  writes++;
  if(fail)throw Error('offline');
  stored=args.operation==='delete'?null:args.payload;
  return {data:true};
 },
 from(){return this},select(){return this},eq(){return this},order(){return this},limit(){return {data:[]}}
};
const notes=mailNotes(client,$,{},()=>null,()=>{});
notes.start(null);
`;
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try {
  for(const entry of ['index.html','grace.html']){
   const html=fs.readFileSync(entry,'utf8');
   const form=html.match(/<form[^>]*id="mail-compose-form"[^>]*>[\s\S]*?<\/form>/)[0];
   const css=[...html.matchAll(/<style>([\s\S]*?)<\/style>/g)].map(m=>m[1]).join('\n')+
     fs.readFileSync('assets/crm-inputs.css','utf8');
   for(const width of [320,375,929]){
    const p=await browser.newPage({viewport:{width,height:880}});
    p.setDefaultTimeout(4000);
    await p.route('**/*',r=>r.abort());
    await p.setContent('<style>'+css+'</style><div style="max-width:760px;margin:auto">'+form+'</div>');
    await p.addScriptTag({content:[fs.readFileSync('assets/mail-signature.mjs','utf8'),fs.readFileSync('assets/mail-notes.mjs','utf8').replace(/^import .*?;\n/,'')].join('\n').replaceAll('export ','')+fixture});
    const panel=p.locator('.mail-signature'), edit=panel.locator('textarea'), save=panel.locator('[data-save]');
    await panel.locator('summary').focus();
    await p.keyboard.press('Enter');
    await edit.fill('Alex Lee\nInternational Sales\nEmail: other@example.org');
    await save.click();
    assert.equal(await edit.getAttribute('aria-invalid'),'true');
    assert.equal(await p.evaluate(()=>writes),0);
    assert.ok((await panel.locator('[data-feedback]').innerText()).includes('alex@example.org'));
    if(process.env.UI_PROOF && entry==='index.html')
      await panel.screenshot({path:process.env.UI_PROOF+'/error-'+width+'.png'});
    const signature='Alex Lee\nInternational Sales  |  WONLY GROUP\nEmail: alex@example.org\nwww.wonlyglobal.com';
    await edit.fill(signature);
    assert.equal(await edit.getAttribute('aria-invalid'),'false');
    await p.evaluate(()=>{fail=true});
    await save.click();
    assert.match(await panel.locator('[data-feedback]').innerText(),/重试/);
    assert.equal(await edit.inputValue(),signature);
    await p.evaluate(()=>{fail=false});
    await edit.fill(signature+' ');
    await edit.blur();
    if(process.env.UI_PROOF && entry==='index.html')
      await panel.screenshot({path:process.env.UI_PROOF+'/signature-'+width+'.png'});
    for(const box of [panel,save,panel.locator('[data-clear]'),edit]){
     assert.ok(await box.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
     const rect=await box.boundingBox();
     assert.ok(rect.x>=0 && rect.x+rect.width<=width+1);
    }
    await save.click();
    assert.equal(await p.evaluate(()=>notes.signature()),signature);
    assert.ok(await panel.locator('[data-preview]').isVisible());
    assert.equal(await panel.locator('[data-preview] a').first().getAttribute('href'),'mailto:alex@example.org');
    assert.equal(await panel.locator('[data-preview] a').last().getAttribute('href'),'https://www.wonlyglobal.com/');
    const toggle=panel.locator('input');
    await toggle.focus();
    await p.keyboard.press('Space');
    assert.equal(await p.evaluate(()=>notes.signature()),'');
    await toggle.check();
    await panel.locator('summary').click();
    await edit.fill('X'.repeat(1750));
    assert.match(await panel.locator('[data-count]').innerText(),/1750/);
    assert.match(await p.evaluate(()=>notes.checkSignature()),/未保存/);
    await panel.locator('[data-clear]').click();
    assert.equal(await p.evaluate(()=>notes.signature()),'');
    assert.equal(await p.evaluate(()=>stored),null);
    assert.equal(await save.isDisabled(),false);
    console.log(entry,width,'OK');
    await p.close();
   }
  }
 }finally {await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
