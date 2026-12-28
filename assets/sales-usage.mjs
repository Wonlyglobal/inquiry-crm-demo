import {qualityView} from './business-quality.mjs?v=20261228-4';
import {sections,analyze,renderBehavior} from './sales-behavior.mjs?v=20261221-2';
// Stable, content-free codes. Never send an input value, URL, customer or message identifier.
export const modules = {
 research:'客户背调',outreach:'开发信',mailbox:'我的邮箱',customers:'客户管理',inquiries:'官方询盘',
 'sales-leads':'线索看板与维护','sales-lead-entry':'线索录入','sales-lead-details':'我的客户线索','weekly-customers':'每周客户核对',
 'company-candidates':'待开发线索池','sales-today':'今日工作台','follow-calendar':'跟进日历',
 'exhibition-calendar':'国际日历',visits:'客户来访',whatsapp:'WhatsApp',templates:'我的模板',knowledge:'销售知识库',
 quotes:'报价管理',fulfillment:'履约跟踪','public-pool':'客户公海',daily:'销售日报','performance-360':'360 评价',
 'ai-advisor':'AI 智能体','agent-world':'智能体世界',dashboard:'经营看板',sop:'角色操作指南',
 workspace:'工作区启动',summary:'客户沟通',followup:'分配与跟进',validity:'有效性判断',attribution:'营销归因',journey:'用户路径',events:'公司大事件',audit:'修改记录',
};
export const kinds={visit:'进入功能',intent:'主动操作',result:'业务记录',auto:'系统触发',issue:'需要处理',cancel:'主动取消',feedback:'本人反馈'};
export const actions=Object.fromEntries(Object.keys(modules).filter(key=>key!=='workspace').map(key=>['open:'+key,[key,'visit','点击进入']]));
// Result codes are never accepted by the browser reporting RPC.
const groups={
 research:{
  intent:{research_run:'手动发起背调',research_save:'点击保存',research_score:'重新评分',research_verify:'提交公开核验'},
  auto:{research_auto:'自动发起背调',research_auto_failed:'自动背调未完成',research_auto_gap:'自动背调缺资料'},
  issue:{research_missing:'缺少公司或需确认主体',research_domain:'官网域名待核对',research_failed:'背调请求或回读未完成',research_save_failed:'保存未确认'},
  result:{company_partial_research_requested:'分项背调请求',partial_company_research_saved:'分项结果已保存',research_update:'背调资料已保存',company_identity_search_requested:'公司检索请求',identity_completed:'检索结果待核验',identity_unavailable:'公开检索不可用'},
  feedback:{research_wrong:'主体不匹配',research_thin:'资料不充分',research_helpful:'资料有用'}
 },
 outreach:{
  intent:{outreach_generate:'点击生成',outreach_update:'点击重新生成',outreach_save:'点击保存草稿',outreach_copy:'复制成功',outreach_send:'点击发送',outreach_edited:'修改后保存成功',outreach_translate:'点击翻译',outreach_review:'核对公开依据'},
  auto:{outreach_auto_gap:'自动准备缺证据',outreach_auto_address:'自动准备缺邮箱',outreach_auto:'自动准备草稿'},
  issue:{outreach_evidence:'资料补齐或校验未完成',outreach_address:'缺收件邮箱',outreach_error:'生成失败',outreach_save_failed:'保存或回读未确认',outreach_send_failed:'发送流程未完成',outreach_copy_failed:'复制失败'},
  cancel:{outreach_cancel:'取消公开依据确认',outreach_send_cancel:'取消发信确认'},
  result:{outreach_public_evidence_compose:'提交生成请求',outreach_public_evidence_generated:'生成待审正文',outreach_final_copy_translation_saved:'译稿已保存',outreach_email_sent:'开发信已发送'},
  feedback:{outreach_generic:'内容太泛',outreach_product:'产品不匹配',outreach_helpful:'草稿有用'}
 },
 mailbox:{
  intent:{mail_write:'点击写邮件',mail_material:'打开物料库',mail_preview:'点击预览',mail_submit:'点击发送或定时'},
  result:{email_message_read:'标记已读',mailbox_message_sent:'即时发信',mailbox_message_scheduled:'创建定时任务',mailbox_scheduled_message_sent:'定时发信完成',inquiry_reply_email_sent:'询盘回复已发送'}
 },
 customers:{result:{multichannel_customer_opportunity_created:'新增客户商机',customer_csv_imported:'客户导入'}},
 followup:{result:{inquiry_updated:'商机资料有更新'}},
 daily:{intent:{daily_draft:'点击存草稿',daily_submit:'点击提交日报'}},
};
for(const [feature,group] of Object.entries(groups))
 for(const [kind,items] of Object.entries(group))
  for(const [code,name] of Object.entries(items))actions[code]=[feature,kind,name];

