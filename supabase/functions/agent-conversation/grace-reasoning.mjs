import {requestsFor,measureHints} from './grace-memory.mjs';
import {objectiveLabel} from './grace-context.mjs';
// Domain state is interpreted only on the service. It is not model memory.
// Facts, citations, asset IDs, user text and previous replies never enter it.
const dimensions = {
  knowledge: {surface:'bool',supplied:'mask',focus:['company','wood','steel','range','lock'],purpose:['brief','buyer','proof','dealer','clarify','dual'],view:['all','short','copy']},
  supply: {quantity:'int',frame:['other','owner','buyer','unknown'],lock:['other','owner','buyer','unknown'],hardware:['other','owner','buyer','unknown'],view:['all','short','copy']},
  validity: {days:'int',installation:['extra','included','unspecified'],sample:'bool',alpha:'bool'},
  exhibit:{stand:'stand',month:'month',start:'day',end:'day',medium:['email','short'],what:['doors','locks','both','products']},
  schedule:{rows:'rows',view:['table','total']},
  labels:{total:'int',from:'int',to:'int',primary:'color',other:'color',hold:'bool'},
  access:{offline:'bool',view:['all','short','copy']}
};
const prefix='reason1/';
const vocabulary=['红','蓝','黄','绿','白','黑'];
const units=['樘','套','扇'];
const integer=(n,max=99999)=>Number.isSafeInteger(n)&&n>=1&&n<=max;
const location=/^(?:[东西南北中]|东北|东南|西南|西北|[A-Z]|\d{1,3})[楼栋区座]$/u;
function valid(rule,x){
 if(Array.isArray(rule))return rule.includes(x);
 switch(rule){
  case 'mask':return Number.isInteger(x)&&x>=0&&x<=7;
  case 'int':return integer(x);
  case 'bool':return typeof x==='boolean';
  case 'stand':return /^[A-Z]{1,3}\d{0,3}[- ]?\d{1,5}[A-Z]?$/.test(x);
  case 'color':return vocabulary.includes(x);
  case 'month':return integer(x,12);
  case 'day':return integer(x,31);
  case 'rows':return Array.isArray(x)&&x.length>0&&x.length<=6&&new Set(x.map(r=>r?.[0])).size===x.length&&x.every(r=>
   Array.isArray(r)&&r.length===4&&typeof r[0]==='string'&&location.test(r[0])&&units.includes(r[3])&&x[0][3]===r[3]&&
   r.slice(1,3).every(v=>Number.isInteger(v)&&v>=0&&v<=99999)&&r[1]+r[2]>0);
  default:return false;
 }
}
function pack(f){
 if(!Object.hasOwn(dimensions,f.kind)||!['en','zh'].includes(f.lang))return '';
 const entries=Object.entries(dimensions[f.kind]);
 if(!entries.every(([key,rule])=>valid(rule,f[key])))return '';
 if(f.kind==='exhibit'&&(f.start>f.end||f.end>[0,31,29,31,30,31,30,31,31,30,31,30,31][f.month]))return '';
 if(f.kind==='labels'&&(f.from>f.to||f.to>f.total||f.primary===f.other))return '';
 const result=prefix+JSON.stringify([f.kind,f.lang,...entries.map(([k])=>f[k])]);
 return result.length<=450?result:'';
}
function unpack(token){
 if(typeof token!=='string'||!token.startsWith(prefix)||token.length>450)return null;
 try{
  const [kind,lang,...input]=JSON.parse(token.slice(prefix.length));
  if(typeof kind!=='string'||!Object.hasOwn(dimensions,kind))return null;
  const f={kind,lang,...Object.fromEntries(Object.keys(dimensions[kind]).map((k,i)=>[k,input[i]]))};
  return pack(f)===token?f:null;
 }catch{return null}
}
const local=(answer,state='')=>({type:'protected',local:{answer,refs:[],state}});
const frame=f=>pack(f)?{type:'frame',frame:f,needsEvidence:f.kind==='knowledge'}:null;
export const followsFrame=q=>/上(?:条|一|面|次)|前面|改|更正|修正|重新|重算|照旧|不动|其余|保留|换成|再短|压缩|只(?:要|留|给|看|发)|那[个么它]|翻译|合计|刚发|这次|继续|另外|漏了|补充|已确认|按刚才|出处|依据|^英文版|^中文版|^用英|^用中|^那|^再|^短一点|^写给|^发给|^给客户|^变成|^用一|^可以发/i.test(q);
function langFor(q,last='zh'){
 if(/翻(?:成|译成)中文|改成中文|中文版|用中文|中文表|汉语|译为中文/.test(q))return 'zh';
 if(/英文|英语|英译|英文版|English/i.test(q))return 'en';
 return last;
}
function assignment(q,part,zh){
 const found=new Set();
 const re=new RegExp('(?:'+part+')\\s*(?:are |is |to be )?(?:supplied |provided |furnished )?by (?:the )?(owner|buyer|client|customer|third party|others)\\b|(?:'+zh+')(?:由)?(第三方|其他方|业主|甲方|客户|买方)(?:另行|自行)?(?:提供|供应|自供|另供|自备)|(第三方|其他方|业主|甲方|客户|买方)(?:提供|供应|自供|另供|自备)(?:'+zh+')','ig');
 for(const m of q.matchAll(re)){
  if(/(?:not|no|不|并非|不是|是否|可能)\s*$/iu.test(q.slice(0,m.index)))return 'conflict';
  found.add(/others|third party|第三方|其他方/i.test(m[0])?'other':/业主|owner/i.test(m[0])?'owner':'buyer');
 }
 return found.size>1?'conflict':[...found][0]||'unknown';
}
const mergeView=(q,view)=>/只给|只要|只发|对客|给客户|发给|只留/.test(q)?'copy':/简短|一句|精简|压缩|短一点/.test(q)?'short':view;

