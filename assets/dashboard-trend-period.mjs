const dateKey=value=>{if(value===null||value===undefined||value==='')return null;const d=new Date(value);return Number.isFinite(+d)?new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format(d):null};
export function trendPeriod(range,requested='day'){
 const first=dateKey(range.start),last=dateKey(range.end);if(!first||!last||first>last)return {grain:requested,buckets:[],keyFor:()=>null};
 let grain=requested;if(grain==='day'&&(Date.parse(last)-Date.parse(first))/86400000>730)grain='month';
 const length=grain==='day'?10:grain==='month'?7:4,keyFor=value=>dateKey(value)?.slice(0,length),buckets=[];
 let d=new Date(first+'T00:00:00Z');if(grain==='month')d.setUTCDate(1);if(grain==='year'){d.setUTCMonth(0,1)}
 while(d.toISOString().slice(0,10)<=last){const key=d.toISOString().slice(0,length),parts=key.split('-').map(Number);buckets.push({key,label:grain==='day'?`${parts[1]}/${parts[2]}`:grain==='month'?`${parts[0]}/${parts[1]}`:key,inquiries:0,assigned:0,fast:0,sales:0});if(grain==='day')d.setUTCDate(d.getUTCDate()+1);else if(grain==='month')d.setUTCMonth(d.getUTCMonth()+1);else d.setUTCFullYear(d.getUTCFullYear()+1)}
 return {grain,buckets,keyFor};
}
