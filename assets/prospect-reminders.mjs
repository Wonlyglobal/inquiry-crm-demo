export const leadReminderHref=id=>'/sales-leads.html?lead='+encodeURIComponent(id)+'#lead-details';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function reminderHref(row){return row.inquiry_id?'/#inquiry/'+encodeURIComponent(row.inquiry_id):leadReminderHref(row.id)}
export function reminderRows(items){return items.map(l=>`<tr><td>${esc(l.company||l.contact||'待补充客户')}</td><td>${esc(l.next_action)}</td><td>${esc(new Date(l.next_due_at).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false}))}${l.overdue?' · 逾期':''}</td><td><div class="prospect-reminder-actions"><a class="ghost" href="${esc(reminderHref(l))}">${l.inquiry_id?'查看商机':'查看 / 跟进'}</a>${l.inquiry_id?` <a class="ghost" href="${esc(leadReminderHref(l.id))}">更新跟进安排</a>`:''}</div></td></tr>`).join('')}
export function mountProspectReminders(host,{rpc}){
 let sequence=0,phase='prospect',range='today',offset=0;
 async function refresh(){const seq=++sequence;host.innerHTML='<p role="status">正在读取本人跟进提醒…</p>';try{const result=await rpc({target_phase:phase,target_range:range,page_offset:offset});if(seq!==sequence)return;host.innerHTML=`<h3>客户开发跟进提醒</h3><p>按北京时间显示今日或未来7天安排，包含未完成的逾期事项；转化后归入个人商机提醒，不重复列为潜客。来自线索的商机安排可点“更新跟进安排”记录结果或标记完成；其他商机跟进仍在商机内处理。不自动发信。</p><div class="prospect-reminder-tools"><label>客户阶段<select data-reminder-phase><option value="prospect">潜在客户</option><option value="opportunity">个人商机（来自线索）</option></select></label><label>时间范围<select data-reminder-range><option value="today">今天及逾期</option><option value="week">未来7天及逾期</option></select></label><button type="button" class="ghost" data-reminder-refresh>刷新提醒</button></div><p role="status">共 ${result.total} 条未完成安排 · 北京时间</p><div class="module-table-scroll"><table><thead><tr><th>客户名称</th><th>跟进事项</th><th>下次跟进时间</th><th>操作</th></tr></thead><tbody>${reminderRows(result.items)||'<tr><td colspan="4">当前范围没有未完成安排。</td></tr>'}</tbody></table></div><div class="prospect-reminder-tools"><button type="button" class="ghost" data-reminder-prev ${offset===0?'disabled':''}>上一页</button><span>${result.total?offset+1:0}—${Math.min(offset+50,result.total)} / ${result.total}</span><button type="button" class="ghost" data-reminder-next ${offset+50>=result.total?'disabled':''}>下一页</button></div>`;const $=s=>host.querySelector(s);$('[data-reminder-phase]').value=phase;$('[data-reminder-range]').value=range;$('[data-reminder-phase]').onchange=e=>{phase=e.target.value;offset=0;refresh()};$('[data-reminder-range]').onchange=e=>{range=e.target.value;offset=0;refresh()};$('[data-reminder-refresh]').onclick=()=>refresh();$('[data-reminder-prev]').onclick=()=>{offset-=50;refresh()};$('[data-reminder-next]').onclick=()=>{offset+=50;refresh()}}catch(e){if(seq!==sequence)return;host.innerHTML='<p role="alert">跟进提醒读取失败，请重试；未把失败显示为零。</p><button type="button" class="ghost">重试提醒</button>';host.querySelector('button').onclick=()=>refresh()}}
 return {refresh,cancel(){sequence++}};
}


export function dailyFollowupSummary(results,limit=8){
 const items=results.flatMap(result=>result.items||[]).sort((a,b)=>
  Number(Boolean(b.overdue))-Number(Boolean(a.overdue))
  ||Date.parse(a.next_due_at)-Date.parse(b.next_due_at)
  ||String(a.id).localeCompare(String(b.id)));
 return {total:results.reduce((sum,result)=>sum+Number(result.total||0),0),items:items.slice(0,limit)};
}

export function mountDailyFollowupReminder(host,{rpc,actorId,onView,storage,now=()=>Date.now()}){
 let sequence=0;
 const date=()=>new Date(now()+8*3600000).toISOString().slice(0,10);
 const key='crm-followup-reminder-dismissed:'+actorId;
 function dismissed(){
  try{return storage?.getItem(key)===date();}catch{return false;}
 }
 function clear(){host.replaceChildren();host.hidden=true;}
 async function refresh(){
  const request=++sequence;
  const requestedDay=date();
  clear();
  if(dismissed())return;
  try{
   const results=await Promise.all(['prospect','opportunity'].map(target_phase=>
    rpc({target_phase,target_range:'today',page_offset:0})));
   if(request!==sequence||requestedDay!==date()||dismissed())return;
   const {total,items}=dailyFollowupSummary(results);
   if(!total)return;
   host.innerHTML=`<header><h3>今日跟进提醒</h3><button type="button" class="ghost" data-reminder-dismiss>今天不再提示</button></header>
    <p>今天到期及逾期的线索跟进共 ${total} 条 · 北京时间</p>
    <ul>${items.map(item=>`<li><a href="${esc(item.inquiry_id?leadReminderHref(item.id):reminderHref(item))}">${esc(item.company||item.contact||'客户线索')}</a>
    · ${esc(item.next_action||'记录跟进')}${item.overdue?' · 逾期':''}</li>`).join('')}</ul>
    <button type="button" class="ghost" data-reminder-view>查看全部跟进安排</button>`;
   host.querySelector('[data-reminder-view]').onclick=onView;
   host.querySelector('[data-reminder-dismiss]').onclick=()=>{
    try{storage?.setItem(key,date());}catch{}
    clear();
   };
   host.hidden=false;
  }catch{
   if(request!==sequence)return;
   host.innerHTML='<p role="status">暂时无法读取今日跟进提醒。</p><button type="button" class="ghost">重试</button>';
   host.querySelector('button').onclick=refresh;
   host.hidden=false;
  }
 }
 refresh();
 return {cancel(){sequence++;clear();}};
}
