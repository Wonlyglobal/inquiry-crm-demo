const DAY=86_400_000;
const PAGE=250;
const stages={pending_assignment:'待分配',received:'收到询盘',qualified:'确认需求',contacted:'已联系',quoted:'已报价',sample_sent:'已寄样',negotiating:'谈判中'};
const date=new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});

export function staleInquiryDays(question){
 const q=String(question||'').normalize('NFKC');
 if(!/询盘|商机/.test(q)||!/没有进度|没进度|未更新|无更新|没有.{0,6}更新|没.{0,6}更新|未有进展|没有进展|无进展|未跟进/.test(q))return null;
 const value=Number(q.match(/(?<!\d)(\d{1,3})\s*天/)?.[1]||(/十五天/.test(q)?15:0));
 return value>=1&&value<=365?value:null;
}

async function allRows(build){
 const rows=[];
 for(let from=0;from<5000;from+=PAGE){
  const {data,error}=await build().range(from,from+PAGE-1);
  if(error||!Array.isArray(data))throw Error('crm_read_incomplete');
  rows.push(...data);
  if(data.length<PAGE)return rows;
 }
 throw Error('crm_read_limit');
}

function latestInquiryProgress(inquiries,changes,followups,now){
 const latest=new Map();
 const add=(id,value)=>{
  const stamp=Date.parse(value);
  if(Number.isFinite(stamp)&&stamp<=now&&stamp>(latest.get(id)??-Infinity))latest.set(id,stamp);
 };
 for(const r of inquiries)add(r.id,r.created_at);
 for(const r of changes)add(r.inquiry_id,r.entered_at);
 for(const r of followups){
  if(r.completed_at)add(r.inquiry_id,r.completed_at);
  if(String(r.content||'').trim()||String(r.customer_feedback||'').trim())add(r.inquiry_id,r.created_at);
 }
 return latest;
}

export function staleInquiryRows(inquiries,changes,followups,people,days,now){
 const latest=latestInquiryProgress(inquiries,changes,followups,now);
 const names=new Map(people.map(p=>[p.id,p.full_name||p.english_name]));
 return inquiries.flatMap(r=>{
  const updated=latest.get(r.id);
  if(!Number.isFinite(updated)||now-updated<days*DAY)return [];
  return [{number:String(r.inquiry_no||'—'),stage:stages[r.status]||r.status,updated,owner:r.owner_id?(names.get(r.owner_id)||'姓名当前不可见'):'未分配'}];
 }).sort((a,b)=>a.updated-b.updated||a.number.localeCompare(b.number));
}

const followupRows=(client,ids)=>allRows(()=>client.from('follow_ups').select('inquiry_id,created_at,completed_at,content,customer_feedback').in('inquiry_id',ids).order('id'));
const openInquiries=client=>client.from('inquiries').select('id,inquiry_no,status,owner_id,created_at,next_follow_up_at')
 .eq('validity','valid').eq('excluded_from_dashboard',false).is('archived_at',null).is('merged_into_id',null)
 .not('status','in','(won,lost)');

export const inquiryBacklogQuestion=question=>/询盘|商机/.test(question)&&/阶段.{0,8}积压|积压.{0,8}阶段/.test(question);

