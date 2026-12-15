// Deterministic, full-height canvas rendering. No screenshot viewport or external service.
const palette=['#8271d8','#4c9bd7','#36b8ad','#e9b342','#e9877b'];
const font=(size,bold=false)=>`${bold?'700':'400'} ${size}px -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif`;
const time=value=>value?new Date(value).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'}):'—';
export function importDashboardImagePlan(data,meta={},measure=(s,size)=>Array.from(s).length*size){
 const width=900,pad=40,inside=width-pad*2,commands=[];
 const text=(value,x,y,size=20,color='#243c33',bold=false,align='left')=>commands.push({type:'text',text:String(value??''),x,y,size,color,bold,align});
 const rect=(x,y,w,h,color,r=16)=>commands.push({type:'rect',x,y,w,h,color,r});
 const wrap=(value,maxWidth,size,bold=false)=>{const lines=[];let line='';for(const c of String(value??'')){if(c==='\n'){lines.push(line);line='';continue}if(line&&measure(line+c,size,bold)>maxWidth){lines.push(line);line=c}else line+=c;}lines.push(line);return lines;};
 const paragraph=(value,x,y,w,size,color,bold=false)=>{const lines=wrap(value,w,size,bold);lines.forEach((line,i)=>text(line,x,y+i*(size+10),size,color,bold));return lines.length*(size+10);};
 text('WONLY CRM',pad,32,17,'#62796e',true);text('导入记录看板',pad,67,34,'#203a30',true);
 let y=124;y+=paragraph(meta.source_file||'导入记录',pad,y,inside,26,'#203a30',true)+12;
 y+=paragraph('导入时间：'+time(meta.created_at),pad,y,inside,17,'#687b72')+16;
 const metrics=[['处理记录',data.total,'#283e35'],[data.filled?'补录合作方':'新增客户',data.filled||data.created,'#288b76'],['跳过记录',data.skip,'#9a762a'],['失败记录',data.error,'#ae625e']];const gap=12,card=(inside-gap*3)/4;
 metrics.forEach(([label,n,color],i)=>{const x=pad+i*(card+gap);rect(x,y,card,106,'#ffffff');text(label,x+18,y+18,17,'#687b72');text(Number(n).toLocaleString('zh-CN'),x+18,y+49,34,color,true)});y+=128;
 const panel=(title,items,total,ranking=false)=>{const start=y,rowPlans=items.map(item=>({...item,lines:wrap(item.label,177,19),height:Math.max(48,wrap(item.label,177,19).length*27+14)}));const height=68+rowPlans.reduce((s,r)=>s+r.height,0)+18;rect(pad,start,inside,height,'#ffffff');text(title,pad+24,start+22,20,'#6e5ba7',true);let rowY=start+66;const max=ranking?Math.max(1,...items.map(x=>x.count)):total;
 rowPlans.forEach((item,i)=>{const mid=rowY+item.height/2;const color=item.color||palette[i%palette.length];rect(pad+24,mid-5,10,10,color,5);item.lines.forEach((line,j)=>text(line,pad+46,rowY+7+j*27,19,'#344b40'));const bx=pad+235,bw=350;rect(bx,mid-5,bw,10,'#f0f1f5',5);const fill=max?Math.max(0,Math.min(1,item.count/max))*bw:0;if(fill>0)rect(bx,mid-5,fill,10,color,Math.min(5,fill/2));text(Number(item.count).toLocaleString('zh-CN'),pad+680,mid-13,20,'#243c33',true,'right');text(ranking?'条':`${total?(item.count*100/total).toFixed(1):'0.0'}%`,pad+inside-24,mid-11,17,'#687b72',false,'right');rowY+=item.height;});if(!items.length)text('暂无新增客户',pad+24,start+66,19,'#687b72');y+=height+16;};
 panel('处理结果',[{label:data.filled?'已补录':'新增',count:data.filled||data.created,color:'#36a790'},{label:'跳过',count:data.skip,color:'#dcb04b'},{label:'失败',count:data.error,color:'#dc7d78'}],data.total);
 if(data.skipReasons?.length)panel('跳过原因 · '+data.skip+' 条',data.skipReasons,data.skip);
 if(!data.filled){panel('新增客户 · 国家 Top 5',data.countries,data.created,true);panel('新增客户 · 来源 Top 5',data.sources,data.created,true);}
 y+=6;y+=paragraph(`导出时间：${time(meta.exported_at)}`,pad,y,inside,15,'#73857b');y+=paragraph('批次：'+(meta.batch_id||'—'),pad,y,inside,15,'#73857b');y+=24;
 if(y*2>20000||width*y*4>36000000)throw Error('看板文字过长，无法生成单张长图，请检查相关字段');
 return {width,height:Math.ceil(y),scale:2,commands};
}
export async function renderImportDashboardPng(data,meta,doc=document){
 const canvas=doc.createElement('canvas');let ctx=canvas.getContext('2d');if(!ctx)throw Error('当前浏览器不支持图片生成');
 const plan=importDashboardImagePlan(data,meta,(value,size,bold)=>{ctx.font=font(size,bold);return ctx.measureText(value).width});canvas.width=plan.width*plan.scale;canvas.height=plan.height*plan.scale;ctx=canvas.getContext('2d');ctx.scale(plan.scale,plan.scale);ctx.fillStyle='#f3f5f8';ctx.fillRect(0,0,plan.width,plan.height);ctx.textBaseline='top';
 for(const c of plan.commands){if(c.type==='text'){ctx.font=font(c.size,c.bold);ctx.fillStyle=c.color;ctx.textAlign=c.align;ctx.fillText(c.text,c.x,c.y)}else{const {x,y,w,h}=c,r=Math.min(c.r,w/2,h/2);ctx.fillStyle=c.color;ctx.beginPath();ctx.moveTo(x+r,y);ctx.lineTo(x+w-r,y);ctx.quadraticCurveTo(x+w,y,x+w,y+r);ctx.lineTo(x+w,y+h-r);ctx.quadraticCurveTo(x+w,y+h,x+w-r,y+h);ctx.lineTo(x+r,y+h);ctx.quadraticCurveTo(x,y+h,x,y+h-r);ctx.lineTo(x,y+r);ctx.quadraticCurveTo(x,y,x+r,y);ctx.fill();}}
 return new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(Error('图片生成失败，请重试')),'image/png'));
}
