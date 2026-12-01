import {employeeSize,demandInsight,companyResearchCoverage,buildCompanyInsights} from './dashboard-company-insights.mjs?v=20261201-1';
import {countryView} from './country-view.mjs?v=20261130-2';
// Read-only views over existing authorized data. No new client permissions or writes.
const day = v => new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(v));
const ms=v=>v&&Number.isFinite(Date.parse(v))?Date.parse(v):null;
const open=r=>!['won','lost'].includes(r.status)&&r.validity!=='invalid'&&!r.archived_at&&!r.merged_into_id&&!r.excluded_from_dashboard;
const stages={pending_assignment:'待分配',received:'收到询盘',qualified:'有效询盘',contacted:'已联系',quoted:'已报价',sample_sent:'已寄样',negotiating:'谈判',won:'成交',lost:'丢单'};
const originName=o=>({official:'官方询盘',personal:'个人商机',lead:'未转化潜客'}[o]||'来源待核对');
export function buildActionCharts({inquiries=[],origins=new Map(),profiles=[],history=[],leads=[],scope={},now=Date.now()}){
 const allowed=new Set(profiles.filter(p=>(!scope.team||p.team===scope.team)&&(!scope.sales||p.id===scope.sales)).map(p=>p.id));
 const scoped=inquiries.filter(r=>!r.archived_at&&!r.merged_into_id&&!r.excluded_from_dashboard&&(!scope.sales&&!scope.team&&!r.owner_id||allowed.has(r.owner_id))&&(!scope.country||r.target_country===scope.country)&&(!scope.source||(r.primary_source||r.source)===scope.source)&&(!scope.product||r.product_category===scope.product)&&(!scope.deal||(r.deal_type||'first_order')===scope.deal));
 const detail=r=>({employeeSize:employeeSize(Array.isArray(r.companies)?r.companies[0]:r.companies),research:companyResearchCoverage(Array.isArray(r.companies)?r.companies[0]:r.companies),demand:demandInsight(r),original:r.original_message||r.demand_summary||'',id:r.id,kind:'inquiry',owner:r.owner_id,title:r.title||'未命名商机',companyId:r.company_id,country:r.target_country,amount:r.estimated_amount,currency:r.currency,recorded:r.created_at,company:(Array.isArray(r.companies)?r.companies[0]?.name:r.companies?.name)||'',origin:originName(origins.get(r.id)),status:stages[r.status]||'阶段待核对',time:r.next_follow_up_at||null});
 const groups=new Map();const add=(key,label,kind,item)=>{if(!groups.has(key))groups.set(key,{key,label,official:[],personal:[],lead:[],unknown:[]});groups.get(key)[kind].push(item)};
 const names=new Map(profiles.map(p=>[p.id,p.full_name||'未命名业务员']));
 for(const r of scoped){if(ms(r.created_at)===null||ms(r.created_at)<scope.from||ms(r.created_at)>scope.to)continue;const origin=origins.get(r.id);add(r.owner_id||'unassigned',names.get(r.owner_id)||'尚未分配',origin==='official'?'official':origin==='personal'?'personal':'unknown',detail(r))}
 const distinct=new Set();
 if(!scope.product&&!scope.deal)for(const l of leads){if(!l.id||distinct.has(l.id)||l.inquiry_id||l.converted_at||!allowed.has(l.sales_id)||scope.country&&l.country!==scope.country||scope.source&&l.source!==scope.source)continue;distinct.add(l.id);const recorded=ms(l.recorded_at);if(recorded===null||recorded<scope.from||recorded>scope.to)continue;add(l.sales_id,names.get(l.sales_id)||'未命名业务员','lead',{employeeSize:{label:'规模待补充',reason:'线索尚未关联已核验公司人数'},research:{label:'背调资料待完善',gaps:['未转化线索尚未关联公司画像']},demand:demandInsight({demand_summary:l.demand}),original:l.demand||'',id:l.id,kind:'lead',owner:l.sales_id,country:l.country,amount:l.estimated_amount,currency:l.currency,recorded:l.recorded_at,title:l.company||l.contact||'未命名潜客',origin:'未转化潜客',status:'待开发',time:l.recorded_at})}
 const today=day(now),until=now+7*86400000;
 const due=[['overdue','已逾期'],['today','今日剩余'],['week','未来7天'],['later','7天以后'],['none','未安排 / 时间待核对']].map(([key,label])=>({key,label,items:[]}));
 const buckets=[['0-7','不足7天'],['7-14','7–13天'],['14-30','14–29天'],['30+','30天及以上'],['unknown','进入时间待核对']].map(([key,label])=>({key,label,items:[]}));
 const currentHistory=new Map();for(const h of history){const at=ms(h.entered_at);if(at===null||at>now)continue;const key=h.inquiry_id+':'+h.to_status;if(!currentHistory.has(key)||at>currentHistory.get(key))currentHistory.set(key,at)}
 for(const r of scoped.filter(open)){
  const item=detail(r),at=ms(r.next_follow_up_at);let dueIndex=at===null?4:at<now?0:day(at)===today?1:at<until?2:3;due[dueIndex].items.push(item);
  // Never substitute updated_at/creation time for actual entry into current stage.
  const entered=currentHistory.get(r.id+':'+r.status),days=entered===undefined?null:Math.floor((now-entered)/86400000);const index=days===null?4:days<7?0:days<14?1:days<30?2:3;buckets[index].items.push({...item,entered:entered===undefined?null:new Date(entered).toISOString(),days});
 }
 const countries=buildCountryDistribution([...groups.values()].flatMap(g=>['official','personal','lead','unknown'].flatMap(k=>g[k])));
 const insights=buildCompanyInsights([...groups.values()].flatMap(g=>['official','personal','lead','unknown'].flatMap(k=>g[k])));
 return {insights,countries,distribution:[...groups.values()].sort((a,b)=>a.label.localeCompare(b.label,'zh-CN')),due,stagnation:buckets,leadFilterUnsupported:!!(scope.product||scope.deal),asOf:new Date(now).toISOString()};
}
const node=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e};
export function mountActionCharts(host,{load,getScope,onInquiry=()=>{},onLead=()=>{}}){
 let sequence=0,busy=false,snapshot=null,lastScope='';
 host.replaceChildren();host.classList.add('action-charts');
 const toolbar=node('div',undefined,'action-chart-toolbar'),title=node('b','客户与跟进分析'),refresh=node('button','刷新分析图表'),status=node('p','点击刷新，按当前筛选读取已授权数据。');refresh.type='button';toolbar.append(title,refresh);const grid=node('div',undefined,'action-chart-grid'),detail=node('section',undefined,'action-chart-detail');detail.hidden=true;host.append(toolbar,status,grid,detail);
 function showDetails(label,items){detail.replaceChildren();detail.hidden=false;const top=node('div',undefined,'action-chart-toolbar'),heading=node('h3',label+' · '+items.length+'条'),close=node('button','收起明细');close.type='button';close.onclick=()=>detail.hidden=true;top.append(heading,close);detail.append(top);let page=0;const body=node('div',undefined,'action-chart-table'),pager=node('div',undefined,'action-chart-toolbar');detail.append(body,pager);
  function render(){body.replaceChildren();const table=node('table'),head=node('tr');for(const text of ['客户 / 需求','业务员','类型','国家','预计金额','员工规模 / 背调缺口','具体需求与依据','阶段','时间 / 停留','操作'])head.append(node('th',text));const thead=node('thead');thead.append(head);const tbody=node('tbody');for(const item of items.slice(page*20,page*20+20)){const tr=node('tr');for(const value of [[item.company,item.title].filter(Boolean).join(' · '),snapshot.names.get(item.owner)||'尚未分配',item.origin,countryView(item.country).label,formatEstimate([item]),item.employeeSize?.label+' · '+(item.research?.gaps.join('；')||'已有可追溯画像'),item.demand?.summary||'需求待补充',item.status,item.days===null?'进入时间待核对':item.days!==undefined?item.days+'天 · 进入阶段 '+item.entered:item.time?(item.kind==='lead'?'登记：':'下次跟进：')+new Date(item.time).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false})+'（北京时间）':'未安排'])tr.append(node('td',value));const demandCell=tr.children[6];if(item.original){const disclosure=node('details'),summary=node('summary','展开需求原文'),pre=node('pre',item.original);disclosure.append(summary,pre);demandCell.append(disclosure)}if(item.employeeSize?.source){const a=node('a','员工人数来源');a.href=item.employeeSize.source;a.target='_blank';a.rel='noopener noreferrer';tr.children[5].append(node('p',item.employeeSize.reason+' · '+item.employeeSize.date),a)}const cell=node('td'),button=node('button',item.kind==='lead'?'查看线索':'查看商机');button.type='button';button.onclick=()=>item.kind==='lead'?onLead(item.id,item):onInquiry(item.id);cell.append(button);tr.append(cell);tbody.append(tr)}table.append(thead,tbody);body.append(table);pager.replaceChildren();const prev=node('button','上一页'),next=node('button','下一页');prev.type=next.type='button';prev.disabled=page===0;next.disabled=(page+1)*20>=items.length;prev.onclick=()=>{page--;render()};next.onclick=()=>{page++;render()};pager.append(node('span',`第${page+1}/${Math.max(1,Math.ceil(items.length/20))}页`),prev,next)}render();detail.scrollIntoView?.({block:'nearest',behavior:'smooth'});
 }
 function chart(title,note,rows){const panel=node('section',undefined,'action-chart-card');panel.append(node('h3',title),node('p',note));const max=Math.max(1,...rows.map(r=>r.count??r.items.length));for(const row of rows){const button=node('button',undefined,'action-chart-bar');button.type='button';button.disabled=!row.items.length;button.setAttribute('aria-label',`${row.label} ${row.count??row.items.length}${row.unit||'条'}，查看明细（${row.items.length}条关联记录）`);button.append(node('span',row.label),node('b',(row.count??row.items.length)+(row.unit||'条')));const track=node('span',undefined,'action-chart-track'),fill=node('i');fill.style.width=((row.count??row.items.length)/max*100)+'%';track.append(fill);button.append(track);button.onclick=()=>showDetails(title+' / '+row.label,row.items);panel.append(button)}if(!rows.length)panel.append(node('p','当前范围暂无记录'));grid.append(panel)}
 function countryChart(countries){
  const panel=node('section',undefined,'action-chart-card country-distribution');panel.append(node('h3','客户国家分布'),node('p','统计期新增记录。横条长度按记录数比较，各类型独立展示；悬停或键盘聚焦显示客户数、商机数及原币种预计金额，点击查看明细。未关联公司单列待核对，不按名称猜测去重；类型间客户数不可直接相加。'));
  const plots=node('div',undefined,'country-chart-grid');
  for(const origin of ['官方询盘','个人商机','未转化潜客','来源待核对']){
   const rows=countries.flatMap(c=>c.groups.filter(g=>g.origin===origin).map(g=>({...g,label:c.label}))).sort((a,b)=>b.count-a.count||a.label.localeCompare(b.label,'zh-CN'));
   if(!rows.length&&origin==='来源待核对')continue;
   const plot=node('section',undefined,'country-chart-plot');plot.setAttribute('aria-label',origin+'国家分布');plot.append(node('h4',origin==='未转化潜客'?'业务员线索（未转化）':origin));const max=Math.max(1,...rows.map(r=>r.count));
   for(const group of rows){
    const button=node('button',undefined,'country-chart-bar');button.type='button';button.setAttribute('aria-label',group.label+' '+origin+' '+group.count+'条，查看明细');
    const description=group.label+' · '+origin+'；客户数：'+group.customers+'家'+(group.unlinked?'，'+group.unlinked+'条公司待核对':'')+'；'+(origin==='未转化潜客'?'线索数：'+group.count+'条；商机数：0条（未转化）':origin==='官方询盘'?'询盘数：'+group.count+'条（不代表已转化商机）':'商机数：'+group.count+'条')+'；预计金额：'+formatEstimate(group.items);
    button.setAttribute('aria-description',description);const label=node('span',group.label,'country-chart-label'),count=node('b',group.count+'条'),track=node('span',undefined,'country-chart-track'),fill=node('i');fill.style.width=(100*group.count/max)+'%';track.append(fill);const tooltip=node('span',description,'country-chart-tooltip');tooltip.setAttribute('role','tooltip');button.append(label,count,track,tooltip);button.onclick=()=>showDetails(group.label+' / '+origin,group.items);plot.append(button);
   }
   if(!rows.length)plot.append(node('p','当前范围暂无记录'));plots.append(plot);
  }
  panel.append(plots);grid.append(panel);
 }
 async function refreshData(){if(busy)return;const seq=++sequence,scope=getScope();busy=true;refresh.disabled=true;grid.replaceChildren();detail.hidden=true;status.textContent='正在按原权限读取并核对…';try{const data=await load(scope);if(seq!==sequence||JSON.stringify(getScope())!==JSON.stringify(scope))return;const model=buildActionCharts({...data,scope});snapshot={names:new Map(data.profiles.map(p=>[p.id,p.full_name]))};
  const dist=model.distribution.flatMap(r=>['official','personal','lead','unknown'].map(k=>({label:r.label+' · '+originName(k),items:r[k]}))).filter(r=>r.items.length);
  chart('业务员新增记录分布','统计期新增记录，按条统计，不等于去重公司数；已转化潜客只计商机。',dist);
  chart('商机跟进到期分布','当前未关闭商机；不受新增周期限制。潜客的独立提醒请到客户线索查看。',model.due);
  chart('商机阶段停留时长','当前未关闭商机；按最近进入当前阶段的记录计算，缺失不猜测。',model.stagnation);
  countryChart(model.countries);
  const sourceToolbar=node('div',undefined,'action-chart-toolbar insights-source'),sourceLabel=node('label','公司规模与需求 · 数据类型'),sourceSelect=node('select');sourceSelect.setAttribute('aria-label','公司规模与需求数据类型');sourceLabel.append(sourceSelect);sourceToolbar.append(sourceLabel);grid.append(sourceToolbar);const sourcePanels=[];
  for(const group of model.insights){if(!group.records.length)continue;const option=node('option',group.origin+' · '+group.records.length+'条');option.value=group.origin;sourceSelect.append(option);const panelStart=grid.children.length;chart('员工人数分档 · '+group.origin,'统计期新增记录关联的公司按公司编号去重；无公司编号单列待关联，人数仅采用有来源和日期的结构化事实。点击查看关联记录与缺口。',group.sizes.map(r=>({...r,unit:r.label.startsWith('公司未关联')?'条待关联':'家公司'})));chart('需求产品 · '+group.origin,'仅按客户需求整理；官网经营品类不作为已确认采购需求，点击查看中文摘要及原文。',group.products);chart('具体需求 · '+group.origin,'按客户需求摘要及原始需求整理；同条记录可有多项要求，分类数不可相加作询盘总数，客户询价不代表业务员已报价。',group.demand);chart('背调资料待完善 · '+group.origin,'检查身份匹配、结构化证据和员工人数，不以网页数量、链接数量或检索完成代替完整背调。',[{label:'查看待完善记录',items:group.incomplete}]);sourcePanels.push({origin:group.origin,nodes:[...grid.children].slice(panelStart)});}
  const selectSource=()=>{for(const group of sourcePanels)for(const panel of group.nodes)panel.hidden=group.origin!==sourceSelect.value;detail.hidden=true};if(sourcePanels.length){sourceSelect.value=sourcePanels[0].origin;selectSource();sourceSelect.onchange=selectSource}else sourceToolbar.hidden=true;
  status.textContent='核对截至 '+new Date(model.asOf).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false})+'（北京时间）。'+(data.leadError?' 潜客账本未完整读取（全部历史请改选一年以内周期重试），分布图仅含商机，不能视为全部客户。':'')+(model.leadFilterUnsupported?' 产品或成交类型筛选下潜客无法同口径核对，未纳入分布图。':'');
 }catch{if(seq===sequence){grid.replaceChildren();status.textContent='读取失败，未将缺失数据记为零。请重新刷新。'}}finally{if(seq===sequence){busy=false;refresh.disabled=false}}}
 refresh.onclick=refreshData;
 return {update(){const key=JSON.stringify(getScope());if(key!==lastScope){lastScope=key;sequence++;busy=false;refresh.disabled=false;grid.replaceChildren();detail.hidden=true;status.textContent='筛选或数据已变化，请点击刷新分析图表。'}},refresh:refreshData};
}

