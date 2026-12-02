import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
for(const file of ['index.html','grace.html']){
 const html=fs.readFileSync(new URL('../'+file,import.meta.url),'utf8');
 const source=html.slice(html.indexOf('      function showInquiryWorkflow('),html.indexOf('      async function openInquiryDetail(id)'));
 test(file+' workflow entry waits for the requested inquiry and respects disabled controls',async()=>{
  const calls=[],fields=new Map();
  const $=key=>{if(!fields.has(key))fields.set(key,{disabled:false,classList:{contains:()=>false},scrollIntoView:()=>calls.push(['scroll',key]),focus:()=>calls.push(['focus',key]),addEventListener:()=>{}});return fields.get(key)};
  const context=vm.createContext({$,setDetailTab:name=>calls.push(['tab',name]),toast:msg=>calls.push(['toast',msg]),currentInquiry:{id:'old'},openInquiryDetail:async id=>{calls.push(['open',id]);context.currentInquiry={id}}});
  vm.runInContext(source,context);
  await context.openInquiryWorkflow('new','followup');
  assert.deepEqual(calls.slice(0,2),[['open','new'],['tab','followup']]);
  assert.ok(calls.some(x=>x[0]==='focus'&&x[1]==='#follow-content'));
  calls.length=0;$('#detail-status').disabled=true;
  context.showInquiryWorkflow('stage');
  assert.ok(calls.some(x=>x[0]==='toast'));assert.ok(!calls.some(x=>x[0]==='focus'));
  calls.length=0;context.openInquiryDetail=async()=>{context.currentInquiry={id:'other'}};
  await context.openInquiryWorkflow('new','stage');assert.equal(calls.length,0);
 });
 test(file+' followup editor precedes commercial fields without duplicate save controls',()=>{
  const start=html.indexOf('data-detail-section="followup"'),end=html.indexOf('data-detail-section="audit"',start),section=html.slice(start,end);
  assert.ok(section.indexOf('id="follow-content"')<section.indexOf('id="detail-status"'));
  assert.equal((html.match(/id="add-follow"/g)||[]).length,1);
  assert.equal((html.match(/id="follow-next"/g)||[]).length,1);
 });
}
test('sales navigation hides only peripheral pages and keeps followup actionable',()=>{
 for(const file of ['index.html','grace.html']){
  const s=fs.readFileSync(new URL('../'+file,import.meta.url),'utf8');
  const start=s.indexOf('        if(profile.role==="sales")["attribution"'),end=s.indexOf('        if(crmReadOnly)',start);
  assert.ok(start>0&&end>start);
  for(const role of ['sales','owner','marketing']){
   const state={profile:{role},crmReadOnly:false,marketHiddenDetailTabs:new Set(),$:()=>({textContent:'',classList:{toggle(){}}})};
   vm.runInNewContext(s.slice(start,end),state);
   assert.deepEqual([...state.marketHiddenDetailTabs],role==='sales'?['attribution','journey','events']:[]);
  }
 }
});

for(const file of ['index.html','grace.html'])test(file+' salesperson opens owned customer on followup even while validity is pending; managers see communication',()=>{
 const s=fs.readFileSync(new URL('../'+file,import.meta.url),'utf8'),line=s.split('\n').find(value=>value.includes('setDetailTab(profile.role===')&&value.includes('inquiry.owner_id'));assert.ok(line);
 for(const [role,validity,expected] of [['sales','pending','followup'],['sales','valid','followup'],['marketing','pending','research'],['owner','valid','summary'],['sales_manager','valid','summary']]){
  let selected;vm.runInNewContext(line,{profile:{id:'actor',role},inquiry:{owner_id:'actor',validity},setDetailTab:tab=>selected=tab});assert.equal(selected,expected);
 }
});