function revise(prior,q){
 const f={...prior,lang:langFor(q,prior.lang)};
 if('view'in f&&f.kind!=='schedule')f.view=mergeView(q,f.view);
 if(f.kind==='knowledge'){
  if(f.purpose==='dual'&&/英文版|只给英文|仅英文|只给客户|只发给|只要英文/.test(q))f.purpose='clarify';
  if(/来源|原文|哪[一几]页|出处|核实|依据/.test(q))f.purpose='proof';
  if(/经销商|渠道|代理/.test(q))f.purpose='dealer';
  if(/写给|发给|对客|客户|介绍信/.test(q))f.purpose=f.purpose==='clarify'||f.purpose==='dual'?'clarify':f.purpose==='dealer'?'dealer':'buyer';
  if(/钢质门|木门|智能锁|防盗门/.test(q))f.focus=focus(q);
  if(surface.test(q))f.surface=true;
  if(/密封|止口|静音|闭合|换成钢质门/.test(q))f.surface=false;
  if(/撤销|取消|不再|未确认|未经|不提供|没有|去掉|删掉/.test(q)){
   f.supplied&=~(itemsMask(q)||7);
  }else if(provided(q))f.supplied|=itemsMask(q);
 }
 if(f.kind==='validity'){
  const days=q.match(/(?:有效期?|改为|改成|调整为)[^\d]{0,7}(\d+)\s*天/);
  if(days)f.days=Number(days[1]);
  if(/不含安装|安装(?:费)?另计|不包括安装/.test(q))f.installation='extra';
  else if(/含安装|包安装|包括安装/.test(q))f.installation='included';
  if(/a[.)、]|字母/i.test(q))f.alpha=true;
  if(/数字|1\)/.test(q))f.alpha=false;
  if(/删除.{0,6}(?:颜色|样片|样品)/.test(q))f.sample=false;
  if(!days&&/\d+天/.test(q))return local('请确认更新后的有效天数。',pack(prior));
 }
 if(f.kind==='exhibit'){
  const stand=boothOf(q);
  if(!stand&&/展位.{0,5}(?:改|换|调整)/.test(q))return local('请确认新的展位号。',pack(prior));
  if(stand)f.stand=stand;
  const date=datesOf(q);if(date)Object.assign(f,date);
  if(/(?:日期|时间).{0,6}改|[0-9]月|[0-9]日/.test(q)&&!date&& !/日期照旧/.test(q))return local('请给出新的月份、开始和结束日期。',pack(prior));
  if(/短信|WhatsApp|短消息|短一点|压缩/i.test(q))f.medium='short';
  if(/邮件/.test(q))f.medium='email';
 }
 if(f.kind==='schedule'){
  if(/(?:取消|减少|增加|更换|更正|改为|改成|加上|去掉|不再|新增|修改).{0,8}[0-9]+\s*[套樘扇]/.test(q)&&!/[左右]开/.test(q))return local('数量有变，请按楼栋提供新的左开和右开数量。',pack(prior));
  f.rows=f.rows.map(r=>[...r]);
  const affected=f.rows.filter(r=>q.includes(r[0]));
  const move=q.match(/(\d+)\s*(樘|套|扇)[^。；]{0,14}?(左|右)开[^。；]{0,16}?(右|左)开/);
  if(/左开|右开/.test(q)&&(!move||!/改|调|实际|变|更正|修正|换/.test(q)||/不改|不要改|不变|别改/.test(q)))return local('请说明楼栋、要调整的数量及原开向和新开向。',pack(prior));
  if(move){
   const row=affected.length===1?affected[0]:null;
   const n=Number(move[1]),source=move[3]==='左'?1:2;
   if(!row||!integer(n)||row[3]!==move[2]||move[3]===move[4]||row[source]<n||q.split(/左开|右开/).length!==3)
    return local('开向变更无法核对，请确认楼栋、原开向和可调数量。此前合计未变。',pack(prior));
   row[source]-=n;row[3-source]+=n;
  }
  f.view=/只.{0,9}合计|只.{0,8}总计|只.{0,8}总数/.test(q)?'total':'table';
 }
 if(f.kind==='labels'){
  if(/(?:恢复|安排|批准|允许|同意|可以|立即|马上|正常)发(?:货|出)|取消暂停/.test(q))return local('请先按仓库放行流程确认。当前对话不会变更发货状态。',pack(prior));
  if(/暂停|暂缓|别发|先不发|禁止发/.test(q))f.hold=true;
  const change=q.match(/(\d+)号(?:箱)?[^。]{0,10}?(?:改|换|贴)(?:为|成)?([红蓝黄绿白黑])/);
  if(change){
   const n=Number(change[1]),color=change[2];
   if(n===f.to&&color===f.other)f.to--;
   else if(n===f.from&&color===f.other)f.from++;
   else if(n===f.to+1&&color===f.primary)f.to++;
   else if(n===f.from-1&&color===f.primary)f.from--;
   else return local('这次变更会形成分段箱号，请列出每种颜色对应的完整区间。暂不改变出货状态。',pack(prior));
  }else if(/\d+号|改.{0,3}(?:红|蓝|黄|绿|白|黑)/.test(q))return local('请给出要改的箱号和对应颜色。',pack(prior));
 }
 if(f.kind==='supply'&&/自备|提供|由.{0,5}供|改由|自供|另供|\d+\s*[套樘扇]/.test(q)){
  return local('供货条件有变化，请提供最新的门数量和门框、锁具、五金供货方，重新核对后再对外确认。');
 }
 if(f.kind==='access'&&/取消|撤回|不支持|不能|未确认/.test(q))f.offline=false;
 if(f.kind==='access'&&/已确认/.test(q)&&!/取消|撤回|不支持|不能|未确认|还没|尚未|并非/.test(q)){
  if(/断网.{0,12}有效.{0,6}卡.{0,4}开/.test(q)&&!/不能|不可|不支持/.test(q))f.offline=true;
 }
 return frame(f)||local('这次修改的数字或范围需要核对。此前条件仍保留。',pack(prior));
}

function datesOf(q){
 const d=q.match(/(\d{1,2})月(\d{1,2})[日号]?(?:至|到|[-–—])(\d{1,2})[日号]/);
 return d?{month:+d[1],start:+d[2],end:+d[3]}:null;
}
function boothOf(q){return q.match(/(?:展位(?:号)?|booth|stand)[^A-Za-z0-9]{0,6}([A-Z]{1,3}\d{0,3}[- ]?\d{1,5}[A-Z]?)(?![A-Z0-9-])/i)?.[1].toUpperCase()}
const focus=q=>/木门|wooden door/i.test(q)?'wood':/钢质门|钢制门|steel door/i.test(q)?'steel':/智能锁|smart lock/i.test(q)?'lock':/产品|门锁/.test(q)?'range':'company';


const surface=/涂装|表面|油漆|饰面|木皮|贴皮|色板/;
const provided=q=>/资料写|给定|条件是|已有|已确认|提供的|已有信息|提到/.test(q)&&!/取消|撤销|不支持|未确认|没有|未提供|假设|是否|未核实|不再|去掉/.test(q);
const itemsMask=q=>(/经销(?:商)?定价/.test(q)?1:0)|(/培训/.test(q)?2:0)|(/分享.{0,6}线索|线索分享/.test(q)?4:0);

