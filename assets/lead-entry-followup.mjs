export function initialLeadFollowup(values){
 const choice=values.progress_choice;
 const note=String((choice==null||choice==='custom'?values.progress_note:choice)||'').trim(),due=String(values.followup_due||'').trim();
 if(choice==='custom'&&!note)throw Error('请填写自定义跟进情况，或重新选择');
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

export function bindLeadNoteRequirement(form){
 const {progress_choice:choice,progress_note:note,followup_due:due}=form.elements;
 const label=form.querySelector('[data-note-label]');
 const custom=form.querySelector('[data-custom-note]');
 function sync(){
  choice.required=Boolean(due.value);
  note.required=choice.value==='custom';
  custom.hidden=note.disabled=!note.required;
  label.textContent=choice.required?'当前跟进情况 *（已安排下次跟进）':'当前跟进情况（选填）';
 }
 choice.addEventListener('change',sync);
 due.addEventListener('input',sync);
 due.addEventListener('change',sync);
 form.addEventListener('reset',()=>queueMicrotask(sync));
 form.ownerDocument.defaultView.addEventListener('pageshow',sync);
 sync();
}
