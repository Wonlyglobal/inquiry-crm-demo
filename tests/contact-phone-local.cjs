// Offline Chrome harness for both CRM entry points using the real modal, CSS and openCustomerRecord.
const fs=require('node:fs'), assert=require('node:assert/strict'), {chromium}=require('playwright');
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});
 try {
  for (const file of ['index.html','grace.html']) for (const width of [1440,375]) {
   const ctx=await browser.newContext({viewport:{width,height:900}});
   const page=await ctx.newPage(), errors=[];
   page.setDefaultTimeout(4500);
   page.on('pageerror',e=>{errors.push(e.message); console.error(e.message)});
   const html=fs.readFileSync(file,'utf8');
   const css=[...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>|<link[^>]+href="(?:\.\/)?(assets\/[\w.-]+\.css)[^"]*"/gi)]
     .map(m=>m[1]||(m[2]?fs.readFileSync(m[2],'utf8'):'')).join('\n');
   const modal=html.match(/<div id="dashboard-modal"[\s\S]*?id="dashboard-modal-body"[^>]*><\/div><\/div>\s*<\/div>/)[0];
   const open=html.slice(html.indexOf('async function openCustomerRecord('),html.indexOf('const knowledgeCategoryNames='));
   await ctx.route('**/*',r=>{
    const u=new URL(r.request().url());
    if(u.origin==='https://fixture.invalid'){
      if(u.pathname==='/')return r.fulfill({contentType:'text/html',body:'<!doctype html>'+html.match(/<html [^>]*>/)[0]+'<meta charset="utf-8"><style>'+css+'</style>'+modal});
      if(u.pathname==='/assets/contact-phone.mjs')return r.fulfill({path:'.'+u.pathname,contentType:'text/javascript'});
    }
    return r.abort();
   });
   await page.goto('https://fixture.invalid/');
   await page.addScriptTag({type:'module',content:`
    ${html.match(/import \{mountContactPhones\}[^;]+;/)[0]}
    const $=s=>document.querySelector(s),$$=s=>document.querySelectorAll(s);
    const esc=String, safeExternalUrl=()=>'', displayInquiryStage=()=>'', fmtDate=()=>'';
    const profile={id:'me',role:'sales'},loadAllCustomerRows=async f=>f();
    const fixture={companies:{id:'co',name:'示例客户'},inquiries:[{id:'i',owner_id:'me'}],
      contacts:['5550101','5550102'].map((phone,i)=>({phone,id:'id'+i,full_name:'同名联系人',
       email:'sales-'+('x'.repeat(i?24:5))+'@example.invalid',updated_at:'v1'}))};
    window.mode='deny';window.calls=[];
    const supabase={from(name){return {data:fixture[name]||[],select(){return this},eq(){return this},in(){return this},order(){return this},single(){return this}}},
      async rpc(name,args){
       if(name==='can_correct_customer_phone')return {data:mode!=='deny'};
       calls.push(args);
       if(mode==='stale')return {error:{code:'P4090'}};
       if(mode==='fail')throw Error('offline');
       await new Promise(r=>window.finish=r);
       return {data:{id:args.target_contact_id,phone:args.new_phone,updated_at:'v2'}};
      }};
    ${html.match(/function openDashboardModal\(title,html\).*/)[0]}
    ${open}
    window.show=()=>openCustomerRecord('co');await show();
   `});
   const area=page.locator('#customer-phones'), buttons=area.locator('.phone-edit'), edit=buttons.nth(1);
   await area.getByText(/电话只读/).waitFor();
   assert.equal(await buttons.count(),0);
   await page.evaluate(()=>{window.mode='fail';return show()});
   await edit.hover(); await edit.focus();await page.keyboard.press('Enter');
   const phone=area.locator('input[type=tel]'), reason=area.locator('[name=reason]'), save=area.locator('[type=submit]');
   assert.ok(await phone.evaluate(n=>n===document.activeElement));
   await page.keyboard.press('Escape');assert.equal(await phone.count(),0);
   await edit.click();await phone.fill('');await save.click();
   await area.getByText(/请输入有效/).waitFor();
   await phone.fill('+34 555 0103');await save.click();await area.getByText(/请填写修改原因/).waitFor();
   await reason.fill('客户确认更换号码');await save.click();await area.getByText(/未能确认/).waitFor();
   await area.locator('form').evaluate(n=>n.scrollIntoView({block:'center'}));
   if(process.env.CRM_QA_DIR)await page.screenshot({path:process.env.CRM_QA_DIR+'/'+file+'-'+width+'.png'});
   assert.deepEqual(await area.evaluate(n=>[n,...n.querySelectorAll('form, .dashboard-table-scroll, td, label, button')].filter(el=>el.scrollWidth>el.clientWidth+2).map(el=>el.tagName)),[]);
   await page.evaluate(()=>window.mode='save');await save.click();assert.ok(await save.isDisabled());
   await page.evaluate(()=>{document.querySelector('#customer-phones form').requestSubmit();finish()});
   await area.getByText(/已记录修改原因/).waitFor();
   assert.equal(await page.evaluate(()=>calls.length),2);
   assert.equal(await page.evaluate(()=>calls[1].target_contact_id),'id1');
   assert.deepEqual(await area.locator('[data-contact-phone] span').allTextContents(),['5550101','+34 555 0103']);
   await edit.click();await phone.fill('5550104');await reason.fill('客户确认');
   await page.evaluate(()=>window.mode='stale');await save.click();
   await area.getByText(/资料或权限已变化/).waitFor();
   assert.equal(await page.evaluate(()=>calls.at(-1).previous_updated_at),'v2');
   assert.ok(await save.isDisabled());await area.getByText('取消').click();
   assert.equal(await buttons.count(),0);assert.deepEqual(errors,[]);
   console.log(file,width,'passed');await ctx.close();
  }
 } finally {await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
