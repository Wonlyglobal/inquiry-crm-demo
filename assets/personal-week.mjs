const dayMs=86400000
const types=['客户跟进','询盘处理','客户来访','营销推广','会议','其他']
const states=['未完成','进行中','待协调','已完成']
export const chinaTime=value=>new Date(+new Date(value)+28800000).toISOString().slice(0,16)
export const shift=(day,n)=>new Date(Date.parse(day)+n*dayMs).toISOString().slice(0,10)
export function monday(day){return shift(day,-((new Date(day).getUTCDay()+6)%7))}
const marker=/\n〔周报 (\d{4}-\d{2}-\d{2}) · (已完成|进行中|未完成|待协调)〕/g
export function progress(row,start){
 const text=row.description, entries=[...text.matchAll(marker)],i=entries.findIndex(x=>x[1]===start)
 const hit=entries[i],end=entries[i+1]?.index??text.length
 return {state:row.done?'已完成':hit&&hit[2]!=='已完成'?hit[2]:'未完成',
 note:hit?text.slice(hit.index+hit[0].length,end):'',
 update(state,note){
  if(!states.includes(state)||(!note&&state!=='已完成')||[...('\n'+note).matchAll(marker)].length)throw Error('请填写进展或下一步，不要粘贴周报标记')
  const result=(!note&&!hit)?text:text.slice(0,hit?.index??text.length)+'\n〔周报 '+start+' · '+state+'〕'+note+(hit?text.slice(end):'')
  if([...result].length>500)throw Error('原待办与进展合计最多 500 字')
  return result
 }}
}
export function splitWeek(rows,start,weeks){
 const old=[],week=[],seen=new Set()
 for(const row of rows){
  const day=chinaTime(row.due_at).slice(0,10)
  if(!row.id||!Number.isInteger(row.revision)||typeof row.done!=='boolean'||typeof row.description!=='string')throw Error('数据不完整')
  if(seen.has(row.id)||day<shift(start,-7*weeks)||day>=shift(start,7))continue
  seen.add(row.id)
  if(day>=start)week.push(row)
  else if(!row.done)old.push(row)
 }
 const asc=(a,b)=>Date.parse(a.due_at)-Date.parse(b.due_at)
 return [old.sort((a,b)=>asc(b,a)),week.sort(asc)]
}
export function mountWeek({trigger,client,actor}){
 const dialog=document.createElement('dialog')
 dialog.id='personal-week';dialog.setAttribute('aria-label','我的周计划')
 document.body.append(dialog)
 let start,weeks,user,epoch=0,saving=false
 function valid(){return dialog.open&&user&&actor()===user}
 function clear(){epoch++;dialog.replaceChildren();user=null;saving=false}
 function close(){dialog.close();clear()}
 new MutationObserver(()=>{if(dialog.open&&!valid())close()}).observe(document.getElementById('app'),{attributes:true,attributeFilter:['class']})
 dialog.oncancel=e=>{if(saving)e.preventDefault();else clear()}
 const node=(tag,text='',parent=dialog)=>{const el=document.createElement(tag);el.textContent=text;parent.append(el);return el}
 function btn(text,run,parent=dialog){const el=node('button',text,parent);el.type='button';el.onclick=run;return el}
 function header(title){
  dialog.replaceChildren()
  const top=node('div');node('h2',title,top);btn('关闭',close,top)
  node('small',start+' 至 '+shift(start,6)+' · 北京时间 · 仅本人可见')
  dialog.scrollTop=0
 }
 function field(label,tag,values){
  const wrap=node('label',label),el=node(tag,'',wrap)
  if(values)for(const item of values)node('option',item,el)
  return el
 }
 function edit(row){
  if(!valid()||saving)return
  header(row?'填写完成情况':'新增待办')
  let due,kind,state,prior
  if(row){
   node('p',chinaTime(row.due_at).replace('T',' ')+' · '+row.kind+'\n'+row.description)
   prior=progress(row,start);state=field('当前状态','select',states);state.value=prior.state
  }else{
   due=field('计划日期和时间','input');due.type='datetime-local'
   const today=chinaTime(Date.now()).slice(0,10)
   due.value=(monday(today)===start?today:start)+'T09:00'
   kind=field('类型','select',types)
  }
  const note=field(row?'进展、未完成原因或下一步':'待办描述','textarea')
  note.value=prior?.note||'';note.maxLength=500
  const message=node('p');message.setAttribute('role','alert')
  const controls=node('div');btn('返回',load,controls)
  const save=btn('保存',async()=>{
   if(saving||!valid())return
   let args
   try{
    const text=note.value.trim()
    if(!row&&(!text||!due.value||[...('\n'+text).matchAll(marker)].length))throw Error('请选择时间并填写待办描述')
    if(!row&&monday(due.value.slice(0,10))!==start)throw Error('请选择当前周内的日期')
    args={item_id:row?.id??crypto.randomUUID(),expected:row?.revision??0,instant:row?.due_at??new Date(due.value+':00+08:00').toISOString(),category:row?.kind??kind.value,detail:row?prior.update(state.value,text):text,finished:state?.value==='已完成'}
   }catch(e){message.textContent=e.message;note.focus();return}
   const token=++epoch;saving=true;message.textContent='正在保存…'
   dialog.querySelectorAll('button,input,textarea,select').forEach(el=>el.disabled=true)
   try{
    const {data,error}=await client.rpc('personal_save88',args)
    if(!valid()||token!==epoch)return
    if(error||data?.id!==args.item_id||data.revision!==args.expected+1)throw Error()
    saving=false;load(true)
   }catch{
    if(!valid()||token!==epoch)return
    saving=false;message.textContent='保存未确认。请复制进展后返回刷新，核对是否已保存。'
    note.disabled=false;note.readOnly=true
    dialog.querySelectorAll('button').forEach(el=>el.disabled=el===save)
   }
  },controls);save.className='primary'
  ;(due||state).focus()
 }
 async function load(saved=false){
  if(!valid()||saving)return
  const token=++epoch;header('我的周计划')
  const nav=node('div')
  for(const [label,n] of [['上周',-1],['本周',0],['下周',1]])btn(label,()=>{start=n?shift(start,n*7):monday(chinaTime(Date.now()).slice(0,10));weeks=4;load()},nav)
  const message=node('p','正在读取…');message.setAttribute('role','status')
  try{
   const rows=[]
   for(let i=0;i<=weeks;i+=5){
    const batches=await Promise.all(Array.from({length:Math.min(5,weeks-i+1)},(_,j)=>client.rpc('personal_week88',{first_day:shift(start,-7*(i+j))})))
    if(!valid()||token!==epoch)return
    for(const {data,error} of batches){if(error||!Array.isArray(data))throw Error();rows.push(...data)}
   }
   const [old,week]=splitWeek(rows,start,weeks)
   message.textContent=(saved===true?'已保存 · ':'')+'本周已完成 '+week.filter(r=>r.done).length+' / '+week.length+' · 往期未完成 '+old.length
   btn('新增待办',()=>edit(null),nav).className='primary'
   node('small','填写周报时点选项目更新进展，保存后同步至原待办。')
   for(const [title,items] of [['往期未完成 · 前 '+weeks+' 周',old],['本周全部',week]]){
    node('h3',title)
    if(!items.length)node('p','暂无项目')
    for(const r of items)btn(chinaTime(r.due_at).replace('T',' ')+' · '+r.kind+' · '+progress(r,start).state+'\n'+r.description,()=>edit(r)).className='week-item'
    if(items===old)btn('再往前查 4 周',()=>{weeks+=4;load()})
   }
  }catch{if(token===epoch&&valid()){message.textContent='周计划读取不完整，请重试。';btn('重试',load)}}
 }
 trigger.onclick=()=>{if(!actor()||dialog.open)return;user=actor();weeks=4;start=monday(chinaTime(Date.now()).slice(0,10));dialog.showModal();load()}
 return close
}