export function canReview(profile){
 return profile?.id==='c43bd3c2-6e3a-4228-99c7-dc95f33643f2' && profile.role==='owner' && profile.active===true;
}
export function report(client,profile,code){
 if(profile?.role!=='sales'||!profile.active||!Object.hasOwn(actions,code)||['result','read'].includes(actions[code][1])||code==='research_auto_saved')return;
 return Promise.resolve().then(()=>client.rpc('record_sales_usage',{event_code:code,expected_actor:profile.id}))
  .then(res=>res.data===true&&!res.error).catch(()=>false);
}
const clicks={
 'run-business-research':'research_run','generate-detail-research':'research_run','save-detail-research':'research_save',
 'calculate-research-score':'research_score','save-public-business-research':'research_verify',
 'generate-outreach':'outreach_generate','update-outreach':'outreach_update','regenerate-outreach':'outreach_update',
 'save-outreach':'outreach_save','send-outreach':'outreach_send','translate-all-outreach':'outreach_translate',
 'outreach-public-prepare':'outreach_review','mail-select-material':'mail_material','preview-mail-compose':'mail_preview',
 'send-mail-compose':'mail_submit','save-daily-draft':'daily_draft','submit-daily':'daily_submit',
 'daily-report-button':'open:daily','sales-write-daily':'open:daily'
};
export function trackEntry(event,send,allow,reply,editing){
 if(!event.isTrusted||!event.target?.closest)return;
 const el=event.target.closest('button,a');
 if(!el||el.disabled||el.getAttribute('aria-disabled')==='true')return;
 const {view,detailTab,outreachLanguage}=el.dataset;
 if(el.id==='module-primary'&&el.textContent.includes('写邮件'))return send('mail_write');
 if(view&&el.matches('.nav')&&allow(view))return send('open:'+view);
 if(detailTab&&!editing&&el.matches('.detail-tab'))return send('open:'+detailTab);
 const code=outreachLanguage?'outreach_translate':clicks[el.id];
 if(code&&!(reply&&['outreach_save','outreach_send','outreach_translate'].includes(code)))send(code);
}
export const dayCN=ms=>new Date(ms+8*3600000).toISOString().slice(0,10);
export function range(days,now=Date.now()){
 return [dayCN(now-(days-1)*86400000),dayCN(now)];
}
export function summarize(data,person='',feature='',kind=''){
 const people=data.people.filter(p=>!person||p.id===person);
 const byPerson=new Map(people.map(p=>[p.id,{...p,total:0,last:'',counts:{}}]));
 const totals={},steps=new Map(),features=new Map(),daily=new Map();
 for(const {p,k,n,last,d} of data.rows){
  if(!Object.hasOwn(actions,k)||!byPerson.has(p)||!Number.isSafeInteger(n)||n<1)continue;
  const [f,t]=actions[k];
  if((feature&&feature!==f)||(kind&&t!==kind))continue;
  const member=byPerson.get(p);
  member.total+=n;
  if(last>member.last)member.last=last;
  member.counts[t]=(member.counts[t]||0)+n;
  totals[t]=(totals[t]||0)+n;
  steps.set(k,(steps.get(k)||0)+n);
  features.set(f,(features.get(f)||0)+n);
  const key=[d,p,k].join('/');
  daily.set(key,{name:member.name,k,n,d,last});
 }
 const members=[...byPerson.values()].sort((a,b)=>b.total-a.total||a.name.localeCompare(b.name,'zh-CN'));
 const desc=(a,b)=>b[1]-a[1];
 return {members,totals,active:members.filter(m=>m.total>0).length,
  steps:[...steps].sort(desc),features:[...features].sort(desc),
  rows:[...daily.values()].sort((a,b)=>b.last.localeCompare(a.last))};
}

