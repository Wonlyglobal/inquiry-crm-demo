// Aggregated business evidence only. No customer or communication content is rendered.
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pct=(a,b)=>b>0?Number((100*a/b).toFixed(2)):null;
export function rate(a,b){
 const value=pct(a,b);
 if(value===null)return '数据不足';
 if(value===0&&a>0)return '不足 0.01%';
 if(value===100&&a<b)return '超过 99.99%';
 return value+'%';
}
const mean=(a,b,unit)=>b>0?`${(a/b).toFixed(1)} ${unit}`:'数据不足';
const counts=(...keys)=>x=>keys.reduce((n,k)=>n+(x[k]||0),0);
const perDay=86400000;
export const sections={team:'团队总览',people:'业务员评分',features:'功能使用',pipeline:'开发转化',care:'跟进质量',alerts:'异常提醒',profile:'个人画像'};
const loginNote='登录只统计新版 CRM 的密码登录成功，不含会话续期。页面记录可能因离线或旧版页面而缺失。';
const scopeNote='业务数据按北京时间统计，关联商机限当前归属本人、未归档的正式记录。人员调动、线下联系和未同步邮件可能导致记录不全。';
export function dimensions(m){
 return [
  ['客户开发',m.contacted,m.leads,'新线索有联系记录'],
  ['客户分析',m.filled,m.studied,'已存背调含企业类型和主营'],
  ['沟通响应',m.answered,m.incoming,'已回复来信提醒'],
  ['持续跟进',m.followed,m.quotes,'报价后有后续联系'],
  ['项目推进',m.quote_won,m.quotes,'报价后已成交'],
  ['录入规范',m.leads-m.missing,m.leads,'公司、国家和联系方式齐全']
 ].map(([label,n,d,basis])=>({label,basis,n:n||0,d:d||0,value:pct(n||0,d)}));
}
const fields=('leads grade_a grade_a_recent grade_a_due contacted converted searches repeat_searches due_tasks finished_on_time late_tasks stalled_active missing repeats late_batch researched sent replied quoted won lead_days ongoing important important_cared priority_idle stuck quiet overdue quote_idle stalled recent stage_days advanced touched revived repeat_live repeat_cared repeat_follow quotes followed quote_won first_quotes quote_hours due on_time incoming answered response_hours unanswered pending studied filled revisits mailed responded second_follow generated_projects finalized_projects mailed_projects steps step_days official').split(' ');
export function analyze(data,roster,to,actions){
 const members=new Map(roster.map(r=>{
  const raw=data.business.people[r.id]||{};
  const m=Object.fromEntries(fields.map(k=>[k,Number.isFinite(raw[k])?raw[k]:0]));
  return [r.id,{...r,m,events:{},daily:[],lastAction:'',issues:0,cancels:0,feedback:0,usesAI:false}];
 }));
 for(const {p,k,d,n} of data.rows){
  const item=members.get(p),a=actions[k];
  if(!item||!Object.hasOwn(actions,k)||!Number.isSafeInteger(n)||n<1||d<item.since||d>to)continue;
  if(k==='lead_recorded')item.daily.push({d,n});
  item.events[k]=(item.events[k]||0)+n;
  if(['visit','intent','feedback','cancel','issue'].includes(a[1])||k==='login_success')item.lastAction=d>item.lastAction?d:item.lastAction;
  if(a[1]==='issue')item.issues+=n;
  if(a[1]==='cancel')item.cancels+=n;
  if(a[1]==='feedback')item.feedback+=n;
  if(['research_run','outreach_generate','outreach_update','outreach_translate','outreach_public_evidence_compose','outreach_final_copy_translation_saved'].includes(k))item.usesAI=true;
 }
 return Array.from(members.values(),x=>{
  const last=[x.lastAction,x.last.slice(0,10)].sort().pop();
  const gap=last?Math.floor((Date.parse(to)-Date.parse(last))/perDay):null;
  return {...x,gap,alerts:flags(x),axes:dimensions(x.m)};
 });
}
export function flags({m,issues,events}){
 const a=[];
 function add(key,title,n,next,when='当前'){if(n>0)a.push({key,title,n,next,when})}
 add('unanswered','来信超过 48 小时未回复',m.unanswered,'核实邮箱同步和其他渠道的回复，确认下一次联系。');
 add('quote_idle','报价后 7 天未见跟进',m.quote_idle,'确认客户是否收到报价，记录疑问及下一步。');
 add('overdue','已过计划跟进时间',m.overdue,'检查商机跟进日期，记录实际结果或重新安排。');
 add('grade_a_due','A 类线索计划已过期',m.grade_a_due,'检查未转商机的高价值线索，更新进展或安排下次联系。');
 add('stuck','重点项目阶段停留满 30 天',m.stuck,'与负责人核对采购计划和当前障碍。');
 add('quiet','超过 30 天无联系记录',m.quiet,'区分长周期项目和遗漏跟进。');
 if(m.leads>=30&&m.contacted/m.leads<=0.1)add('contact','新线索有联系记录的比例不超过 10%',m.leads-m.contacted,'先核实线下联系和邮箱关联，再安排首轮触达。','所选期间');
 if(m.generated_projects>=5&&m.mailed_projects/m.generated_projects<0.2)add('draft','生成后发信的项目不足 20%',m.generated_projects-m.mailed_projects,'核对资料、草稿内容和外部邮箱发信情况。','所选期间');
 if(m.late_batch>=5&&m.late_batch>=m.leads/2)add('late','月底集中补录',m.late_batch,'检查展会批量导入和实际获取日期。','所选期间');
 if(issues>=3)add('errors','操作多次未完成',issues,'查看错误类型，排查功能故障或培训需求。','所选期间');
 if(events.outreach_update>=3)add('retry','反复重新生成开发信',events.outreach_update,'确认产品资料和生成语言是否合适。','所选期间');
 return a;
}
export function combine(rows){
 const sum=keys=>Object.fromEntries(keys.map(k=>[k,rows.reduce((n,x)=>n+x.m[k],0)]));
 const events={};
 for(const x of rows)for(const [k,n] of Object.entries(x.events))events[k]=(events[k]||0)+n;
 return {m:sum(fields),events,issues:rows.reduce((s,x)=>s+x.issues,0),cancels:rows.reduce((s,x)=>s+x.cancels,0),feedback:rows.reduce((s,x)=>s+x.feedback,0)};
}
const note=s=>`<p class="bh-note">${esc(s)}</p>`;
const cards=list=>`<div class="bh-cards">${list.map(([label,v,basis])=>`<div><small>${esc(label)}</small><strong>${esc(v)}</strong><small>${esc(basis)}</small></div>`).join('')}</div>`;
const section=(title,body)=>`<section class="bh-block"><h3>${esc(title)}</h3>${body}</section>`;
const link=x=>`<button data-profile="${esc(x.id)}">${esc(x.name)}</button>`;
const table=(heads,rows)=>`<div class="bh-table" role="table"><div class="bh-line bh-head" role="row" style="--cols:${heads.length}">${heads.map(h=>`<b role="columnheader">${esc(h)}</b>`).join('')}</div>${rows.map(r=>`<div class="bh-line" role="row" style="--cols:${heads.length}">${r.map((v,i)=>`<div role="cell"><small>${esc(heads[i])}</small>${v}</div>`).join('')}</div>`).join('')}</div>`;
function funnel(m){
 const steps=[['新登记线索',m.leads],['有背调保存',m.researched],['已发开发信',m.sent],['收到直接回复',m.replied],['已发报价',m.quoted],['已成交',m.won]];
 return section('同一批线索的开发进度',steps.map(([label,n],i)=>`<div class="bh-step"><span>${label}</span><div><i style="width:${pct(n,m.leads)||0}%"></i></div><b>${n}</b><small>${i?'上一步转入 '+rate(n,steps[i-1][1]):'所选期间'}</small></div>`).join('')+
 note('按新登记线索逐条核对，依次匹配本人关联商机的公司背调、开发信、原邮件回复、正式报价和成交时间。跳步、未关联和区间结束后的进展不计入下一步。'));
}
function radar(x){
 const point=(i,v)=>[120+v*Math.sin(i*Math.PI/3),110-v*Math.cos(i*Math.PI/3)].map(a=>a.toFixed(1)).join(',');
 const ring=v=>x.axes.map((_,i)=>point(i,v)).join(' ');
 const filled=x.axes.every(a=>a.value!==null);
 return `<div class="bh-radar"><svg viewBox="0 0 240 222" role="img" aria-label="六项业务指标，缺样本的维度不绘制分值">
 ${[20,40,60,80].map(r=>`<polygon points="${ring(r)}" stroke="#ddd" fill="none"/>`).join('')}
 ${x.axes.map(({label},i)=>`<polyline points="120,110 ${point(i,80)}" stroke="#ddd"/><text x="${point(i,104).split(',')[0]}" y="${+point(i,104).split(',')[1]+4}" font-size="11" text-anchor="middle">${label}</text>`).join('')}
 ${filled?`<polygon points="${x.axes.map((a,i)=>point(i,a.value*.8)).join(' ')}" stroke="#111" fill="#19191922" stroke-width="2"/>`:''}
 ${x.axes.map((a,i)=>a.value==null?'':`<circle cx="${point(i,a.value*.8).split(',')[0]}" cy="${point(i,a.value*.8).split(',')[1]}" r="3.5"/>`).join('')}</svg>
 <div>${x.axes.map(a=>`<p><b>${a.label}　${rate(a.n,a.d)}</b><br>${a.basis}　${a.n} / ${a.d}</p>`).join('')}</div></div>`+
 note('各项为所选期间的业务比例。无分母时不打分，样本不足时不连线。使用分独立计算，不参与能力评价。');
}
function alerts(rows){
 const groups=new Map();
 for(const x of rows)for(const item of x.alerts){
  if(!groups.has(item.key))groups.set(item.key,{...item,total:0,items:[]});
  const g=groups.get(item.key);g.total+=item.n;g.items.push([x,item.n]);
 }
 return note('仅供人工核实，不自动发通知或扣分。一个项目可能触发多个提醒。')+
 ([...groups.values()].map(g=>`<details class="bh-alert"><summary>${esc(g.title)} · ${g.total} 条 · ${g.items.length} 人 <small>${g.when}</small></summary>
 <p>${g.next}</p><div class="usage-wrap">${g.items.map(([x,n])=>`<button data-profile="${esc(x.id)}">${esc(x.name)} · ${n} 条</button>`).join('')}</div></details>`).join('')||note('当前没有触发上述规则的记录。'))+
 `<details><summary>提醒条件</summary><p>未回复 48 小时、报价后 7 天未见联系、计划跟进或 A 类线索逾期、重点项目停留 30 天、30 天无联系。期间新增至少 30 条且联系覆盖不超过 10%，生成至少 5 个项目且后续发信不足 20%，月末最后三天补录至少 5 条且占一半以上，操作未完成或重新生成各满 3 次。按自然时间，不排除节假日。</p></details>`;
}

