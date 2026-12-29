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
export function mountInsights(root,{rows,role,type,profiles=[],open,seo,costs=[],social}){
 root.replaceChildren()
 if(!['marketing','owner'].includes(role))return
 function el(parent,tag,text='',cls=''){const x=document.createElement(tag);x.textContent=text;x.className=cls;if(tag==='button')x.type='button';parent.append(x);return x}
 const filters=root._marketFilters??={}
 const top=el(root,'div','','mi-top')
 el(top,'strong','市场数据总览')
 const form=el(top,'details'),summary=el(form,'summary','筛选询盘'),controls=el(form,'div','','mi-controls')
 const grid=el(root,'div','','mi-grid')
 const names=Object.fromEntries(profiles.map(p=>[p.id,p.full_name]))
 const labels={website:'官网表单',email:'企业邮箱',organic_search:'自然搜索',meta_ads:'Meta 广告',google_ads:'Google 广告',manual:'手工',exhibition:'展会',referral:'转介绍',other:'其他',pending_assignment:'待分配',won:'成交',lost:'丢单',following:'跟进中',received:'已接收',assigned:'已分配',quoted:'已报价',negotiating:'洽谈中'}
 for(const [key,name] of Object.entries({source:'来源',target_country:'国家',owner_id:'负责人',status:'阶段',product_category:'产品'})){
  const label=el(controls,'label',name),select=el(label,'select')
  select.add(new Option('全部',''))
  for(const v of new Set(rows.filter(r=>r.screenedInquiry&&!r.excluded_from_dashboard).map(r=>r[key]).filter(Boolean)))select.add(new Option(key==='owner_id'?names[v]||'历史负责人':labels[v]||v,v))
  select.value=filters[key]||'';filters[key]=select.value
  select.onchange=()=>{filters[key]=select.value;render()}
 }
 el(controls,'button','重置').onclick=()=>{controls.querySelectorAll('select').forEach(s=>s.value='');Object.keys(filters).forEach(k=>filters[k]='');render()}
 function render(){
  grid.replaceChildren()
  const n=Object.values(filters).filter(Boolean).length;summary.textContent=n?'筛选 · '+n:'筛选询盘'
  for(const {title,groups:[a,b,c]} of compute(rows,role,type,filters)){
   const btn=el(grid,'button')
   el(btn,'span',title);el(btn,'b',String(a.length));el(btn,'small','环比 '+delta(a.length,b.length)+'  ·  同比 '+delta(a.length,c.length))
   btn.onclick=()=>{const list=el(root,'div','','mi-list');root.querySelector('.mi-list')?.remove();root.append(list)
    el(list,'button','关闭明细').onclick=()=>list.remove()
    el(list,'strong',title+' · '+a.length)
    for(const r of a)el(list,'button','#'+String(r.inquiry_no||'').padStart(6,'0')+'  '+(r.title||'无标题')).onclick=()=>open(r.id)
    list.querySelector('button').focus()}
  }
  root.querySelector('.mi-list')?.remove()
 }
 render()
 el(root,'p','按北京时间统计本期新增官方询盘，环比对比上期同期，同比对比去年同期（周按 52 周）。分配与成交按当前状态。官网表单与社媒可重叠。')
 const box=el(root,'details');el(box,'summary','网站与渠道表现')
 if(role==='owner'&&seo){
 const result=el(box,'div'),button=el(box,'button','读取官网数据')
 button.onclick=async()=>{button.disabled=true;result.textContent='读取中…'
 try{const data=await seo();if(!data?.windows)throw Error()
 result.textContent='wonlyglobal.com · '+(data.status==='stale'?'数据已过期 · ':'')+data.generated_at.slice(0,10)
 for(const k of ['7d','28d']){const w=data.windows[k],g=w.gsc
 el(result,'p','近 '+parseInt(k)+' 天 · 曝光 '+(g.impressions??'—')+' · 点击 '+(g.clicks??'—')+' · 平均排名 '+(g.avg_position??'—')+' · 自然会话 '+(w.ga4.organic_sessions??'—'))}
 }catch{result.textContent='官网数据暂不可用，请稍后重试'}finally{button.disabled=false}}
 }else el(box,'p','当前账号未开放官网搜索及流量数据。')
 const month=new Date(Date.now()+offset).toISOString().slice(0,7)
 el(box,'strong',month+' · CRM 月度广告成本（人民币）')
 for(const [id,label] of [['google_ads','Google Ads'],['meta_ads','Meta Ads']]){
 const r=costs.find(x=>x.channel===id&&String(x.month).slice(0,7)===month)
 el(box,'p',label+' · '+(r?.amount_cny!=null&&Number.isFinite(Number(r.amount_cny))?Number(r.amount_cny).toLocaleString('zh-CN')+' 元':'暂无可见记录'))
 }
 if(role==='owner'&&social){
 const btn=el(box,'button','查看社媒快照'),area=el(box,'div')
 btn.onclick=async()=>{
 btn.disabled=true;area.textContent='正在读取…'
 const lines=await Promise.all(['instagram','facebook','youtube','tiktok'].map(async kind=>{
 try{return socialLine(kind,await social(kind))}catch{return kind+' · 读取失败'}
 }))
 area.textContent='已保存帖子的累计值，非当期增量。括号内为有数据的帖子数。'
 lines.forEach(line=>el(area,'p',line));btn.disabled=false
 }
 }
 el(box,'p','Google 首页关键词数量及广告平台实时花费待接入')
}

export function socialLine(kind,doc){
 const missing=kind+' · 暂无可用快照'
 if(!doc||doc.kind!==kind||!Array.isArray(doc.sections))return missing
 const meta=JSON.parse(doc.sections.find(x=>x.title==='来源日期与覆盖')?.body||'null')
 if(meta?.platform!==kind||meta.status==='unavailable')return missing
 const posts=doc.sections.filter(s=>s.title.startsWith('已发布逐帖明细')).flatMap(s=>s.body.split('\n').filter(line=>line.startsWith('发布：')))
 if(!posts.length||posts.length!==meta.saved_posts)return missing
 function sum(key){
 const values=posts.flatMap(line=>line.split('；').filter(x=>x.startsWith(key+'=')&&/^\d+$/.test(x.slice(key.length+1))).map(x=>Number(x.slice(key.length+1))))
 return values.length?values.reduce((a,b)=>a+b,0)+'（'+values.length+'/'+posts.length+'）':'未返回'
 }
 return kind+' · '+String(doc.generated_at||doc.period?.to||'日期未知').slice(0,10)+' · 曝光 '+sum('impressions')+' · 观看 '+sum('views')
}
