export function initialLeadFollowup(values){
 const note=String(values.progress_note||'').trim(),due=String(values.followup_due||'').trim();
 if(note&&(note.length<4||note.length>2000))throw Error('当前跟进情况需4—2000字');
 if(due&&!note)throw Error('请填写当前跟进情况后安排下次跟进');
 let next_due_at=null;
 if(due){
  if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(due))throw Error('下次跟进时间格式不正确');
  const date=new Date(due+':00+08:00');
  if(!Number.isFinite(date.getTime())||new Date(date.getTime()+8*3600000).toISOString().slice(0,16)!==due)throw Error('下次跟进时间无效');
  next_due_at=date.toISOString();
 }
 return {note,next_due_at};
}
export function followupAction(action,due){return String(action||'').trim()||(due?'跟进客户':'')}