Object.assign(kinds,{session:'打开工作区',read:'读取记录'});
Object.assign(actions,{
 login_success:['workspace','session','密码登录成功'],
 workspace_seen:['workspace','session','打开 CRM 工作区'],
 research_auto_saved:['research','auto','系统自动保存'],
 lead_contact_updated:['sales-leads','result','补录联系方式'],lead_profile_corrected:['sales-leads','result','修正线索资料'],
 lead_recorded:['sales-leads','result','登记线索'],lead_progress_updated:['sales-leads','result','更新进度'],
 lead_converted:['sales-leads','result','转成商机'],lead_grade_updated:['sales-leads','result','线索分级'],
 lead_no_new_declared:['sales-leads','result','申报无新增'],lead_personal_detail_read:['sales-leads','read','读取线索详情'],
 lead_personal_list_read:['sales-leads','read','读取个人列表'],lead_workspace_read:['sales-leads','read','读取工作区'],
 candidate_claimed:['company-candidates','result','认领候选'],candidate_promoted:['company-candidates','result','转为线索'],
 candidate_workspace_read:['company-candidates','read','读取候选列表'],
 manual_follow:['followup','result','录入手动跟进'],manual_task:['followup','result','新建手动任务'],
 report_submitted:['daily','result','提交正式日报'],quotation_created:['quotes','result','创建报价版本'],
 customer_visit_created:['visits','result','创建来访'],customer_visit_updated:['visits','result','更新来访'],
 mailbox_connected:['mailbox','result','绑定邮箱'],inquiry_mail_history_viewed:['summary','read','查看往来邮件'],
 outreach_saved:['outreach','intent','草稿保存并回读'],outreach_finalized:['outreach','result','确认定稿'],
 outreach_translate_error:['outreach','issue','翻译未完成']
});
// Only explicit business outcomes count. No points for page hits, automatic research, scheduled deliveries or login.
export const scored=new Set([
 'lead_contact_updated','lead_profile_corrected','lead_recorded','lead_progress_updated','lead_converted','lead_grade_updated','lead_no_new_declared',
 'candidate_claimed','candidate_promoted','manual_follow','manual_task','report_submitted','quotation_created',
 'customer_visit_created','customer_visit_updated','multichannel_customer_opportunity_created','customer_csv_imported',
 'research_update','outreach_finalized','outreach_email_sent','inquiry_reply_email_sent','mailbox_message_sent','mailbox_message_scheduled'
]);
export function scorecard(data,from,to){
 const people=new Map(data.people.filter(p=>p.since<=to).map(p=>[p.id,{...p,days:new Map(),used:new Set(),last:'',seen:false,other:false,read:false,entered:false}]));
 for(const {p,k,d,last,n} of data.rows){
  const row=people.get(p);
  if(!row||!Object.hasOwn(actions,k)||!Number.isSafeInteger(n)||n<1||d<from||d>to||d<row.since)continue;
  const [feature,type]=actions[k];
  if(scored.has(k)){
   if(!row.days.has(d))row.days.set(d,new Set());
   row.days.get(d).add(feature);
   row.used.add(feature);
   if(last>row.last)row.last=last;
  }else if(type==='session')row.entered=true;
  else if(['visit','intent','cancel','feedback'].includes(type))row.seen=true;
  else if(type==='read')row.read=true;
  else row.other=true;
 }
 return [...people.values()].map(p=>{
  const span=1+(Date.parse(to)-Date.parse(p.since>from?p.since:from))/86400000;
  const target=Math.ceil(span*5/7),days=p.days.size,features=p.used.size;
  const multi=[...p.days.values()].filter(set=>set.size>=2).length;
  const pts=[Math.min(40,Math.round(40*days/target)),Math.min(30,10*features),Math.min(30,Math.round(30*multi/target))];
  const login=p.login&&p.login>=from&&p.login<=to;
  const state=days?'有业务操作':p.seen?'有页面操作':p.read?'有读取记录':p.other?'仅有其他记录':p.entered||login?'仅登录或打开':p.account&&!p.login?'从未登录':'暂无记录';
  return {...p,span,target,days,features,multi,pts,score:pts.reduce((a,b)=>a+b,0),state};
 }).sort((a,b)=>a.score-b.score||a.name.localeCompare(b.name,'zh-CN'));
}

export function featureStats(data,person=''){
 const stats=Object.fromEntries(Object.keys(modules).map(f=>[f,{key:f,people:new Set(),results:new Set(),total:0,issues:0}]));
 for(const {p,k,n} of data.rows){
  if(person&&p!==person||!Object.hasOwn(actions,k))continue;
  const [f,t]=actions[k],s=stats[f];
  s.total+=n;
  if(scored.has(k)||['intent','feedback','visit','cancel'].includes(t))s.people.add(p);
  if(scored.has(k))s.results.add(p);
  if(t==='issue')s.issues+=n;
 }
 return Object.values(stats).sort((a,b)=>b.people.size-a.people.size||b.total-a.total);
}

