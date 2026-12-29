// One active profile per row. The server only returns a login for disconnected accounts.
export function groupAccounts(rows){
 const groups=[[],[],[]]
 for(const r of rows){
  const sales=r.sales||[],main=r.main||[]
  const i=sales.length?0:main.length?1:2
  groups[i].push(i===2?[r.name,r.login]:[r.name,sales.join('\n')||'—',main.join('\n')||'—'])
 }
 return groups
}
export async function connectionImage(snapshot){
 const {rows,at}=snapshot,groups=groupAccounts(rows)
 const [,main,none]=groups.map(g=>g.length)
 const time=new Date(Date.parse(at)+28800000).toISOString().slice(0,16).replaceAll('-','.').replace('T',' ')
 const hasOfficial=rows.some(r=>r.name==='非洲官方')
 const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d')
 const ink='#191919',muted='#555',white='#fff',width=610
 const family='-apple-system,"PingFang SC","Microsoft YaHei","Noto Sans CJK SC",Arial,sans-serif'
 const ops=[]
 function rect(x,y,w,h,color){ops.push(()=>{ctx.fillStyle=color;ctx.fillRect(x,y,w,h)})}
 function font(size,weight){ctx.font=weight+' '+size+'px '+family}
 function text(s,x,y,size=14,weight=400,color=ink){
  ops.push(()=>{font(size,weight);ctx.fillStyle=color;ctx.fillText(s,x,y)})
 }
 function wrap(raw,max){
  font(14,400)
  const lines=[]
  for(const part of String(raw||'—').split('\n')){
   let line=''
   for(const c of part){
    if(line&&ctx.measureText(line+c).width>max){lines.push(line);line=''}
    line+=c
   }
   lines.push(line)
  }
  return lines
 }
 rect(26,25,4,14,ink)
 text('WONLY   /   CRM',38,36,12,700)
 text(time+'  北京时间',381,36,12,400,muted)
 text('业务员邮箱连接 CRM 情况',26,87,30,650)
 text('在用销售账号 '+rows.length+' 个'+(hasOfficial?'，含非洲官方':'')+'。按账号统计，每个账号只计一次。',26,117)
 rect(26,140,558,92,ink)
 const labels=['已连接 Sales','仅连接主邮箱','未连接任何个人邮箱']
 groups.forEach((g,i)=>{
  if(i)rect(26+186*i,155,1,62,'#888')
  text(String(g.length),44+186*i,186,34,700,white)
  text(labels[i],44+186*i,213,14,500,white)
 })
 text('还需接入 Sales 邮箱的账号共 '+(main+none)+' 个，见下方第 02、03 组。',26,263,16)
 let y=290
 const titles=['已连接 Sales 邮箱','仅连接主邮箱','未连接任何个人邮箱']
 groups.forEach((group,i)=>{
  rect(26,y,31,25,ink);text('0'+(i+1),33,y+18,13,700,white)
  text(titles[i],69,y+19,18,550);text(group.length+' 个',522,y+19,16)
  y+=37
  const xs=i===2?[35,174,593]:[35,129,357,593]
  rect(26,y,558,32,'#eee')
  const head=i===2?['业务员','CRM 登录账号（仅供核对，邮箱尚未接入）']:['业务员','Sales 邮箱','主邮箱']
  head.forEach((v,j)=>text(v,xs[j],y+21,13,550))
  y+=32
  if(!group.length){text('暂无账号',35,y+22,14,400,muted);y+=32}
  for(const cells of group){
   const cols=cells.map((v,j)=>wrap(v,xs[j+1]-xs[j]-16))
   const h=13+Math.max(...cols.map(c=>c.length))*20
   cols.forEach((col,j)=>col.forEach((s,k)=>text(s,xs[j],y+22+k*20)))
   y+=h;rect(26,y,558,1,'#d5d5d5')
  }
  y+=23
 })
 const notes=[
  'CRM 账号可以登录，但对应邮箱还没接入系统。在阿里直接发送的邮件可能没有同步到 CRM，报表里也可能缺少记录。',
  '接入路径　沟通协作 → 我的邮箱 → 添加邮箱 → 测试并连接',
  '使用本人 Sales 邮箱与阿里邮箱第三方客户端密码，已有主邮箱请保留。',
  '主邮箱栏列出已连接的其他个人邮箱。公共邮箱不计入。'
 ].flatMap(line=>wrap(line,529))
 const h=48+notes.length*22
 rect(26,y,558,h,'#f1f1f1')
 text('未连接 CRM 是什么意思？',39,y+24,16,600)
 notes.forEach((line,i)=>text(line,39,y+48+i*22))
 y+=h+29
 text('数据来源　CRM 成员账号与个人邮箱连接记录',26,y,12,400,muted)
 text('仅供内部核对',508,y,12,400,muted)
 const scale=Math.min(3,Math.floor(16000/(y+29)))
 if(!scale)throw Error('名单过长，未生成不完整长图。')
 canvas.width=width*scale;canvas.height=(y+29)*scale
 ctx.scale(scale,scale);ctx.fillStyle=white;ctx.fillRect(0,0,width,y+29)
 ops.forEach(draw=>draw())
 const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'))
 if(!blob)throw Error('长图生成失败，请重试。')
 return {blob,filename:'业务员邮箱连接CRM情况_'+time.slice(0,10)+'.png'}
}
export async function saveConnectionImage(client,active){
 const {data,error}=await client.rpc('export_mail_connection_report')
 if(!active())return
 if(error||!Array.isArray(data?.rows))throw Error(error?.message||'未读取到完整的连接状态，请重试。')
 const {blob,filename}=await connectionImage(data)
 if(!active())return
 const a=document.createElement('a')
 a.href=URL.createObjectURL(blob);a.download=filename
 document.body.append(a);a.click();a.remove()
 setTimeout(()=>URL.revokeObjectURL(a.href),60000)
 return data.rows.length
}
