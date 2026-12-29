import {mountConversion,showLetterResult} from './outreach-conversion.mjs?v=20261228-2';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const date=d=>new Date(+d+28800000).toISOString().slice(0,10);
const time=d=>d?new Date(Date.parse(d)+28800000).toISOString().slice(0,16).replace('T',' '):'—';
const guidance='建议在 CRM 选择已绑定的阿里邮箱，开启互动追踪后即时或定时发送。直接在阿里邮箱发送可同步已发件，通常没有打开和点击数据。';
const scope='按北京时间统计已同步的个人邮箱外发。无可核实记录用横线表示，不认定为零发送。仅连主邮箱可能遗漏 Sales 发信。优先采用邮件分类和开发信发送记录，未分类时按产品与推介用语识别，可能有漏判或误判。';
const keys=['sales_sent','sent','instant','scheduled','synced','inferred','tracked','opened','opens','linked','clicked','clicks'];
const sum=rows=>Object.fromEntries(keys.map(k=>[k,rows.reduce((n,r)=>n+(r[k]??0),0)]));
export function aggregate(data,who=null){
 const people=data.people.filter(p=>!who||p.uid===who);
 const allowed=new Set(people.map(p=>p.uid));
 const daily=data.daily.filter(x=>allowed.has(x.uid));
 const rows=people.map(p=>({...p,...sum(daily.filter(x=>x.uid===p.uid))})).sort((a,b)=>b.sent-a.sent);
 return {rows,daily,total:sum(rows)};
}
const number=(n,den)=>den?n:'—';
const ratio=(n,d)=>d?(100*n/d).toFixed(1)+'%':'—';
const headers=['业务员','开发信','CRM 即时','CRM 定时','CRM 追踪¹','仅邮箱同步','内容识别','可追踪打开','打开封数','打开次数','打开率','有追踪链接','点击封数','点击次数','点击率','Sales 发信'];
function statusFor(row,end){
 if(row.inactive)return '已停用 · 仅历史汇总';
 if(!row.sales_sync||!row.sales_connected)return connection(row);
 if(date(Date.parse(row.sales_sync))<end)return 'Sales 同步未到结束日';
 return '已同步至结束日所在日期，完整性未核实';
}
function values(r){
 if(!r.sent)return [r.label,...Array(headers.length-1).fill('—')];
 return [r.label,r.sent,r.instant,r.scheduled,r.sent-r.instant-r.scheduled-r.synced,r.synced,r.inferred,r.tracked,number(r.opened,r.tracked),number(r.opens,r.tracked),ratio(r.opened,r.tracked),r.linked,number(r.clicked,r.linked),number(r.clicks,r.linked),ratio(r.clicked,r.linked),r.sales_sent??0];
}
const foot='¹ CRM 追踪指有追踪记录但未识别发送方式的邮件。打开率按可追踪打开的封数计算，点击率按含追踪链接的封数计算。横线表示无可用数据。自动预览可能触发打开。';
export function exportBook(lib,data){
 const {rows,total,daily}=aggregate(data,data.meta.person);
 const book=lib.utils.book_new(),labels=new Map(rows.map(x=>[x.uid,x.label]));
 const sheet=(name,table,widths)=>{
  const sh=lib.utils.aoa_to_sheet(table);
  sh['!cols']=widths.map(wch=>({wch}));
  if(table.length>1)sh['!autofilter']={ref:lib.utils.encode_range({r:0,c:0},{r:table.length-1,c:widths.length-1})};
  lib.utils.book_append_sheet(book,sh,name);
 };
 sheet('业务员汇总',[[...headers,'邮箱连接状态','Sales 最近同步','所有邮箱最近同步','数据覆盖'],...rows.map(r=>[...values(r),connection(r),time(r.sales_sync),time(r.sync_at),statusFor(r,data.meta.end)])],[19,...Array(15).fill(16),24,24,24,40]);
 sheet('每日明细',[['日期',...headers],...daily.map(r=>[r.day,...values({...r,label:labels.get(r.uid)})])],[15,19,...Array(15).fill(16)]);
 sheet('统计说明',[['统计区间',data.meta.start+' 至 '+data.meta.end],['申请人',data.meta.actor],['导出时间',time(data.meta.at)],['审计编号',data.meta.ref],['人员范围',data.period_senders?'期间发信人':'当前在岗'],['识别到的开发信',total.sent||'—'],['发信建议',guidance],['统计范围',scope],['互动口径',foot],['邮箱口径',policy],['未连接 CRM',missing],['接入步骤',steps]],[18,140]);
 sheet('邮箱接入',[['业务员','当前状态','Sales 最近同步','已识别开发信','其中 Sales 发信'],...rows.map(p=>[p.label,connection(p),time(p.sales_sync),p.sent||'—',p.sent?p.sales_sent:'—'])],[20,25,25,20,20]);
 return book;
}
const cases=[
 ['A','先问一个采购场景','工业品经销商 Trady 2000 的案例中，服务商报告具体产品提案优于综合介绍。','ClientiB2B'],
 ['B','沿着客户线索写','Gong 案例中，从主题到提问都围绕同一条客户线索，收件人确认回复过。','Gong · 案例 2'],
 ['C','先确认兴趣','Gong 分析 304,174 封邮件。首次开发先确认兴趣，进入洽谈再提具体会议时间。','Gong · 会议邀约'],
 ['D','降低回复难度','Close 的销售实践建议给出少量明确选项，允许对方简单回复或婉拒。','Close · 选项式回复'],
 ['E','跟进要有新价值','Gong 的跟进研究建议补充有用的信息，避免让客户重新翻找旧邮件。','Gong · 跟进']
].map(([id,title,detail,source],i)=>({id,title,detail,source,url:["https://www.clientib2b.ro/en/case-studies/trady2000","https://www.gong.io/blog/cold-email-examples","https://www.gong.io/blog/this-surprising-cold-email-cta-will-help-you-book-a-lot-more-meetings","https://close.com/blog/1-2-3-email-hack","https://www.gong.io/blog/7-tips-for-writing-the-perfect-follow-up-sales-email-according-to-science"][i]}));
const reference=c=>'<a href="'+c.url+'" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">'+c.id+' · '+c.source+'</a>';
const guide=cases.map(c=>'<p>'+reference(c)+'　<strong>'+c.title+'</strong>　'+c.detail+'</p>').join('');
const missing='未连接 CRM 指个人发信邮箱尚未接入或已断开，和 CRM 登录账号是否启用无关。直接从阿里发出的邮件可能缺失，未识别到开发信不能认定没有发信。';
const steps='进入 CRM「沟通协作 → 我的邮箱 → 添加邮箱」，填写本人完整的 @sales.wonlyglobal.com 地址和阿里邮箱第三方客户端密码，点击「测试并连接」。已有主邮箱时选择新增，连接后检查最近同步时间。';
const policy='当前在岗含公共销售账号。期间发信人仅统计有记录的销售，含已停用账号，不提供停用账号原文。连接状态为查询时点，发信按所选日期内已同步记录统计。Sales 发信按发件地址后缀识别，其他或未知地址也计入总数。';
export function connection(p){
 if(p.inactive)return '已停用';
 if(p.sales_connected)return p.sales_sync?'Sales 已连接':'Sales 待同步';
 if(p.has_mail===false)return '未绑定个人邮箱';
 return p.sync_at||p.other_connected?'仅连其他邮箱':'未连接或已断开';
}
function coverage(rows,role){
 const inactive=rows.filter(p=>p.inactive).length;
 rows=rows.filter(p=>!p.inactive);
 const linked=rows.filter(p=>p.sales_connected),none=rows.filter(p=>!p.sales_connected&&!p.other_connected&&!p.sync_at);
 const other=rows.filter(p=>!p.sales_connected&&(p.other_connected||p.sync_at));
 const names=a=>a.map(p=>esc(p.label)).join('、')||'无';
 const canExport=role==='owner'||role==='marketing'
 const action=canExport?'<button type="button" data-act="connection-image" class="ob-main" aria-describedby="connection-scope">导出邮箱连接长图</button>':''
 const scope=canExport?'<div><small id="connection-scope">长图包含全部在用销售账号，不受日期和人员筛选影响，仅供内部核对。</small></div><div role="status" data-img-status></div>':''
 return '<div class="ob-between"><h2>Sales 邮箱接入情况</h2>'+action+'</div>'+scope+'<p>已停用历史发信人 '+inactive+' 人　在岗 '+rows.length+' 人　已连接 '+linked.length+' 人　未连接 '+(rows.length-linked.length)+' 人　已识别开发信 '+rows.filter(p=>p.sent).length+' 人</p>'+
 '<p><strong>未连接任何个人邮箱（'+none.length+'）</strong>　'+names(none)+'</p><p><strong>仅连其他邮箱（'+other.length+'）</strong>　'+names(other)+'</p>'+
 '<p><strong>已连接 Sales（'+linked.length+'）</strong>　'+names(linked)+'</p><p>'+missing+'</p><p>'+steps+'</p><small>'+policy+'</small>';
}
// Local case matching on the authorized message only. Never send text to a model or case website.
export function reviewMail(m){
 const raw=String(m.body||'').trim(),subject=String(m.subject||'').trim();
 if(!raw)return {id:null,items:[['正文缺失','CRM 未同步到可读正文，请先核对原邮件。']]};
 const body=raw.split(/^\s*(?:best regards|kind regards|sincerely|saludos cordiales|atentamente|此致|--\s*$)/im)[0]||raw;
 const text=subject+'\n'+body;
 const es=/[¿¡]|\b(?:puertas?|cerraduras?|ustedes|estimad[ao]s?|catálogo|para|interesa)\b/i.test(text);
 const zh=!es&&/[\u4e00-\u9fff]{5}/u.test(body);
 const lang=(en,sp,cn)=>zh?cn:es?sp:en;
 const topics=[
  [/hospital|sanitari|医院/i,'hospital doors','puertas hospitalarias','医院门','corridor access','acceso a pasillos','通道使用'],
  [/almac[eé]n|warehouse|log[ií]stic|仓库/i,'warehouse doors','puertas de almacén','仓库门','pedestrian access','acceso peatonal','人员通行'],
  [/villa|renovati|别墅/i,'villa entrances','entradas de villas','别墅入户门','retaining the existing frame','conservar el marco existente','保留原门框'],
  [/smart lock|cerradura|智能锁/i,'smart locks','cerraduras inteligentes','智能锁','installation on existing doors','instalación en puertas existentes','在原门加装'],
  [/fire.rated|fire door|cortafuego|防火/i,'fire doors','puertas cortafuegos','防火门','project documentation','documentación del proyecto','项目资料'],
  [/door|puerta|入户门|防盗门/i,'entrance doors','puertas de entrada','入户门','frame dimensions','medidas del marco','门框尺寸'],
  [/.*/,'product selection','selección de productos','产品选型','technical requirements','requisitos técnicos','技术要求']
 ];
 const topic=topics.find(t=>t[0].test(text));
 const product=lang(...topic.slice(1,4)),use=lang(...topic.slice(4));
 const meeting=/\b(?:meet(?:ing)?|call|appointment|sample[s]?|muestras?|reuni[oó]n|agente[s]?)\b|会议|寄样/i;
 const follow=/following up|follow.up|previous email|last email|retomo|mensaje anterior|hace poco|上次|附件列表|\d+(\.\d+)?\s*MB\b/i;
 const focus=/instagram|whatsapp|your (?:site|website|catalog)|su (?:web|sitio|catálogo)|villa|website|página web|贵司网站/i;
 const choice=/[?？][\s\S]*[?？]|importa(?:do|ci[oó]n)|wholesale|distribution or|进口/i;
 const [id,pattern,buyer,fix]=m.repeated||follow.test(raw)?['E',follow,m.repeated?'本次范围内，相同收件人和正文在 24 小时内重复出现。客户可能分不清是纠错还是新提案。':'跟进或大文件会增加阅读成本，客户需要先知道哪一部分与自己有关。',m.repeated?'先暂停重发并核实主题与公司名。确需纠正时说明改动，对方表示有兴趣再发新资料。':'用一句话回顾上次话题，再给一个新选型依据。确认资料和页码后再发。']:
 meeting.test(body)?['C',meeting,'约会、样品或代理安排需要额外投入。首次接触时，买家更容易先决定资料是否有用。','先确认客户想解决的选型问题，有兴趣再约时间。样品费用、资料和交期先内部核实。']:
 choice.test(body)?['D',choice,'多个采购问题或进口历史可能需要跨部门查证。','只问一个当前决策，给两个易回答的选项，也允许回复其他需求。']:
 focus.test(body)?['B',focus,'有可用的客户线索。收件人还需要看出这条线索和产品有什么关系。','核对网站或沟通内容，用同一条已证实的线索写主题、应用和结尾。']:
 ['A',topic[0],'从产品介绍到采购决策，还需明确一个使用条件。','先选一个场景，确认对方负责范围，再按用途给对应规格。'];
 const found=raw.match(pattern)||body.match(topic[0]);
 const at=Math.max(0,(found?.index||0)-30);
 const snippet=raw.slice(at,at+108).trim();
 const items=[['原文摘句',(at?'…':'')+snippet+(raw.length>at+108?'…':'')],['买家视角',buyer],['修改建议',fix]];
 const checks=[];
 const bad=[...new Set(text.match(/\b(?:martket|availible|shworoom|21th)\b/ig)||[])];
 if(bad.length)checks.push('检查拼写和日期序数词 '+bad.join('、'));
 if(/CAGR|\d\s*%/i.test(text))checks.push('核实数字的地区、年份和出处');
 if(/\b(CE|UL|Intertek|EN\s*\d+)\b|认证/i.test(text))checks.push('按型号核验证书范围和有效期');
 if(/camera|cámara|摄像头/i.test(text))checks.push('区分组合销售和已测试的设备联动');
 if(/Ã|�/u.test(body.slice(0,120)))checks.push('核对称呼是否乱码');
 if(!subject||subject.length>70||/navidad|christmas/i.test(subject))checks.push('主题前半句写明讨论的品类');
 if(!/[?？]/.test(body))checks.push('结尾只问一个容易回答的问题');
 if(body.split(/\s+/).length>240)checks.push('缩短产品清单');
 if(m.opens>0)checks.push('打开记录不能证明采购意向');
 const org=s=>s.match(/\b(?:for|para)\s+([A-Z][\w-]{2,})\b/)?.[1];
 if(org(subject)&&org(body)&&org(subject)!==org(body))checks.unshift('主题与正文提及的名称不同，请核实公司和收件人');
 if(checks.length)items.push(['发信前核实',checks.join('。')+'。']);
 const example={
 A:lang('For '+product+', is '+use+' a priority for your project?', 'Para '+product+', ¿es prioritario este aspecto en su proyecto: '+use+'?', '选购'+product+'时，贵项目是否优先考虑'+use+'？'),
 B:lang('For '+product+', how does your team assess '+use+'?', 'Al elegir '+product+', ¿cómo evalúan este aspecto: '+use+'?', '贵团队在选择'+product+'时，通常如何评估'+use+'？'),
 C:lang('Would a one-page guide to '+product+' covering '+use+' help your team?', '¿Les serviría una ficha breve sobre '+product+' con información sobre '+use+'?', '一页关于'+product+'的资料，重点介绍'+use+'，对您有帮助吗？'),
 D:lang('For '+product+', would you prefer installation details or a product comparison?', 'Para '+product+', ¿prefieren una guía de instalación o una comparativa de modelos?', '关于'+product+'，您希望先看安装说明还是型号对比？'),
 E:lang('To make the review easier, would a short extract on '+use+' for '+product+' be useful?', 'Para facilitar la revisión, ¿les serviría un resumen sobre '+use+' para '+product+'?', '为了方便您查阅，需要我单独整理'+product+'中关于'+use+'的部分吗？')
 }[id];
 items.push(['主题示例',product.charAt(0).toUpperCase()+product.slice(1)+' · '+use],['改写片段',example]);
 return {id,items};
}
export const feedback=m=>reviewMail(m).items.map(x=>x[1]);
function content(m){
 const {id,items}=reviewMail(m),c=cases.find(c=>c.id===id);
 return '<h3>'+esc(m.subject||'无主题')+'</h3><p>'+esc(time(m.time||m.stamp))+'　'+esc(m.channel)+'　'+(m.sales_sender?'Sales 发信':'其他或未知地址')+'　'+esc(m.basis)+'　打开 '+(m.opens??'—')+'　点击 '+(m.clicks??'—')+'</p><pre>'+esc(m.body||'未同步到可读正文')+'</pre>'+
 '<div class="ob-analysis"><h4>案例复盘'+(c?'　'+c.title:'')+'</h4>'+items.map(([k,v])=>'<p><strong>'+k+'</strong>　'+esc(v)+'</p>').join('')+
 (c?'<p>'+reference(c)+'　'+c.detail+'</p><small>本地规则匹配，英、西、中示例仅供参考。请核实公司、项目、型号与承诺条件。</small>':'')+'</div>';
}
function printLetters(data,root){
 const f=document.createElement('iframe');f.title='开发信打印预览';f.style.cssText='position:fixed;width:1px;height:1px;border:0;bottom:0;left:0';
 root.append(f);
 const d=f.contentDocument;
 d.title='开发信复盘 '+data.meta.start+' 至 '+data.meta.end;
 const mark=esc(data.meta.actor)+'　'+time(data.meta.at)+'　审批号 '+esc(data.meta.ref);
 const groups=new Map();
 for(const m of data.letters){
  const k=m.uid??m.label;
  if(!groups.has(k))groups.set(k,{name:m.label,counts:new Map(),n:0});
  const g=groups.get(k),id=reviewMail(m).id;
  g.n++;if(id)g.counts.set(id,(g.counts.get(id)||0)+1);
 }
 const intro=(data.meta.omitted?.length?'<p>本次未包含（未批、已领或过期） · '+esc(data.meta.omitted.join('、'))+'</p>':'')+'<small>'+mark+'</small><h1>'+esc(d.title)+'</h1><p>'+guidance+'</p><p>'+scope+'</p><p>'+foot+'</p><h2>人员与案例分布 · '+data.letters.length+' 封</h2>'+
 [...groups.values()].map(g=>'<p><strong>'+esc(g.name)+'　'+g.n+' 封</strong>　'+[...g.counts].map(([id,n])=>id+' 类 '+n+' 封').join('　')+'</p>').join('')+
 '<h2>案例与研究依据</h2>'+guide+'<p>按人员和时间排序。分析基于本地规则，不代表客户真实想法或成交概率。仅展示已同步文本，链接参数已隐藏。</p>';
 d.body.innerHTML='<style>@page{size:A4;margin:16mm}body{font:10.5pt/1.45 system-ui;color:#151515;overflow-wrap:anywhere}article{break-before:page}pre{white-space:pre-wrap;font:inherit}small{font-size:9pt;color:#555}h3{border-top:1px solid #999;padding-top:10px}a{color:black}.ob-analysis{border-left:2px solid;padding-left:12px;break-inside:avoid}p{margin:7pt 0}</style>'+intro+
 data.letters.map((m,i)=>'<article><small>'+mark+'</small><h2>'+esc(m.label)+'　'+(i+1)+' / '+data.letters.length+'</h2>'+content(m)+'</article>').join('');
 f.contentWindow.onafterprint=()=>f.remove();
 f.contentWindow.print();
}
function trend(daily,start,end,width){
 const days=1+(Date.parse(end)-Date.parse(start))/86400000,step=Math.ceil(days/Math.min(31,Math.max(1,Math.floor((width-52)/34)))),bins=[];
 for(let i=0;i<days;i+=step){
  const lo=date(Date.parse(start)+86400000*i),hi=date(Date.parse(start)+86400000*Math.min(days-1,i+step-1));
  const r=sum(daily.filter(d=>d.day>=lo&&d.day<=hi));
  bins.push({label:lo.slice(5)+(hi===lo?'':' 至 '+hi.slice(5)),...r});
 }
 const max=Math.max(...bins.map(r=>r.sent),1);
 return '<div class="ob-bars">'+bins.map(r=>'<button type="button" data-bin="'+esc(r.label)+'" aria-label="'+r.label+' 发信 '+r.sent+' 封" data-sent="'+r.sent+'" data-open="'+number(r.opens,r.tracked)+'" data-click="'+number(r.clicks,r.linked)+'"><span>'+r.sent+'</span><i style="height:'+Math.round(r.sent/max*78)+'px"></i></button>').join('')+'</div><div class="ob-between"><small>'+start+'</small><small>每柱 '+step+' 天</small><small>'+end+'</small></div>';
}
export function mountBoard(root,client,loadXlsx){
 const today=date(Date.now()),first=date(Date.now()-29*86400000);
 let alive=true,busy=false,filters,data,person,offset=0,requests=[];
 root.innerHTML=`<div class="ob-between"><h1 tabindex="-1">开发信看板</h1><span data-role></span></div>
 <p class="ob-guide">${guidance}</p>
 <div class="ob-tools"><label>开始日期<input type="date" max="${today}" value="${first}" data-start></label>
 <label>结束日期<input type="date" max="${today}" value="${today}" data-end></label>
 <label>人员范围<select data-period><option value="active">当前在岗</option><option value="history">期间发信人（含已停用）</option></select></label>
 <label>业务员<select data-person><option value="">全部人员</option></select></label>
 <button data-act="reset">近 30 天</button><button data-act="read" class="ob-main">查询</button></div>
 <p data-status role="status" aria-live="polite"></p><div data-results></div><div data-review></div>
 <dialog aria-label="开发信原文"><div class="ob-between"><strong data-name></strong><button data-act="close">关闭</button></div><div data-content></div><div class="ob-between"><button data-act="prev">上一封</button><button data-act="next">下一封</button></div></dialog>`;
 const get=s=>root.querySelector(s),status=msg=>get('[data-status]').textContent=msg;
 const current=()=>({start_day:get('[data-start]').value,end_day:get('[data-end]').value,person:get('[data-person]').value||null});
 const call=async(operation,params={})=>{
  const history=filters?.history&&['read','xlsx'].includes(operation);
  const {start_day,end_day,person}=filters;
  const {data:res,error}=await client.rpc('outreach_board',{start_day,end_day,person,operation,...(history?{reason_text:'period-senders'}:{}),...params});
  if(history&&!error&&!res?.period_senders)throw Error('服务尚未支持期间发信人，请先使用当前在岗。');
  if(!alive)throw Error('已离开看板');
  if(error)throw Error(error.message||'请求失败，请重试');
  return res;
 };
 function render(){
  const {rows,total:r,daily}=aggregate(data,filters.person),detail=data.role!=='marketing'&&!filters.history;
  get('[data-role]').textContent=({owner:'全部业务员',marketing:'全员统计',sales_manager:'本团队'})[data.role];
  get('[data-person]').innerHTML='<option value="">全部人员</option>'+data.people.map(p=>'<option value="'+esc(p.uid)+'">'+esc(p.label)+'</option>').join('');
  get('[data-person]').value=filters.person||'';
  const cards=[['已识别开发信',r.sent||'—',r.sent?'Sales 发信 '+r.sales_sent+' 封':'尚无可核实记录'],['可追踪打开',r.tracked,'覆盖率 '+ratio(r.tracked,r.sent)],['打开次数',number(r.opens,r.tracked),'打开 '+number(r.opened,r.tracked)+' 封，打开率 '+ratio(r.opened,r.tracked)],['点击次数',number(r.clicks,r.linked),'含追踪链接 '+r.linked+' 封，点击率 '+ratio(r.clicked,r.linked)]];
  get('[data-results]').innerHTML=`<div class="ob-cards">${cards.map(([k,v,s])=>'<section>'+k+'<b>'+v+'</b><small>'+s+'</small></section>').join('')}</div>
  <section>${filters.history?'<p>仅列出期间实际识别到的发信人。查看原文和申请 PDF 请切换至当前在岗。</p>':''}${coverage(rows,data.role)}</section>
  <section data-conversion></section>
  <section><div class="ob-between"><h2>发送趋势</h2><span data-bininfo>选择柱形查看该批邮件的互动</span></div>${r.sent?trend(daily,filters.start_day,filters.end_day,root.clientWidth):'<p>所选范围没有已识别的开发信，请核对邮箱同步日期。</p>'}</section>
  <section><div class="ob-between"><h2>业务员明细</h2><button data-act="xlsx" class="ob-main">导出统计 Excel</button></div>
  <div class="ob-scroll" tabindex="0"><table><thead><tr>${[headers[0],'邮箱接入','数据覆盖','Sales 最近同步',...(detail?['原文与复盘']:[]),...headers.slice(1),'最近同步'].map(s=>'<th>'+s+'</th>').join('')}</tr></thead>
  <tbody>${rows.map(p=>'<tr><th>'+esc(p.label)+'</th><td>'+connection(p)+'</td><td>'+statusFor(p,filters.end_day)+'</td><td>'+time(p.sales_sync)+'</td>'+(detail?'<td>'+(p.sent?'<button data-act="letter" data-id="'+esc(p.uid)+'">查看 '+p.sent+' 封</button>':'—')+'</td>':'')+values(p).slice(1).map(x=>'<td>'+x+'</td>').join('')+'<td>'+time(p.sync_at)+'</td></tr>').join('')}</tbody></table></div>
  <p>${scope}</p><small>${foot} 未连接、尚未同步的邮件可能缺失。</small></section>
  ${detail?'<section><div class="ob-between"><h2>原文与案例复盘 PDF</h2><button data-act="queue">刷新申请</button></div><details><summary>查看五类分析依据</summary>${guide}</details><p>按当前日期和人员申请。每次最多 500 封、12 MB。同一主管覆盖全部团队时合并审批，否则按团队分单。分单打印仅包含已批准且仍有效的团队，未包含的团队会列在报告首页。申请人不能自批，须由主管和老板依次批准，10 分钟内可打印一次，选择“存储为 PDF”。申请 24 小时内有效。</p><label>申请用途或审批原因<input data-note maxlength="300" placeholder="填写 8 至 300 字，不含客户资料"></label><button data-act="request">申请导出原文与分析</button><div data-jobs></div></section>':''}`;
  const {start_day,end_day,person,history}=filters;
  mountConversion(get('[data-conversion]'),client,loadXlsx,{start_day,end_day,person,historical:history},data.role,r.sent);
 }
 async function queue(){
  requests=await call('queue');
  get('[data-jobs]').innerHTML=requests.map(j=>'<div class="ob-job"><span>'+[j.by,j.team,j.who,j.start+' 至 '+j.end,j.count+' 封',j.purpose,j.stage].map(esc).join('　')+'</span>'+
   Object.entries({approve:j.canReview&&'批准',reject:j.canReview&&'驳回',print:j.mine&&!j.batch&&j.stage==='可导出'&&'打印 / 保存 PDF',bundle:j.mine&&j.batch&&j.stage==='可导出'&&'合并打印本批已批准部分',cancel:(j.mine||data.role==='owner')&&'撤销'}).filter(([,l])=>l).map(([k,l])=>'<button data-act="'+k+'" data-id="'+esc(k==='bundle'?j.batch:j.id)+'">'+l+'</button>').join('')+'</div>').join('')||'<p>暂无待处理申请</p>';
 }
 async function act(op,id){
  if(busy||!alive)return;
  busy=true;root.setAttribute('aria-busy','true');root.querySelectorAll('.ob-tools input,.ob-tools select').forEach(el=>el.disabled=true);status('处理中…');
  try{
   if(op==='reset'){get('[data-start]').value=first;get('[data-end]').value=today;get('[data-person]').value='';get('[data-period]').value='active';op='read'}
   if(op==='read'){
    filters={...current(),history:get('[data-period]').value==='history'};get('[data-results]').replaceChildren();
    if(!filters.start_day||!filters.end_day||filters.end_day<filters.start_day||filters.end_day>today||Date.parse(filters.end_day)-Date.parse(filters.start_day)>365*86400000)throw Error('请选择有效日期，结束日期不能晚于今天，最多 366 天。');
    data=await call('read');render();if(data.role!=='marketing'&&!filters.history)await queue();
    status('已查询 '+filters.start_day+' 至 '+filters.end_day+'，按发送日期统计。');return;
   }
   if(op==='connection-image'){
    const button=get('[data-act="connection-image"]'),feedback=get('[data-img-status]')
    button.disabled=true;feedback.textContent='正在核对全部在用销售账号…'
    try{
     const {saveConnectionImage}=await import('./mail-connection-report.mjs?v=20261229-1')
     if(!alive)return
     const count=await saveConnectionImage(client,()=>alive)
     if(alive)feedback.textContent='已生成 '+count+' 个在用销售账号的 PNG 长图。'
    }catch(e){if(alive)feedback.textContent='导出未完成，请重试。'+e.message}
    finally{button.disabled=false;if(alive)status(feedback.textContent)}
    return
   }
   if(op==='xlsx'){
    const lib=await loadXlsx();if(!alive)return;
    const result=await call('xlsx');
    lib.writeFile(exportBook(lib,result),'开发信统计_'+filters.start_day+'_'+filters.end_day+'.xlsx');status('统计表已生成。');return;
   }
   if(['letter','prev','next'].includes(op)){
    if(op==='letter'){person=aggregate(data,filters.person).rows.find(x=>x.uid===id);offset=0}
    const at=offset+(op==='next'?1:op==='prev'?-1:0);
    const m=await call('letter',{person:person.uid,reason_text:String(at)});
    offset=at;const d=get('dialog');if(op!=='letter'&&!d.open)return;
    get('[data-name]').textContent=m.name+'　'+(offset+1)+' / '+person.sent;
    get('[data-content]').innerHTML='<p class="ob-guide" data-response role="status"></p>'+content(m);
    showLetterResult(get('[data-response]'),client,{start_day:filters.start_day,end_day:filters.end_day,person:person.uid,position_in_list:at,letter_id:m.id});
    get('[data-content]').scrollTop=0;
    get('[data-act=prev]').disabled=!offset;get('[data-act=next]').disabled=offset+1>=person.sent;
    get('[data-act=prev]').title=offset===0?'已是第一封':'';
    get('[data-act=next]').title=offset+1>=person.sent?'已是最后一封':'';
    if(!d.open)d.showModal();status('已读取原文。');return;
   }
   if(op!=='queue'){
    const note=get('[data-note]').value.trim();
    if(['approve','reject','request'].includes(op)&&note.length<8){get('[data-note]').focus();throw Error('请填写至少 8 字原因。')}
    const result=await call(op,{item:id||null,reason_text:note});
    if(op==='print'||op==='bundle')printLetters(result,root);
    get('[data-note]').value='';
   }
   await queue();status('申请列表已更新。');
  }catch(e){
   if(alive){status(e.message);if(get('dialog').open)get('[data-name]').textContent=e.message}
  }finally{busy=false;if(alive){root.removeAttribute('aria-busy');root.querySelectorAll('.ob-tools input,.ob-tools select').forEach(el=>el.disabled=false)}}
 }
 root.onchange=e=>{if(e.target.matches('[data-period]'))get('[data-person]').innerHTML='<option value="">全部人员</option>';if(e.target.matches('[data-period],[data-start],[data-end],[data-person]')){get('[data-results]').replaceChildren();status('筛选已更改，请点击查询。')}};
 root.onclick=e=>{
  const b=e.target.closest('button');if(!b)return;
  const {act:op,id,bin,sent,open,click}=b.dataset;
  if(op==='close')get('dialog').close();
  else if(bin)get('[data-bininfo]').textContent=bin+'　发送 '+sent+' 封　打开 '+open+' 次　点击 '+click+' 次';
  else if(op)act(op,id);
 };
 get('dialog').onclose=()=>{if(!alive||get('dialog').open)return;get('[data-content]').replaceChildren();get('[data-name]').textContent=''};
 get('h1').focus({preventScroll:true});act('read');
 return ()=>{alive=false;root.onclick=root.onchange=null;root.removeAttribute('aria-busy');root.replaceChildren()};
}
