import {test} from 'node:test'
import assert from 'node:assert/strict'
import {compute,socialLine} from '../assets/market-insights.mjs'
test('market: screened, Shanghai boundary, matching periods and role',()=>{
 const now=Date.parse('2026-12-02T01:00:00Z')
 const a=['2026-11-30T16:00:00Z','2026-11-30T15:59:59Z','2025-12-01T00:00:00Z','2026-11-01T00:00:00Z'].map((created_at,i)=>({created_at,id:String(i),screenedInquiry:true,source:'website',primary_source:'linkedin'}))
 a.push({...a[0]},{...a[0],id:'new',screenedInquiry:false})
 const result=role=>compute(a,role,'month',{},now)
 for(const group of result('marketing').slice(0,3))assert.deepEqual(group.groups.map(g=>g.length),[1,1,1])
 assert.deepEqual(result('sales'),[])
 assert.equal(compute(a,'owner','month',{source:'email'},now)[0].groups[0].length,0)
})
test('social: measured zero, missing and historical snapshot',()=>{
 const doc={kind:'instagram',sections:[{title:'来源日期与覆盖',body:'{"platform":"instagram","saved_posts":1}'},{title:'已发布逐帖明细 1/1',body:'发布：日期；views=0'}]}
 assert.match(socialLine('instagram',doc),/曝光 未返回 · 观看 0/)
 doc.sections[1].title='历史逐帖明细'
 assert.match(socialLine('instagram',doc),/暂无/)
})
