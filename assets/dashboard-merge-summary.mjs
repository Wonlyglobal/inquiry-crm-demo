// Existing authorized merge workspace only; failures are unknown, never zero.
export async function countMergedInquiries(rows,loadHistory){
 const ids=[...new Set(rows.map(row=>row.id).filter(Boolean))];
 if(ids.length>200)return null;
 let next=0,failed=false;const merged=new Set();
 await Promise.all(Array.from({length:Math.min(3,ids.length)},async()=>{
  while(next<ids.length){const id=ids[next++];try{const history=await loadHistory(id);if(!Array.isArray(history))throw Error('invalid_history');for(const item of history){if(!item.source_id)throw Error('missing_source');merged.add(item.source_id)}}catch{failed=true}}
 }));
 return failed?null:merged.size;
}
