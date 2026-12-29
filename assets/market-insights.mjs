import {responseText} from './response-evidence.mjs?v=20261229-replies';
const day=86400000,offset=8*3600000
export function ranges(type,now=Date.now()){
 const t=new Date(now+offset),y=t.getUTCFullYear(),m=t.getUTCMonth(),d=t.getUTCDate()
 const start=type==='today'?Date.UTC(y,m,d):type==='week'?Date.UTC(y,m,d-(t.getUTCDay()+6)%7):Date.UTC(y,type==='year'?0:type==='quarter'?3*Math.floor(m/3):m,1)
 const before=type==='today'?start-day:type==='week'?start-7*day:Date.UTC(y,new Date(start).getUTCMonth()-(type==='year'?12:type==='quarter'?3:1),1)
 const last=type==='week'?start-364*day:Date.UTC(y-1,new Date(start).getUTCMonth(),Math.min(new Date(start).getUTCDate(),new Date(Date.UTC(y-1,m+1,0)).getUTCDate()))
 const length=now+offset-start+1
 return [[start,length],[before,Math.min(length,start-before)],[last,Math.min(length,type==='week'?7*day:type==='today'?day:Date.UTC(y-1,new Date(start).getUTCMonth()+(type==='year'?12:type==='quarter'?3:1),1)-last)]].map(([a,n])=>[a-offset,a+n-offset])
}
const channel=r=>r.primary_source||r.source||'other'
const social=new Set(['social','social_media','linkedin','meta_ads','facebook','instagram','tiktok','youtube','pinterest'])
const tests=[['官方询盘',()=>true],['官网表单',r=>r.source==='website'],['社媒获客',r=>social.has(channel(r))],['待分配',r=>r.status==='pending_assignment'&&r.validity==='valid'&&!r.owner_id],['已报价或成交',r=>r.quoted_at||['quoted','won'].includes(r.status)],['已成交',r=>r.status==='won']]
export function compute(rows,role,type,filters={},now=Date.now()){
 if(!['marketing','owner'].includes(role))return []
 const pool=[...new Map(rows.filter(r=>r.id&&r.screenedInquiry===true&&!r.excluded_from_dashboard&&Object.entries(filters).every(([k,v])=>!v||String(r[k]??'')===v)).map(r=>[r.id,r])).values()]
 const sets=ranges(type,now).map(([a,b])=>pool.filter(r=>Date.parse(r.created_at)>=a&&Date.parse(r.created_at)<b))
 return tests.map(([title,test])=>({title,groups:sets.map(s=>s.filter(test))}))
}
const delta=(a,b)=>b?((a-b)/b*100).toFixed(1)+'%':a?'新增':'—'
const marketProgress=(r,stage)=>r.invalid_review_status==='pending'?'无效申请审核中':r.validity==='pending'?'待确认有效性':stage(r)
export function facts(r,names,stage,country){
 const text=v=>String(v??'').trim()
 const owner=text(r.owner_id)
 return {
  product:text(r.product_category)||'品类未明确',
  country:text(r.target_country)?country(text(r.target_country)):'国家未明确',
  seller:owner?text(names.get(owner))||'负责人姓名不可见':text(r.external_owner_name)||'未分配',
  progress:marketProgress(r,stage)
 }
}
export function breakdown(rows,key,names,stage,country){
 const groups=new Map()
 for(const row of rows){
  const title=facts(row,names,stage,country)[key]
  const id=key==='seller'&&row.owner_id?'id:'+row.owner_id:'label:'+title
  if(!groups.has(id))groups.set(id,{title,items:[]})
  groups.get(id).items.push(row)
 }
 return [...groups.values()].sort((a,b)=>b.items.length-a.items.length||a.title.localeCompare(b.title,'zh'))
}
export function mountInsights(root,{rows,communications=[],role,type,profiles=[],responses,open,seo,costs=[],social,stage=r=>r.status||'阶段未明确',country=v=>v}){
 root.replaceChildren()
 if(!['marketing','owner'].includes(role))return
 function el(parent,tag,text='',cls=''){const x=document.createElement(tag);x.textContent=text;x.className=cls;if(tag==='button')x.type='button';parent.append(x);return x}
 const filters=root._marketFilters??={}
 const visible=rows.filter(r=>r.screenedInquiry===true&&!r.excluded_from_dashboard).map(r=>({...r,progress:marketProgress(r,stage)}))
 delete filters.status
 const top=el(root,'div','','mi-top')
 el(top,'strong','市场数据总览')
 const form=el(top,'details'),summary=el(form,'summary','筛选询盘'),controls=el(form,'div','','mi-controls')
 const grid=el(root,'div','','mi-grid')
 const names=new Map(profiles.map(p=>[p.id,p.full_name]))
 const labels={website:'官网表单',email:'企业邮箱',organic_search:'自然搜索',meta_ads:'Meta 广告',google_ads:'Google 广告',manual:'手工',exhibition:'展会',referral:'转介绍',other:'其他',pending_assignment:'待分配',won:'成交',lost:'丢单',following:'跟进中',qualified:'有效询盘',contacted:'已联系',sample_sent:'已寄样',received:'已登记',assigned:'已分配',quoted:'已报价',negotiating:'洽谈中'}
 for(const [key,name] of Object.entries({source:'来源',target_country:'国家',owner_id:'负责人',progress:'进度',product_category:'品类'})){
  const label=el(controls,'label',name),select=el(label,'select')
  select.add(new Option('全部',''))
  for(const v of new Set(visible.map(r=>r[key]).filter(Boolean)))select.add(new Option(key==='owner_id'?names.get(v)||'负责人姓名不可见':key==='target_country'?country(v):Object.hasOwn(labels,v)?labels[v]:v,v))
  select.value=filters[key]||'';filters[key]=select.value
  select.onchange=()=>{filters[key]=select.value;render()}
 }
 el(controls,'button','重置').onclick=()=>{controls.querySelectorAll('select').forEach(s=>s.value='');Object.keys(filters).forEach(k=>filters[k]='');render()}
 const breakdownBox=el(root,'div','','mi-breakdown')
 const dimensions={product:'品类',country:'国家',seller:'业务员',progress:'进度'}
 const buttons=el(breakdownBox,'div','','mi-axis')
 buttons.setAttribute('role','group')
 buttons.setAttribute('aria-label','官方询盘分布')
 const groupsBox=el(breakdownBox,'div','','mi-groups')
 const list=el(root,'div','','mi-list')
 list.hidden=true
 function details(title,items,trigger){
  list.replaceChildren()
  list.hidden=false
  const close=el(list,'button','关闭明细')
  close.onclick=()=>{list.hidden=true;list.replaceChildren();trigger.focus()}
  el(list,'strong',title+' · '+items.length+' 条')
  for(const r of items){
   const item=el(list,'button')
   el(item,'b','#'+String(r.inquiry_no||'').padStart(6,'0')+'  '+(r.title||'无标题'))
   const f=facts(r,names,stage,country)
   el(item,'span',[f.product,f.country,f.seller,f.progress].join(' · '))
   if(responses&&r.owner_id){
    const status=el(item,'small','核对回复状态中…')
    responses().then(map=>{status.textContent=responseText(r,map.get(r.id))}).catch(()=>{status.textContent='回复状态读取失败，重新打开明细可重试'})
   }
   item.onclick=()=>open(r.id)
  }
  list.scrollTop=0
  close.focus()
 }
 let current=[]
 function showGroups(key){
  root._marketAxis=key
  list.hidden=true
  groupsBox.replaceChildren()
  for(const button of buttons.children)button.setAttribute('aria-pressed',String(key===button.dataset.axis))
  if(!current.length){el(groupsBox,'p','当前条件下暂无官方询盘');return}
  for(const {title,items} of breakdown(current,key,names,stage,country)){
   const button=el(groupsBox,'button')
   el(button,'span',title)
   el(button,'b',items.length+' 条 · '+(100*items.length/current.length).toFixed(1)+'%')
   button.onclick=()=>details(dimensions[key]+' · '+title,items,button)
  }
 }
 for(const [key,title] of Object.entries(dimensions)){
  const button=el(buttons,'button',title)
  button.dataset.axis=key
  button.onclick=()=>showGroups(key)
 }
 function render(){
  grid.replaceChildren()
  const n=Object.values(filters).filter(Boolean).length;summary.textContent=n?'筛选 · '+n:'筛选询盘'
  const stats=compute(visible,role,type,filters)
  const existing=communications.map(r=>({...r,progress:marketProgress(r,stage)})).filter(r=>Object.entries(filters).every(([k,v])=>!v||String(r[k]??'')===v))
  const groups=ranges(type).map(([a,b])=>existing.filter(r=>Date.parse(r.created_at)>=a&&Date.parse(r.created_at)<b))
  for(const {title,groups:[a,b,c]} of [...stats,{title:'存量客户沟通',groups}]){
   const btn=el(grid,'button')
   el(btn,'span',title);el(btn,'b',String(a.length));el(btn,'small','环比 '+delta(a.length,b.length)+'  ·  同比 '+delta(a.length,c.length))
   btn.onclick=()=>details(title,a,btn)
  }
  current=stats[0].groups[0]
  list.replaceChildren()
  showGroups(root._marketAxis||'product')
 }
 render()
 el(root,'p','按北京时间统计本期新增官方询盘，环比对比上期同期，同比对比去年同期（周按 52 周）。分配与成交按当前状态。官网表单与社媒可重叠。')
 const box=el(root,'details');el(box,'summary','网站与渠道表现')
 el(box,'h3','官网数据')
 if(role==='owner'&&seo){
 const result=el(box,'div'),button=el(box,'button','读取 SEO 与流量')
 button.onclick=async()=>{button.disabled=true;result.textContent='读取中…'
 try{const data=await seo();if(!data?.windows)throw Error()
 result.textContent='wonlyglobal.com · '+(data.status==='stale'?'数据已过期 · ':'')+data.generated_at.slice(0,10)
 for(const k of ['7d','28d']){const w=data.windows[k],g=w.gsc
 el(result,'p','近 '+parseInt(k)+' 天 · 曝光 '+(g.impressions??'—')+' · 点击 '+(g.clicks??'—')+' · 平均排名 '+(g.avg_position??'—')+' · 自然会话 '+(w.ga4.organic_sessions??'—'))}
 }catch{result.textContent='官网数据暂不可用，请稍后重试'}finally{button.disabled=false}}
 }else el(box,'p','当前账号未开放官网搜索及流量数据。')
 if(role==='owner'&&social){
 let pending
 const read=()=>pending??=Promise.resolve().then(social).finally(()=>{pending=undefined})
 for(const website of [true,false]){
 if(!website)el(box,'h3','社媒数据')
 const btn=el(box,'button',website?'读取官网 GEO':'读取社媒平台'),area=el(box,'div')
 area.setAttribute('aria-live','polite')
 btn.onclick=async()=>{
 btn.disabled=true;area.textContent='正在读取汇总…'
 try{
 const data=await read()
 area.replaceChildren()
 if(data?.status==='pending'){area.textContent='平台尚未提供市场汇总。';return}
 const groups=metricGroups(data)
 el(area,'p',data.period.from+' 至 '+data.period.to+' · 平台更新于 '+new Date(data.generated_at).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'})+' 北京时间')
 for(const {title,items} of groups){
 if(title.startsWith("GEO")!==website)continue
 el(area,'h4',title)
 if(!items.length)el(area,'p','平台未返回该项')
 const geo=title.startsWith('GEO')&&items.length?geoTotals(data.geo):null
 if(geo)el(area,'p','已返回平台合计 · 样本 '+(geo.samples??'—')+' · 品牌提及 '+(geo.brand_mentions??'—')+' · 引用 '+(geo.citations??'—'))
 for(const [index,{name,values}] of items.entries()){
 if(geo)values.push(['引用占比',geo.shares[index]])
 const card=el(area,'section','','mi-platform')
 el(card,'strong',name)
 const metrics=el(card,'div')
 for(const [label,value] of values){
 const item=el(metrics,'span')
 const monthly=data.period.from.endsWith('-01')&&data.period.from.slice(0,7)===data.period.to.slice(0,7)
 const field={曝光:monthly?'月曝光':'期间曝光',粉丝:'总粉丝数',互动:'互动量',发布帖子:'发帖数量'}
 el(item,'small',website?label:field[label]||label);el(item,'b',value)
 if(!website)el(item,'small','同比 — · 缺少去年同期数据')
 }
 }
 }
 el(area,'p','按平台统计周期展示，不随询盘筛选变化。— 表示平台未提供。')
 }catch{area.textContent='汇总暂不可用，请稍后重试。'}finally{btn.disabled=false}
 }
 }
 }
 const month=new Date(Date.now()+offset).toISOString().slice(0,7)
 el(box,'strong',month+' · CRM 月度广告成本（人民币）')
 for(const [id,label] of [['google_ads','Google Ads'],['meta_ads','Meta Ads']]){
 const r=costs.find(x=>x.channel===id&&String(x.month).slice(0,7)===month)
 el(box,'p',label+' · '+(r?.amount_cny!=null&&Number.isFinite(Number(r.amount_cny))?Number(r.amount_cny).toLocaleString('zh-CN')+' 元':'暂无可见记录'))
 }
 el(box,'p','Google 首页关键词数量及广告平台实时花费待接入')
}

export function metricGroups(data){
 if(data?.status!=='available'||!data.period?.from||!data.period?.to)throw Error('missing')
 function rows(items,key,fields){
 return (items||[]).map(r=>({name:r[key],values:Object.entries(fields).map(([field,label])=>{
 const n=r[field]
 return [label,Number.isSafeInteger(n)&&n>=0?n.toLocaleString('zh-CN'):'—']
 })}))
 }
 return [
 {title:'社媒平台',items:rows(data.platforms,'platform',{posts:'发布帖子',impressions:'曝光',followers:'粉丝',interactions:'互动'})},
 {title:'GEO · 生成式搜索',items:rows(data.geo,'engine',{samples:'样本',brand_mentions:'品牌提及',citations:'引用'})}
 ]
}

export function geoTotals(rows){
 const sum=key=>{
  if(!rows.length||!rows.every(r=>Number.isSafeInteger(r[key])&&r[key]>=0))return null
  const total=rows.reduce((n,r)=>n+r[key],0)
  return Number.isSafeInteger(total)?total:null
 }
 const citations=sum('citations')
 return {samples:sum('samples'),brand_mentions:sum('brand_mentions'),citations,
  shares:rows.map(r=>citations?(100*r.citations/citations).toFixed(1)+'%':'—')}
}
