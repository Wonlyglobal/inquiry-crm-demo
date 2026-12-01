// SVG charts use the exact row arrays passed to drilldown; no second aggregation.
const palette=['#386f9b','#378365','#c19642','#8a73a4','#b66a58','#678e94','#7d8467','#b48d24','#4d8f99','#77675e'];
const svg=(tag,attrs={},text)=>{const n=document.createElementNS('http://www.w3.org/2000/svg',tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,String(v));if(text!==undefined)n.textContent=text;return n};
const interactive=(element,label,fn)=>{element.setAttribute('role','button');element.setAttribute('tabindex','0');element.setAttribute('aria-label',label);element.append(svg('title',{},label));element.onclick=fn;element.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();fn()}};return element};
export function donutChart(rows,onSelect,label){
 const root=svg('svg',{viewBox:'0 0 280 200',class:'dashboard-donut','aria-label':label,role:'group'}),total=rows.reduce((n,r)=>n+(r.count??r.items.length),0),length=2*Math.PI*68;let offset=0;
 root.append(svg('circle',{cx:140,cy:95,r:68,fill:'none',stroke:'#e8eeeb','stroke-width':24}));
 rows.forEach((row,index)=>{const count=row.count??row.items.length;if(!count||!total)return;const segment=svg('circle',{cx:140,cy:95,r:68,fill:'none',stroke:palette[index%palette.length],'stroke-width':24,'stroke-dasharray':`${count/total*length} ${length}`,'stroke-dashoffset':-offset,transform:'rotate(-90 140 95)',class:'dashboard-chart-mark'});offset+=count/total*length;root.append(interactive(segment,row.label+' '+count+(row.unit||'条')+'，查看明细',()=>onSelect(row)))});
 root.append(svg('text',{x:140,y:94,'text-anchor':'middle','font-size':30,'font-weight':700,fill:'#183a2e'},total),svg('text',{x:140,y:118,'text-anchor':'middle','font-size':12,fill:'#586d63'},total?'已分组总数':'暂无记录'));
 return root;
}
export function columnChart(groups,kinds,onSelect){
 const width=Math.max(660,groups.length*78),height=285,base=235,plotHeight=185,max=Math.max(1,...groups.flatMap(g=>kinds.map(k=>g[k].length))),root=svg('svg',{viewBox:`0 0 ${width} ${height}`,class:'dashboard-columns',role:'group','aria-label':'业务员新增记录并列柱状图'});
 for(let tick=0;tick<=4;tick++){const value=Math.ceil(max*tick/4),y=base-value/max*plotHeight;if(tick&&value===Math.ceil(max*(tick-1)/4))continue;root.append(svg('line',{x1:35,y1:y,x2:width-10,y2:y,stroke:'#e1e9e4'}),svg('text',{x:28,y:y+4,'text-anchor':'end','font-size':11,fill:'#718078'},value))}
 groups.forEach((group,i)=>{const span=(width-50)/Math.max(1,groups.length),center=40+span*(i+.5),barWidth=Math.min(18,(span-14)/kinds.length);
  kinds.forEach((kind,j)=>{const items=group[kind],h=items.length/max*plotHeight,x=center+(j-kinds.length/2)*barWidth;const mark=svg('rect',{x,y:base-h,width:Math.max(2,barWidth-3),height:Math.max(0,h),rx:3,fill:palette[j],class:'dashboard-chart-mark'});if(items.length)root.append(interactive(mark,group.label+' · '+({official:'官方询盘',personal:'个人商机',lead:'未转化潜客',unknown:'来源待核对'}[kind]||kind)+' '+items.length+'条，查看明细',()=>onSelect(group,kind)));if(items.length)root.append(svg('text',{x:x+(barWidth-3)/2,y:base-h-6,'text-anchor':'middle','font-size':11,fill:palette[j]},items.length))});root.append(svg('text',{x:center,y:base+22,'text-anchor':'middle','font-size':12,fill:'#183a2e'},group.label));});return root;
}
export const chartColor=index=>palette[index%palette.length];