export async function inquiryBacklogReply(client,now=Date.now()){
 try{
  const rows=await allRows(()=>openInquiries(client).order('id'));
  const latest=new Map(),allChanges=[],allFollowups=[];
  for(let i=0;i<rows.length;i+=100){
   const ids=rows.slice(i,i+100).map(r=>r.id);
   const [changes,followups]=await Promise.all([allRows(()=>client.from('inquiry_stage_history').select('inquiry_id,entered_at,to_status').in('inquiry_id',ids).order('id')),followupRows(client,ids)]);
   allChanges.push(...changes);allFollowups.push(...followups);
   for(const r of changes){
    const stamp=Date.parse(r.entered_at),prior=latest.get(r.inquiry_id);
    if(Number.isFinite(stamp)&&stamp<=now&&(!prior||stamp>=prior.stamp))latest.set(r.inquiry_id,{stamp,status:r.to_status});
   }
  }
  const progress=latestInquiryProgress(rows,allChanges,allFollowups,now);
  const stagesByName=new Map();
  for(const row of rows){
   const stage=stagesByName.get(row.status)||{status:row.status,count:0,days:[],stale:0,overdue:0};
   stage.count++;
   const current=latest.get(row.id);
   if(current?.status===row.status)stage.days.push((now-current.stamp)/DAY);
   if(now-(progress.get(row.id)??now)>=15*DAY)stage.stale++;
   if(Date.parse(row.next_follow_up_at)<now)stage.overdue++;
   stagesByName.set(row.status,stage);
  }
  const groups=[...stagesByName.values()].map(stage=>{
   const values=stage.days.sort((a,b)=>a-b),mid=Math.floor(values.length/2);
   const median=values.length?(values.length%2?values[mid]:(values[mid-1]+values[mid])/2):null;
   return {...stage,median};
  }).sort((a,b)=>(b.median??-1)-(a.median??-1)||b.overdue-a.overdue||b.count-a.count);
  const lines=groups.map(g=>`- ${stages[g.status]||g.status} · ${g.count} 条 · ${g.median===null?'缺阶段时间':'停留中位数 '+g.median.toFixed(1)+' 天（'+g.days.length+'/'+g.count+' 条有记录）'} · 15 天无进度 ${g.stale} 条 · 跟进逾期 ${g.overdue} 条`);
  return {status:'available',answer:(lines.length?'按有记录询盘的阶段停留中位数排序，优先排查停留久且跟进已到期的阶段。\n'+lines.join('\n'):'当前没有可见的有效进行中询盘。')+'\n\n出处：CRM 询盘、阶段历史及跟进。按当前阶段进入时间计算停留，缺失时间不纳入中位数。无进度按最近阶段变更或有效跟进计算，均无记录时从创建时间算。跟进逾期按下次跟进时间计算。'};
 }catch{return {status:'unavailable',answer:'本次未完整读取当前询盘和阶段历史，暂不能判断积压。'};}
}

export async function staleInquiryReply(client,days,now=Date.now()){
 try{
  const cutoff=new Date(now-days*DAY).toISOString();
  const rows=await allRows(()=>openInquiries(client).lte('created_at',cutoff).order('id'));
  const changes=[],followups=[];
  for(let i=0;i<rows.length;i+=100){
   const ids=rows.slice(i,i+100).map(r=>r.id);
   const [stage,follow]=await Promise.all([
    allRows(()=>client.from('inquiry_stage_history').select('inquiry_id,entered_at').in('inquiry_id',ids).order('id')),
    followupRows(client,ids)
   ]);
   changes.push(...stage);followups.push(...follow);
  }
  const ids=[...new Set(rows.map(r=>r.owner_id).filter(Boolean))],people=[];
  for(let i=0;i<ids.length;i+=100)people.push(...await allRows(()=>client.from('profiles').select('id,full_name,english_name').in('id',ids.slice(i,i+100)).order('id')));
  const records=staleInquiryRows(rows,changes,followups,people,days,now);
  const limit=40;
  const detail=records.slice(0,limit).map(r=>'- #'+r.number.padStart(6,'0')+' ｜ '+r.stage+' ｜ 最近进度 '+date.format(r.updated)+' ｜ 跟进人 '+r.owner).join('\n');
  const source='\n\n出处：CRM · 当前账号可见的有效进行中询盘、阶段变更及跟进记录。以最近一次阶段变化、有内容的跟进或已完成跟进计，均无记录时从创建时间计。时间为北京时间。';
  const count=records.length;
  return {status:'available',answer:`连续 ${days} 天未更新进度的询盘共 ${count} 条。`+(detail?'\n\n'+detail:'')+(count>limit?`\n仅展示最久未更新的 ${limit} 条。`:'')+source};
 }catch{
  return {status:'unavailable',answer:'本次未完整读取 CRM 阶段或跟进记录，暂不能确认符合条件的询盘。'};
 }
}
