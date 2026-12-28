// The server distinguishes creation provenance from the editable source label.
// A CSV row labelled "website" is still a personally recorded opportunity.
export async function inquiryOrigins(rows,rpc,{dashboard=false}={}){
  const input=rows||[],origins=new Map();
  const ids=[...new Set(input.map(row=>row.id).filter(Boolean))];
  for(let start=0;start<ids.length;start+=200){
    const {data,error}=await rpc(dashboard?'get_dashboard_inquiry_origins':'get_inquiry_channel_origins',{target_ids:ids.slice(start,start+200)});
    if(error)throw new Error('官方渠道口径核对失败：'+(error.message||'请重试'));
    if(!Array.isArray(data))throw new Error('官方渠道口径返回异常，请刷新重试');
    data.forEach(item=>{if(ids.includes(item.id))origins.set(item.id,item.origin)});
  }
  return origins;
}
export async function officialInquiryRows(rows,rpc){
  const origins=await inquiryOrigins(rows,rpc);
  return (rows||[]).filter(row=>origins.get(row.id)==='official');
}

// Keep the full channel population for triage, quality rates and sales workflows.
// Only positively screened rows contribute to inquiry volume.
export async function dashboardChannelRows(rows,rpc){
  const origins=await inquiryOrigins(rows,rpc,{dashboard:true});
  return (rows||[]).filter(row=>['official','intake'].includes(origins.get(row.id)))
    .map(row=>({...row,screenedInquiry:origins.get(row.id)==='official'}));
}
