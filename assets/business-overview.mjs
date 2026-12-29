import {marketRegion} from './dashboard-region-share.mjs?v=20261201-1'
const day=t=>t?new Date(Date.parse(t)+28800000).toISOString().slice(0,10):''
const unique=rows=>new Map(rows.map(x=>[x.id,x])).values()
export function totals(leads,rows,people,today,amount){
 const all=new Map(),staff=new Map(),markets=new Map(),month=t=>t&&t<=today&&t.startsWith(today.slice(0,7))
 function group(map,id,label){
  if(!map.has(id))map.set(id,{label,leads:0,newLeads:0,open:0,opps:0,newOpps:0,won:0,newWon:0,sales:0,current:0})
  return map.get(id)
 }
 const total=group(all,'all','合计')
 for(const p of people)group(staff,p.id,p.full_name)
 const groups=(id,country)=>[total,group(staff,id,id?'其他负责人':'未分配'),group(markets,marketRegion(country),marketRegion(country))]
 for(const x of unique(leads)){
  if(!x.recorded_on||x.recorded_on>today)continue
  for(const g of groups(x.sales_id,x.country)){
   g.leads++
   if(month(x.recorded_on))g.newLeads++
   if(!x.inquiry_id&&!x.converted_at)g.open++
  }
 }
 for(const x of unique(rows)){
  if(x.excluded_from_dashboard||x.validity!=='valid')continue
  for(const g of groups(x.owner_id,x.target_country)){
   g.opps++
   if(month(day(x.created_at)))g.newOpps++
   if(x.status!=='won')continue
   g.won++
   if(month(day(x.won_at)))g.newWon++
   const n=x.won_amount==null||(!x.won_exchange_rate&&x.won_currency!=='CNY')?null:amount(x,true)
   for(const key of ['sales',...(!x.won_at||month(day(x.won_at))?['current']:[])]){
    if(!Number.isFinite(n)||key==='current'&&!x.won_at)g[key]=null
    else if(g[key]!=null)g[key]+=n
   }
  }
 }
 return {total,staff:[...staff.values()],markets:[...markets.values()]}
}
const columns={newLeads:'本月录入',leads:'累计线索',open:'未转化',opps:'累计商机',newOpps:'本月新建商机',won:'累计成交单数',newWon:'本月成交单数',current:'本月销售额',sales:'累计销售额'}
const format=(v,k)=>v==null?'待核对':(['sales','current'].includes(k)?'¥':'')+v.toLocaleString('zh-CN',{maximumFractionDigits:2})
function add(parent,tag,text=''){
 const el=document.createElement(tag)
 el.textContent=text
 parent.append(el)
 return el
}
export function ranked(rows,key){
 const sorted=[...rows].sort((a,b)=>(b[key]??-1)-(a[key]??-1))
 let rank=0
 return sorted.map((g,i)=>{
  if(!i||sorted[i-1][key]!==g[key])rank=i+1
  return {g,rank:g[key]==null?null:rank}
 })
}
export function overview(root,{rpc,rows,today,amount,role,uid}){
 root.replaceChildren()
 root.hidden=!['owner','marketing','sales_manager','sales'].includes(role)
 if(root.hidden)return
 const top=add(root,'div')
 add(top,'strong','经营总览')
 const load=add(top,'button','查看汇总')
 const panel=add(root,'div')
 panel.setAttribute('aria-live','polite')
 load.onclick=async()=>{
  load.disabled=true
  panel.textContent='正在核对可见范围内的线索与商机…'
  try{
   const leads=[]
   let people
   for(let from='2026-10-01';from<=today;){
    const end=new Date(Date.parse(from)+92*86400000).toISOString().slice(0,10)
    const {data,error}=await rpc('sales_lead_workspace',{from_day:from,to_day:end>today?today:end})
    if(!root.contains(panel))return
    if(error||data?.actor?.id!==uid||!Array.isArray(data.leads)||!Array.isArray(data.people))throw Error()
    people=data.people
    for(const {id,sales_id,country,recorded_on,inquiry_id,converted_at} of data.leads)leads.push({id,sales_id,country,recorded_on,inquiry_id,converted_at})
    from=new Date(Date.parse(end)+86400000).toISOString().slice(0,10)
   }
   const data=totals(leads,rows,people,today,amount)
   panel.replaceChildren()
   add(panel,'small',today+' · 北京时间 · 独立统计，不随其他筛选变化')
   const cards=add(panel,'div')
   cards.className='bo-cards'
   for(const k of ['leads','opps','sales','newLeads','newOpps','current']){
    const card=add(cards,'div',columns[k])
    add(card,'b',format(data.total[k],k))
   }
   const ranks=add(panel,'div'),nav=add(panel,'div'),list=add(panel,'div')
   let tab='staff',key='current',metric=0
   const periods=[['current','newLeads','newOpps','newWon'],['sales','leads','opps','won']]
   for(const [i,label] of ['销售额','客户线索','商机','成交单数'].entries()){
    const btn=add(ranks,'button',label)
    btn.onclick=()=>{metric=i;render()}
   }
   const sort=add(nav,'select')
   sort.setAttribute('aria-label','统计周期')
   sort.add(new Option('本月','0'))
   sort.add(new Option('累计','1'))
   sort.onchange=render
   for(const [id,label] of [['staff','业务员'],['markets','市场']]){
    const b=add(nav,'button',label)
    b.dataset.tab=id
    b.onclick=()=>{tab=id;render()}
   }
   function render(){
    key=periods[Number(sort.value)][metric]
    Array.from(ranks.children).forEach((b,i)=>b.setAttribute('aria-pressed',String(i===metric)))
    for(const b of nav.querySelectorAll('button'))b.setAttribute('aria-pressed',String(b.dataset.tab===tab))
    list.replaceChildren()
    add(list,'strong',({newLeads:'本月客户线索',leads:'累计客户线索',newOpps:'本月商机'}[key]||columns[key])+'排名')
    const sorted=ranked(data[tab],key)
    sorted.forEach(({g,rank})=>{
     const detail=add(list,'details')
     add(detail,'summary',(g[key]==null?'—':'#'+rank)+'　'+g.label+'　'+format(g[key],key))
     const grid=add(detail,'div')
     grid.className='bo-cards'
     for(const [k,label] of Object.entries(columns))add(add(grid,'div',label),'b',format(g[k],k))
    })
    if(!sorted.length)add(list,'p','暂无可见记录')
   }
   render()
   add(panel,'small','线索自 2026 年 10 月起按录入人统计，含已转化。有效商机按当前负责人统计，含成交和丢单。销售额仅计可见 CRM 成交，不含导入订单。展开可查看各项数据。')
   load.textContent='重新核对线索'
  }catch{panel.textContent='汇总未完成，请重试。';load.textContent='重试'}
  finally{load.disabled=false}
 }
}