const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const optionList=entries=>Object.entries(entries).map(([k,v])=>`<option value="${escape(k)}">${escape(v)}</option>`).join('');
export function mountUsage(client,host){
 const panel=document.createElement('div');
 panel.className='usage-review';
 panel.innerHTML=` <div class="usage-body"><form>
 <div class="usage-wrap"><button type="button" data-days="7">近 7 天</button><button type="button" data-days="30">近 30 天</button>
 <label>从<input name="from" type="date" required></label><label>至<input name="to" type="date" required></label>
 <button class="usage-primary" type="submit">查询</button></div>
 <p role="status"></p></form><div data-results></div></div>`;
 host.replaceChildren(panel);
 const find=s=>panel.querySelector(s),form=find('form'),out=find('[data-results]'),status=find('[role=status]');
 const start=form.elements.from,end=form.elements.to;
 let snapshot,from,to,pane='team',group='',person='',feature='',kind='',page=0,busy=false;
 const pageSize=12;
 function drill(key,id=''){
  feature=key;person=id;kind='';page=0;pane='detail';render();
 }

 function render(){
  const roster=scorecard(snapshot,from,to);
  const tabs={...sections,quality:'业务质量',detail:'操作明细'};
  const cards=roster.filter(p=>!group||(group==='idle'?!p.days:p.state===group));
  const active=roster.filter(p=>p.days).length;
  const features=featureStats(snapshot,person).filter(f=>f.key!=='workspace');
  const chosen=roster.find(p=>p.id===person);
  const choices=`<label>业务员<select name="person"><option value="">全部业务员</option>${optionList(Object.fromEntries(roster.map(p=>[p.id,p.name])))}</select></label>`;
  const stats=summarize(snapshot,person,feature,kind);
  const missingCoverage=from<=String(snapshot.start).slice(0,10);
  const participants=feature?features.find(f=>f.key===feature)?.people:null;
  const html=[`<small>北京时间　${from} 至 ${to} · 正式销售账号</small>
   ${missingCoverage?'<small class="usage-notice">所选日期包含未记录页面点击的时段。零分只表示没有查到计分操作。</small>':''}
   <div class="usage-metrics">${[['全部账号',roster.length,''],['有业务操作',active,'有业务操作'],['无计分操作',roster.length-active,'idle'],['从未登录',roster.filter(p=>p.state==='从未登录').length,'从未登录']].map(([name,n,g])=>`<button data-group="${g}" aria-pressed="${pane==='people'&&group===g}">${name}<b>${n}</b></button>`).join('')}</div>
   <div class="usage-tabs">${Object.entries(tabs).map(([k,v])=>`<button data-pane="${k}" aria-pressed="${pane===k}">${v}</button>`).join('')}</div>`];
  if(pane==='quality'){html.push(qualityView(roster,snapshot.business.people,person,choices))}
  else if(!['people','features','detail'].includes(pane)){
   const rows=analyze(snapshot,roster,to,actions);
   html.push(renderBehavior({pane,rows,person,choices,meta:snapshot.business,partial:missingCoverage}));
  }else if(pane==='people'){
   const states=[...new Set(roster.map(p=>p.state))];
   html.push(`<div class="usage-wrap"><label>使用状态<select name="group"><option value="">全部状态</option><option value="idle">无计分操作</option>${optionList(Object.fromEntries(states.map(s=>[s,s])))}</select></label><small>${cards.length} 个账号 · 使用分从低到高</small></div>
    <details><summary>使用分怎么算？</summary><p>活跃天数 40 分，使用广度 30 分，跨功能使用 30 分。每日有一项计分操作算活跃一天，使用每类功能得 10 分，最多三类。同一天使用至少两类算跨功能一天。两项天数均按目标天数折算、四舍五入并封顶。目标为区间内开户后自然日数 × 5/7 向上取整。</p>
    <p>计分项包括线索登记与维护、认领和转化、客户新增与导入、手动跟进、日报提交、背调保存、开发信定稿或发出、邮件发送或定时安排、来访和报价。按功能与日期去重。登录、浏览、反馈、自动背调和邮箱同步不计分。仅用于了解 CRM 使用，不能代表销售业绩。</p></details>
    <p>点姓名看明细，展开分数看依据。最近登录不含持续使用已有会话。</p>`);
   for(const p of cards)html.push(`<article class="usage-member">
    <button data-person="${escape(p.id)}">${escape(p.name)}<small>${p.state}</small></button>
    <span>活跃 ${p.days} 天 · ${p.features} 类功能<small>最近计分　${p.last.slice(0,10)||'—'}</small></span>
    <span>最近登录　${escape(p.login||'无记录')}<small>开户　${escape(p.since)}${p.span<7?' · 观察期较短':''}</small></span>
    <details><summary>${p.score} 分</summary><p>活跃 ${p.days}/${p.target} 天（${p.pts[0]} 分） · 广度 ${p.features} 类（${p.pts[1]} 分） · 跨功能 ${p.multi}/${p.target} 天（${p.pts[2]} 分）</p><p>${[...p.used].map(key=>modules[key]).join('、')||'无计分业务记录'}</p></details>
    </article>`);
   if(!cards.length)html.push('<p>没有符合此状态的业务员。</p>');
  }else if(pane==='features'){
   html.push(`<div class="usage-wrap">${choices}</div><p>使用人数按主动点击、反馈或计分业务去重。总记录含系统触发和读取。点击功能查看具体步骤。</p>`);
   for(const f of features)html.push(`<button class="usage-bar" data-feature="${f.key}"><span>${modules[f.key]}</span>
    <span class="usage-meter"><i style="width:${100*f.people.size/Math.max(1,person?1:roster.length)}%"></i></span>
    <b>${f.people.size} 人使用</b><small>${f.results.size} 人有计分操作 · ${f.total} 条记录${f.issues?' · '+f.issues+' 次待处理':''}</small></button>`);
  }else{
   const pages=Math.max(1,Math.ceil(stats.rows.length/pageSize));
   html.push(`<div class="usage-wrap">${choices}
   <label>功能<select name="feature"><option value="">全部功能</option>${optionList(modules)}</select></label>
   <label>操作<select name="kind"><option value="">全部类型</option>${optionList(kinds)}</select></label>
   <button data-do="reset">清空筛选</button></div>
   ${participants&&!kind?`<p><b>主动使用（${participants.size}）</b>　${roster.filter(p=>participants.has(p.id)).map(p=>escape(p.name)).join('、')||'暂未记录'}</p>`:''}
   <p>${chosen?escape(chosen.name):'全部业务员'} · ${stats.active} 人有记录 · ${stats.steps.reduce((a,b)=>a+b[1],0)} 条。以下按日期、人员和操作汇总，同一流程可能有多条记录。</p>
   <div class="usage-steps">${stats.steps.map(([k,n])=>`<span>${!feature?modules[actions[k][0]]+' · ':''}${actions[k][2]} <b>${n}</b></span>`).join('')}</div>`);
   for(const row of stats.rows.slice(page*pageSize,(page+1)*pageSize)){
    const [f,t,label]=actions[row.k];
    html.push(`<article class="usage-entry"><span>${escape(row.name)}<small>${modules[f]}</small></span>
    <span>${label}<small>${kinds[t]}${scored.has(row.k)?' · 计分':''}</small></span><b>${row.n} 次</b><small>最近一次　${escape(row.last)}</small></article>`);
   }
   if(!stats.rows.length)html.push('<p>没有符合筛选条件的操作记录。</p>');
   if(pages>1)html.push(`<div class="usage-wrap"><button data-do="prev" ${page?'':'disabled'}>上一页</button> 第 ${page+1} / ${pages} 页 <button data-do="next" ${page+1<pages?'':'disabled'}>下一页</button></div>`);
  }
  html.push(`<p>页面操作按日保留 90 天，当前覆盖从 ${escape(snapshot.start)} 开始。此前仅有部分业务和读取记录。无记录不等于没有使用。读取可能来自预加载，前端上报可能遗漏。</p>`);
  const focus=document.activeElement;
  const moveFocus=out.contains(focus);
  out.innerHTML=html.join('');
  for(const [key,value] of Object.entries({person,group,feature,kind})){
   const select=find('select[name="'+key+'"]');if(select)select.value=value;
  }
  if(focus?.name&&focus.tagName==='SELECT')find('select[name="'+focus.name+'"]')?.focus({preventScroll:true});
  else if(moveFocus){
   const tab=find('[data-pane="'+pane+'"]');
   tab.focus({preventScroll:true});
   if(tab.getBoundingClientRect().top<0)tab.scrollIntoView({block:'start'});
  }
 }
 async function load(){
  if(busy)return;
  from=start.value;to=end.value;
  out.replaceChildren();snapshot=null;
  if(!from||!to||from>to||to>dayCN(Date.now())||Date.parse(to)-Date.parse(from)>30*86400000){
   status.textContent='请选择起止日期，结束日期不能晚于今天，最多连续 31 天。';return;
  }
  busy=true;form.querySelectorAll('button,input').forEach(el=>el.disabled=true);
  status.textContent='正在核对使用记录…';
  try{
   const {data,error}=await client.rpc('sales_behavior_review',{from_day:from,to_day:to});
   if(!panel.isConnected)return;
   if(error||!data?.business?.people||!Array.isArray(data?.people)||!Array.isArray(data?.rows))throw Error();
   snapshot=data;
   if(!data.people.some(p=>p.id===person))person='';
   if(pane!=='detail')feature=kind='';
   group='';page=0;
   render();status.textContent='';
  }catch{out.replaceChildren();status.textContent='读取未完成，请核对登录账号和权限后重新查询。'}
  finally{busy=false;form.querySelectorAll('button,input').forEach(el=>el.disabled=false)}
 }
 function preset(n){[start.value,end.value]=range(n);return load()}
 start.max=end.max=dayCN(Date.now());
 form.onsubmit=e=>{e.preventDefault();load()};
 form.oninput=()=>{out.replaceChildren();status.textContent='日期已变更，点击查询更新。'};
 panel.addEventListener('toggle',e=>{
  if(e.target.tagName==='DETAILS'&&e.target.open)e.target.scrollIntoView({block:'nearest'});
 },true);
 panel.onchange=e=>{
  if(!snapshot||e.target.tagName!=='SELECT')return;
  const {name,value}=e.target;
  if(name==='person')person=value;
  if(name==='feature')feature=value;
  if(name==='kind')kind=value;
  if(name==='group')group=value;
  page=0;render();
 };
 panel.onclick=e=>{
  const button=e.target.closest('button');if(!button)return;
  const a=button.dataset;
  if(a.days)return preset(Number(a.days));
  if(!out.contains(button)||!snapshot)return;
  if(a.profile){person=a.profile;pane='profile';page=0;group=feature=kind='';return render()}
  if(a.person)return drill('',a.person);
  if(a.feature)return drill(a.feature,person);
  if(a.pane){pane=a.pane;page=0;group='';if(pane==='team'||pane==='people')person='';if(pane!=='detail')feature=kind=''}
  if('group' in a){pane='people';group=a.group;person=feature=kind=''}
  if(a.do==='prev')page--;
  if(a.do==='next')page++;
  if(a.do==='reset')return drill('');
  render();
 };
 preset(30);
}

