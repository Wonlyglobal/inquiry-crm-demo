import test from 'node:test'
import assert from 'node:assert/strict'
import {dashboardChannelRows} from '../assets/official-inquiries.mjs'
test('communication is excluded from both screened and channel totals',async()=>{
 const data=['official','communication','personal','intake'].map((origin,id)=>({id:String(id),origin}))
 const rows=await dashboardChannelRows(data,async()=>({data}))
 assert.deepEqual(rows.map(x=>x.origin),['official','intake'])
 assert.deepEqual(rows.filter(x=>x.screenedInquiry).map(x=>x.origin),['official'])
})
