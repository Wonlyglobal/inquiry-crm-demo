import {countryView,countryChoices,compareCountries} from './country-view.mjs?v=20261125-1';
// A view over already-authorized CRM rows. No ownership, lifecycle or ledger writes.
export const customerOrigins={official:'官方分配',personal:'自主开发 / 登记',referral:'转介绍',unknown:'来源待核对'};
const referralSources=new Set(['dealer_referral','customer_referral','internal_referral']);
const progressedStages=new Set(['contacted','qualified','quoted','sample_sent','negotiating','won','lost']);
const stamp=value=>Number.isFinite(Date.parse(value||''))?Date.parse(value):0;
export function isSalesDevelopedWhatsApp(record,origin){
 return origin==='personal'&&record.source==='whatsapp'&&Boolean(record.owner_id)&&record.created_by===record.owner_id;
}
export function salesDevelopmentStage(record,origin){
 if(record.status!=='received'||!isSalesDevelopedWhatsApp(record,origin))return '';
 return record.first_valid_contact_at?'已完成首次跟进':'待首次跟进';
}
export function customerRecordTitle(record,origin){
 const kind=isSalesDevelopedWhatsApp(record,origin)?'业务员主动开发 · 商机':origin==='personal'?'商机':origin==='official'?'官方询盘':'客户记录';
 const number=record.inquiry_no==null?'':' #'+String(record.inquiry_no).padStart(6,'0');
 return kind+number+' · '+(record.title||'未命名记录');
}
export function customerFollowupTargets(row,canFollowup){
 return row.inquiries.filter(canFollowup);
}
export function customerOrigin(inquiry,origins){
 const origin=origins.get(inquiry.id);
 if(origin==='official')return 'official';
 if(origin==='personal')return referralSources.has(inquiry.source)?'referral':'personal';
 return 'unknown';
}
export function buildCustomerDirectory(inquiries=[],contacts=[],people=[],origins=new Map(),followups=[]){
 const names=new Map(people.map(p=>[p.id,p.full_name||'负责人待核对'])),groups=new Map();
 for(const row of inquiries){
  const pendingPersonal=!row.owner_id&&!row.external_owner_name&&origins.get(row.id)==='personal';
  if((!row.owner_id&&!row.external_owner_name&&!pendingPersonal)||row.archived_at||row.merged_into_id||row.excluded_from_dashboard||row.is_test_data||row.data_environment&&row.data_environment!=='production')continue;
  const company=Array.isArray(row.companies)?row.companies[0]:row.companies;
  if(!company?.id)continue;
  const ownerKey=row.owner_id||(row.external_owner_name?'external:'+row.external_owner_name:'__unassigned__');
  const key=JSON.stringify([ownerKey,company.id]);
  if(!groups.has(key))groups.set(key,{key,company,ownerId:ownerKey,ownerName:pendingPersonal?'':row.external_owner_name||names.get(row.owner_id)||'负责人待核对',inquiries:[]});
  groups.get(key).inquiries.push(row);
 }
 return [...groups.values()].map(group=>{
  const ids=new Set(group.inquiries.map(i=>i.id)),contactIds=new Set(group.inquiries.map(i=>i.contact_id).filter(Boolean));
  const related=followups.filter(f=>ids.has(f.inquiry_id));
  const pending=related.filter(f=>!f.completed_at&&f.next_follow_up_at).map(f=>f.next_follow_up_at);
  pending.push(...group.inquiries.map(i=>i.next_follow_up_at).filter(Boolean));
  const contactRows=contacts.filter(c=>contactIds.has(c.id));
  const sourceKeys=[...new Set(group.inquiries.map(i=>customerOrigin(i,origins)))];
  const stages=[...new Set(group.inquiries.map(i=>i.status).filter(Boolean))];
  return {...group,recordOrigins:new Map(group.inquiries.map(i=>[i.id,origins.get(i.id)])),firstSource:customerOrigin([...group.inquiries].filter(i=>stamp(i.created_at)).sort((a,b)=>stamp(a.created_at)-stamp(b.created_at)||String(a.id).localeCompare(String(b.id)))[0]||{},origins),contacts:contactRows,sourceKeys,stages,
   advanced:group.inquiries.filter(i=>progressedStages.has(i.status)).length,
   unprogressed:group.inquiries.filter(i=>!progressedStages.has(i.status)).length,
   lastFollow:related.map(f=>f.created_at).sort((a,b)=>stamp(b)-stamp(a))[0]||null,
   nextFollow:pending.sort((a,b)=>stamp(a)-stamp(b))[0]||null,
   lastAt:group.inquiries.map(i=>i.updated_at||i.created_at).sort((a,b)=>stamp(b)-stamp(a))[0],
   search:[group.company.name,group.company.country,group.company.domain,group.ownerName,...contactRows.map(c=>c.full_name),...group.inquiries.map(i=>i.title+' '+(i.product_category||''))].join(' ').toLocaleLowerCase(),
  };
 });
}
export function filterCustomerDirectory(rows,state={}){
 const needle=String(state.query||'').trim().toLocaleLowerCase();
 return rows.filter(r=>(!state.owner||r.ownerId===state.owner)&&(!state.origin||r.sourceKeys.includes(state.origin))&&(!state.country||countryView(r.company.country).key===(state.country.startsWith('__')?state.country:countryView(state.country).key))&&(!state.stage||r.stages.includes(state.stage))&&(!needle||r.search.includes(needle)))
 .sort((a,b)=>state.sort==='country'?compareCountries(a.company.country,b.company.country)||a.ownerName.localeCompare(b.ownerName,'zh-CN')||a.key.localeCompare(b.key):state.sort==='name'?String(a.company.name).localeCompare(String(b.company.name),'zh-CN'):stamp(b.lastAt)-stamp(a.lastAt)||a.key.localeCompare(b.key));
}
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function customerRegistrationTrend(rows,period,now=Date.now()){
 const day=86400000,beijing=8*3600000;
 const today=Math.floor((now+beijing)/day)*day;
 const monthly=period==='12m';
 const current=new Date(today);
 const start=monthly?Date.UTC(current.getUTCFullYear(),current.getUTCMonth()-11,1):today-(Number(period)-1)*day;
 const format=value=>new Date(value).toISOString().slice(0,monthly?7:10);
 const buckets=new Map();
 for(let date=start;date<=today;){
  buckets.set(format(date),{label:format(date),count:0,sources:{}});
  const d=new Date(date);
  date=monthly?Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,1):date+day;
 }
 const first=new Map();
 for(const row of rows){
  const inquiry=row.inquiries.reduce((earliest,item)=>{
   const at=Date.parse(item.created_at);
   return Number.isFinite(at)&&(!earliest||at<earliest.at||at===earliest.at&&String(item.id)<String(earliest.id))?{at,id:item.id}:earliest;
  },null);
  if(!inquiry)continue;
  const previous=first.get(row.company.id);
  if(!previous||inquiry.at<previous.at||inquiry.at===previous.at&&String(inquiry.id)<String(previous.id)){
   first.set(row.company.id,{...inquiry,source:row.firstSource||'unknown'});
  }
 }
 for(const {at,source} of first.values()){
  const bucket=buckets.get(format(at+beijing));
  if(!bucket||at>now)continue;
  bucket.count++;
  bucket.sources[source]=(bucket.sources[source]||0)+1;
 }
 return [...buckets.values()];
}

