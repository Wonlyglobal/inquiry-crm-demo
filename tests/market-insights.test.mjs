import {test} from 'node:test'
import assert from 'node:assert/strict'
import {compute,metricGroups} from '../assets/market-insights.mjs'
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
