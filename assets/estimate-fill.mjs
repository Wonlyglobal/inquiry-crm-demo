// Standalone, blank-only write. Keep stage, validity and assignment out of the payload.
export function canFillEstimate(row,profile,readOnly){
 if(!row?.id||!profile?.id||readOnly||row.estimated_amount!=null||row.invalid_review_status==='pending')return false;
 if(profile.role!=='owner'&&!(profile.role==='sales'&&profile.id===row.owner_id))return false;
 return editableStage(row);
}

function editableStage(row){
 if(row.invalid_review_status==='pending'||row.archived_at||row.merged_into_id||row.excluded_from_dashboard)return false;
 if(row.validity==='pending')return row.status==='received';
 return row.validity==='valid'&&!!row.owner_id&&
  ['received','qualified','contacted','quoted','sample_sent','negotiating'].includes(row.status)&&
  (row.status!=='contacted'||!!row.first_valid_contact_at);
}

export function estimateInput(value,code){
 const amount=String(value??'').trim().normalize('NFKC');
 if(!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(amount)){
  throw Error('请输入非负金额，最多保留两位小数');
 }
 const digits=amount.replaceAll(',','').replace(/^0+(?=\d)/,'');
 if(digits.split('.')[0].length>16)throw Error('预计金额整数部分最多 16 位');
 const currency=String(code??'').trim().toUpperCase();
 if(!/^[A-Z]{3}$/.test(currency))throw Error('请选择币种或输入三位币种代码');
 return {estimated_amount:digits,currency};
}

export async function fillEstimate(client,row,amount,code){
 const values=estimateInput(amount,code);
 if(row.estimated_amount!=null)throw Error('已有预计金额，不能重复补录');
 if(row.currency&&row.currency!==values.currency)throw Error('请保留原有币种');
 let query=client.from('inquiries').update({...values,updated_at:new Date().toISOString()})
  .eq('id',row.id).is('estimated_amount',null);
 for(const key of ['status','validity','owner_id','invalid_review_status','currency']){
  query=row[key]==null?query.is(key,null):query.eq(key,row[key]);
 }
 const {data,error}=await query.select('id,estimated_amount,currency,updated_at').maybeSingle();
 if(error)throw Error('保存未确认，请检查网络和编辑权限，核对商机后重试');
 if(!data||data.id!==row.id||data.estimated_amount==null||Number(data.estimated_amount)!==Number(values.estimated_amount)||data.currency!==values.currency){
  throw Error('商机已变化或无编辑权限，请重新打开核对，已有金额不会被覆盖');
 }
 return data;
}

export function canCorrectEstimate(row,profile,readOnly,verifiedImport=false){
 if(!row?.id||!profile?.id||row.estimated_amount==null||!editableStage(row))return false;
 if(profile.role==='marketing')return verifiedImport===true;
 return !readOnly&&(profile.role==='owner'||(profile.role==='sales'&&profile.id===row.owner_id));
}

function cents(value){
 const [whole,fraction='']=String(value).split('.');
 return whole+'.'+fraction.padEnd(2,'0');
}

export async function correctEstimate(client,row,amount,code,reason){
 const values=estimateInput(amount,code);
 const why=String(reason??'').trim();
 if(!why||why.length>200||/[\x00-\x1f\x7f]/.test(why))throw Error('请填写修改原因，最多 200 字');
 if(row.estimated_amount==null||!row.updated_at)throw Error('请重新打开商机，核对原金额');
 if(cents(values.estimated_amount)===cents(row.estimated_amount)&&values.currency===row.currency)throw Error('预计金额和币种未变化');
 if(['quoted','sample_sent','negotiating'].includes(row.status)&&cents(values.estimated_amount)==='0.00')throw Error('报价及后续阶段预计金额须大于零');
 const {data,error}=await client.rpc('correct_inquiry_estimate',{
  target_inquiry_id:row.id,previous_updated_at:row.updated_at,previous_amount:String(row.estimated_amount),
  previous_currency:row.currency??null,new_amount:values.estimated_amount,new_currency:values.currency,change_reason:why
 });
 if(error?.code==='P0001')throw Error('商机已变化或无编辑权限，请重新打开核对');
 if(error||data?.id!==row.id||!data.updated_at||cents(data.estimated_amount)!==cents(values.estimated_amount)||data.currency!==values.currency)
  throw Error('保存未确认，请检查网络并重新核对商机');
 return data;
}

