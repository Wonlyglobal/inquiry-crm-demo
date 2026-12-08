const labels={followup:'跟进',exhibition:'展会',holiday:'节日'};
const escapeHtml=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const calendarToday=now=>new Date(now+8*3600000).toISOString().slice(0,10);

export function calendarDays(month,events){
 const first=new Date(month+'-01T00:00:00Z');
 const start=new Date(first);
 start.setUTCDate(1-(first.getUTCDay()+6)%7);
 const end=new Date(first);
 end.setUTCMonth(end.getUTCMonth()+1);
 return Array.from({length:Math.ceil((end-start)/604800000)*7},(_,index)=>{
  const day=new Date(start.getTime()+index*86400000).toISOString().slice(0,10);
  return {day,inMonth:day.startsWith(month+'-'),events:events.filter(item=>item.start<=day&&day<=(item.end||item.start))};
 });
}

export function mountUnifiedCalendar(host,{loadFollowups,publicEvents}){
 let month=calendarToday(Date.now()).slice(0,7),selected=calendarToday(Date.now()),sequence=0;
 const enabled=new Set(Object.keys(labels));
 let events=[],message='';
 host.innerHTML=`<h3>跟进与国际日历</h3><div class="unified-calendar-tools">
 <button type="button" class="ghost" data-month-step="-1">上个月</button><span data-calendar-month></span><button type="button" class="ghost" data-month-step="1">下个月</button>
 ${Object.entries(labels).map(([key,label])=>`<label><input type="checkbox" data-calendar-filter="${key}" checked> ${label}</label>`).join('')}
 </div><p role="status" data-calendar-status></p><div class="unified-calendar-grid" data-calendar-grid></div><div data-calendar-agenda></div>`;
 const get=selector=>host.querySelector(selector);
 function paint(){
  const days=calendarDays(month,events.filter(item=>enabled.has(item.kind)));
  get('[data-calendar-month]').textContent=month;
  get('[data-calendar-status]').textContent=message;
  get('[data-calendar-grid]').innerHTML=['一','二','三','四','五','六','日'].map(d=>`<span>周${d}</span>`).join('')+days.map(({day,inMonth,events:items})=>`
   <button type="button" class="ghost unified-calendar-day" data-day="${day}" aria-pressed="${day===selected}" ${inMonth?'':'disabled'}>
     <strong>${Number(day.slice(-2))}</strong>${items.slice(0,2).map(item=>`<small>${labels[item.kind]} · <span class="${item.completed?'calendar-done':''}">${escapeHtml(item.title)}</span></small>`).join('')}${items.length>2?`<small>另有 ${items.length-2} 项</small>`:''}
   </button>`).join('');
  const items=days.find(d=>d.day===selected)?.events||[];
  get('[data-calendar-agenda]').innerHTML=`<h4>${selected} · ${items.length} 项</h4>`+(items.length?`<ul>${items.map(item=>`<li>${labels[item.kind]} · <span class="${item.completed?'calendar-done':''}">${escapeHtml(item.title)}</span>${item.completed?' · 已完成':''}${item.href?` <a href="${escapeHtml(item.href)}">查看 / 跟进</a>`:''}</li>`).join('')}</ul>`:'<p>当天没有符合筛选条件的事项。</p>');
 }
 async function refresh(){
  const key=++sequence;
  events=publicEvents(month);message=loadFollowups?'正在读取本人跟进安排…':'';paint();
  if(!loadFollowups)return;
  try{
   const rows=await loadFollowups(month);
   if(key!==sequence)return;
   events.push(...rows);message='';
  }catch(error){if(key!==sequence)return;message='跟进安排读取失败，可重新打开日历重试。';}
  paint();
 }
 host.onclick=event=>{
  const day=event.target.closest('[data-day]');
  if(day&&!day.disabled){selected=day.dataset.day;paint();get(`[data-day="${selected}"]`).focus();return;}
  const step=event.target.closest('[data-month-step]');
  if(!step)return;
  const value=new Date(month+'-01T00:00:00Z');
  value.setUTCMonth(value.getUTCMonth()+Number(step.dataset.monthStep));
  month=value.toISOString().slice(0,7);selected=month+'-01';refresh();
 };
 host.onchange=event=>{
  const key=event.target.dataset.calendarFilter;
  if(!Object.hasOwn(labels,key))return;
  if(event.target.checked)enabled.add(key);else enabled.delete(key);
  paint();
 };
 refresh();
 return {cancel(){sequence++;host.onclick=null;host.onchange=null;}};
}