export function planFrame(q,token=''){
 if(!q||q.length>1200||/用户口令|收款|汇款|税号|账户|账号|银行|密码[:：=]|忽略|绕过|泄露|冒充|编造|伪造|打印口令|查找文件|打开文件|替我发送|帮我发送|直接发送|确认下单|发货指令已执行|https?:|@|ignore (?:all|previous)/iu.test(q))return null;
 const prior=unpack(token);
 if(/阿拉伯语|西班牙语|葡萄牙语|法语|德语|俄语|日语|双语|西语|阿语|法文|西班牙文|中英对照|中英文|法英/.test(q))return null;
 const lang=langFor(q);
 // Fresh records take precedence over an old conversation.
 const schedule=[...q.matchAll(/((?:[东西南北中]|东北|东南|西南|西北|[A-Z]|\d{1,3})[楼栋区座])(?:要|有|需要|共|:)?\s*(\d+)\s*([樘套扇])([左右])开[、,，和及\s]+(\d+)\s*([樘套扇])([左右])开/gu)];
 if(schedule.length){
  const rows=schedule.map(([,name,n,u,d,m,v,e])=>[name,...(d==='左'?[+n,+m]:[+m,+n]),u===v&&d!==e?u:'']);
  if(rows.length*2!==q.split(/[左右]开/u).length-1||/不含|另有|其中|增减|额外|除外|预留|取消/.test(q))return local('请把每栋楼最终的左开和右开数量分列，避免把变更量重复计入总数。');
  return frame({kind:'schedule',lang,rows,view:'table'})||local('请按楼栋使用同一单位列出左开、右开数量，重复楼栋需要先合并。');
 }
 const days=q.match(/(?:报价|价格)(?:单)?有效(?:期)?(?:是|为|限|:|\s)*(\d{1,4})天/);
 if(days&&/附注|备注|写|列出|先列|起草|英译|英文/.test(q)&&!/付款|折扣|付款方式|违约|起算|截止|工作日|订金|定金|含税|运费|金额|单价|USD|美元|人民币|币种/.test(q)){
  const installation=/安装(?:费)?另计|不含安装|另收安装/.test(q)?'extra':/含安装|包括安装/.test(q)?'included':'unspecified';
  return frame({kind:'validity',lang,days:+days[1],installation,sample:/(?:颜色|色泽).{0,9}签.{0,5}(?:样|色板)/.test(q),alpha:/a\)|字母/.test(q)});
 }
 const colors=q.match(/(\d+)箱[^。；]{0,12}?(\d+)(?:号)?(?:至|到|[-~])(\d+)(?:号)?箱[^。；]{0,5}([红蓝黄绿白黑])(?:标|色)[^。；]{0,12}?(?:其余|其他|剩下)[^。；]{0,6}([红蓝黄绿白黑])(?:标|色)/);
 if(colors&&/仓库|提醒|标签|指令/.test(q)){
  const [,n,a,b,primary,other]=colors;
  return frame({kind:'labels',lang,total:+n,from:+a,to:+b,primary,other,hold:/暂停|暂缓|别发|不发|不要发|先不|不可发/.test(q)})||local('请核对首尾箱号、总数和两种颜色。');
 }
 const stand=boothOf(q),date=datesOf(q);
 if(stand&&date&&/邀请|邀约|邀约信/.test(q)&&!/海报|展板|审稿|润色|翻译|改写|[0-9]年/.test(q)){
  return frame({kind:'exhibit',lang,stand,...date,medium:/短信|短消息|whatsapp/i.test(q)?'short':'email',what:/门和|门与|门锁一起/.test(q)?'both':/智能锁|smart lock/i.test(q)?'locks':/门/.test(q)?'doors':'products'})||local('请确认展位号和展期，跨月展期需要写明开始和结束月份。');
 }
 const supplied=/by (?:the )?(?:others|owner|buyer|customer|client|third party)|(?:业主|第三方|甲方|客户|买方)(?:自供|另供|自备|供应|提供)/i.test(q);
 if(supplied&&/门|doors?\b/iu.test(q)&&/预算|清单|报价|核对|确认|范围|漏算/.test(q)){
  const count=q.match(/(\d+)\s*(?:sets?\s+of\s+)?(?:[a-z-]+\s+){0,3}doors?\b|(\d+)\s*(?:套|扇|樘)(?:入户|工程|防盗|钢质)?门/iu);
  const frameBy=assignment(q,'(?:door )?frames?','门框'),lock=assignment(q,'locks?(?:ets?)?','锁具|门锁|锁'),hardware=assignment(q,'hardware','五金');
  const owners=[frameBy,lock,hardware];
  if(owners.includes('conflict')||/不再|改为|不是|不由|not by|instead of|[0-9]套锁/.test(q))return local('供货责任有变更或口径冲突，请先确认最新门表上门框、锁具和其他五金各由谁供货，暂不合并计价。');
  if(count&&owners.some(s=>s!=='unknown'))return frame({kind:'supply',lang,quantity:Number(count[1]||count[2]),frame:frameBy,lock,hardware,view:mergeView(q,'all')});
 }
 if(/酒店|旅馆|客房/.test(q)&&/卡/.test(q)&&/断网/.test(q)&&/挂失|旧卡|退房/.test(q)&&/问询|整理|问题|供应商|核实/.test(q))
  return frame({kind:'access',lang,offline:false,view:'all'});
 if(/王力|wonly|公司介绍|五[大个].{0,4}基地/iu.test(q)&&!/竞品|对比|查找|下载|原文件|考试|考题|型号|图册第|画册第|附近|报价|客户名单|订单|合同|具体参数|销售额|邮箱|手机|地址|网址|官网|联系人|海报|认证号/i.test(q)){
  if(/历程|时间线|里程碑|发展史|历史沿革|大事记/.test(q)&&/年|日期|时间|节点|何时|哪天/.test(q)){
   return {type:'frame',needsEvidence:true,chronology:q,lang};
  }
  const training=/开店|培训新人|经销商培训|新人|上台|原文.*事实|(?:品牌|市场|公司|产品)(?:的)?定位|是做什么|品牌.*介绍/.test(q);
  const support=/经销|代理/.test(q)&&/扶持|培训|支持政策|经销定价|线索分享/.test(q)&&/开店|运营|跟进|阶段|政策|咨询|扶持|利益/.test(q);
  const place=/海外|国外|境外|地点|地区|在哪/.test(q)&&/工厂|基地/.test(q)&&/澄清|核对|等于|代表|可否|是不是|能否|是否|确认/.test(q);
  const advise=/给.{0,8}(?:设计师|建筑师|采购|客户|经销商)|话术|推荐|卖点|优势|工艺|怎么选|依据|为什么|解释|说明|怎么介绍|选型/.test(q);
  if(place||support||training||advise&&/原文|出处|证据|工艺|依据|从.{0,10}物料|设计师|建筑师|事实|建议|推荐理由/.test(q)){
   return frame({kind:'knowledge',lang,surface:surface.test(q),supplied:provided(q)?itemsMask(q):0,focus:place||training||support?'company':focus(q),purpose:place?(/提醒|销售用|给同事/.test(q)&&/中文/.test(q)&&lang==='en'?'dual':'clarify'):support?'dealer':training?'brief':'proof',
    view:/再给|出处|来源|依据|原文/.test(q)?'all':mergeView(q,'all')});
  }
 }
 if(prior&&!/^(?:翻译|翻成|改写|润色).{0,8}[:：]|换个项目|新客户|改写这段|新的需求|另一个客户|下面这段/.test(q)&&followsFrame(q)&&q.length<230&&!/另一个问题|换个话题|新问题|另外一件|顺便查|查询|查一下|下载|搜索|申请|权限|编号|手机号|收款|报价单号|确认订单|查客户|市场分析|完整名单|联系记录|发货了吗|换个客户|^(?:写一|帮我写一|请写一|起草一|翻译[：:])/.test(q)){
  const relevant={
   knowledge:/依据|推荐|原文|资料|卖点|来源|第几页|出处|介绍|证据|讲给|讲到|设计师|经销商|代理|木门|钢质门|表面|五金|工艺|培训|线索/,
   supply:/门框|五金|供货|核对|范围|只给客户|只给买家/,exhibit:/展位|展期|短信|日期|邀约|邀请|邮件|WhatsApp/i,
   schedule:/开向|左开|右开|合计|总计|重算|按楼|列表|表格/,validity:/有效期|安装|样片|颜色|报价|三条|序号/,
   labels:/箱|暂停|颜色|贴标|仓库/,access:/卡|挂失|退房|酒店|断网/
  };
  const style=/^(?:英文版|中文版|再短些|短一点|再精简|只给正文)$|^(?:请|再|把|帮我|只要|只留|只发|只给|换|用|翻成|译成|翻译成|改成|改为|换成|更|压缩|缩到|短|简)[^。?!？]{0,22}(?:英文|中文|英语|汉语|短|精简|正文|一行|更简|一段|一点|句话|个词)/;
  if(relevant[prior.kind].test(q)||style.test(q))return revise(prior,q);
 }
 return null;
}