function renderRegistrationTrend(section,rows,period){
 const points=customerRegistrationTrend(rows,period);
 const max=Math.max(1,...points.map(point=>point.count));
 const total=points.reduce((sum,point)=>sum+point.count,0);
 const coords=points.map((point,index)=>[54+index*714/(points.length-1),168-point.count*132/max]);
 const sourceLines=point=>Object.entries(point.sources).map(([source,n])=>customerOrigins[source]+' '+n+' 家');
 const detail=point=>[point.label+' · '+point.count+' 家',...sourceLines(point)].join(' · ');
 const hitWidth=714/(points.length-1);
 section.querySelector('output').textContent='所选周期新增 '+total+' 家';
 const chart=section.querySelector('[data-trend-chart]');
 chart.innerHTML=`<svg viewBox="0 0 800 204" role="group" aria-label="客户登记数量折线图">
 <path d="M54 36H768 M54 102H768 M54 168H768" stroke="#dce7e0" fill="none"/>
 <text x="44" y="42" text-anchor="end" fill="currentColor" font-size="14">${max}</text><text x="44" y="172" text-anchor="end" fill="currentColor" font-size="14">0</text>
 <polyline points="${coords.map(c=>c.join(',')).join(' ')}" fill="none" stroke="#168071" stroke-width="3"/>
 ${points.map((point,i)=>{const [x,y]=coords[i];const label=esc(detail(point));return `<g tabindex="0" aria-label="${label}" data-trend-point="${i}"><rect x="${Math.max(35,x-hitWidth/2)}" y="22" width="${Math.min(790,x+hitWidth/2)-Math.max(35,x-hitWidth/2)}" height="153" fill="transparent"/><circle cx="${x}" cy="${y}" r="${period==='90'?1.8:3.5}" fill="#168071" pointer-events="none"/></g>`}).join('')}
 <text x="54" y="194" fill="currentColor" font-size="14">${points[0].label}</text><text x="768" y="194" text-anchor="end" fill="currentColor" font-size="14">${points.at(-1).label}</text></svg><div class="customer-trend-tooltip" hidden aria-hidden="true"></div>`;
 const summary=section.querySelector('[data-trend-detail]');
 summary.textContent=total?'悬停或聚焦数据点查看来源':'所选周期暂无客户登记';
 const tooltip=chart.querySelector('.customer-trend-tooltip');
 const hide=()=>{tooltip.hidden=true;};
 chart.querySelectorAll('[data-trend-point]').forEach(target=>{
  const show=()=>{
   const index=Number(target.dataset.trendPoint);
   const point=points[index];
   const [x,y]=coords[index];
   summary.textContent=detail(point);
   tooltip.innerHTML=`<strong>${esc(point.label)} · ${point.count} 家</strong>${sourceLines(point).map(line=>`<span>${esc(line)}</span>`).join('')}`;
   tooltip.hidden=false;
   const svg=target.ownerSVGElement;
   const anchor=svg.createSVGPoint();
   anchor.x=x;anchor.y=y;
   const matrix=svg.getScreenCTM();
   if(!matrix)return;
   const position=anchor.matrixTransform(matrix);
   const bounds=chart.getBoundingClientRect();
   const left=position.x-bounds.left;
   const top=position.y-bounds.top;
   tooltip.style.left=Math.max(0,Math.min(bounds.width-tooltip.offsetWidth,left-tooltip.offsetWidth/2))+'px';
   tooltip.style.top=(top>=tooltip.offsetHeight+10?top-tooltip.offsetHeight-10:top+10)+'px';
  };
  target.onpointerenter=show;
  target.onpointerleave=hide;
  target.onfocus=show;
  target.onblur=hide;
  target.onclick=show;
  target.onkeydown=event=>{if(event.key==='Escape')hide();};
 });
}

