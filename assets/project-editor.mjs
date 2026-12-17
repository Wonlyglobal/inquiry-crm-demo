import {signingTerms} from './customer-template.mjs?v=20261217-terms';
import {bindProjectSelector} from './project-nodes.mjs?v=20261216-nodes17';

export function fillSigningTerms(select,value='',allowClear=false){
 const blank=new Option(value&&allowClear?'清空签约期限':'未填写','');
 blank.disabled=!!value&&!allowClear;
 select.replaceChildren(blank,...signingTerms.map(term=>new Option(term,term)));
 select.value=value||'';
}

export async function saveProjectFields(client,record,changes){
 let query=client.from('inquiries').update(changes).eq('id',record.id);
 for(const field of Object.keys(changes)){
  query=record[field]==null?query.is(field,null):query.eq(field,record[field]);
 }
 const {data,error}=await query.select('id,project_status,signing_term').maybeSingle();
 if(error)throw error;
 if(!data||data.id!==record.id||Object.keys(changes).some(k=>data[k]!==changes[k])){
  throw Error('资料已变化或无编辑权限，请重新打开核对');
 }
 return data;
}

export function bindProjectEditor({root,record,editable,workflowReady,client,confirm,isCurrent}){
 const get=id=>root.querySelector('#'+id);
 const status=get('detail-project-status'),term=get('detail-signing-term'),follow=get('follow-signing-term');
 const button=get('save-node-only'),message=get('project-save-message'),note=get('follow-term-note');
 const summary=get('detail-glance-term');
 const showTerm=()=>{
  summary.textContent=record.signing_term||'未填写';
  fillSigningTerms(term,record.signing_term,true);
  fillSigningTerms(follow,record.signing_term);
 };
 const bindStatus=()=>bindProjectSelector(status,get('project-node-caption'),record);
 bindStatus();
 showTerm();
 const readonly='仅老板或负责该商机的业务员可编辑';
 const hint='签约期限可单独保存，不影响预计采购日期。';
 message.textContent=editable?hint:readonly;
 note.textContent=!editable?readonly:!workflowReady?'当前仅可保存纪要，签约期限保持不变。':'随本次跟进保存，未调整时保留原值。';
 let saving=false;
 function lock(busy){
  saving=busy;
  status.disabled=term.disabled=button.disabled=busy||!editable;
  follow.disabled=busy||!editable||!workflowReady;
 }
 lock(false);
 // Both tabs edit the same value. Only the detail editor can explicitly clear it.
 term.onchange=()=>{
  follow.value=term.value||record.signing_term||'';
  message.textContent='签约期限已选择，点击下方按钮保存。';
 };
 follow.onchange=()=>{
  term.value=follow.value;
  message.textContent=term.value===(record.signing_term||'')?hint:'签约期限尚未保存';
 };
 button.onclick=async()=>{
  if(!editable||saving||!isCurrent())return;
  const changes={},clear=[];
  for(const [key,input,label] of [['project_status',status,'项目状态'],['signing_term',term,'签约期限']]){
   const next=input.value||null;
   if(next===(record[key]??null))continue;
   changes[key]=next;
   if(!next)clear.push(label);
  }
  if(!Object.keys(changes).length){message.textContent='项目状态和签约期限均未改变';return}
  lock(true);
  button.textContent='保存中…';
  try{
   if(clear.length&&!await confirm('确认清空'+clear.join('和')+'？')){
    message.textContent='已取消，修改尚未保存';
    return;
   }
   if(!isCurrent())return;
   const saved=await saveProjectFields(client,record,changes);
   if(!isCurrent())return;
   Object.assign(record,saved);
   bindStatus();
   showTerm();
   message.textContent='已保存 · 签约期限 '+summary.textContent;
  }catch(err){
   if(isCurrent())message.textContent='保存未确认，请核对后重试。'+err.message;
  }finally{
   if(isCurrent()){lock(false);button.textContent='保存项目状态与期限'}
  }
 };
 button.textContent='保存项目状态与期限';
 return {
  startFollow(){
   if(saving)return false;
   lock(true);
   return true;
  },
  finishFollow(savedTerm){
   if(!isCurrent())return;
   lock(false);
   if(savedTerm){
    record.signing_term=savedTerm;
    showTerm();
    message.textContent='签约期限已随跟进保存';
   }
  }
 };
}
