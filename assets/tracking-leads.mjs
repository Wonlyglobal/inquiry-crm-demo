export async function showTrackingLeads(host,client,rows){
  const slots=host.querySelectorAll('[data-tracking-lead]');
  let matches;
  try {
    const {data,error}=await client.rpc('mail_tracking_leads',{target_ids:rows.map(row=>row.id)});
    if(!error)matches=new Map(data.map(row=>[row.tracking_id,row]));
  } catch { /* Keep engagement metrics usable when the lookup is unavailable. */ }
  if(!host.isConnected)return;
  slots.forEach((slot,index)=>{
    const match=matches?.get(rows[index].id);
    if(!match){slot.textContent=matches?'客户线索 · 未匹配到可见线索':'客户线索 · 暂时无法核对';return}
    if(match.basis==='multiple'){slot.textContent='客户线索 · 同一邮箱有多条线索，待核对';return}
    const link=document.createElement('a');
    link.href='/sales-leads.html?'+new URLSearchParams({lead:match.lead_id,recorded:match.recorded})+'#lead-details';
    link.textContent=match.label+' ↗';
    link.style.cssText='color:#111;text-decoration:underline;text-underline-offset:3px';
    link.target='_blank';
    link.rel='noopener';
    slot.replaceChildren('客户线索 · ',link,match.basis==='direct'?' · 从该线索发起':match.basis==='inquiry'?' · 商机与邮箱一致':' · 按收件邮箱匹配');
  });
}

export function composeTracking(box,caption,cc,schedule,to){
  let preferred=true;
  function sync(){
    const reason=/[,;，；]/.test(to.value)?'多人收件':'';
    box.disabled=!!reason;
    box.checked=preferred&&!reason;
    caption.textContent=reason?reason+'，本封不追踪':(schedule.value?'实际发出后开始 · ':'')+(cc.value.trim()?'含抄送，整封统计，无法区分谁打开或点击':'可取消');
    return box.checked;
  }
  box.addEventListener('change',()=>{if(!box.disabled)preferred=box.checked});
  for(const field of [cc,schedule,to]){
    field.addEventListener('input',sync);
    field.addEventListener('change',sync);
  }
  return {sync,reset(value=true){preferred=value;sync()}};
}
