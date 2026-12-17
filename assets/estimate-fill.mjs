// Standalone, blank-only write. Keep stage, validity and assignment out of the payload.
export function canFillEstimate(row,profile,readOnly){
 if(!row?.id||!profile?.id||readOnly||row.estimated_amount!=null||row.invalid_review_status==='pending')return false;
 if(profile.role!=='owner'&&!(profile.role==='sales'&&profile.id===row.owner_id))return false;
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

export function mountEstimate(host,{record,profile,readOnly,client,isCurrent,onSaved}){
 host.replaceChildren();
 if(readOnly||!profile?.id||!(profile.role==='owner'||(profile.role==='sales'&&profile.id===record.owner_id)))return;
 const result=document.createElement('div');
 result.setAttribute('role','status');
 host.append(result);
 function display(saved){
  result.className='estimate-result';
  result.textContent=(saved?'预计金额已保存 · ':'预计金额 · ')+String(record.estimated_amount)+' '+(record.currency||'币种待核实');
 }
 if(record.estimated_amount!=null){display(false);return}
 if(!canFillEstimate(record,profile,readOnly))return;
 const form=document.createElement('form');
 form.className='estimate-form';
 form.noValidate=true;
 form.setAttribute('aria-label','补录预计金额');
 form.innerHTML=`
  <div class="estimate-fields">
   <label>预计金额<input class="input" name="amount" inputmode="decimal" autocomplete="off" required placeholder="填写预计金额" aria-describedby="estimate-note"></label>
   <label>币种<select class="input" name="currency" required aria-describedby="estimate-note">
    <option value="">请选择币种</option><option value="CNY">CNY 人民币</option><option value="USD">USD 美元</option>
    <option value="EUR">EUR 欧元</option><option value="other">其他币种</option>
   </select></label>
   <label hidden>币种代码<input class="input" name="code" maxlength="3" autocomplete="off" placeholder="如 GBP" aria-describedby="estimate-note"></label>
   <button type="submit" class="primary">补录预计金额</button>
  </div>
  <small id="estimate-note" role="status"></small>`;
 host.append(form);
 const {amount,currency,code}=form.elements;
 const note=form.querySelector('small'),button=form.querySelector('button');
 const hint=record.currency?'保留原币种，仅补录预计金额。':'只补空白金额和币种，不改变阶段、有效性或负责人。';
 note.textContent=hint;
 if(record.currency){
  if(![...currency.options].some(o=>o.value===record.currency))currency.add(new Option(record.currency,record.currency));
  currency.value=record.currency;
  currency.disabled=true;
 }
 let busy=false;
 currency.onchange=()=>{code.parentElement.hidden=currency.value!=='other'};
 form.oninput=()=>{note.textContent=hint;note.classList.remove('estimate-error')};
 form.onsubmit=async event=>{
  event.preventDefault();
  if(busy||!isCurrent()||!canFillEstimate(record,profile,readOnly))return;
  busy=true;
  const inputs=[amount,currency,code,button].filter(el=>!el.disabled);
  inputs.forEach(el=>el.disabled=true);
  button.textContent='保存中…';
  note.textContent='正在核对并保存预计金额…';
  try{
   const data=await fillEstimate(client,record,amount.value,currency.value==='other'?code.value:currency.value);
   if(!isCurrent()||!host.contains(form))return;
   Object.assign(record,data);
   form.remove();
   display(true);
   onSaved(data);
  }catch(error){
   if(!isCurrent()||!host.contains(form))return;
   note.textContent=error.message;
   note.classList.add('estimate-error');
   inputs.forEach(el=>el.disabled=false);
   button.textContent='补录预计金额';
   busy=false;
   if(/币种/.test(error.message))(currency.value==='other'?code:currency).focus();
   else amount.focus();
  }
 };
}