function activity(rows){
 return table(['业务员','成功登录','计分活跃天','连续无主动记录','新增线索','手动跟进','使用分'],rows.map(x=>[
 link(x),x.events.login_success||'未记录',x.days+' 天',x.gap===null?'区间内未见':x.gap+' 天',x.m.leads,x.events.manual_follow||0,x.score+' 分'
 ]))+note('连续天数从所选结束日向前计算，仅看主动操作和计分业务。点击姓名进入个人画像。');
}
function development({m,events:e}){
 return section('主动开发与询盘分配',cards([
  ['登记个人线索',m.leads,`有新增的日期 · ${m.lead_days} 人天`],
  ['有联系记录',m.contacted,rate(m.contacted,m.leads)+' 有可核实记录'],
  ['已转成商机',m.converted,rate(m.converted,m.leads)+' 新线索转化率'],
  ['分配的官方询盘',m.official,'沿用官方询盘口径，排除个人录入']
 ])+note('联系记录限可关联的 CRM 发信、唯一匹配的个人邮箱同步发信或商机手动跟进。未匹配可能是线下联系或没有同步。'))+
 funnel(m)+section('客户背调与资料质量',cards([
  ['手动发起背调',e.research_run||0,'按点击次数统计'],
  ['背调保存覆盖',m.studied,`同人同公司重复保存 ${m.revisits} 次`],
  ['资料完整率',rate(m.filled,m.studied),'保存过企业类型和主营业务'],
  ['需补资料的线索',m.missing,'缺公司、国家或全部联系方式'],
  ['同邮箱后续登记',m.repeats,'疑似重复，保留不同项目'],
  ['月底补录',m.late_batch,'月末三天录入且晚于获取日'],
  ['企业检索',m.searches,'同一商机重复检索 '+m.repeat_searches+' 次'],
  ['重新评分',e.research_score||0,'仅计手动操作']
 ]))+section('开发信与 AI 辅助',cards([
  ['生成正文',e.outreach_public_evidence_generated||0,`涉及 ${m.generated_projects} 个本人项目`],
  ['生成后定稿',rate(m.finalized_projects,m.generated_projects),`${m.finalized_projects} 个项目，按项目估计采纳`],
  ['重新生成',e.outreach_update||0,`修改后保存成功 ${e.outreach_edited||0} 次`],
  ['复制成功',e.outreach_copy||0,`保存草稿 ${e.outreach_saved||0} 次`],
  ['已发送开发信',m.mailed,'仅专用流程的成功发信'],
  ['直接回复率',rate(m.responded,m.mailed),`${m.responded} 封收到原收件人回复`],
  ['回复后继续跟进',m.second_follow,'同商机有后续联系的开发信数'],
  ['邮箱工作台',e.mailbox_message_sent||0,`即时发信，另有定时发出 ${e.mailbox_scheduled_message_sent||0} 封`]
 ])+note('生成后同一人同一项目定稿只能说明流程延续，无法判断正文是否原样采用。直接回复按发件邮箱、收件地址和原邮件编号匹配，不含新开邮件。'));
}
function care({m,events:e},at){
 return section('跟进与响应 · 所选期间',cards([
  ['手动跟进',e.manual_follow||0,`另建任务 ${e.manual_task||0} 个`],
  ['按时完成跟进',rate(m.finished_on_time,m.due_tasks),'按原计划到期 '+m.due_tasks+' 条，逾期 '+m.late_tasks+' 条'],
  ['有联系的项目',m.touched,'按本人商机去重'],
  ['首次联系及时率',rate(m.on_time,m.due),`${m.on_time} / ${m.due} 期内分配且到期`],
  ['平均回复时长',mean(m.response_hours,m.answered,'小时'),`有效来信提醒 ${m.incoming} 条，回复 ${m.answered} 条`],
  ['已发报价项目',m.quotes,`同期新建报价版本 ${e.quotation_created||0} 份`],
  ['首次报价用时',mean(m.quote_hours,m.first_quotes,'小时'),'从分配或创建到首次发出'],
  ['报价后有跟进',rate(m.followed,m.quotes),`${m.followed} 个项目有后续联系`],
  ['报价后成交率',rate(m.quote_won,m.quotes),`${m.quote_won} 个当期报价后成交`],
  ['推进项目',m.advanced,`主动推进阶段 ${m.steps} 次`],
  ['推进前平均停留',mean(m.step_days,m.steps,'天'),'按相邻商机阶段变化计算'],
  ['重新联系老客户',m.revived,'间隔至少 30 天，按人和公司去重'],
  ['跟进复购项目',m.repeat_follow,'按复购商机去重']
 ]))+section('当前待办 · '+at,cards([
  ['开放商机',m.ongoing,`近 7 天有联系 ${m.recent} 个`],
  ['逾期未跟进',m.overdue,'计划时间已过且未见后续联系'],
  ['待回复邮件',m.pending,`超过 48 小时 ${m.unanswered} 条`],
  ['报价待跟进',m.quote_idle,'最近报价已满 7 天'],
  ['长期停留仍在跟进',m.stalled_active,'停留满 30 天，近 7 天仍有联系'],
  ['当前阶段平均停留',mean(m.stage_days,m.ongoing,'天'),`停留满 30 天 ${m.stalled} 个`],
  ['长期未见联系',m.quiet,'超过 30 天'],
  ['重点项目近 14 天维护',m.important_cared+' / '+m.important,`P0、P1，停滞 ${m.stuck} 个`],
  ['A 类线索近 14 天更新',m.grade_a_recent+' / '+m.grade_a,'未转商机，计划逾期 '+m.grade_a_due+' 条'],
  ['复购项目近 14 天维护',m.repeat_cared+' / '+m.repeat_live,'按开放商机统计']
 ])+note('当前待办反映查询时的现状，不随历史时间回溯。阶段缺少变更时间时从创建起算。报价后跟进取最新报价一分钟后的手动跟进或已关联发信。'));
}
function friction(x){
 const {events:e}=x;
 return section('操作体验',cards([
  ['需要处理',x.issues,`背调或保存失败 ${counts('research_failed','research_save_failed')(e)} 次`],
  ['主动取消',x.cancels,`取消发信确认 ${e.outreach_send_cancel||0} 次`],
  ['开发信生成失败',e.outreach_error||0,`重新生成 ${e.outreach_update||0} 次`],
  ['体验反馈',x.feedback,`资料不充分 ${e.research_thin||0} 次，内容太泛 ${e.outreach_generic||0} 次`]
 ])+note('查看功能使用中的操作明细可区分资料不足、系统异常和业务员主动取消。'));
}
export function renderBehavior({pane,rows,person,choices,meta,partial=false}){
 if(!rows.length)return note('所选日期没有可分析的正式销售账号。');
 const list=person?rows.filter(x=>x.id===person):rows;
 if(!list.length)return note('当前账号已不在范围内，请重新查询。');
 const total=combine(list),m=total.m;
 const select=`<div class="usage-wrap">${choices}<small>当前范围 · ${list.length} 个账号</small></div>`;
 const start=note(loginNote+' 新版统计启用时间为 '+meta.loginSince+'，启用前无逐次登录历史。');
 if(pane==='team')return section('团队业务概览',cards([
  ['新增个人线索',m.leads,`${m.converted} 条转商机`],
  ['需要回访',m.overdue,`当前另有 ${m.unanswered} 条来信超 48 小时`],
  ['AI 辅助使用率',partial?'记录不完整':rate(list.filter(x=>x.usesAI).length,list.length),list.filter(x=>x.usesAI).length+' 人有手动背调、生成或翻译开发信记录'],
  ['有提醒的账号',list.filter(x=>x.alerts.length).length,`当前与期间提醒 · ${meta.snapshot}`]
 ]))+`<div class="usage-wrap"><button data-pane="alerts">查看异常提醒</button><button data-pane="pipeline">查看开发转化</button></div>`+
 section('每人使用情况',activity(list)+start)+friction(total)+note(scopeNote);
 if(pane==='profile'){
  if(!person)return select+note('选择一位业务员，或点击下方姓名查看六项业务指标。')+activity(rows)+start;
  const x=list[0],daily=new Map();
  for(const r of x.daily||[])daily.set(r.d,(daily.get(r.d)||0)+r.n);
  return select+section(`${x.name} · 使用分 ${x.score} / 100`,radar(x))+
   `<div class="usage-wrap"><button data-person="${esc(x.id)}">查看操作明细</button><button data-pane="pipeline">查看开发转化</button><button data-pane="care">查看跟进质量</button></div>`+
   section('个人使用情况',activity(list)+start)+section('每日线索录入',`<div class="usage-steps">${[...daily].sort().map(([d,n])=>`<span>${esc(d)}　${n} 条</span>`).join('')||'暂无登记事件'}</div>`)+
   section('需要核实',alerts(list))+friction(total)+note(scopeNote);
 }
 if(pane==='alerts')return select+section('需要核实 · '+meta.snapshot,alerts(list))+note(scopeNote);
 if(pane==='pipeline')return select+development(total)+section('业务员开发对比',table(['业务员','新线索','有联系','转商机','开发信','直接回复'],list.map(x=>[link(x),x.m.leads,x.m.contacted,x.m.converted,x.m.mailed,x.m.responded])))+note(scopeNote);
 if(pane==='care')return select+care(total,meta.snapshot)+section('业务员跟进对比',table(['业务员','已回提醒','跟进项目','报价项目','当前逾期','长期未联系'],list.map(x=>[link(x),x.m.answered,x.m.touched,x.m.quotes,x.m.overdue,x.m.quiet])))+note(scopeNote);
 return '';
}
