import {insertLeadReview} from './grace-sales-review.mjs?v=1';
import {scheduledForLead,scheduledSummary,openScheduledMail} from './scheduled-mail.mjs?v=20261216-queue1';
import {followupAction} from './lead-entry-followup.mjs?v=20261204-1';
import {countryView,countryChoices} from './country-view.mjs?v=20261125-1';
import {leadInformationHtml} from './lead-detail-ui.mjs?v=20261217-leads27';
import {sources,estimateCurrencies,estimateIssues} from './sales-leads.mjs?v=20261112-estimate1';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const stamp=v=>v?new Date(v).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false}):'—';
export const beijingInput=v=>v?new Date(new Date(v).getTime()+8*3600000).toISOString().slice(0,16):'';
export const beijingInstant=v=>v?new Date(v+':00+08:00').toISOString():null;
export function activityReadback(detail,receipt,note){return detail?.lead?.id===receipt?.id?(detail.history||[]).find(item=>item.note===note.trim()&&(!receipt.saved_at||item.at===receipt.saved_at)):null}
export function profileFields(lead){return Object.fromEntries(['company','contact','country','demand'].map(k=>[k,lead[k]||'']))}
export function mountPersonalLeadWorkflow(host,{rpc,db,actorId,names,onChanged=async()=>{},status=()=>{}}){
 let refreshMail;
 let page={items:[],total:0,offset:0,limit:50,due:0},selected=null,historyOffset=0,busy=false,listSequence=0,detailSequence=0;
 const drafts=new Map(),dirtyForms=new Set();
 host.innerHTML=`<div class="entry-heading"><div><h2 id="lead-details-title">我的客户线索</h2><p>本人录入线索 · 官方询盘单独管理</p></div><a class="lead-link-button" href="#entry">＋录入线索</a></div><div class="lead-details-tools"><label>搜索客户信息<input type="search" data-personal-search placeholder="线索编号、客户、联系人、国家或联系方式" maxlength="300"></label><label>状态<select data-personal-state><option value="pending">待转化</option><option value="all">全部线索</option><option value="converted">已转为商机</option><option value="due">到期待办</option></select></label><label>跟进优先级<select data-personal-grade><option value="">全部等级</option><option value="A">A · 重点客户</option><option value="B">B · 常规跟进</option><option value="C">C · 持续培育</option><option value="ungraded">未分级</option></select></label><label>国家 / 地区<select data-personal-country><option value="">全部国家 / 地区</option></select></label><label>排序<select data-personal-sort><option value="recent">最近录入</option><option value="country">按国家 / 地区</option></select></label><button type="button" data-personal-refresh class="button-secondary">查询 / 刷新</button></div><p data-personal-status role="status"></p><p data-personal-due></p><div data-personal-detail tabindex="-1" hidden></div><div class="scroll lead-list-scroll"><table><thead><tr><th>客户 / 联系人</th><th>国家 / 联系方式</th><th>需求 / 最近跟进</th><th>下一步行动</th><th>操作</th></tr></thead><tbody data-personal-rows></tbody></table></div><div class="button-group"><button type="button" data-personal-prev class="button-secondary">上一页</button><span data-personal-page></span><button type="button" data-personal-next class="button-secondary">下一页</button></div>`;
 const $=s=>host.querySelector(s),setStatus=t=>{$('[data-personal-status]').textContent=t};
 function renderList(){
  const currentCountry=$('[data-personal-country]').value;$('[data-personal-country]').innerHTML='<option value="">全部国家 / 地区</option>'+countryChoices((page.countries||[]).map(c=>c.country)).map(c=>`<option value="${esc(c.key)}">${esc(c.label)}</option>`).join('');$('[data-personal-country]').value=currentCountry;
  $('[data-personal-due]').innerHTML=`<button type="button" class="button-secondary" data-show-due>到期待办 ${page.due} 条</button>`;
  $('[data-show-due]').onclick=()=>{$('[data-personal-state]').value='due';run(()=>refresh(0))};
  $('[data-personal-page]').textContent=page.total?`${page.offset+1}—${Math.min(page.offset+50,page.total)} / ${page.total} 条`:'0 条';
  $('[data-personal-prev]').disabled=busy||page.offset===0;$('[data-personal-next]').disabled=busy||page.offset+50>=page.total;
  $('[data-personal-rows]').innerHTML=page.items.map(l=>`<tr><td><button type="button" data-open="${esc(l.id)}" class="lead-customer-button">${esc(l.company||l.contact)}</button>${l.lead_no?'<small>'+esc(l.lead_no)+(l.inquiry_no?' · #'+esc(String(l.inquiry_no).padStart(6,'0')):'')+'</small>':''}<small>${esc(l.contact)} · 录入 ${esc(stamp(l.recorded_at))}</small><small>${l.customer_grade?esc(l.customer_grade)+'级 · ':''}${l.inquiry_id?'已转为个人商机':'待转化'}</small></td><td>${esc(countryView(l.country).label)}${countryView(l.country).label!==l.country?`<small title="原始填写">${esc(l.country)}</small>`:''}<small>${esc(l.email||l.phone||'联系方式待补充')}</small></td><td>${esc(l.demand)}<small>${esc(l.progress_note||'尚未记录跟进')} · ${esc(stamp(l.progress_at))}</small></td><td>${esc(l.next_action||'未安排')}<small>${esc(stamp(l.next_due_at))} ${l.next_done_at?'已完成':l.next_due_at?'待完成':''}</small></td><td><button type="button" class="button-secondary" data-open="${esc(l.id)}" ${!l.inquiry_id?'data-personal-progress':''}>${l.inquiry_id?'查看记录':'记录跟进'}</button></td></tr>`).join('')||'<tr><td colspan="5">当前条件没有线索，可切换“全部线索”或清空搜索。</td></tr>';
  host.querySelectorAll('[data-open]').forEach(b=>b.onclick=()=>run(()=>open(b.dataset.open,0,{record:b.hasAttribute('data-personal-progress')})));
 }
 async function refresh(offset=page.offset){const seq=++listSequence;const result=await rpc('personal_sales_lead_grade_list',{search_text:$('[data-personal-search]').value.trim(),lead_state:$('[data-personal-state]').value,page_offset:offset,country_key:$('[data-personal-country]').value,sort_order:$('[data-personal-sort]').value,grade_key:$('[data-personal-grade]').value});if(seq!==listSequence)return;page=result;renderList();setStatus(`服务器核对 ${stamp(page.as_of)}（北京时间），共 ${page.total} 条；每页50条。`)}
 async function run(fn){if(busy)return;busy=true;host.querySelectorAll('button,input,select,textarea').forEach(b=>b.disabled=true);try{await fn()}catch(e){setStatus(e.message);status(e.message)}finally{busy=false;host.querySelectorAll('button,input,select,textarea').forEach(b=>b.disabled=false);renderList();const prev=$('[data-history-prev]'),next=$('[data-history-next]');if(prev)prev.disabled=historyOffset===0;if(next)next.disabled=!selected||historyOffset+50>=selected.history_total}}
 function confirmDiscard(message){return new Promise(resolve=>{const box=document.createElement('div');box.className='lead-convert-review';box.setAttribute('role','alertdialog');box.setAttribute('aria-label','确认放弃未保存修改');box.innerHTML=`<p>${esc(message)}</p><button type="button" data-keep-editing>继续编辑</button><button type="button" class="button-secondary" data-drop-editing>放弃修改并继续</button>`;host.prepend(box);box.querySelector('[data-keep-editing]').onclick=()=>{box.remove();resolve(false)};box.querySelector('[data-drop-editing]').onclick=()=>{box.remove();resolve(true)};box.scrollIntoView({block:'center'});box.querySelector('[data-keep-editing]').focus()})}
 async function mayReplace(){return !dirtyForms.size||await confirmDiscard('有尚未保存的资料修改，是否放弃后继续？跟进草稿会在本页保留。')}
 async function open(id,offset=0,{focus=true,record=false}={}){if(!await mayReplace())return;dirtyForms.clear();const seq=++detailSequence;const result=await rpc('personal_sales_lead_detail',{target_id:id,history_offset:offset});if(seq!==detailSequence)return;selected=result;historyOffset=offset;renderDetail();if(focus){$('[data-personal-detail]').scrollIntoView({block:'start'});$('[data-personal-detail]').focus({preventScroll:true});if(record){const input=$('[data-activity-form] textarea');input.scrollIntoView({block:'center'});input.focus({preventScroll:true});}}}
 function renderDetail(){
  if(!selected)return;const l=selected.lead,panel=$('[data-personal-detail]');panel.hidden=false;
  const draft=drafts.get(l.id)||{note:'',next_action:l.next_action||'',due:beijingInput(l.next_due_at),done:!!l.next_done_at,request_id:crypto.randomUUID()};
  panel.innerHTML=leadInformationHtml(l,{actor:{role:'sales',id:'readonly'},names,sources,stage:l.inquiry_id?'已转为个人商机':'待转化'}).replace('<p>当前为只读查看，跟进及转化由负责业务员完成。</p>','')+`
  ${/^[^@,;<>\s]+@[^@,;<>\s]+\.[^@,;<>\s]+$/.test(String(l.email||'').trim())?`<a href="/#compose-lead/${encodeURIComponent(l.id)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;background:#111;color:white;padding:10px 18px;border-radius:9px;text-decoration:none;margin:10px 0">写邮件 ↗</a>`:'<p>补齐有效邮箱后可直接写邮件。</p>'}
  <section data-lead-mail aria-live="polite" style="background:white;color:#171717;border:1px solid #ccc;border-radius:12px;padding:14px;margin:10px 0"></section>
  ${!l.inquiry_id?`<div class="lead-detail-actions"><div class="lead-maintenance-actions" role="group" aria-label="维护客户资料"><button type="button" data-toggle-edit class="button-secondary">修订基础资料</button><button type="button" data-toggle-contact class="button-secondary">补充联系方式</button><button type="button" data-toggle-estimate class="button-secondary">维护预计金额</button></div><div class="lead-conversion-action">${l.email||l.phone?'<button type="button" data-start-convert>转为个人商机</button>':'<span>补齐邮箱或电话后可转商机。</span>'}</div></div>
  <form data-profile-form class="grid" hidden><label>客户名称<input name="company" maxlength="300" value="${esc(l.company)}"></label><label>联系人<input name="contact" maxlength="200" value="${esc(l.contact)}"></label><label>国家/地区<input name="country" required maxlength="300" value="${esc(l.country)}"></label><label class="wide">需求<textarea name="demand" required minlength="4" maxlength="10000">${esc(l.demand)}</textarea></label><p>保留来源、获取日期、实际录入时间及修订记录。</p><button type="submit">保存基础资料</button></form>
  <form data-contact-form class="grid" hidden><label>邮箱<input name="email" type="email" maxlength="320" value="${esc(l.email)}"></label><label>电话/WhatsApp<input name="phone" maxlength="300" value="${esc(l.phone)}"></label><button type="submit">保存联系方式</button></form>
  <form data-estimate-form class="grid" hidden><label>预计金额<input type="number" name="estimated_amount" min="0" max="999999999999.99" step="0.01" value="${esc(l.estimated_amount??'')}"></label><label>币种<select name="currency">${Object.entries({...estimateCurrencies,...(l.currency&&!estimateCurrencies[l.currency]?{[l.currency]:l.currency}:{})}).map(([k,v])=>`<option value="${esc(k)}" ${k===(l.currency||'CNY')?'selected':''}>${esc(v)} ${esc(k)}</option>`).join('')}</select></label><button type="submit">保存预计金额</button></form>
  <div data-convert-review hidden class="lead-convert-review"><p>确认已形成询价或会议等商机后转化，归属本人。保留原线索、来源、录入时间与线索跟进历史；商机私有沟通仍在商机中记录。</p><button type="button" data-confirm-convert>确认转为个人商机</button><button type="button" data-cancel-convert class="button-secondary">暂不转化</button></div>`:''}
  <section data-lead-history><h4>跟进记录（${selected.history_total} 条）</h4><ol class="lead-activity-history">${selected.history.map(e=>`<li><strong>${esc(stamp(e.at))}</strong><p class="lead-long-text">${esc(e.note)}</p>${e.next_action?`<p>下一步：${esc(e.next_action)} · ${esc(stamp(e.next_due_at))} ${e.next_done_at?'已完成':'待完成'}</p>`:''}</li>`).join('')||'<li>尚无线索跟进记录</li>'}</ol><div class="button-group"><button type="button" data-history-prev ${historyOffset===0?'disabled':''}>较新记录</button><span>${selected.history_total?historyOffset+1:0}—${Math.min(historyOffset+50,selected.history_total)} / ${selected.history_total}</span><button type="button" data-history-next ${historyOffset+50>=selected.history_total?'disabled':''}>较早记录</button></div></section>
  <p data-activity-save-status role="status"></p><form data-activity-form><label>当前跟进情况<textarea name="note" required minlength="4" maxlength="2000">${esc(draft.note)}</textarea></label><div class="grid"><label>下一步行动（选填）<input name="next_action" maxlength="1000" value="${esc(draft.next_action)}"></label><label>预计下次跟进时间（北京时间）<input name="due" type="datetime-local" value="${esc(draft.due)}"></label></div><label><input type="checkbox" name="done" ${draft.done?'checked':''}>该行动已完成</label><small>仅填共享跟进摘要，勿填私有邮件、合同或付款资料。</small><div class="button-group"><button type="submit">保存本次跟进</button><button type="button" class="button-secondary" data-discard>放弃未保存跟进</button></div><small data-draft-status>${drafts.has(l.id)?'有未保存跟进':''}</small></form>`;
  insertLeadReview(panel.querySelector('[data-lead-mail]'),l,actorId);
  refreshMail=mountLeadMail(panel.querySelector('[data-lead-mail]'),rpc,l.id,db,actorId);
  panel.querySelector('[data-close-lead]').onclick=async()=>{if(!await mayReplace())return;dirtyForms.clear();selected=null;panel.hidden=true};
  for(const kind of ['profile','contact','estimate']){const form=panel.querySelector(`[data-${kind}-form]`);if(!form)continue;panel.querySelector(`[data-toggle-${kind==='profile'?'edit':kind}]`).onclick=()=>{form.hidden=!form.hidden};form.oninput=()=>dirtyForms.add(kind);form.onsubmit=e=>{e.preventDefault();const v=Object.fromEntries(new FormData(form));run(async()=>{if(kind==='profile')await rpc('correct_personal_sales_lead',{target_id:l.id,expected:profileFields(l),changes:v});if(kind==='contact')await rpc('update_sales_lead_contact',{target_id:l.id,email_value:v.email,phone_value:v.phone});if(kind==='estimate'){const errors=estimateIssues(v);if(errors.length)throw Error(errors.join('；'));await rpc('update_sales_lead_estimate',{target_id:l.id,amount_value:v.estimated_amount,currency_value:v.currency})}dirtyForms.delete(kind);await reloadSaved(l.id,'资料已保存，原录入时间不变。')})}}
  const activity=panel.querySelector('[data-activity-form]'),history=panel.querySelector('[data-lead-history]'),saveStatus=panel.querySelector('[data-activity-save-status]');
  const maintenance=panel.querySelector('.lead-detail-actions');if(maintenance){panel.insertBefore(activity,maintenance);panel.insertBefore(saveStatus,maintenance);panel.insertBefore(history,maintenance);}else panel.append(activity,saveStatus,history);
  const grade=document.createElement('label');grade.textContent='跟进优先级 ';const select=document.createElement('select');select.innerHTML='<option value="">未分级</option><option value="A">A · 重点客户</option><option value="B">B · 常规跟进</option><option value="C">C · 持续培育</option>';select.value=l.customer_grade||'';select.onchange=()=>run(async()=>{await rpc('set_personal_lead_grade',{target_id:l.id,grade_value:select.value});await reloadSaved(l.id,'跟进优先级已保存')});grade.append(select);panel.querySelector('.lead-selected-heading').append(grade);
  const quick=document.createElement('button');quick.type='button';quick.textContent='记录跟进';quick.onclick=()=>{activity.scrollIntoView({block:'start'});activity.elements.note.focus({preventScroll:true})};panel.querySelector('.lead-selected-heading').append(quick);
  activity.oninput=()=>{const v=Object.fromEntries(new FormData(activity));drafts.set(l.id,{note:v.note,next_action:v.next_action,due:v.due,done:activity.elements.done.checked,request_id:crypto.randomUUID()});panel.querySelector('[data-draft-status]').textContent='有未保存跟进'};
  activity.onsubmit=e=>{e.preventDefault();run(async()=>{if(dirtyForms.size)throw Error('请先保存基础资料修改，再提交跟进');let v=drafts.get(l.id)||draft;const receipt=await rpc('record_personal_lead_activity',{target_id:l.id,request_id:v.request_id,note:v.note,next_action:followupAction(v.next_action,v.due),next_due_at:beijingInstant(v.due),action_done:v.done});drafts.delete(l.id);await reloadSaved(l.id,'跟进已保存');if(selected?.lead.id===l.id){const found=activityReadback(selected,receipt,v.note);const notice=$('[data-activity-save-status]');notice.textContent=found?'已保存 · '+stamp(found.at):'已保存，记录回读未完成，请刷新核对';if(found)$('[data-lead-history]').scrollIntoView({block:'nearest'});}})};
  panel.querySelector('[data-discard]').onclick=async()=>{if(dirtyForms.size){setStatus('请先保存资料修改，跟进草稿仍保留。');return}if(drafts.has(l.id)&&!await confirmDiscard('确定放弃本条未保存跟进？已保存历史保持不变。'))return;drafts.delete(l.id);renderDetail()};
  panel.querySelector('[data-history-prev]').onclick=()=>run(()=>open(l.id,historyOffset-50));panel.querySelector('[data-history-next]').onclick=()=>run(()=>open(l.id,historyOffset+50));
  const start=panel.querySelector('[data-start-convert]');if(start){start.onclick=()=>{panel.querySelector('[data-convert-review]').hidden=false};panel.querySelector('[data-cancel-convert]').onclick=()=>{panel.querySelector('[data-convert-review]').hidden=true};panel.querySelector('[data-confirm-convert]').onclick=()=>run(async()=>{if(drafts.has(l.id)||dirtyForms.size)throw Error('请先保存或放弃当前修改，再转化');await rpc('convert_sales_lead',{target_id:l.id});await reloadSaved(l.id,'已转为本人商机，原线索和线索跟进历史保留。')})}
 }
 async function reloadSaved(id,message){setStatus(message);try{dirtyForms.clear();await refresh();await open(id,0);await onChanged();setStatus(message)}catch(e){setStatus(message+' 回读或周期统计暂未完成，请刷新核对：'+e.message)}}
 $('[data-personal-refresh]').onclick=()=>run(()=>refresh(0));$('[data-personal-search]').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();run(()=>refresh(0))}};$('[data-personal-grade]').onchange=$('[data-personal-state]').onchange=$('[data-personal-country]').onchange=$('[data-personal-sort]').onchange=()=>run(()=>refresh(0));$('[data-personal-prev]').onclick=()=>run(()=>refresh(page.offset-50));$('[data-personal-next]').onclick=()=>run(()=>refresh(page.offset+50));
 return {refresh,refreshMail:()=>selected&&refreshMail?.(),open:id=>run(()=>open(id)),render:()=>{},hasUnsaved:()=>drafts.size>0||dirtyForms.size>0};
}

