import test from 'node:test'
import assert from 'node:assert/strict'
import {totals,ranked} from '../assets/business-overview.mjs'
test('business totals by China month, person and market',()=>{
 const l={id:1,country:'哈萨克斯坦',sales_id:'p',recorded_on:'2026-11-30',inquiry_id:3}
 const x={id:3,owner_id:'p',target_country:'阿联酋',created_at:'2026-11-30T16:00:00Z',validity:'valid',status:'won',won_at:'2026-12-20',won_amount:50,won_currency:"USD",won_exchange_rate:7}
 const result=totals([l,l,{...l,id:2,inquiry_id:null,recorded_on:'2026-12-01'}],[x,x,{...x,id:4,validity:'invalid'}],[{id:'p',full_name:'A'}],'2026-12-29',r=>r.won_amount*7)
 assert.deepEqual(result.total,{label:'合计',leads:2,newLeads:1,open:1,opps:1,newOpps:1,won:1,newWon:1,sales:350,current:350})
 assert.equal(result.staff[0].sales,350)
 assert.deepEqual(result.markets.map(x=>x.label),['中亚','中东'])
 assert.equal(totals([],[x],[],'2026-12-29',()=>null).total.sales,null)
})
test('rankings preserve ties, distinguish missing revenue and count monthly activity independently',()=>{
 const rows=[{sales:null,newLeads:5,newOpps:1},{sales:200,newLeads:1,newOpps:4},{sales:200,newLeads:2,newOpps:3},{sales:0,newLeads:4,newOpps:0}]
 assert.deepEqual(ranked(rows,'sales').map(r=>r.rank),[1,1,3,null])
 assert.equal(ranked(rows,'newLeads')[0].g,rows[0])
 assert.equal(ranked(rows,'newOpps')[0].g,rows[1])
})
