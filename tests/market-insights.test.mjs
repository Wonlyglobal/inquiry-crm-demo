import {test} from 'node:test'
import assert from 'node:assert/strict'
import {compute,metricGroups,geoTotals} from '../assets/market-insights.mjs'
test('market: screened, Shanghai boundary, matching periods and role',()=>{
 const now=Date.parse('2026-12-02T01:00:00Z')
 const a=['2026-11-30T16:00:00Z','2026-11-30T15:59:59Z','2025-12-01T00:00:00Z','2026-11-01T00:00:00Z'].map((created_at,i)=>({created_at,id:String(i),screenedInquiry:true,source:'website',primary_source:'linkedin'}))
 a.push({...a[0]},{...a[0],id:'new',screenedInquiry:false})
 const result=role=>compute(a,role,'month',{},now)
 for(const group of result('marketing').slice(0,3))assert.deepEqual(group.groups.map(g=>g.length),[1,1,1])
 assert.deepEqual(result('sales'),[])
 assert.equal(compute(a,'owner','month',{source:'email'},now)[0].groups[0].length,0)
})
test('source-only counts keep missing separate from measured zero',()=>{
 const [social,geo]=metricGroups({status:'available',period:{from:'2026-01-01',to:'2026-01-31'},platforms:[{platform:'Example',posts:1,followers:2,impressions:null,interactions:0}],geo:[{engine:'Test',brand_mentions:4,citations:0}]})
 assert.deepEqual(social.items[0].values.map(x=>x[1]),['1','—','2','0'])
 assert.deepEqual(geo.items[0].values.map(x=>x[1]),['—','4','0'])
 assert.throws(()=>metricGroups({status:'pending'}))
})
import {breakdown,facts} from '../assets/market-insights.mjs'
test('四项分布与官方询盘同一口径，同名业务员分开，缺项不推断',()=>{
 const names=new Map([['a','示例'],['b','示例']]),stage=r=>r.status,country=x=>x
 const rows=['a','b',null].map((owner_id,i)=>({id:String(i),created_at:new Date().toISOString(),owner_id,screenedInquiry:true,product_category:i?'锁':'门',target_country:i?'西班牙':'',validity:i?'pending':'valid',status:'已报价'}))
 const selected=compute([...rows,{...rows[0],id:'unscreened',screenedInquiry:false},rows[0]],'marketing','month')[0].groups[0]
 for(const key of ['seller','product','progress','country']){
  const groups=breakdown(selected,key,names,stage,country)
  assert.equal(groups.flatMap(g=>g.items).length,3)
  assert.equal(groups.length,key==='seller'?3:2)
 }
 assert.equal(facts(rows[2],names,stage,country).seller,'未分配')
 assert.equal(facts(rows[0],names,stage,country).country,'国家未明确')
 assert.equal(facts(rows[1],names,stage,country).progress,'待确认有效性')
})

test('GEO shares use citations and preserve missing fields',()=>{
 assert.deepEqual(geoTotals([{samples:5,citations:2},{samples:7,citations:1,brand_mentions:2}]),{samples:12,citations:3,brand_mentions:null,shares:['66.7%','33.3%']})
 assert.deepEqual(geoTotals([{citations:0}]).shares,['—'])
 assert.equal(geoTotals([{}, {citations:4}]).citations,null)
 assert.equal(geoTotals([]).samples,null)
})