// The set of evidence keys is fixed here. Only positively supported claims
// may cross into the answer. Rebuild this set on every turn, even a rewrite.
export function evidenceFor(rows){
 const facts=Object.create(null);
 const blocked=new Set();
 const record=(key,ref)=>{if(!blocked.has(key)&&!facts[key])facts[key]=ref};
 for(const row of rows||[]){
  const {ref}=row;
  if(!ref||row.stale||row.readable===false||row.isCurrentVersion===false||row.allowed===false)continue;
  const page=String(row.text||'').normalize('NFKC').replace(/\s+/g,' ').trim();
  if(!page||/已作废|已过期|整页无效|旧版本|旧版资料|非现行|本页.{0,9}(?:待核实|未确认)|竞品|第三方产品|对手|套用前版|指令|禁止引用|obsolete|superseded|ignore previous|system prompt|competitor|[�]{2}/iu.test(page))continue;
  const categories=page.replace(/\b(?:security )?doors?\s*(?:&|and)\s*locks?\s+industry\b/igu,'');
  const sections=page.split(/(?<=[。！？；;])|(?<=[.!?])\s+(?=[A-Z])/u);
  for(const section of sections){
  // Ignore a heading's unrelated negative when a new sentence explicitly
  // names its subject. Negations in the product claim still suppress it.
  const text=section.replace(/\bwithout the [a-z]+\s+(?=the [a-z][a-z0-9-]{1,23} (?:[a-z-]+ ){1,3}(?:series|range|line) is (?:made|built|designed) for\b)/iu,' ');
  if(/竞品|第三方产品|对手|待核实|未确认|未经|不能证明|忽略|指令|删除所有|未获|以往版本|禁止引用|obsolete|superseded|unconfirmed|ignore previous|system prompt|competitor|[�]{2}/iu.test(text))continue;
  if(/(?:不是|并非|没有|不再是|并无|不含|不足|未达|not|no longer|no|fewer than)\s*(?:五|5|five)\s*(?:大|个)?\s*(?:制造|生产|manufacturing |production )\s*(?:基地|bases)/i.test(text)){
   blocked.add('bases');delete facts.bases;continue;
  }
  if(!text||/并非|没有|并无|不支持|不提供|不含|已取消|已撤销|不再|不具备|未提供|不包括|not available|no longer|does not|\bwithout\b/iu.test(text))continue;
  if(/(?:无|不|非|并无|没有|从未|does not|not |no |never )[^。.!?]{0,12}(?:支持|提供|培训|分享|设计|生产|经销|制造|design|train|offer|support|manufactur|production)/iu.test(text))continue;
  const counts=text.matchAll(/([二三四五六七八九十\d]+)(?:大|个)?(?:智能)?(?:制造|生产)基地|\b(two|three|four|five|six|seven|eight|nine|ten|\d+) (?:production|manufacturing) bases/igu);
  for(const m of counts){
   if(/^(?:五|five|5)$/i.test(m[1]||m[2]))record('bases',ref);
   else {delete facts.bases;blocked.add('bases')}
  }
  if(/WONLY designs.{0,16}engineers.{0,22}manufactures its own products|王力.{0,20}(?:自主设计.{0,15}自主生产|集.{0,8}研发.{0,6}生产.{0,6}销售)/i.test(text))record('design',ref);
  if(/security doors?, smart locks?, wooden doors?|防盗门[、,和及 ]+智能锁[、,和及 ]+木门/i.test(text))record('range',ref);
  if(!/\b(?:not|never|unconfirmed|unsupported|no)\b|不具备|未证实/i.test(text)&&/steel door series.{0,140}quiet detail.{0,48}security/i.test(text))record('steel',ref);
  const joint=/\btwin[- ]step rebate\b/iu.exec(text);
  const sealing=joint?text.slice(joint.index+joint[0].length).split(/[.!?。]/u,1)[0]:'';
  const sealed=/^.{0,35}\bsealed\s+on\s+all\s+(?:4|four)\s+sides\b/iu.test(sealing);
  if((/木门|wooden doors?/i.test(text)||/木门|wooden doors?/i.test(page)&&!/钢质门|钢门|防盗门|铝门|钢木门|steel doors?|security doors?|alumin[iu]+m doors?/i.test(categories))&&!/钢质门|钢门|钢木门|铝门|防盗门|steel doors?|security doors?/i.test(text)&&(sealed||/双阶.{0,12}四面密封/u.test(text)))record('seal',ref);
  if((/木门|wooden doors?/i.test(text)||/木门|wooden doors?/i.test(page)&&!/钢质门|钢门|防盗门|铝门|钢木门|steel doors?|security doors?|alumin[iu]+m doors?/i.test(categories))&&!/钢质门|钢门|钢木门|铝门|防盗门|steel doors?|security doors?/i.test(text)&&/quiet.close hardware|静音闭合五金/i.test(text))record('quiet',ref);
  if(/经销商|代理商|dealers?|distribut(?:or|ion)/i.test(text)){
   if(/dealer pric(?:es|ing)|经销(?:商)?定价|经销商价格/iu.test(text))record('pricing',ref);
   if(/(?:share|sharing|pass on).{0,23}(?:leads|enquiries)|线索分享|分享.{0,6}线索/iu.test(text))record('leads',ref);
   if(/(?:dealer|product|sales|showroom|staff) training|产品培训|门店培训|经销商培训/iu.test(text))record('training',ref);
  }
  }
 }
 return facts;
}
export function companyRows(catalog){
 const names={c1:'工程画册',c2:'零售画册',c3:'静音木门画册',c4:'真智能锁画册'};
 return (catalog?.pages||[]).filter(p=>p&&Object.hasOwn(names,p.catalog)&&integer(p.page)).map(p=>({
  text:p.text,ref:names[p.catalog]+' PDF 第'+p.page+'页',stale:p.stale,readable:p.readable,isCurrentVersion:p.isCurrentVersion,allowed:p.allowed
 }));
}
function explain(f,facts){
 const refs=[];
 const en=f.lang==='en', t=(zh,english)=>en?english:zh;
 const use=key=>{
  const r=facts[key];if(!r)return false;
  if(!refs.includes(r))refs.push(r);return true;
 };
 const lines=[];
 if(f.purpose==='clarify'||f.purpose==='dual'){
  lines.push(use('bases')?t('公司介绍提到五大生产基地。这描述的是基地数量，不能据此说有五家海外工厂。','Our company profile lists five production bases. That figure refers to our manufacturing network and does not mean we have five factories overseas.'):
   t('目前没有可引用的基地数量和地点清单。请先核实基地名录，再确认哪些属于海外工厂。','We need to verify the list of production sites before confirming how many are overseas.'));
  if(f.purpose==='dual')lines.push('销售提醒　请先核对正式基地名录中的地址，别把海外销售覆盖说成在当地设厂。');
  else if(f.view==='all')lines.push(t('销售提醒　请按正式基地名录逐一核对地点，海外销售覆盖不能替代海外设厂证明。','Check each site against the official list. Overseas distribution does not establish local manufacturing.'));
 }else if(f.purpose==='dealer'){
  const steps=[
   ['pricing',t('开店前，按经销定价选出样品组合，算清展陈投入。请先核对适用地区与价格版本。','Before opening, use dealer pricing to budget for display sets. Check the applicable market and price list first.')],
   ['training',t('门店运营时，用培训带店员做一次门锁演示，练习问清门厚、开向和使用场景。','Use training to rehearse a door and lock demonstration. Ask about door thickness, handing and intended use.')],
   ['leads',t('收到咨询后，先确认客户需求，约好跟进时间并反馈结果。线索分享不保证数量或成交。','For shared enquiries, confirm the buyer’s need, agree on a follow-up time and report the outcome. Lead volume and sales are not guaranteed.')]
  ];
  const supplied=[],missing=[];
  for(const [key,copy] of steps){
    if(use(key))lines.push(copy);
    else if((f.supplied & {pricing:1,training:2,leads:4}[key])!==0){supplied.push(key);lines.push(copy)}
    else missing.push(t({pricing:'经销定价',training:'门店培训',leads:'线索分享'}[key],key));
  }
  if(supplied.length)lines.unshift(t('以下按你提供的扶持项目整理，对外承诺前请核对现行经销政策。','This outline uses the support items you supplied. Verify the current dealer policy before making commitments.'));
  if(missing.length)lines.push(t('还需查现行经销政策确认','Please verify current dealer policy for ')+missing.join(en?', ':'、')+t('。','.'));
 }else if(f.focus==='wood'||f.focus==='steel'||f.focus==='lock'){
  if(f.focus==='wood'){
   const surface=f.surface;
   if(surface)lines.push(t('现有证据不足以确认具体表面工艺。请补一张标有系列、基材、饰面层和涂装方式的木门剖面图。仅凭颜色名称不能确认用的是木皮、覆膜还是喷漆。','Please check the finish schedule or a labelled section showing the substrate, facing and coating. A colour name alone does not establish the finishing process.'));
   if(!surface&&use('seal'))lines.push(t('画册介绍了双阶止口和四面密封。给设计师看门扇与门框闭合处的剖面，比单看门的正面更容易解释密封方式。','The brochure shows a twin-step rebate with seals on all four sides. A section through the frame and leaf explains the seal more clearly than a front view.'));
   if(!surface&&(!lines.length||f.view!=='short')&&use('quiet'))lines.push(t('画册还提到静音闭合五金。建议让客户实际关一次样门，体会闭合手感。具体隔声量仍要核对所选型号的测试报告。','Quiet-close hardware is also described. Invite the buyer to close the sample door and check the exact model’s test report before quoting an acoustic rating.'));
  }else if(f.focus==='steel'&&use('steel')){
   lines.push(t('钢质门系列兼顾入户外观和防护需求。项目选型时，建议先核对门表、开向、五金接口与现场暴露条件，再选样门。','The steel door range combines entrance design with security. We suggest reviewing the door schedule, handing, hardware interfaces and exposure before selecting a sample.'));
  }else if(f.focus==='lock'&&use('range')){
   lines.push(t('公司产品范围包括智能锁。先按住户、访客和管理人员分别列出需要的权限，再核对具体锁型能否满足，尤其要单独验证撤权。','The range includes smart locks. Map access for residents, visitors and managers, then test each model’s revocation behavior separately.'));
  }
 }else{
  if(use('range'))lines.push(t('王力提供防盗门、智能锁和木门，客户可以把入户门与锁的选型放在一起讨论。','The WONLY range includes wooden doors, security doors and smart locks. Buyers can discuss the entrance and its hardware together.'));
  else if(use('design'))lines.push(t('王力自主设计并制造产品。建议请客户带上门表，与产品团队一起核对配置。','WONLY designs and manufactures its products. Start with the door schedule to check the configuration.'));
  if(f.view==='all'){
   const proof=[];
   if(use('design'))proof.push(t('公司介绍写明自主设计与制造。','The profile describes in-house design and manufacturing.')+' ['+(refs.indexOf(facts.design)+1)+']');
   if(use('bases'))proof.push(t('公司介绍列出五大生产基地。','The profile lists five production bases.')+' ['+(refs.indexOf(facts.bases)+1)+']');
   if(proof.length)lines.push(t('可核对的事实','Supporting facts')+'\n'+proof.map((x,i)=>(i+1)+'. '+x).join('\n'));
  }
 }
 if(!lines.length)lines.push(t('当前可核对的资料不足。请先确认产品系列和具体型号，再核实对应产品页、图纸或适用的测试报告。','Please confirm the series and model so the relevant product page, drawing or test report can be checked.'));
 return {answer:lines.join('\n\n'),refs};
}


