import test from 'node:test';
import assert from 'node:assert/strict';
import {insights} from '../assets/mail-insights.mjs';
import {composeTracking,showTrackingLeads} from '../assets/tracking-leads.mjs';
const ctx={available:true,inquiry:{id:'i'},ownEmails:['me@example.org'],customerEmails:['customer@example.org']};
function mail(id,body_text,out=false){
 return {id,body_text,inquiry_id:'i',association_status:'matched',at:'2026-01-0'+id,
   direction:out?'outbound':'inbound',sender_email:out?ctx.ownEmails[0]:ctx.customerEmails[0],recipient_emails:out?ctx.customerEmails:ctx.ownEmails};
}
test('separate requests, commitments and possible responses',()=>{
 const rows=[mail(1,'Please send a quote and samples.'),mail(2,'We will send the quotation tomorrow.',true),mail(3,'Quotation attached.',true)];
 const items=insights(rows,ctx);
 assert.equal(items[0].title,'样品');
 assert.equal(items[0].reply,undefined);
 assert.equal(items[1].commitment.id,2);
 assert.equal(items[1].reply.id,3);
 rows.push(mail(4,'请重新报价'));
 assert.equal(insights(rows,ctx).find(x=>x.title==='报价').reply,undefined);
});
test('skip uncertain sources and quoted history',()=>{
 const row=mail(1,'Please quote');
 for(const changes of [{historical:true},{sender_email:'other'},{inquiry_id:'j'},{at:'2099-01-01'},{subject:'Fwd: test'},{body_truncated:true},{body_text:'Thanks\n> Please quote'},{body_text:'无需报价'}])
   assert.deepEqual(insights([{...row,...changes}],ctx),[]);
 assert.deepEqual(insights([row],{...ctx,available:false}),[]);
});
test('customer intent, objection, exact milestone',()=>{
 const items=insights([mail(1,'价格太高。准备下单。项目状态：已送样')],ctx);
 assert.deepEqual(items.map(x=>x.title),['价格异议','采购意向','客户提及节点 · 锅里 / 已送样']);
});
test('one-off choice survives CC and scheduling, next compose defaults on',()=>{
 const [box,cc,schedule,to]=Array.from({length:4},()=>Object.assign(new EventTarget(),{value:''}));
 const choice=composeTracking(box,{},cc,schedule,to);
 choice.reset();
 assert.equal(box.checked,true);
 for(const field of [cc,schedule,to]){
   field.value='a,b';field.dispatchEvent(new Event('input'));
   assert.equal(box.disabled,field===to);assert.equal(box.checked,field!==to);
   field.value='';field.dispatchEvent(new Event('change'));
   assert.equal(box.checked,true);
 }
 box.checked=false;box.dispatchEvent(new Event('change'));
 schedule.value='2026';choice.sync();schedule.value='';
 assert.equal(choice.sync(),false);
 choice.reset();assert.equal(box.checked,true);
});
test('ambiguous and missing matches and unavailable RPC remain distinct',async()=>{
 const slots=[{},{}],host={isConnected:true,querySelectorAll:()=>slots},rows=[{id:'a'},{id:'b'}];
 await showTrackingLeads(host,{rpc:async()=>({data:[{tracking_id:'b',basis:'multiple'}]})},rows);
 assert.match(slots[0].textContent,/未匹配/);assert.match(slots[1].textContent,/待核对/);
 await showTrackingLeads(host,{rpc:async()=>{throw Error()}},rows);
 assert.match(slots[0].textContent,/暂时无法/);
});

import {leadMailHtml} from '../assets/personal-lead-workflow.mjs';
test('lead outreach counts distinct messages and highlights a late reply without interpreting clicks as intent',()=>{
 const rows=[{subject:'<img>',sent_at:'2026-04-02',opens:5,clicks:3,basis:'direct'},
 {subject:'B',sent_at:'2026-04-01',opens:0,clicks:0,last_reply:'2026-04-03',basis:'email'}];
 const html=leadMailHtml(rows);
 assert.match(html,/有打开 1 封 · 有点击 1 封 · 有直接回复 1 封/);
 assert.match(html,/较早邮件有新回复/);
 assert.match(html,/&lt;img&gt;/);
 assert.match(leadMailHtml([]),/暂无可明确关联/);
});

test('Spanish buyer questions, objections, commitments, quoted history and negation',()=>{
 const topics=t=>insights([mail(1,t)],ctx).map(x=>x.title);
 for(const [text,expected] of [
  ['Por favor, envíen una cotización y muestras.',['报价','样品']],
  ['¿Podrían enviarme los precios y el plazo de entrega?',['报价','交期']],
  ['El precio es demasiado alto.',['价格异议']],
  ['Estamos listos para hacer un pedido.',['采购意向']],
  ['¿Cuánto cuesta el flete? ¿Tienen certificados?',['运费','认证']],
  ['No estamos listos para hacer un pedido.',[]],['No necesitamos muestras.',[]],
  ['Gracias.\nEl lunes, Pedro escribió:\n¿Podrían enviar una cotización?',[]]
 ])assert.deepEqual(topics(text).sort(),expected.sort());
 assert.deepEqual(insights([{...mail(1,'Necesitamos muestras.'),subject:'Respuesta automática: Vacaciones'}],ctx),[]);
 const items=insights([mail(1,'¿Pueden enviar muestras?'),mail(2,'Enviaremos las muestras mañana.',true),mail(3,'Muestras enviadas.',true)],ctx);
 assert.equal(items[0].commitment.id,2);assert.equal(items[0].reply.id,3);
});

test('French and Portuguese intent and negated phrases',()=>{
 const topics=t=>insights([mail(1,t)],ctx).map(x=>x.title);
 for(const [text,expected] of [
  ['Pouvez-vous envoyer un devis et des échantillons ?',['报价','样品']],
  ['Precisamos de preços e prazo de entrega.',['报价','交期']],
  ['Le prix est trop élevé.',['价格异议']],
  ['Estamos prontos para fazer um pedido.',['采购意向']],
  ['Nous ne sommes pas prêts à passer commande.',[]],
  ['Não precisamos de amostras.',[]]
 ])assert.deepEqual(topics(text).sort(),expected.sort());
});
