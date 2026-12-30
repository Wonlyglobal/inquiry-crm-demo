import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {chinaTime,monday,progress,splitWeek} from '../assets/personal-week.mjs'
const start='2026-12-28'
test('Beijing week, old outstanding only, deduplicated',()=>{
 const row=(id,due_at,done=false)=>({id,due_at,done,description:'test',revision:1})
 const a=row('a','2026-12-27T15:59:59Z')
 const b=row('b','2026-12-27T16:00:00Z',true)
 const c=row('c','2027-01-03T15:59:59Z')
 assert.equal(monday(chinaTime(c.due_at).slice(0,10)),start)
 assert.deepEqual(splitWeek([a,a,c,b,{...a,id:'x',done:true},row('next','2027-01-03T16:00:00Z')],start,4),[[a],[b,c]])
})
test('preserve progress from other weeks and reject nested markers',()=>{
 const next='\n〔周报 2027-01-04 · 进行中〕保留'
 const prior=progress({done:false,description:'待办\n〔周报 2026-12-28 · 待协调〕旧'+next},start)
 assert.equal(prior.note,'旧')
 assert.equal(prior.update('进行中','新'),'待办\n〔周报 2026-12-28 · 进行中〕新'+next)
 assert.throws(()=>prior.update('待协调',''))
 assert.throws(()=>prior.update('进行中',next))
 assert.throws(()=>prior.update('进行中','a'.repeat(501)))
})
for(const page of ['index.html','grace.html'])test(page+' mounts once for active current profile',()=>{
 const html=readFileSync(new URL('../'+page,import.meta.url),'utf8')
 assert.equal(html.split('id="personal-week-open"').length,2)
 assert.match(html,/weekActor=.*!crmReadOnly.*profile\.id===currentAuthUser\?\.id/)
 assert.match(html,/weekTrigger.classList.toggle\("hidden",!weekActor\(\)\)/)
})
