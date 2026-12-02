import {followupSource,followupSummaryZh} from './followup-summary-zh.mjs?v=20261202-notes1';
export function manualNoteHistory(notes=[]){
 return notes.filter(note=>followupSource(note).kind==='manual').slice().sort((a,b)=>Date.parse(b.created_at)-Date.parse(a.created_at));
}
export function paintManualNotes(host,notes=[],formatDate=value=>new Date(value).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false})){
 host.replaceChildren();
 const records=manualNoteHistory(notes);
 if(!records.length){host.textContent='暂无手动跟进备注';return records;}
 const methods={email:'邮件',whatsapp:'WhatsApp',phone:'电话',meeting:'会议',other:'其他'};
 for(const note of records){
  const row=document.createElement('article');row.className='inquiry-manual-note';row.setAttribute('data-manual-note',String(note.id));
  const head=document.createElement('strong');head.textContent=(note.profiles?.full_name||'记录人未提供')+' · 手动备注 · '+(methods[note.method]||'其他');
  const date=document.createElement('small');date.textContent=note.created_at?formatDate(note.created_at):'记录时间未提供';
  const body=document.createElement('p');body.textContent=followupSummaryZh(note).text;
  const original=document.createElement('details'),summary=document.createElement('summary'),pre=document.createElement('pre');summary.textContent='查看原备注';pre.textContent=note.content||'';original.append(summary,pre);row.append(head,date,body,original);
  if(note.customer_feedback){const feedback=document.createElement('p');feedback.textContent='客户反馈：'+note.customer_feedback;row.append(feedback)}
  if(note.next_follow_up_at){const next=document.createElement('small');next.textContent='下次跟进：'+formatDate(note.next_follow_up_at);row.append(next)}
  host.append(row);
 }
 return records;
}