export function leadMailHtml(rows){
 const heading='<strong>开发信跟进</strong> <button type="button" data-refresh-mail>刷新</button>';
 if(!rows.length)return heading+'<p>暂无可明确关联的已发邮件。邮箱对应多条线索时，未指定线索的邮件不会自动归入。</p>';
 const count=key=>rows.filter(r=>r[key]).length;
 const latest=rows[0];
 const advice=latest.last_reply?'最近一封有直接回复，请查看内容并记录下一步。':
 rows.some(r=>Date.parse(r.last_reply)>Date.parse(latest.sent_at))?'较早邮件有新回复，先核对往来内容。':
 latest.clicks?'最近一封有点击记录，可核对客户关注的产品和资料。':'最近一封未见直接回复，请结合约定日期安排跟进。';
 return heading+`<p>最近发信 ${rows.length} 封 · 可追踪 ${rows.filter(r=>r.opens!=null).length} 封 · 有打开 ${count('opens')} 封 · 有点击 ${count('clicks')} 封 · 有直接回复 ${count('last_reply')} 封</p>
 <p>${advice}</p>
 <details><summary style="cursor:pointer">查看逐封记录</summary>${rows.map(r=>`<div style="padding:12px 0;border-top:1px solid #ddd;overflow-wrap:anywhere">
 <strong>${esc(r.subject||'无主题')}</strong> · ${r.basis==='sync'?'邮箱同步 · 按邮箱匹配':r.basis==='direct'?'从本线索发起':r.basis==='inquiry'?'商机与邮箱一致':'按邮箱匹配'}
 <p>发送 ${stamp(r.sent_at)} · ${r.opens==null?"无追踪数据":(r.has_cc?"含抄送 · 整封合计 ":"")+"打开 "+Number(r.opens)+" 次 · 点击 "+Number(r.clicks)+" 次"}</p>
 ${r.last_open?'最近打开 '+stamp(r.last_open)+'<br>':''}${r.last_click?'最近点击 '+stamp(r.last_click)+'<br>':''}
 ${r.last_reply?'最近直接回复 '+stamp(r.last_reply):'未见已同步的直接回复'}</div>`).join('')}</details>
 <small>最多显示 20 封。含抄送的打开和点击无法区分人员。打开或点击可能来自预加载或安全扫描，不能据此确认客户意向。</small>`;
}

export function mountLeadMail(host,rpc,id,db,actorId){
 if(!host)return;
 let version=0;
 async function refresh(){
  if(!host.isConnected)return;
  const current=++version;
  if(!host.childElementCount)host.textContent='正在核对开发信记录…';
  const [queue,sent]=await Promise.allSettled([
   scheduledForLead(db,actorId,id),rpc('personal_lead_mail_channels',{target_id:id})
  ]);
  if(!host.isConnected||current!==version)return;
  const planned=queue.status==='fulfilled'?scheduledSummary(queue.value):'<p>定时记录暂时无法读取，请刷新重试。</p>';
  const history=sent.status==='fulfilled'?leadMailHtml(sent.value):
   '已发记录暂时无法读取。<button type="button" data-refresh-mail>重试</button>';
  host.innerHTML=planned+history;
  for(const button of host.querySelectorAll('[data-scheduled-index]')){
   const job=queue.value[Number(button.dataset.scheduledIndex)];
   button.onclick=()=>openScheduledMail(db,actorId,job.id,id);
  }
  host.querySelector('[data-refresh-mail]').onclick=refresh;
 }
 void refresh();
 return refresh;
}