export function buildCountryDistribution(items){
 const countries=new Map();for(const item of items){const c=countryView(item.country);if(!countries.has(c.key))countries.set(c.key,{key:c.key,label:c.label,groups:[]});const country=countries.get(c.key);let g=country.groups.find(g=>g.origin===item.origin);if(!g){g={origin:item.origin,items:[]};country.groups.push(g)}if(!g.items.some(r=>r.id===item.id&&r.kind===item.kind))g.items.push(item)}
 return [...countries.values()].sort((a,b)=>Number(a.key.startsWith('__'))-Number(b.key.startsWith('__'))||a.label.localeCompare(b.label,'zh-CN')).map(c=>({...c,groups:c.groups.map(g=>({...g,count:g.items.length,customers:new Set(g.items.map(i=>i.companyId).filter(Boolean)).size,unlinked:g.items.filter(i=>!i.companyId).length}))}));
}
export function formatEstimate(items){
 const amounts=new Map();let missing=0;for(const i of items){const n=Number(i.amount),currency=String(i.currency||'').trim().toUpperCase();if(i.amount===null||i.amount===undefined||String(i.amount).trim()===''||!Number.isFinite(n)||n<0||!/^[A-Z]{3}$/.test(currency)){missing++;continue}amounts.set(currency,(amounts.get(currency)||0)+n)}
 return [...[...amounts].sort(([a],[b])=>a.localeCompare(b)).map(([c,n])=>c+' '+n.toLocaleString('zh-CN',{maximumFractionDigits:2})),...(missing?[missing+'条金额/币种待补充']:[])].join('；')||'未填写';
}