export function usageHelp(host,feature,send,go){
 const research=feature==='research';
 const choices=research?['research_wrong','research_thin','research_helpful']:['outreach_generic','outreach_product','outreach_helpful'];
 host.innerHTML=`<button type="button" data-go>${research?'核对公司与官网':'核对生成依据'}</button>
  <button type="button" data-next>${research?'去写开发信':'返回背调'}</button>
  <details><summary>反馈使用体验</summary>
   <p>运营后台会按账号记录操作类型和反馈，不收集输入内容。</p>
   ${choices.map(code=>`<button type="button" data-feedback="${code}">${actions[code][2]}</button>`).join(' ')}
   <small role="status"></small></details>`;
 host.querySelector('[data-go]').onclick=()=>{
  const field=document.getElementById(research?'detail-research-company':'outreach-public-panel');
  for(let el=field;el;el=el.parentElement)if(el.tagName==='DETAILS')el.open=true;
  (research?field:field.querySelector('summary')).focus();
  field.scrollIntoView({block:'center'});
 };
 host.querySelector('[data-next]').onclick=()=>{
  const next=research?'outreach':'research';
  go(next);
  if(document.querySelector('[data-detail-tab="'+next+'"]')?.classList.contains('active'))send('open:'+next);
  const target=document.querySelector('[data-detail-section="'+next+'"]');
  target?.scrollIntoView({block:'start'});
  document.querySelector('[data-detail-tab="'+next+'"]')?.focus({preventScroll:true});
 };
 const buttons=host.querySelectorAll('[data-feedback]'),note=host.querySelector('small');
 for(const b of buttons)b.onclick=async()=>{
  buttons.forEach(el=>el.disabled=true);note.textContent='正在提交…';
  const ok=await send(b.dataset.feedback);
  if(ok)b.setAttribute('aria-pressed','true');
  note.textContent=ok?'已记录，谢谢反馈。':'反馈未保存，请稍后重试。';
  buttons.forEach(el=>el.disabled=!!ok);
 };
}
