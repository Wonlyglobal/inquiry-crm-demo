import {assessIntent,classifyText} from './purchase-intent.mjs?v=20261228-3';
const list=x=>Array.isArray(x)?x:[];
const value=x=>typeof x==='string'?x.trim():'';
const cleanLink=x=>{
 try{
  const u=new URL(x);
  if(u.protocol!=='https:'||u.port||u.password||u.username||!u.hostname.includes('.')||/^\d+\./.test(u.hostname)||/\.local$|\.internal$/.test(u.hostname))return '';
  u.search='';u.hash='';return u.href;
 }catch{return ''}
};
const fields=[
 ['profile','主营业务','核对公司介绍中的主营业务和具体经营主体。'],
 ['company_type','经营模式','查明是制造、安装、批发还是工程承包。'],
 ['products','产品范围','核对产品目录、规格与品牌授权。'],
 ['employees','企业规模','查同一法人年报或员工披露，记录年份和统计范围。'],
 ['渠道与安装','渠道与安装','核对经销商名录、直营网点和安装范围。'],
 ['供应与进出口','供应与进出口','查采购公告与进出口记录，核对进口主体和品类。'],
 ['项目与扩张','项目与扩张','查项目业主、招标公告、地区与项目阶段。'],
 ['资质与登记','资质与登记','按法定名称和登记号查当地官方登记与证书有效期。'],
 ['risk','信用与争议','按法定主体查法院、监管机构及公开信用记录。无记录不能排除风险。']
];
function day(x){
 const v=value(x).slice(0,10);
 return /^\d{4}-\d\d-\d\d$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().startsWith(v)?v:'';
}
export function researchView(c={},now=Date.now()){
 const brief=c.research_sales_brief||{},report=brief.public_research||{},reg=report.company_registered;
 const checks=list(report.source_checks).filter(Boolean);
 const changed=reg&&['name','country','domain'].some(k=>value(reg[k]).toLowerCase()!==value(c[k]).toLowerCase());
 const conflict=!!changed||checks.some(x=>x.status==='identity_conflict'&&x.relation!=='candidate');
 const pending=conflict||c.research_status==='company_match_required'||report.status==='company_match_required';
 const groups=fields.map(([key,title,action])=>({key,title,action,entries:[]}));
 const seen=new Set(),sites=new Set();
 const sources=[...list(report.facts),...list(report.independently_verified_facts),...list(c.confirmed_facts),
  ...list(c.news_signals).map(x=>({...x,topic:'项目与扩张'})),
  ...list(c.risks_counterevidence).map(x=>({...x,topic:'risk'}))];
 for(const x of sources){
  if(!x||changed)continue;
  const url=cleanLink(x.source_url||x.url),text=value(x.fact||x.title||x.risk||x.text);
  if(!url||!text||seen.has(url+'|'+text))continue;
  const hostname=new URL(url).hostname.replace(/^www\./,'');
  const same=hostname===value(c.domain).toLowerCase().replace(/^https?:\/\/|^www\.|\/$/g,'').replace(/^www\./,'');
  const kind=pending||x.verification==='public_candidate'?'候选资料':
   x.verification==='official_self_report'&&same?'官网自述':
   x.verification==='independently_verified'?'档案标记已核验':'来源待复核';
  const key=x.risk||x.topic==='risk'?'risk':/^employee/.test(x.field)?'employees':
   ['products','company_type'].includes(x.field)?x.field:x.topic||x.field;
  const target=groups.find(g=>g.key===key)||groups[0];
  const date=day(x.event_date)||day(x.publication_date)||day(x.date);
  const age=now-Date.parse(date);
  const recent=!!date&&age>=0&&age<=365*86400000;
  const entry={url,hostname,text,kind,date,recent,access:day(x.accessed_at),dateLabel:day(x.event_date)?'事件':day(x.publication_date)?'发布':'资料日期',confidence:['high','medium','low'].includes(x.confidence)?({high:'高',medium:'中',low:'低'})[x.confidence]:''};
  target.entries.push(entry);
  seen.add(url+'|'+text);sites.add(hostname);
 }
 const entries=groups.flatMap(g=>g.entries);
 const dated=groups.filter(g=>['项目与扩张','供应与进出口'].includes(g.key)).flatMap(g=>g.entries)
  .filter(x=>x.recent&&['官网自述','档案标记已核验'].includes(x.kind)).sort((a,b)=>b.date.localeCompare(a.date));
 const status=conflict?'主体信息有冲突':pending?'公司身份待确认':!entries.length?'缺少可追溯资料':
  entries.some(x=>x.kind==='官网自述')?'官网资料可核对':'来源待复核';
 const firstGap=groups.find(g=>!g.entries.length);
 const action=conflict?'先核对档案名称、官网及注册地区，旧资料不能用于判断。':pending||!entries.some(x=>x.kind==='官网自述'||x.kind==='档案标记已核验')?
  '先核对法定名称、登记号和公司官网，再核实联系人与公司的关系。':firstGap?.action||'核实项目阶段和采购人授权，复查资料时效。';
 return {groups,status,pending,conflict,action,dated,sites:sites.size,total:entries.length,covered:groups.filter(g=>g.entries.length).length,
  checked:checks.filter(x=>x.status==='checked_found').length,failed:checks.filter(x=>x.status==='access_failed').length,
  checkedAt:day(report.researched_at)||day(c.researched_at),refresh:Date.parse(c.research_refresh_due_at)<=now,
  candidates:list(report.candidates).filter(x=>x&&x.title&&cleanLink(x.url)).slice(0,6)};
}
function add(root,tag,text,cls){
 const el=document.createElement(tag);if(cls)el.className=cls;
 if(text!=null)el.textContent=text;root.append(el);return el;
}
function link(el,text,url){
 const a=add(el,'a',text);a.href=cleanLink(url);a.target='_blank';a.rel='noopener noreferrer';return a;
}
function header(root,title,state){
 const h=add(root,'div',null,'rd-head');add(h,'h4',title);add(h,'span',state,'rd-badge');
}
function fold(parent,label){
 const d=add(parent,'details');add(d,'summary',label);return d;
}
export function paintResearch(root,company={},inquiry={},goMail){
 root.replaceChildren();
 const v=researchView(company);
 header(root,'企业背调核对',v.status);
 const subtitle=[company.name,company.country?'登记地区 · '+company.country:'登记地区待核实',inquiry.target_country?'项目市场 · '+inquiry.target_country:''].filter(Boolean);
 const identity=add(root,'div',null,'rd-identity');
 for(const part of subtitle)if(part)add(identity,'span',part);
 const counts=add(root,'div',null,'rd-numbers');
 for(const [number,label] of [[v.covered+' / '+v.groups.length,'有出处的栏目'],[v.total,'资料条目'],[v.sites,'来源域名'],[v.failed,'访问失败']]){
  const cell=add(counts,'div');add(cell,'strong',number);add(cell,'span',label);
 }
 add(root,'p','下一步　'+v.action,'rd-callout');
 add(root,'p',v.dated.length?'近一年材料　'+v.dated[0].date+' '+v.dated[0].dateLabel+' · '+v.dated[0].text:'近一年动态　尚无经核实的近期采购、项目或扩张信号。');
 add(root,'small',(v.checkedAt?'最近背调 '+v.checkedAt:'背调时间待核实')+(v.refresh?' · 已到复核日期':'')+' · 栏目按可追溯资料统计，包含候选。网页发布日期和查阅日期均不能作为采购日期。');
 if(v.pending&&v.candidates.length){
  const choices=fold(root,'查看同名或候选主体 · '+v.candidates.length);
  for(const x of v.candidates){
   const row=add(choices,'p');link(row,x.title,x.url);add(row,'small',list(x.selection_basis).join(' · ')||'归属未核实');
  }
 }
 const all=fold(root,'分项证据与核实清单');
 const actions=add(all,'div',null,'rd-actions');
 const result=add(all,'div');
 function draw(onlyGaps){
  result.replaceChildren();
  for(const button of actions.children)button.setAttribute('aria-pressed',String((button===actions.lastElementChild)===onlyGaps));
  for(const g of v.groups){
   if(onlyGaps&&g.entries.length)continue;
   const block=add(result,'article');
   add(block,'strong',g.title+'　'+(g.entries.length?g.entries.length+' 条':'未见可追溯记录'));
   if(!g.entries.length||g.key==='资质与登记'||g.key==='risk')add(block,'p',g.action);
   for(const x of g.entries){
    add(block,'p',x.text);
    const foot=add(block,'small',[x.kind,x.confidence?'可信度 '+x.confidence:'',x.date?x.dateLabel+' '+x.date:'材料日期未标明',x.access?'查阅 '+x.access:''].filter(Boolean).join(' · ')+'　');
    link(foot,x.hostname+' ↗',x.url);
   }
  }
  if(!result.children.length)add(result,'p','各栏目均有出处，仍需逐项核实。');
 }
 for(const label of ['全部栏目','仅看缺口']){
  const b=add(actions,'button',label);b.type='button';b.onclick=()=>draw(label==='仅看缺口');
 }
 draw(false);
 if(goMail){
  const b=add(root,'button','查看本项目采购意向 →','rd-go');b.type='button';b.onclick=goMail;
 }
}
export function paintIntent(root,rows,context,inquiry,partial,open){
 if(!root)return;
 root.replaceChildren();
 const result=assessIntent(rows,context);
 if(!result||context.inquiry.id!==inquiry?.id)return;
 const {lead,current,events,stale,closed,ambiguous}=result;
 const original=inquiry.recordOrigin==='official'&&!/导入记录|批量导入|业务员导入/.test(inquiry.original_message||'')?classifyText(inquiry.original_message):[];
 const stop=lead?.kind==='stop'||original.some(x=>x.kind==='stop');
 const state=stop?'暂停联系':closed?'仅回顾历史':!lead&&original.length?'官方登记待核对':ambiguous?'收发身份待核实':!lead?'未找到明确回复信号':stale?'历史信号待复核':lead.title;
 header(root,'采购意向',state);
 const summary=stop?'先核实退订要求，不建议继续外联。':closed?'该项目已关闭或无效，以下内容仅供回顾。':!lead&&original.length?'请对照登记文本核实客户需求，暂未找到可用的来信信号。':ambiguous?'请核实唯一客户邮箱与负责人邮箱。':stale?'最近信号已超过 30 天，先核实采购计划是否仍有效。':lead?.next||'核实项目用途、预计数量和采购时间。';
 add(root,'p','建议　'+summary,'rd-callout');
 if(inquiry.companies&&researchView(inquiry.companies).pending)add(root,'p','企业身份尚未确认。沟通仅代表发件人的表述，不能确认其公司或采购授权。');
 if(partial)add(root,'p','仅分析已加载部分。请加载更早记录或重新核对，避免遗漏客户变更。');
 function event(parent,item){
  const block=add(parent,'article');
  add(block,'strong',item.signals.map(s=>s.title).join(' · '));
  for(const quote of new Set(item.signals.map(x=>x.quote)))add(block,'p',quote);
  const btn=add(block,'button',new Date(item.at).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false})+'　查看原文');
  btn.type='button';btn.onclick=()=>open(item.id);
 }
 if(current)event(root,current);
 if(events.length>1){
  const history=fold(root,'其他沟通信号 · '+(events.length-1)+' 封');
  for(const item of events)if(item!==current)event(history,item);
 }
 if(original.length){
  const block=fold(root,'官方询盘登记文本 · '+original.map(x=>x.title).join(' / '));
  block.open=!lead;
  add(block,'p','仅供对照，需核对客户原话和时间，未计为邮件回复。');
  for(const quote of new Set(original.map(x=>x.quote)))add(block,'p',quote);
 }
 add(root,'small','按北京时间显示。只看本项目已匹配的客户来信，排除已识别的转发、自动回复、历史导入和残缺正文。未分析附件，不修改阶段或评分。');
 return {hold:stop||lead?.kind==='pause'};
}