export function mountCustomerDirectory(box,{rows,unassigned=0,state={},formatDate=value=>value||'—',stageLabel=value=>value,channelLabel=value=>value,onCustomer=()=>{},onInquiry=()=>{},onFollowup=null,canFollowup=()=>false,onView=()=>{},canEnterLeads=false}){
 Object.assign(state,{query:state.query||'',owner:state.owner||'',origin:state.origin||'',country:state.country||'',stage:state.stage||'',sort:state.sort||'recent',page:state.page||1});
 const pageSize=20;
 let selected=null,opener=null;
 const options=(values,selectedValue)=>values.map(([v,label])=>`<option value="${esc(v)}" ${v===selectedValue?'selected':''}>${esc(label)}</option>`).join('');
 const people=[...new Map(rows.map(r=>[r.ownerId,r.ownerName||'业务员留空'])).entries()].sort((a,b)=>a[1].localeCompare(b[1],'zh-CN'));
 const countries=countryChoices(rows.map(r=>r.company.country)).map(c=>[c.key,`${c.label}（${c.count}条记录）`]);
 const stages=[...new Set(rows.flatMap(r=>r.stages))].map(s=>[s,stageLabel(s)]);
 const originText=r=>r.sourceKeys.map(s=>customerOrigins[s]).join('、');
 box.innerHTML=`<section class="customer-core-card customer-registration-trend" aria-labelledby="customer-trend-title"><header><div><h3 id="customer-trend-title">客户数量趋势</h3><p>按首次可见登记时间统计，按公司去重 · 北京时间</p></div><label>时间周期<select class="input" data-trend-period>${options([['7','近 7 天'],['30','近 30 天'],['90','近 90 天'],['12m','近 12 个月']],state.trendPeriod||'30')}</select></label></header><output></output><div data-trend-chart></div><p data-trend-detail aria-live="polite"></p></section><div class="customer-directory-guide"><div><b>客户列表</b></div><div class="customer-directory-links">${canEnterLeads?'<button type="button" class="ghost" data-directory-view="sales-lead-entry">新增线索</button>':''}<button type="button" class="ghost" data-directory-view="${canEnterLeads?'sales-lead-details':'sales-leads'}">查看客户线索</button><button type="button" class="ghost" data-directory-view="inquiries">查看官方询盘</button></div></div>
 <div class="customer-directory-filters"><label class="customer-directory-query">搜索客户<input class="input" type="search" id="customer-core-search" placeholder="公司、联系人、国家、产品或业务员" value="${esc(state.query)}"></label><label>负责业务员<select class="input" data-directory-filter="owner">${options([['','全部可见业务员'],...people],state.owner)}</select></label><label>客户来源<select class="input" data-directory-filter="origin">${options([['','全部来源'],...Object.entries(customerOrigins)],state.origin)}</select></label><label>国家 / 地区<select class="input" data-directory-filter="country">${options([['','全部国家 / 地区'],...countries],state.country)}</select></label><label>关联阶段<select class="input" data-directory-filter="stage">${options([['','全部阶段'],...stages],state.stage)}</select></label><label>排序<select class="input" id="customer-core-sort">${options([['recent','最近更新'],['name','客户名称'],['country','国家 / 地区']],state.sort)}</select></label><button type="button" class="ghost" data-directory-reset>重置筛选</button></div>
 <div class="customer-directory-results"><p class="customer-directory-summary" role="status"></p><div class="customer-directory-table-scroll"><table class="customer-directory-table"><thead><tr>${['客户 / 国家','跟进人','来源 / 联系人','关联记录','最近记录 / 下次行动','操作'].map(t=>`<th>${t}</th>`).join('')}</tr></thead><tbody></tbody></table></div><div class="customer-core-pagination"><small data-directory-range aria-live="polite"></small><div><button type="button" class="ghost" data-directory-reset data-directory-page-reset hidden>显示全部客户</button><button id="customer-core-prev" type="button" class="ghost" aria-label="上一页">上一页</button><button id="customer-core-next" type="button" class="ghost" aria-label="下一页">下一页</button></div></div></div><div class="customer-directory-backdrop" hidden></div><aside class="customer-directory-drawer" role="dialog" aria-modal="true" aria-label="客户快速查看" hidden tabindex="-1"></aside>`;
 const get=selector=>box.querySelector(selector),drawer=get('.customer-directory-drawer');
 const trend=get('.customer-registration-trend'),period=get('[data-trend-period]');
 const paintTrend=()=>renderRegistrationTrend(trend,rows,period.value);
 period.onchange=()=>{state.trendPeriod=period.value;paintTrend();};
 paintTrend();
 function close(){drawer.hidden=true;get('.customer-directory-backdrop').hidden=true;selected=null;opener?.focus();opener=null}
 function followupAction(row){
  const targets=customerFollowupTargets(row,canFollowup);
  if(!targets.length)return '';
  if(targets.length===1)return `<button type="button" class="primary" data-directory-followup="${esc(targets[0].id)}">记录跟进</button>`;
  return `<button type="button" class="primary" data-directory-choose-followup="${esc(row.key)}">记录跟进</button>`;
 }
 function paint(){
  const filtered=filterCustomerDirectory(rows,state),pages=Math.max(1,Math.ceil(filtered.length/pageSize));state.page=Math.max(1,Math.min(state.page,pages));
  const pageStart=(state.page-1)*pageSize,pageRows=filtered.slice(pageStart,pageStart+pageSize),unique=new Set(filtered.map(r=>r.company.id));
  get('.customer-directory-summary').textContent=`${unique.size} 家客户 · ${filtered.length} 条客户记录`;
  get('tbody').innerHTML=pageRows.map(r=>`<tr><td><button type="button" class="customer-directory-name" data-directory-open="${esc(r.key)}">${esc(r.company.name||'未命名客户')}</button><small>${esc(countryView(r.company.country).label)}</small></td><td>${esc(r.ownerName)}</td><td><span class="customer-directory-source">${esc(originText(r))}</span><small>${r.contacts.length?esc(r.contacts[0].full_name||'姓名待补充'):'联系人待补充'}${r.contacts.length>1?` · 共 ${r.contacts.length} 位`:''}</small></td><td>${r.inquiries.length} 条<small>已推进 ${r.advanced} · 待跟进 ${r.unprogressed}</small></td><td>${esc(r.lastFollow?formatDate(r.lastFollow):'暂无跟进记录')}<small>下次：${esc(r.nextFollow?formatDate(r.nextFollow):'待安排')}</small></td><td>${followupAction(r)}<button type="button" class="ghost" data-directory-open="${esc(r.key)}">查看</button></td></tr>`).join('')||'<tr><td colspan="6">当前筛选下暂无客户，请调整筛选；未转化线索请到客户线索查看。</td></tr>';
  const atLastPage=state.page===pages;
  const hasActiveFilter=Boolean(state.query.trim()||state.owner||state.origin||state.country||state.stage);
  const range=`${filtered.length?pageStart+1:0}–${Math.min(pageStart+pageSize,filtered.length)} / ${filtered.length} · 第 ${state.page} / ${pages} 页`;
  get('[data-directory-range]').textContent=atLastPage
   ? `${range} · ${hasActiveFilter?'已显示全部筛选结果':'已显示到最后一页'}`
   : range;
  get('[data-directory-page-reset]').hidden=!atLastPage||!hasActiveFilter;
  get('.customer-directory-table-scroll').scrollTop=0;
  get('#customer-core-prev').disabled=state.page===1;get('#customer-core-next').disabled=atLastPage;
 }
 function open(key,button,chooseFollowup=false){
  const r=rows.find(r=>r.key===key);if(!r)return;selected=r;opener=button;
  const records=chooseFollowup?customerFollowupTargets(r,canFollowup):r.inquiries;
  const recordStage=record=>{
   const origin=r.recordOrigins?.get(record.id),stage=salesDevelopmentStage(record,origin)||stageLabel(record.status);
   return isSalesDevelopedWhatsApp(record,origin)?[channelLabel(record.source),stage].join(' · '):stage;
  };
  drawer.innerHTML=`<header><div><h3>${esc(r.company.name||'客户详情')}</h3><p>${esc([r.ownerName,countryView(r.company.country).label].filter(Boolean).join(' · '))}</p></div><button type="button" class="ghost" data-directory-close aria-label="关闭客户快速查看">×</button></header><div class="customer-directory-drawer-body"><div class="customer-directory-facts"><span>客户来源</span><b>${esc(originText(r))}</b><span>最近记录</span><b>${esc(r.lastFollow?formatDate(r.lastFollow):'暂无跟进记录')}</b><span>下次行动</span><b>${esc(r.nextFollow?formatDate(r.nextFollow):'待安排')}</b></div><h3>${chooseFollowup?'选择要跟进的记录':'关联记录'}</h3>${records.map(i=>`<article><b>${esc(customerRecordTitle(i,r.recordOrigins?.get(i.id)))}</b><p>${esc(recordStage(i))}</p><div class="customer-directory-links">${canFollowup(i)?`<button type="button" class="primary" data-directory-followup="${esc(i.id)}">记录跟进</button>`:''}<button type="button" class="ghost" data-directory-inquiry="${esc(i.id)}">查看沟通与记录</button></div></article>`).join('')}<h3>联系人</h3>${r.contacts.map(c=>`<article><b>${esc(c.full_name||'姓名待补充')}</b><p>${esc([c.email,c.phone,c.whatsapp].filter(Boolean).join(' · ')||'联系方式待补充')}</p></article>`).join('')||'<p class="hint">当前关联记录未指定联系人，请进入客户完整档案核对。</p>'}</div><footer><button class="ghost" type="button" data-directory-close>返回列表</button><button class="primary" type="button" data-directory-customer>打开完整客户档案</button></footer>`;
  drawer.hidden=false;get('.customer-directory-backdrop').hidden=false;drawer.focus();
 }
 const click=event=>{
  const button=event.target.closest('button');if(!button)return;
  if(button.hasAttribute('data-directory-close'))return close();
  if(button.hasAttribute('data-directory-choose-followup'))return open(button.dataset.directoryChooseFollowup,button,true);
  if(button.hasAttribute('data-directory-open'))return open(button.dataset.directoryOpen,button);
  if(button.hasAttribute('data-directory-customer')){const id=selected?.company.id;close();if(id)onCustomer(id);return}
  if(button.hasAttribute('data-directory-followup')){const id=button.dataset.directoryFollowup,record=rows.flatMap(r=>r.inquiries).find(i=>i.id===id);if(!record||!canFollowup(record))return;close();if(onFollowup)onFollowup(id);return}
  if(button.hasAttribute('data-directory-inquiry')){const id=button.dataset.directoryInquiry;close();onInquiry(id);return}
  if(button.hasAttribute('data-directory-view'))return onView(button.dataset.directoryView);
  if(button.id==='customer-core-prev'){state.page--;paint()}
  if(button.id==='customer-core-next'){state.page++;paint()}
  if(button.hasAttribute('data-directory-reset')){Object.assign(state,{query:'',owner:'',origin:'',country:'',stage:'',sort:'recent',page:1});get('#customer-core-search').value='';box.querySelectorAll('[data-directory-filter]').forEach(el=>el.value='');get('#customer-core-sort').value='recent';paint()}
 };
 const change=event=>{const field=event.target.dataset.directoryFilter;if(field){state[field]=event.target.value;state.page=1;paint()}else if(event.target.id==='customer-core-sort'){state.sort=event.target.value;paint()}};
 const input=event=>{if(event.target.id==='customer-core-search'){state.query=event.target.value;state.page=1;paint()}};
 const keydown=event=>{
  if(drawer.hidden)return;
  if(event.key==='Escape'){event.preventDefault();close()}
  if(event.key==='Tab'){const nodes=[...drawer.querySelectorAll('button:not([disabled]),a[href],input,select,textarea')],first=nodes[0],last=nodes.at(-1);if(event.shiftKey&&(drawer.ownerDocument.activeElement===first||drawer.ownerDocument.activeElement===drawer)){event.preventDefault();last?.focus()}else if(!event.shiftKey&&drawer.ownerDocument.activeElement===last){event.preventDefault();first?.focus()}}
 };
 box.addEventListener('click',click);box.addEventListener('change',change);box.addEventListener('input',input);box.addEventListener('keydown',keydown);get('.customer-directory-backdrop').addEventListener('click',close);
 paint();
 return {destroy(){box.removeEventListener('click',click);box.removeEventListener('change',change);box.removeEventListener('input',input);box.removeEventListener('keydown',keydown);get('.customer-directory-backdrop')?.removeEventListener('click',close);drawer.hidden=true;get('.customer-directory-backdrop').hidden=true}};
}
