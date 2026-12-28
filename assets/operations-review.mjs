import {scorecard} from './sales-usage.mjs?v=20261221-behavior2';
import {escapeText as esc,beijing} from './outreach-conversion.mjs?v=20261228-2';
const rules={
 reply:['客户回复待处理','打开项目，核对客户来信和待回复提醒。','收到'],
 contact:['官方询盘首联超期','核对首次有效联系。没有首联期限时按分配后 24 小时提醒。','截止'],
 quote:['报价后未跟进','核实最近报价后的跟进。优先采用约定日期，否则按 7 天提醒。','截止'],
 purchase:['预计采购日已过','向负责人核实采购进展，更新预计采购日。','逾期起'],
 sync:['Sales 邮箱同步异常','核实连接报错、未同步或超过 24 小时未同步的账号。','检查时间'],
 connect:['未连接 Sales 邮箱','请业务员在「我的邮箱」核对绑定情况。只连主邮箱可能遗漏开发信。','账号创建'],
 research:['背调待完善','核实客户主体，检查背调与中文总结。分配或建档满 24 小时后提醒。','截止'],
 opens:['重复打开待核对','近 7 天有单封多次打开且未见后续跟进。缓存或扫描也会触发，请核实。','最近打开'],
 idle:['近 7 天无业务操作','前 7 个完整自然日未发现计分操作。请先核对入职、休假和系统使用情况。','统计截至']
};
const states={new:'待核对',follow:'跟进中',reviewed:'已核对',resolved:'暂时办结'};
const labels={reviewed:'标为已核对',follow:'标为跟进中',reopen:'重新核对',resolved:'暂时办结'};
const options=obj=>Object.entries(obj).map(([k,v])=>`<option value="${esc(k)}">${esc(v)}</option>`).join('');
const priority=Object.keys(rules);
export function filterTickets(items,{person,kind,state}){
 return items.filter(x=>(!person||x.uid===person)&&(!kind||x.kind===kind)&&(!state||x.state===state))
  .sort((a,b)=>priority.indexOf(a.kind)-priority.indexOf(b.kind)||Date.parse(a.due)-Date.parse(b.due));
}
function ticket(x){
 const [label,help,when]=rules[x.kind];
 const actions=['follow','reviewed',...(['opens','idle'].includes(x.kind)?['resolved']:[]),...(x.state!=='new'?['reopen']:[])];
 return `<article class="ops-item" data-ticket="${esc(x.key)}"><div>
 <div class="sc-actions"><strong>${esc(x.name)}</strong><b>${label}</b><span class="ops-tag">${states[x.state]}</span></div>
 <small>${x.number?'#'+esc(String(x.number).replace(/^#/,'').padStart(6,'0'))+'　':''}${when} ${beijing(x.due)}${x.checked?'　上次处理 '+beijing(x.checked):''}</small>
 <p>${help}</p></div><div class="sc-actions">
 <button type="button" class="ob-main" data-go>${x.project?'查看项目':x.kind==='idle'?'使用分析':'查看接入情况'}</button>
 ${actions.filter(a=>a!==x.state).map(a=>`<button type="button" data-choice="${a}">${labels[a]}</button>`).join('')}</div></article>`;
}
function comparison(data,person){
 const outcomes=new Map(data.outcomes.map(x=>[x.uid,x]));
 const rows=scorecard(data.usage,data.from,data.to).filter(x=>!person||x.id===person);
 const incomplete=!data.usageStart||data.usageStart.slice(0,16)>data.from+' 00:00';
 return `<p>${esc(data.from)} 至 ${esc(data.to)} · 使用分沿用「业务员使用分析」，仅反映 CRM 操作习惯。业务结果按当前负责人统计，独立展示。</p>
 ${incomplete?'<p>统计未覆盖整周，暂不展示使用分或未使用提醒。</p>':''}
 <div class="ob-scroll" tabindex="0" aria-label="按人对照"><table><thead><tr><th>业务员</th><th>使用分</th><th>业务操作天数</th><th>首次有效联系项目</th><th>成交项目</th></tr></thead><tbody>
 ${rows.map(x=>`<tr><th>${esc(x.name)}</th><td>${incomplete?'—':x.score}</td><td>${x.days}</td><td>${esc(outcomes.get(x.id)?.contacted||0)}</td><td>${esc(outcomes.get(x.id)?.won||0)}</td></tr>`).join('')}</tbody></table></div>`;
}
export function mountOperations(root,client,openProject,navigate){
 let data,alive=true,busy=false,page=0;
 const size=12,find=s=>root.querySelector(s);
 root.innerHTML=`<div class="ob-between"><h1 tabindex="-1">运营督办</h1><button type="button" data-refresh>刷新清单</button></div>
 <p>按北京时间更新。核对仅记录处理进度，不会发消息、改商机或调整评分。业务问题处理后刷新移出，未解决项 24 小时后重新提示。</p>
 <div role="status" data-status></div><div data-panel hidden>
 <div class="ob-tools"><label>业务员<select data-employee></select></label>
 <label>事项<select data-kind><option value="">全部事项</option>${options(Object.fromEntries(priority.map(k=>[k,rules[k][0]])))}</select></label>
 <button type="button" data-reset>重置筛选</button></div>
 <div data-counts class="sc-kpis"></div><section><div class="ob-between"><h2 tabindex="-1" data-title></h2><small>先查客户回复和首联，再查其他事项</small></div><div data-list></div>
 <div class="sc-actions" data-pages></div></section>
 <section><details><summary>业务操作与结果对照 · 前 7 天</summary><div data-comparison></div></details>
 <details><summary>督办处理记录 · 近 7 天最近 100 项</summary><div data-history></div></details></section></div>`;
 const status=find('[data-status]'),panel=find('[data-panel]'),staff=find('[data-employee]'),kind=find('[data-kind]');
 let state='';
 function draw(){
  const person=staff.value,items=filterTickets(data.items,{person,kind:kind.value});
  const rows=items.filter(x=>!state||x.state===state);
  find('[data-counts]').innerHTML=Object.entries({'':'全部提醒',...states}).map(([id,label])=>`<button type="button" data-state="${id}" aria-pressed="${id===state}">${label}<strong>${id?items.filter(x=>x.state===id).length:items.length}</strong></button>`).join('');
  page=Math.min(page,Math.max(0,Math.ceil(rows.length/size)-1));
  find('[data-title]').textContent=(states[state]||'全部提醒')+' · '+rows.length+' 项';
  find('[data-list]').innerHTML=rows.slice(page*size,(page+1)*size).map(ticket).join('')||'<p>当前筛选下没有提醒。</p>';
  find('[data-pages]').innerHTML=rows.length<=size?'':`<button data-prev ${page?'':'disabled'}>上一页</button><span>${page+1} / ${Math.ceil(rows.length/size)}</span><button data-next ${(page+1)*size>=rows.length?'disabled':''}>下一页</button>`;
  find('[data-comparison]').innerHTML=comparison(data,person);
  const names=new Map(data.people.map(x=>[x.uid,x.name]));
  find('[data-history]').innerHTML=data.history.filter(x=>!person||x.uid===person).map(x=>`<p>${beijing(x.at)}　${esc(names.get(x.uid)||'已停用')}　${esc(rules[x.kind]?.[0])} ${x.num?'#'+esc(x.num):''} · ${esc(labels[x.outcome])}</p>`).join('')||'<p>暂无处理记录。</p>';
 }
 async function refresh(item,decision){
  if(busy||!alive)return;
  busy=true;root.setAttribute('aria-busy','true');panel.inert=true;find('[data-refresh]').disabled=true;
  status.textContent=item?'正在核实提醒并保存…':'正在核对最新业务记录…';
  let saved=false;
  try{
   if(item){
    const {data:result,error}=await client.rpc('operations_review',{target_key:item.key,decision});
    if(!alive)return;
    if(error||result?.key!==item.key)throw Error();
    saved=true;
   }
   const result=await client.rpc('operations_review',{});
   if(!alive)return;
   if(result.error||!Array.isArray(result.data?.items))throw Error();
   data=result.data;
   const prev=staff.value;
   staff.innerHTML='<option value="">全部业务员</option>'+data.people.map(x=>`<option value="${esc(x.uid)}">${esc(x.name)}</option>`).join('');
   staff.value=data.people.some(x=>x.uid===prev)?prev:'';
   draw();panel.hidden=false;
   status.textContent=(saved?'处理已记录。':'')+'更新于 '+beijing(data.at)+' · '+data.people.length+' 位在岗业务员';
  }catch{
   if(!alive)return;
   panel.hidden=true;data=null;find('[data-list]').replaceChildren();find('[data-history]').replaceChildren();find('[data-comparison]').replaceChildren();staff.replaceChildren();find('[data-counts]').replaceChildren();
   status.textContent=(saved?'已记录处理，清单刷新失败。':item?'未能确认保存结果。':'清单加载失败。')+'请核对权限并刷新清单。';
  }finally{busy=false;if(alive){root.removeAttribute('aria-busy');panel.inert=false;find('[data-refresh]').disabled=false}}
 }
 root.onchange=()=>{if(data&&!busy){page=0;draw()}};
 root.onclick=e=>{
  const b=e.target.closest('button');
  if(!b||busy||!alive)return;
  if(b.hasAttribute('data-refresh'))return refresh();
  if(!data)return;
  const item=data.items.find(x=>x.key===b.closest('[data-ticket]')?.dataset.ticket);
  if(item){
   if(b.hasAttribute('data-go'))return item.project?openProject(item.project):navigate(item.kind==='idle'?'sales-usage':'outreach-board');
   if(b.dataset.choice)return refresh(item,b.dataset.choice);
   return;
  }
  if(b.hasAttribute('data-reset')){staff.value=kind.value=state='';page=0}
  else if(b.hasAttribute('data-state')){state=b.dataset.state;page=0}
  else if(b.hasAttribute('data-prev'))page--;
  else if(b.hasAttribute('data-next'))page++;
  else return;
  draw();
  if(b.hasAttribute('data-state'))find('[data-state="'+state+'"]').focus({preventScroll:true});
  else find('[data-title]').focus();
 };
 find('h1').focus({preventScroll:true});
 refresh();
 return ()=>{alive=false;data=null;root.onclick=root.onchange=null;root.removeAttribute('aria-busy');root.replaceChildren()};
}