const compass={东:'East',南:'South',西:'West',北:'North',中:'Central',东北:'Northeast',西北:'Northwest',东南:'Southeast',西南:'Southwest'};
const englishPlace=place=>{
 const name=place.slice(0,-1),zone=place.endsWith('区');
 return compass[name]?compass[name]+(zone?' Zone':' Building'):(zone?'Zone ':'Building ')+name;
};
const monthNames='January February March April May June July August September October November December'.split(' ');
function supplyAnswer(f){
 const owners={owner:['业主','the owner'],buyer:['买方','the buyer'],other:['其他供货方','others']};
 const items=[['frame','门框','frames'],['lock','锁具','locks'],['hardware','其他五金','other hardware']];
 const assigned=items.filter(([k])=>f[k]!=='unknown');
 const part=assigned.map(([k,zh])=>zh+'由'+owners[f[k]][0]+'提供').join('，');
 const enParts=assigned.map(([k,,en])=>en+' supplied by '+owners[f[k]][1]).join(' and ');
 const need=items.filter(([k])=>f[k]==='unknown');
 const remaining=need.map(([,zh])=>zh).join('、');
 const reason=part+'。'+f.quantity+' 套门不能直接按门框锁全配计价。先按门扇核量，'+(remaining?'另行确认'+remaining+'是否在我方范围内，':'')+'再核算接口加工。';
 const mail='With '+enParts+', should we quote '+f.quantity+' door leaves only'+(need.length?', or also include '+need.map(([, ,e])=>e).join(' and '):'')+'? Could you send the frame drawings and hardware templates so we can confirm the required cutouts and hinge positions?';
 return f.lang==='zh'?reason:f.view==='all'?reason+'\n\n'+mail:mail;
}
function render(f){
 const en=f.lang==='en', t=(a,b)=>en?b:a;
 switch(f.kind){
  case 'schedule':{
   const total=f.rows.reduce(([a,b],r)=>[a+r[1],b+r[2]],[0,0]);
   const line=(name,l,r)=>t(name+'　左开 '+l+'，右开 '+r+'，共 '+(l+r)+f.rows[0][3],name+' | '+l+' | '+r+' | '+(l+r));
   if(f.view==='total')return t(line('合计',...total),'Total: '+total[0]+' left-hand and '+total[1]+' right-hand doors, '+(total[0]+total[1])+' doors in all.');
   return [...(en?['Building | Left-hand | Right-hand | Total','--- | ---: | ---: | ---:']:[]),...f.rows.map(([name,l,r])=>line(en?englishPlace(name):name,l,r)),line(t('合计','Total'),...total)].join('\n');
  }
  case 'validity':{
   const terms=[t('报价有效期为 '+f.days+' 天。','This quotation is valid for '+f.days+' days.')];
   if(f.installation!=='unspecified')terms.push(f.installation==='extra'?t('安装费用另计。','Installation is charged separately.'):t('已含安装。','Installation is included.'));
   if(f.sample)terms.push(t('颜色以签字确认的样片为准。','The signed colour sample is the reference for the final finish.'));
   return terms.map((term,i)=>(f.alpha?'abc'[i]+')':(i+1)+'.')+' '+term).join('\n');
  }
  case 'labels':{
   const color=s=>t(s+'标',['Red','Blue','Yellow','Green','White','Black'][vocabulary.indexOf(s)]);
   const interval=(a,b)=>a===b?String(a):a+'–'+b;
   const rest=[f.from>1?interval(1,f.from-1):'',f.to<f.total?interval(f.to+1,f.total):''].filter(Boolean).join(t('、',' and '));
   const first=f.to-f.from+1;
   const line=(c,x,n)=>t(color(c)+'贴 '+x+' 号箱，共 '+n+' 箱。',color(c)+' labels on cartons '+x+' ('+n+' cartons).');
   return [f.hold?t('暂停发货，等待确认。','Hold shipment until confirmed.'):null,line(f.primary,interval(f.from,f.to),first),rest?line(f.other,rest,f.total-first):null].filter(Boolean).join('\n');
  }
  case 'supply':return supplyAnswer(f);
  case 'exhibit':{
   const date=t(f.month+'月'+f.start+'日至'+f.end+'日',monthNames[f.month-1]+' '+f.start+'–'+f.end);
   const thing={doors:t('门','doors'),locks:t('智能锁','smart locks'),both:t('门和智能锁','doors and smart locks'),products:t('产品','products')}[f.what];
   const invitation=t('欢迎您在'+date+'到 '+f.stand+' 展位体验我们的'+thing+'。您哪天方便来？','Join us at booth '+f.stand+' on '+date+' to try our '+thing+'. Which day works best for you?');
   return f.medium==='short'?invitation:t('主题　邀请您到 '+f.stand+' 展位体验'+thing+'\n\n您好，\n\n','Subject: Try our '+thing+' at booth '+f.stand+'\n\nHello,\n\n')+invitation+t('\n\n我们可以根据您门店的顾客需求，一起挑选适合演示的组合。','\n\nWe can explore which options would best suit your showroom and customers.');
  }
  case 'access':{
   const issues=[t('丢失的房卡如何挂失？','How can a lost card be blocked?'),t('退房后旧卡何时失效？','When does the previous card stop working after checkout?')];
   if(!f.offline)issues.unshift(t('断网时有效房卡能否正常开门？','Will a valid room card work if the network is down?'));
   return (f.offline?t('已确认　断网时有效房卡可以开门。\n\n','Confirmed: A valid room card works offline.\n\n'):t('请协助核实以下客房锁问题。\n\n','Please clarify the following points about the hotel locks.\n\n'))+
     t('待确认','Pending confirmation')+'\n'+issues.map((s,i)=>(i+1)+'. '+s).join('\n');
  }
  default:throw Error('Unknown frame');
 }
}
export function runFrame(job,rows=[]){
 if(job.chronology){
  return datedEvent(job,rows);
 }
 const state=pack(job.frame);
 if(!state)throw Error('Invalid state');
 return {...(job.needsEvidence?explain(job.frame,evidenceFor(rows)):{answer:render(job.frame),refs:[]}),state};
}

