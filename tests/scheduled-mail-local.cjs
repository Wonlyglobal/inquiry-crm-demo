// Isolated browser fixture. No connection to a mailbox or a production database.
const {chromium}=require('playwright'),fs=require('node:fs'),assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
 for(const page of ['index.html','grace.html']){
  const html=fs.readFileSync(page,'utf8');
  const table=html.slice(html.indexOf('function renderModuleTable('),html.indexOf('function renderModuleTable(')+html.slice(html.indexOf('function renderModuleTable(')).indexOf('\n      }')+8);
  const handler=html.match(/const onRowClick = view === "sales-today".*;/)[0];
  for(const width of [375,929]){
   const p=await browser.newPage({viewport:{width,height:830}});
   p.setDefaultTimeout(3500);
   const errors=[];
   p.on('pageerror',e=>errors.push(e.message));
   await p.context().route('**/*',route=>{
    const u=new URL(route.request().url());
    if(u.origin==='https://fixture.invalid'&&u.pathname==='/')return route.fulfill({contentType:'text/html',body:'<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="assets/sales-leads.css"><link rel="stylesheet" href="assets/scheduled-mail.css"><main><section id="lead"></section><div id="module-toolbar"></div><div id="module-empty"></div><div id="module-count"></div><table id="module-table"><thead><tr id="module-head"></tr></thead><tbody id="module-body"></tbody></table></main>'});
    if(u.origin==='https://fixture.invalid'&&/^\/assets\/[a-z0-9-]+\.(mjs|css)$/.test(u.pathname))return route.fulfill({path:'.'+u.pathname,contentType:u.pathname.endsWith('css')?'text/css':'text/javascript'});
    errors.push(u.origin);return route.abort();
   });
   await p.goto('https://fixture.invalid/');
   await p.addScriptTag({type:'module',content:`
    import {scheduledRow,openScheduledMail} from './assets/scheduled-mail.mjs?v=20261216-queue1';
    import {mountLeadMail} from './assets/personal-lead-workflow.mjs';
    const $=s=>document.querySelector(s),view='mailbox',activeModuleView=view,mailboxFolder='scheduled',moduleCountText=r=>String(r.length),inquiryManagementDefinitions={};
    let moduleColumns,moduleRows,moduleRowClick;
    window.cancels=0;
    const job={id:'demo',subject:'Steel doors · Product catalog',body_text:'Dear Taylor,\\n\\nThank you for your interest. May I ask about the dimensions of your project?\\n\\nAlex Chen',next_attempt_at:'2026-12-16T17:17:00Z',recipient_email:'taylor@example.org',mailbox_connections:{email:'alex@example.org'},cc_emails:['team@example.org'],source_lead_id:'lead',status:'pending'};
    const db={from(){return this},select(){return this},eq(){return this},in(){return this},order(){return this},limit(){return {data:job.status==='pending'?[job]:[]}},maybeSingle(){return window.failDetail?{error:Error("offline")}:{data:job}}};
    const viewScheduledMail=id=>openScheduledMail(db,'actor',id);
    const refresh=mountLeadMail($('#lead'),async()=>[],job.source_lead_id,db,'actor');
    window.finishJob=()=>{job.status='sent';job.sent_at='2026-12-16T17:18:00Z';return refresh()};
    ${table}
    ${handler}
    renderModuleTable(['时间','收件人','主题','关联记录','状态','操作'],[scheduledRow(job,viewScheduledMail,()=>window.cancels++)],onRowClick);
   `});
   try{
    await p.locator('[data-scheduled-index]').waitFor();
    assert.match(await p.locator('#lead').innerText(),/等待发送.*01:17/);
    if(process.env.UI_PROOF&&width===929&&page==='index.html')await p.locator('#lead').screenshot({path:process.env.UI_PROOF+'/scheduled-lead.png'});
    for(const el of [p.locator('[data-scheduled-index]'),p.locator('#module-body td').nth(2),p.locator('#module-body button').first()]){
     await el.click();
     await p.locator('.scheduled-text').waitFor();
     const text=await p.locator('dialog').innerText();
     assert.match(text,/alex@example.org/);assert.match(text,/team@example.org/);assert.match(text,/Dear Taylor/);
     assert.ok(await p.locator('dialog').evaluate(d=>d.scrollWidth<=d.clientWidth+1));
     if(process.env.UI_PROOF&&page==='index.html')await p.locator('dialog').screenshot({path:process.env.UI_PROOF+'/scheduled-'+width+'.png'});
     await p.keyboard.press('Escape');
     await p.locator('dialog').waitFor({state:'detached'});
    }
    await p.evaluate(()=>window.failDetail=true);
    await p.locator('[data-scheduled-index]').click();
    await p.getByText('暂时无法读取邮件详情',{exact:false}).waitFor();
    await p.locator('.scheduled-bar button').click();
    await p.locator('dialog').waitFor({state:'detached'});
    await p.evaluate(()=>{window.failDetail=false;return window.finishJob()});
    assert.equal(await p.locator('[data-scheduled-index]').count(),0);
    await p.locator('#module-body tr').press('Enter');
    await p.locator('.scheduled-text').waitFor();
    assert.match(await p.locator('dialog').innerText(),/已发送/);
    assert.equal(await p.evaluate(()=>window.cancels),0);
    assert.deepEqual(errors,[]);
    console.log(page,width,'OK');
   }catch(e){console.error(errors);throw e}
   await p.close();
  }
 }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
