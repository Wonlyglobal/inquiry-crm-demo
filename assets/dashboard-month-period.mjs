export const shanghaiMonth=(now=new Date())=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit'}).format(now).slice(0,7);
export function shiftMonth(value,delta){if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(value))return null;const [y,m]=value.split('-').map(Number),d=new Date(Date.UTC(y,m-1+delta,1));return d.toISOString().slice(0,7)}
export function monthlyDashboardRange(value,now=new Date()){
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(value)||value<'2000-01'||value>shanghaiMonth(now))return null;
 const next=shiftMonth(value,1),previous=shiftMonth(value,-1),start=new Date(value+'-01T00:00:00+08:00');
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
 return {type:'archive_month',start,end:value===shanghaiMonth(now)?new Date(today+'T23:59:59.999+08:00'):new Date(new Date(next+'-01T00:00:00+08:00')-1),previousStart:new Date(previous+'-01T00:00:00+08:00'),previousEnd:new Date(start-1)};
}
export function bindDashboardMonth({input,previous,next,onChange,now=()=>new Date()}){
 input.value=shanghaiMonth(now());input.min='2000-01';input.max=shanghaiMonth(now());let chosen=input.value;
 const sync=()=>{previous.disabled=chosen<=input.min;next.disabled=chosen>=shanghaiMonth(now())};
 const choose=value=>{if(!monthlyDashboardRange(value,now())){input.value=chosen;return}chosen=value;input.value=value;sync();onChange(value)};
 input.addEventListener('change',()=>choose(input.value));previous.addEventListener('click',()=>choose(shiftMonth(chosen,-1)));next.addEventListener('click',()=>choose(shiftMonth(chosen,1)));sync();
 return {reset(){chosen=shanghaiMonth(now());input.value=chosen;sync()}};
}