export async function mountEstimate(host,{record,profile,readOnly,client,isCurrent,onSaved,importWorkspace}){
 host.replaceChildren();
 if(!profile?.id)return;
 let verifiedImport=false;
 const result=document.createElement('div');
 if(profile.role==='marketing'){
  if(record.estimated_amount==null||!editableStage(record)||importWorkspace?.actor_id!==profile.id||
   !importWorkspace.can_import||!importWorkspace.can_supplement_imported)return;
  host.append(result);
  result.setAttribute('role','status');
  result.textContent='正在核对金额修改权限…';
  try{
   const check=await client.rpc('can_correct_imported_estimate',{target_inquiry_id:record.id});
   if(!isCurrent()||!host.contains(result))return;
   if(check.error)throw Error();
   verifiedImport=check.data===true;
   if(!verifiedImport){result.textContent='仅可修改有导入凭证的商机金额';return}
  }catch{result.textContent='无法核对金额修改权限，请重新打开商机';return}
 }else if(readOnly||!(profile.role==='owner'||(profile.role==='sales'&&profile.id===record.owner_id)))return;
 result.setAttribute('role','status');
 host.append(result);
 const allowed=()=>canCorrectEstimate(record,profile,readOnly,verifiedImport);
 function display(saved){
  result.className='estimate-result';
  result.textContent=(saved?'预计金额已保存 · ':'预计金额 · ')+String(record.estimated_amount)+' '+(record.currency||'币种待核实');
  if(!allowed()){
   const hint=document.createElement('small');
   hint.textContent='当前状态不支持修改预计金额';
   result.append(hint);return;
  }
  const edit=document.createElement('button');
  edit.type='button';edit.className='ghost estimate-edit';edit.textContent='修改金额';
  edit.onclick=()=>{
   if(!isCurrent()||!allowed())return;
   edit.remove();openForm(true);
  };
  result.append(edit);
  return edit;
 }
 if(record.estimated_amount!=null){display(false);return}
 if(canFillEstimate(record,profile,readOnly))openForm(false);

 function openForm(editing){
 const original={...record};
 const form=document.createElement('form');
 form.className='estimate-form'+(editing?' estimate-correction':'');
 form.noValidate=true;
 const submitText=editing?'保存修改':'补录预计金额';
 form.setAttribute('aria-label',editing?'修改预计金额':'补录预计金额');
 form.innerHTML=`
  <div class="estimate-fields">
   <label>预计金额<input class="input" name="amount" inputmode="decimal" autocomplete="off" required placeholder="填写预计金额" aria-describedby="estimate-note"></label>
   <label>币种<select class="input" name="currency" required aria-describedby="estimate-note">
    <option value="">请选择币种</option><option value="CNY">CNY 人民币</option><option value="USD">USD 美元</option>
    <option value="EUR">EUR 欧元</option><option value="other">其他币种</option>
   </select></label>
   <label hidden>币种代码<input class="input" name="code" maxlength="3" autocomplete="off" placeholder="如 GBP" aria-describedby="estimate-note"></label>
   ${editing?'<label class="estimate-reason">修改原因（必填）<input class="input" name="reason" required maxlength="200" placeholder="例如，客户更新了采购数量" aria-describedby="estimate-note"></label><button class="ghost" type="button">取消</button>':''}
   <button type="submit" class="primary">${submitText}</button>
  </div>
  <small id="estimate-note" role="status"></small>`;
 host.append(form);
 const {amount,currency,code,reason}=form.elements;
 const note=form.querySelector('small'),button=form.querySelector('[type=submit]');
 const hint=editing?'仅修改预计金额和币种，保留修改记录，不影响阶段或成交金额。':
  record.currency?'保留原币种，仅补录预计金额。':'只补空白金额和币种，不改变阶段、有效性或负责人。';
 note.textContent=hint;
 if(record.currency){
  if(![...currency.options].some(o=>o.value===record.currency))currency.add(new Option(record.currency,record.currency));
  currency.value=record.currency;
  currency.disabled=!editing;
 }
 let busy=false;
 if(editing){
  amount.value=String(record.estimated_amount);
  amount.focus();amount.select();
  form.querySelector('[type=button]').onclick=()=>{if(!busy){form.remove();display(false)?.focus()}};
 }
 currency.onchange=()=>{code.parentElement.hidden=currency.value!=='other'};
 form.oninput=()=>{note.textContent=hint;note.classList.remove('estimate-error')};
 form.onsubmit=async event=>{
  event.preventDefault();
  if(busy||!isCurrent()||!(editing?allowed():canFillEstimate(record,profile,readOnly)))return;
  busy=true;
  const inputs=[...form.elements].filter(el=>!el.disabled);
  inputs.forEach(el=>el.disabled=true);
  button.textContent='保存中…';
  note.textContent='正在核对并保存预计金额…';
  try{
   const unit=currency.value==='other'?code.value:currency.value;
   const data=editing?await correctEstimate(client,original,amount.value,unit,reason.value):
    await fillEstimate(client,original,amount.value,unit);
   if(!isCurrent()||!host.contains(form))return;
   Object.assign(record,data);
   form.remove();
   display(true)?.focus();
   onSaved(data,editing);
  }catch(error){
   if(!isCurrent()||!host.contains(form))return;
   note.textContent=error.message;
   note.classList.add('estimate-error');
   inputs.forEach(el=>el.disabled=false);
   button.textContent=submitText;
   busy=false;
   if(editing&&/修改原因/.test(error.message))reason.focus();
   else if(/币种/.test(error.message))(currency.value==='other'?code:currency).focus();
   else amount.focus();
  }
 };
 }
}
