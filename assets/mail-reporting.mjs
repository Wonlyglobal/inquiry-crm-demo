const choices={original:'按原规则统计',new:'新客户询盘',project:'老客户新项目',verify:'信息核实',supplement:'补充资料',service:'订单及售后',duplicate:'重复询盘'}
export async function mountReporting(root,row,role,rpc,refresh){
 const key=root.key=Symbol()
 root.replaceChildren()
 root.hidden=true
 if(role!=='owner'||row.source!=='email')return
 const call=async args=>{
  const {data,error}=await rpc('mail_reporting_kind',{target:row.id,...args})
  if(error||!Object.hasOwn(choices,data))throw Error()
  return data
 }
 const status=document.createElement('small')
 status.setAttribute('role','status')
 try{
  let current=await call({})
  if(root.key!==key)return
  const label=document.createElement('label'),sel=document.createElement('select'),btn=document.createElement('button')
  sel.className='input'
  label.textContent='调整归类'
  label.htmlFor=sel.id='mail-report-choice'
  btn.type='button'
  btn.className='btn'
  btn.textContent='确认调整'
  for(const [value,name] of Object.entries(choices))sel.add(new Option(name,value))
  sel.value=current
  sel.onchange=()=>{
   btn.hidden=sel.value===current
   status.textContent=['original','new','project'].includes(sel.value)?'沿用原审核规则，保留原件和归属。':'计入存量客户沟通，不计新增询盘及商机。'
  }
  sel.onchange()
  btn.onclick=async()=>{
   if(sel.disabled||sel.value===current)return
   btn.disabled=sel.disabled=true
   status.textContent='正在保存…'
   try{
    current=await call({wanted:sel.value,expected:current})
    if(root.key===key){btn.hidden=true;status.textContent='已保存，正在更新看板…'}
    await refresh()
    if(root.key===key)status.textContent='归类已保存'
   }catch{if(root.key===key)status.textContent='请重新打开详情核对归类和看板。'}
   finally{btn.disabled=sel.disabled=false}
  }
  root.append(label,sel,status,btn)
 }catch{
  if(root.key!==key)return
  status.textContent='当前归类不可用，请核对是否为官方邮件。'
  root.append(status)
 }
 root.hidden=false
}