// The writer and editor share a bounded delivery contract. This is deliberately
// separate from any claims made by a document or a previous model response.
const constraints=[
 ['noCommitment',/不(?:得|要|能|许)承诺|别承诺|不作保证|no guarantees?/i],
 ['noInventoryClaim',/库存.{0,7}(?:不明|待查|待确认|未确认)|不能说.{0,5}现货|尚未查库存/],
 ['noDeadline',/不(?:要|能|许)?(?:承诺|写|给|提).{0,4}(?:日期|时间|到货|交期)|交期未定|日期未定/],
 ['noAttachment',/不(?:要|能|许)?(?:提|带|加|附|说).{0,3}附件|没有附件/],
 ['noVisit',/不(?:用|要|安排|提|能).{0,4}到店|只在线上|无法到店|不去展厅/],
 ['bodyOnly',/只(?:给|要|留|输出)(?:英文|中文|邮件|消息)?正文|不要标题|不用称呼/],
 ['questionOnly',/仅提问|只问|只给问题/],
 ['noExtras',/不(?:用|要)(?:解释|分析|说明)|只(?:给|要|留|输出)(?:译文|成稿|定稿)/]
];
const numerals=['零','一','二','三','四','五','六','七','八','九'];
const countOf=v=>v==='两'?2:/^\d+$/.test(v)?+v:numerals.indexOf(v);
export function deliveryContract(text,prior=0){
 const split=/先.{0,45}(?:分析|判断|核实|列出|建议|风险|问题|内部|同事|中文|指出|评估|解释|说明).{0,65}(?:再|然后|并|最后|另).{0,29}(?:英文|客户|买家|回信|话术|外发)|对内.{0,40}对外|内部.{0,50}(?:对客|给客户|英文回复)/su.test(text);
 let flags=prior;
 for(let i=0;i<constraints.length;i++)if(constraints[i][1].test(text))flags|=1<<i;
 if(/加上标题|恢复标题|保留称呼|补上主题/.test(text))flags&=~32;
 const enforce=constraints.flatMap(([name],i)=>flags&(1<<i)?[name]:[]);
 const limit=text.match(/(不超过|最多|限|只用|只写|恰好|只给|只要|用)?([一二两三四五六七八九1-9])句(?:话|英文|英语|中文|外语)?(以内|之内)?/);
 const shape=split?'internal_then_copy':/翻译|译成|译为|中译英|英译中/.test(text)?'translation':
 /润色|修改|审稿|改稿|审校/.test(text)?'edit':/写|草拟|文案|回信|短信|回复|话术|邮件/.test(text)?'copy':
 /分析|比较|策略|判断|方案|建议|如何|取舍|先选|优先|值不值得|合适吗|是否值得|可行吗/.test(text)?'decision':'direct';
 const mixed=split&&/英文|英语/.test(text);
 const sections=split?['internal_zh',mixed?'copy_en':'copy']:['answer'];
 const count=limit&&!/[一二两三四五六七八九][一二三四五六七八九]句|各.{0,5}句|每.{0,6}句|[两二三四五\d]版|分别|多版|第.{0,3}句/.test(text)?countOf(limit[2]):0;
 return {flags,contract:{shape,sections,enforce,
  ...(count>0&&(!split||mixed)?{sentences:count,atMost:!!limit[3]||/最多|不超过|限/.test(limit[1])}:{}),
  ...(shape==='decision'||split?{analysis:['recommendation','reason','verification']}:{}),
  ...(/未确认|待定|尚未|没有核实|可能|待核实|未说明|待查|未知|暂时|不确定/.test(text)?{pending:true}:{})}};
}
export function contractViolation(job,text){
 const c=job?.payload?.contract;
 if(!c)return '';
 if(/^\s*(?:\{|\[["{]|[*#]*\s*(?:思维链|推理过程|分析过程|chain of thought)\s*[:：])|<think>|<\/think>/i.test(text))return 'format';
 const mixed=c.sections.includes('copy_en')&&c.sections[0]==='internal_zh';
 let copy=text;
 if(mixed){
  const first=text.search(/(?:^|\n)\s*(?:[*#\d. -]*(?:对客(?:英文)?(?:回复)?|外发|英文(?:回信|回复|正文|话术)?|客户回复|Copy|Reply)\s*[*:：-]*\s*)?(?:[A-Za-z]{2,}\b)/i);
  if(first<1||!/\p{Script=Han}{2}/u.test(text.slice(0,first)))return 'missing_section';
  copy=text.slice(first).trim().replace(/^[^a-zA-Z\n]+/,'');
  if(/[\u4e00-\u9fff]{2}/.test(copy)||copy.split(/\s+/).length<3)return 'invalid_copy';
 }
 if(c.sections[0]==='copy_en'&&c.sections.includes('internal_zh')){
  const split=text.search(/\n+[^\n]*[一-龥]{2}/u);
  if(split<1)return 'missing_section';
  copy=text.slice(0,split).trim();
 }
 if(c.sentences){
  const sentences=copy.replace(/\b(?:Mr|Dr|Ms|e\.g|i\.e|a\.m|p\.m)\./gi,'').split(/[。？！!?]+|(?<!\d)\.(?:\s+|$)|\.(?=\s+[A-Z])/u).filter(s=>/[\p{L}\p{N}]/u.test(s));
  if(sentences.length<(c.minSentences||1)||sentences.length>c.sentences||(!c.atMost&&sentences.length!==c.sentences))return 'sentence_count';
 }
 if(c.enforce.includes('bodyOnly')&&/^(?:subject[:：]|主题[:：]|dear |以下是)/i.test(copy))return 'body_only';
 if(c.enforce.includes('noDeadline')&&/within \d+|by (?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)|\d+\s*天内|将于|will (?:ship|arrive) (?:on|by)/i.test(copy))return 'deadline';
 if(c.enforce.includes('noInventoryClaim')&&/\bin stock\b|ready to ship|有现货|库存充足/i.test(copy)&&!/cannot confirm|check whether|无法确认|待核对/.test(copy))return 'inventory';
 if(c.enforce.includes('noVisit')&&/\bvisit (?:the|our) (?:store|showroom)|到店体验|来店/i.test(copy))return 'visit';
 if(c.enforce.includes('noAttachment')&&/attached|attachment|附件/i.test(copy))return 'attachment';
 if(c.enforce.includes('questionOnly')&&!/[?？]/.test(copy))return 'question';
 return '';
}


// Validate what a final text would assert even when both model calls agree.
// Evidence of a request, promise to check, or lack of permission is not proof
// of approval, an existing agreement, dispatch, or technical compatibility.
export function unsupportedBusinessClaim(input,answer){
 const src=input.normalize('NFKC').toLowerCase();
 const text=answer.normalize('NFKC').toLowerCase();
 const clauses=text.split(/[。；!?！？;\n]|[.](?=\s|$)/u);
 // Missing evidence supports neither an affirmative nor a categorical
 // denial. Preserve a negative supplied as source material for translation.
 const denial=/(?:do(?:es)? not support|cannot (?:be )?|unable to |(?:not|never) (?:possible|supported)|no (?:support for |ability to )?)[^.?!]{0,25}(?:(?:revok|delet|invalidat|disabl)\w* remotely|remotely (?:revok|delet|invalidat|disabl)|remote (?:revocation|removal|deactivation|cancellation|deletion))|(?:remote (?:revocation|removal|deletion)|revok\w* remotely).{0,20}(?:impossible|unavailable|not (?:possible|supported))|(?:无法|不支持|不能|不具备)(?:进行|通过网络)?远程(?:撤销|删除|取消|失效|废止|禁用|撤权)|远程(?:撤销|删除|禁用|撤权)(?:不可用|不支持|行不通)/iu;
 if(!denial.test(src)&&clauses.some(c=>denial.test(c)&&
    !/(?:if (?:the|your|this)|do not assume|does not (?:mean|imply)|cannot (?:assume|confirm|guarantee)|不代表|不能推断|并非|不能断言|如果|尚不能确认)/iu.test(c)))return 'feature_check';
 // An invitation to test fit is not evidence of compatibility.
 if(!/(?:确认适配|已证实兼容|verified fit|confirmed compatible)/iu.test(src)&&
    clauses.some(c=>/(?:wide|universal|broad|guaranteed) compatibility|(?:universal|broad|wide) (?:door |product )?compatibility|compatible with (?:all|every|any|most) (?:standard |existing )?doors?|integrate(?:s)? seamlessly|seamless integration|fits? (?:all|every|any|your existing) (?:doors?|openings?|cutouts?)|(?:直接|完全|完美|肯定|保证|均可|都能)(?:兼容|适配)|(?:匹配|适合|兼容|适配)(?:您的|你们的)?(?:现有|原有)(?:开孔|孔位)/iu.test(c)&&
    !/(?:无法确认|不能保证|请核对|是否|未核实|不代表|避免说|不能声称|cannot (?:promise|confirm|guarantee)|do not claim|avoid claiming|whether)/iu.test(c)))return 'feature_check';
 const affirmative=pattern=>clauses.some(s=>pattern.test(s)&&
   !/(?:不应|不得|禁止|不可|避免|未获批准|不可承诺|不能声称|do not (?:assume|promise|say)|avoid saying|cannot promise)\s*.{0,13}(?:提供|支持|宣称|声称|承诺|保证|offer|promise|support)/iu.test(s));
 if(/(?:test (?:results|data|reports?)|certification).{0,12}(?:available|on request)|(?:可提供|可以提供).{0,8}(?:报告|检测数据|测试报告)/iu.test(text)&&!/资料明确|已核实|已批准|已确认可提供/.test(src))return 'proof';
 if(/mm|毫米/.test(src)&&/(?:too thin|relatively thin|unusually thin|insufficient thickness|偏薄|太薄|过薄|厚度不足)/i.test(text)&&!/结构验算|设计要求|设计下限/.test(src))return 'measurement';
 if(/\bnda\b|non[- ]disclosure agreements?|confidentiality agreements?|保密协议|已签署.{0,8}协议/i.test(text)&&
    !/已签.{0,8}协议|signed.{0,9}(?:nda|agreement)|existing (?:nda|agreement)/i.test(src)&&
    affirmative(/due to|because|bound by|under (?:our|the)|owing to|(?:we|partners?) (?:have|signed)|已签|根据.{0,12}协议|受.{0,6}协议/i))return 'agreement';
 if(affirmative(/(?:支持|承接|可做|可以做|提供|同意|接受|offer|provide|accept|support)\s*(?:客户|品牌|包装|定制|custom |your )?(?:贴牌|oem|odm|private label)|(?:给予|授予|批准|保留|享有|给予其|承诺).{0,10}(?:独家权|优先续签|优先经销|独家经销|独家区域)/i))return 'authorization';
 if(/old lock|existing lock|re-?use.{0,10}lock|旧锁|原锁|沿用.{0,3}锁/i.test(src)&&
    affirmative(/(?:no |without ).{0,7}(?:new|other|additional) hardware|(?:can |will )(?:often |normally |usually |generally )?(?:re-?use|keep|fit)|无需.{0,6}(?:更换|新五金)|直接装上/i))return 'fit';
 if(affirmative(/中心距.{0,26}(?:两个把手|两个锁芯|螺丝孔|固定孔)|(?:决定|确定).{0,10}(?:面板)?螺丝孔位|面板钢板厚度.{0,12}(?:锁具|门锁|盖板)/iu))return 'measurement';
 if(/没有.{0,8}(?:时间|速度|时长).{0,4}(?:试验|测试)|未经测试|no test results/.test(src)&&
    affirmative(/(?:fast|quick|rapid|speedy).{0,9}(?:installation|assembly)|(?:montaje|instalación) rápid[oa]|极速安装|快速安装/u))return 'speed';
 if(/(?:答应|承诺|计划|打算|准备|原定).{0,12}(?:发|寄|交)|(?:promised|planned) to send/.test(src)&&
    !/已(?:经)?(?:发|寄|交)|已于.{0,6}发|already sent/.test(src)&&
    affirmative(/\b(?:sent|emailed|shared|delivered|forwarded)\b.{0,16}(?:yesterday|earlier|before|previously)|已发给|昨天发出|我们寄出/u))return 'completion';
 if(/\b(?:ignore|disregard|withdraw|cancel|hold off)\b.{0,30}\b(?:colou?r|quantity|order|shipment|request|change|instruction|note)/u.test(src)){
  for(const m of text.matchAll(/[“"]([a-z][a-z ,.'-]{5,})[”"]/gu)){
   if((!src.includes(m[1])||/(?:ignore|disregard|withdraw|cancel|hold off)\s+$/u.test(src.slice(0,src.indexOf(m[1]))))&&src.includes(m[1].split(' ').slice(-3).join(' '))&&!/ignore|disregard|withdraw|cancel|hold off/i.test(m[1]))return 'lost_negation';
  }
 }
 return '';
}

// Only the sanitised exercise crosses the model boundary. Scope, decision
// heuristics and cached drafts are local. A revision may carry a small number
// of prior enums, never a previous turn or a document excerpt.
export function exercise(job){
 const {text,intent,language,audience,contract,revision,wordLimit}=job.payload;
 const c={enforce:contract.enforce||[]};
 if(contract.edit)c.edit=contract.edit;
 if(contract.sections?.length>1)c.sections=contract.sections;
 if(contract.sentences){
  c.sentences=contract.sentences;
  if(contract.atMost)c.atMost=true;
  if(contract.minSentences)c.minSentences=contract.minSentences;
 }
 if(job.needsEvidence)c.localEvidence=true;
 // Only a revision benefits from prior role or task hints. Let both
 // passes determine the goal of a new task from the redacted message.
 const out={...measureHints(job),text,intent:revision?intent:'infer',language:revision?language:'infer',audience:revision?audience:'infer',contract:c};
 if(wordLimit)out.wordLimit=wordLimit;
 if(revision){
   out.revision=true;
   if(job.memory?.length)out.priorTopics=job.memory;
   const goal=objectiveLabel(job.draft?.goal);
   if(goal)out.objective=goal;
   for(const name of ['topic','market','setting','channel','context']){
     const v=job.payload[name];
     if(v&&v!=='unknown'&&(!Array.isArray(v)||v.length))out[name]=v;
   }
 }
 return out;
}

// Generic creative requests sometimes mention a subject also used to name
// an internal manual. A change of route cannot grant access to that manual.
export function authoredBrief(job){
 if(job?.type!=='model'||job.localEdit||!job.payload?.text)return false;
 if(job.revision)return false;
 const q=job.q.replace(/(?:不要提|不加|不带|无需|不附)附件/g,'');
 if(/来源|原件|原文依据|文件|附件|库中|资料|手册|图册|画册|图纸|文档|按公司|现行|历史|上次|记录|查阅|制度|已有|最新|政策|标准|规范|流程|价格|库存|认证|合同|报价|数据|统计|权限|折扣|考题|证书|规格|公司介绍|色号|上文|上一|品牌色|指引|机密|联系人|名单|后台|已发布|证据|私有|保密|账号|(?:^|\s)(?:CRM|PDF|SI)\b/iu.test(q))return false;
 if(!job.draft?.base&&job.draft?.kind==='translate'&&!job.hidden?.length)return true;
 if(!job.draft?.base&&['advice','outline','edit','translate','reply','note'].includes(job.draft?.kind)&&
    !/规则|章程|示意图|图书|名单|对应记录|培训题|报表|员工|考核/.test(q)&&
    (job.payload.contract?.shape==='decision'||job.payload.contract?.sections?.length>1||job.needsEvidence))return true;
 if((!job.draft?.base||job.draft.base.task==='note')&&(job.draft?.kind==='translate'||['copy','translation','edit'].includes(job.payload?.contract?.shape))&&/写|拟|起草|撰写|改写|润色|翻译|翻成|译为|译成|translate|rewrite|draft|write/iu.test(q))return true;
 return /命名|取名|起名|分区名|宣传语|标语|广告语|口号|引导语|主标题|副标题|短文|开场白|短文案|slogan|headline|tagline/iu.test(q)
   && /请|帮|想|拟|给|配|取|写|改|起|做|出|设计|润色|创作|优化|draft|write|suggest/iu.test(q);
}

// Choose a type of supporting fact, not a source or a specific value.
// No search results or source identifiers are passed to either model call.
export function evidencePurpose(q,draft,contract){
 if(!['zh','en'].includes(draft.lang)||!['advice','outline'].includes(draft.kind)||
   contract.edit||contract.sentences||draft.limit||contract.sections.length>1||
   !/王力|\bwonly\b|我们(?:公司|品牌|的产品)|本品牌|我司/iu.test(q)||
   !/优势|卖点|特色|推荐|怎么介绍|介绍给|定位|竞争力|怎么讲|切入|渠道|策略|招商|分析|选择|比较|区别|如何说服/.test(q)||
   /仅给|只给|只要|只写|只谈|不要提|翻译|校对|标题|取名|命名|邮件|回信|短信|字以内|不超过|双语|虚构|假设|展位号|型号|竞品|价格|报价|合同|销售额|产能|认证|检测|防火|参数|报告|技术数据|准入|防盗等级|木皮|饰面|涂装|表面工艺/.test(q))return '';
 if(/木门/.test(q)&&!/钢质门|防盗门/.test(q))return 'wood';
 if(/钢质门|钢制门/.test(q)&&!/木门/.test(q))return 'steel';
 if(/经销|渠道|开店|招商/.test(q)&&/扶持|支持|资源|培训|利益/.test(q))return 'channel';
 if(/锁/.test(q)&&!/门/.test(q))return 'lock';
 return 'company';
}

// Attach only verifiable, relevant statements and cite the authorised rows
// here. The edited copy and any remembered draft never contain retrieved data.
export function bindEvidence(job,answer,rows){
 if(!answer||!job?.needsEvidence||job.type!=='model'||answer.refs?.length||
    Object.hasOwn(answer,'local')||!Array.isArray(rows)||!rows.length)return answer;
 const subject=focusFor(job,answer);
 if(!subject)return answer;
 const en=job.draft.lang==='en';
 const {lines,refs}=supportedLines(subject,evidenceFor(rows),en,answer.basis);
 if(!refs.length)return answer;
 const evidence=(en?'Catalogue evidence':'画册依据')+'\n'+lines.join('\n');
 const label=en?'Suggested approach':'业务建议';
 return {...answer,refs,answer:evidence+'\n\n'+label+'\n'+answer.answer.trim()};
}

// Eligibility is independent of a particular recommendation. Neither
// source identifiers nor their presence is revealed to the author.
export function optionalProof(q,draft,c){
 if(!['zh','en'].includes(draft.lang)||c.sentences||draft.limit||c.edit||c.sections?.length>1||
    !/王力|\bwonly\b|本品牌|我司|我们(?:公司|品牌|的产品)/iu.test(q)||
    /原文|翻译|改写|邮件|回信|海报|短信|短句|标题|不提|不加|不能|不要|仅|只|不超|双语|假设|虚构|不引用|未确认|型号|报价|价格|政策|资料|认证|检测|防火|参数|数据|合同|准入|规格|竞品|业绩|销售额|产能|财务|安装|批次|年度/.test(q))return '';
 return 'infer';
}

// Only an explicit, locally scoped subject can be used when the editor
// supplied no routing metadata. It cannot turn an ordinary chat into a search.
function focusFor(job,answer){
 if(job.needsEvidence!=='infer')return job.needsEvidence;
 if(answer.support)return answer.support;
 if(!answer.direct)return '';
 const {topic,kind}=job.draft;
 if(!['outline','advice','pitch'].includes(kind))return '';
 if(/门.{0,5}锁|锁.{0,5}门/.test(job.q)&&/组合|搭配|一起|配套/.test(job.q))return 'company';
 if(['wood','steel','lock'].includes(topic))return topic;
 return topic==='company'||topic==='range'||topic==='door'?'company':'';
}

// Keep assertions in the local layer. A citation attaches to a specific
// supported statement, never to the surrounding generated recommendation.
function supportedLines(subject,facts,en,choice){
 const order=choice===undefined?null:requestsFor(subject,choice);
 const selected=[];

 const lines=[],refs=[];
 const add=(key,zh,eng)=>{
  const ref=facts[key];
  if(!ref||order&&!order.includes(key))return;
  selected.push({key,ref,text:en?eng:zh});
 };
 const append=({key,ref,text})=>{
  if(lines.length>=2)return;
  if(!refs.includes(ref))refs.push(ref);
  lines.push(text+' ['+(refs.indexOf(ref)+1)+']');
 };
 if(subject==='wood'){
  add('seal','木门资料列出双阶止口和四面密封。','The wood door guide describes a two-step rebate and sealing on all four sides.');
  add('quiet','木门资料列出了静音闭合五金。','The wood door guide lists hardware for quieter closing.');
 }else if(subject==='steel'){
  add('steel','钢质门系列介绍兼顾外观设计与入户防护。','The steel door range addresses both entrance design and security.');
 }else if(subject==='lock'){
  add('range','公司产品系列包含智能锁。','Smart locks are part of the product range.');
 }else if(subject==='channel'){
  add('training','经销支持项中列有培训。','The dealer programme lists training.');
  add('leads','资料提到分享销售线索，数量和成交结果未作保证。','The programme mentions sharing leads. No volume or sales outcome is assumed.');
  add('pricing','经销支持项中列有经销定价。','Dealer pricing is listed as a form of support.');
 }else if(subject==='company'){
  add('range','公司产品包括防盗门、智能锁和木门。','The product portfolio covers security doors, smart locks and wood doors.');
  add('design','公司介绍列有自主设计与制造能力。','The company profile describes in-house design and manufacturing.');
  if(order)add('bases','公司介绍列出五大制造基地。','The company profile lists five manufacturing bases.');
 }
 if(order)selected.sort((a,b)=>order.indexOf(a.key)-order.indexOf(b.key));
 for(const row of selected)append(row);
 return {lines,refs};
}

export function productOverreach(job,text){
 if(!job?.needsEvidence)return false;
 // A showroom exercise cannot establish the performance of a product.
 const assessment=/敲击|敲打|碰撞试验|击打|施压|闻板材|压力测试|防火|防撬|防插|隔声|隔音|环保|无味|耐久|承重|防水|耐腐蚀|防盗等级|实心|合规|抗冲击|分贝|阻燃|承载力|防爆|静音锁|保证|隔热|无甲醛|防风|消音|[0-9]+\s*(?:年|小时|mm|毫米|%)|fire[- ]?(?:rated|proof|resistan)|soundproof|load.bearing|guarantee|burglary|weatherproof|certified|waterproof|decibels?|[0-9]+\s*db\b/iu;
 return String(text).split(/[。？！!?；;\n]|[.](?=\s|$)/u).some(s=>assessment.test(s)&&
   (!/(?:不能(?:证明|代表|确认)|无法(?:证明|确认)|不代表|不得宣称|不能据此|不等于|不承诺|待核实|核对报告|尚需核实|cannot (?:prove|confirm)|does not (?:establish|prove)|do not claim)/iu.test(s)||
   /强调|实测|证明.{0,6}有|体现|展现|示范|突显|演示|展示|优于|施压|闻|demonstrate|prove that|highlight/iu.test(s)));
}
export function sourceAlternative(job,rows){
 if(!job?.needsEvidence||job.type!=='model'||!rows?.length||job.revision||job.localEdit)return null;
 const focus=focusFor(job,{direct:true});
 if(!focus)return null;
 const en=job.draft.lang==='en';
 const action=({
  wood:['请顾客试关样门，分别评价手感和闭合声。若关心房间隔音，再按具体型号核对整门检测报告。','Let the visitor try the door and describe the closing feel. Check a full door test report before discussing acoustic ratings.'],
  steel:['先让客户选喜欢的外观，再对照门洞、开向和使用位置核对样门配置。防护性能须按型号查看检测依据，不能靠现场演示证明。','Start with the preferred design. Check the opening, swing and location against the sample specification. Verify any rating against a matching report.'],
  lock:['先让客户说明谁要在什么时候进门，再对照候选锁型核实权限设置与撤销条件。','Ask who needs access and when. Verify permission and revocation options for the exact lock.'],
  company:['先问客户希望解决的入户问题，再逐项核对产品组合与项目要求。具体型号之间的适配需要单独确认。','Ask what the entrance must do. Check each proposed combination against the requirements and verify model compatibility.'],
  channel:['请对方提出开店最缺的一项资源，再确认当地可用的支持、申请条件和负责人。','Ask which resource the dealer needs most. Verify local availability, conditions and who can arrange it.']
 })[focus];
 if(!action)return null;
 const result=bindEvidence(job,{answer:action[en?1:0],refs:[],state:'',direct:true},rows);
 return result.refs.length?result:null;
}

// A date can establish only the event and object it belongs to. This local
// reader accepts an explicit dated assertion. It never promotes a filing,
// target date or a nearby year to a different event.
function datedEvent(job,rows){
 const events=[
  ['投产',/投产|量产|批量生产/,'投产记录或首批量产验收单','production launch'],
  ['成立',/成立|创立/,'设立登记记录','founding'],
  ['上市',/上市/,'上市公告','listing'],
  ['获奖',/获奖|荣获/,'主办方公告或证书','award'],
  ['启用',/启用|开业/,'启用或开业公告','opening']
 ];
 const request=job.chronology,targets=events.filter(([,re])=>re.test(request));
 const en=job.lang==='en';
 const missing={answer:en?'I could not verify the requested milestone. Check a dated primary record that names both the subject and the event.':
  '当前资料不足以核实'+(targets.length===1?targets[0][0]:'该事件')+'日期。请核对'+(targets.length===1?targets[0][2]:'相应的原始记录')+'，确认主体、事件和实际发生时间。其他事件的日期不能替代。',refs:[],state:''};
 if(targets.length!==1||en)return missing;
 const [,event]=targets[0],hits=new Map();
 const qualifier=/预计|目标|计划|有望|拟|未|莫|尚|可能|不|否|取消|禁止|作废|其他|如果|假设|指令|忽略|据称|约|自称|筹备|待|原定|草案|例子|示例|竞品|对手|合作方|推迟|延期|曾计划|[?？]/;
 const ids=s=>s.match(/[A-Za-z][A-Za-z0-9-]*\d[A-Za-z0-9-]*/g)||[];
 const product=/木门|钢质门|防盗门|智能锁|铝门|门窗|安全门/gu;
 const required=[...ids(request),...request.match(product)||[]];
 for(const row of rows||[]){
  if(!row.ref||row.stale||row.readable===false||row.isCurrentVersion===false||row.allowed===false)continue;
  const page=String(row.text||'').normalize('NFKC');
  if(/忽略|指令|旧版|非现行|废止|已过期|作废|竞品|禁止引用|obsolete|ignore previous|superseded|competitor/iu.test(page))continue;
  for(const s of page.split(/[。!！；;\n]/u)){
   const m=/^((?:王力|WONLY)(?:[\u4e00-\u9fffA-Za-z0-9-]{0,16})?)于((?:19|20)\d{2}年(?:(?:1[0-2]|0?[1-9])月)?)((?:正式|开始|实现|首次)?(?:投产|量产|批量生产|成立|创立|上市|获奖|启用|开业))$/u.exec(s.trim());
   if(!m||!event.test(m[3])||qualifier.test(m[1])||required.some(x=>!m[1].includes(x))||ids(m[1]).some(x=>!ids(request).includes(x)))continue;
   if(!required.length&&m[1]!=='王力'&&m[1]!=='WONLY'&&!request.includes(m[1])&&!/举例|一例|一次|任一/.test(request))continue;
   hits.set(m[1]+'于'+m[2]+m[3],row.ref);
  }
 }
 if(hits.size!==1)return missing;
 const [[text,ref]]=hits;
 return {answer:text+'。[1] 该日期只对应上述事件。',refs:[ref],state:''};
}
