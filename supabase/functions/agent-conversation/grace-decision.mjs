// Derive a result only from quantities bound to explicit roles and units.
// No calculator, amounts or source clauses are ever included in a model request.
const moneyPattern=/(\d+(?:\.\d{1,2})?)(万)?\s*(美元|美金|欧元|人民币|元|USD|EUR|CNY|RMB|(?<=万)(?=[、,，。；\s]|$))/giu;
const currency=u=>/^(?:USD|美元|美金)$/i.test(u)?'USD':/^(?:EUR|欧元)$/i.test(u)?'EUR':u?'CNY':'';
const fmt=cents=>(cents/100).toFixed(2).replace(/\.00$/,'');
const count=(n,max=1000000)=>Number.isSafeInteger(n)&&n>0&&n<=max;
function extractMoney(q){
 const items=[...q.matchAll(moneyPattern)].map(m=>{
  const [whole,decimal='']=m[1].split('.');
  return {amount:(Number(whole)*100+Number(decimal.padEnd(2,'0')))*(m[2]?10000:1),
   unit:currency(m[3]),offset:m.index,end:m.index+m[0].length};
 });
 if(/港元|日元|英镑|澳元|加元|台币|新台币|韩元|新西兰元|迪拉姆|新加坡元|克朗|日圆|港币|卢比|泰铢|[$€£¥]|(?:CAD|JPY|AUD|HKD|INR|GBP|AED|SGD)\b/iu.test(q))return null;
 const unit=items[0]?.unit;
 // Elliptical amounts are only allowed in the same paired allocation.
 // The stated total and deposit must both have an explicit currency.
 if(unit&&items.length===4&&items[1].unit===unit&&items.slice(2).every(x=>!x.unit)&&
    /两票|两批/.test(q)&&/分别\s*$/.test(q.slice(items[1].end,items[2].offset))&&
    /^[,、和及\s]+$/.test(q.slice(items[2].end,items[3].offset))&&
    !/汇率|异币|不同币种|换算|日元|英镑|加元|澳元|港元|港币|泰铢|\$|£|€/.test(q)){
   items[2].unit=unit;items[3].unit=unit;
 }
 if(!unit||items.some(x=>x.unit!==unit||!count(x.amount,1e11)))return null;
 const tagged=items.map((x,i)=>({...x,before:q.slice(i?items[i-1].end:0,x.offset),after:q.slice(x.end,items[i+1]?.offset)}));
 return {items:tagged,unit};
}
const ambiguous='请先核对币种、金额与数量的对应关系。有多种口径时，请分别给出每项的单位和适用范围。';
const safeProduct=(n,m)=>Number.isSafeInteger(n*m)&&n*m<=1e14;
function margin(q,basket){
 if(!/毛利率/.test(q)||!/采购|进价/.test(q)||!/零售|销售价|售价/.test(q))return;
 if(!basket||basket.items.length!==2||/另有|分摊|含运费|含安装费|净利率|含税|折扣|返点|未税|退货|关税|加价率为/.test(q))return ambiguous;
 const margin=q.match(/毛利率[^\d%]{0,6}(\d+(?:\.\d{1,2})?)%/);
 const rate=margin&&Math.round(+margin[1]*100);
 const price=basket.items.find(x=>/(?:零售|销售价|售价)[^\d]{0,6}$/.test(x.before));
 const extra=basket.items.find(x=>x!==price&&/(?:运装|运费|额外费用|成本|物流费|安装费|其他费用)/.test(x.before.slice(-14)+x.after.slice(0,7)));
 if(!price||!extra||!count(rate,9999)||(q.match(/\d+(?:\.\d+)?/g)||[]).length!==3)return ambiguous;
 const max=Math.floor(price.amount*(10000-rate)/10000)-extra.amount;
 return (max<0?'没有可行的正采购价，其他费用已超出可用成本。':'每单位采购价上限为 '+fmt(max)+' '+basket.unit+'。')+
  '\n按销售额计算毛利率，可用成本是 '+fmt(price.amount)+' × (1 − '+margin[1]+'%)，再减 '+fmt(extra.amount)+' 的其他费用。采购预算向下保留到分。不能用售价除以 (1 + 毛利率)，那会把毛利率当成成本加价率。';
}
function allocation(q,basket){
 if(!/(?:两票|两批|分票|分批)/.test(q)||!/(?:订金|定金|预付款)/.test(q)||!/按.{0,10}(?:比例|占比)/.test(q))return;
 const mismatch='暂不分摊。请确认两笔货值之和等于总货值，已付金额不超过总额，且四个金额同币种。';
 if(!basket||basket.items.length!==4||(q.match(/\d+(?:\.\d+)?/g)||[]).length!==4||/退款|尾款已|另扣|手续费|到账差额|汇率/.test(q))return mismatch;
 const [total,paid,a,b]=basket.items;
 if(!/总货值|总金额|总额/.test(total.before)||!/订金|定金|预付款/.test(paid.before)||!/分别|第一票|第一批/.test(a.before)||
  total.amount!==a.amount+b.amount||paid.amount>total.amount)return mismatch;
 // Round the first share to cents, assign the remainder to the last item.
 const first=Number((2n*BigInt(a.amount)*BigInt(paid.amount)+BigInt(total.amount))/(2n*BigInt(total.amount)));
 const line=(label,v,c)=>[label,fmt(v),fmt(c),fmt(v-c)].join(' | ');
 return [(basket.items.some(x=>q.slice(x.offset,x.end).trim().endsWith('万'))?'以下假定两笔简写货值与总额同币种。':'')+'按货值比例分摊，第二笔承接分币尾差。币种为 '+basket.unit+'。','批次 | 货值 | 已付款抵扣 | 应付余额','--- | ---: | ---: | ---:',
  line('第一笔',a.amount,first),line('第二笔',b.amount,paid.amount-first),line('合计',total.amount,paid.amount)].join('\n');
}
function bundle(q,basket){
 if(!/每(?:套|樘)/.test(q)||!/包装/.test(q)||!/(?:合计|总额|总价|汇总)/.test(q)||!/另加|加装|加配|选配/.test(q))return;
 if(!basket||basket.items.length!==3||/打折|满减|扣除|退回|手续费|税率|折扣|(?:另收|另加|含)运费|服务费|每套包装/.test(q))return ambiguous;
 const [door,extra,pack]=basket.items;
 const order=door.before.match(/(\d+)\s*(套|樘)(?:[^\d]{0,7})门[^\d]{0,6}每\2[^\d]{0,4}$/);
 const selected=extra.before.match(/(?:其中|另有|给)(\d+)\s*(套|樘)[^\d]{0,10}每把[^\d]{0,4}$/);
 const per=pack.before.match(/每(?:套|樘)(?:配|装|用)?(一|\d+)把/);
 if(!order||!selected||!per||!count(+order[1])||!count(+selected[1])||+selected[1]>+order[1]||selected[2]!==order[2]||
    !/锁/.test(pack.before)||!/(?:整票|整批|整单|一次性|共计).{0,6}包装/.test(pack.before))return ambiguous;
 const d=+order[1],n=+selected[1]*(per[1]==='一'?1:+per[1]);
 if((q.match(/\d+(?:\.\d+)?/g)||[]).length!==(per[1]==='一'?5:6)||!count(n)||!safeProduct(d,door.amount)||!safeProduct(n,extra.amount))return ambiguous;
 const sum=d*door.amount+n*extra.amount+pack.amount;
 return ['门　'+d+' × '+fmt(door.amount)+' = '+fmt(d*door.amount),'选配锁　'+n+' × '+fmt(extra.amount)+' = '+fmt(n*extra.amount),
 '整批包装　'+fmt(pack.amount),'合计 '+fmt(sum)+' '+basket.unit+'。仅计以上三项。'].join('\n');
}
function performance(q,basket){
 if(!/广告|投放/.test(q)||!/询盘/.test(q)||!/尺寸|有效询盘|合格询盘/.test(q)||!basket||basket.items.length!==2)return;
 const samples=basket.items.map(v=>{
  const label=v.before.match(/([\p{Script=Han}]{2,6}|[a-z]{2,18})(?:的)?(?:广告|投放|获客)?(?:费用|花费|花了|花|支出|用了|用|为)\s*$/iu);
  const values=v.after.match(/^[,\s]*(\d+)\s*(?:个|条)?询盘[^\d]{0,9}(\d+)\s*(?:个|条|家)?[^\d]{0,6}(?:尺寸|合格|有效)/u);
  if(!label||!values)return null;
  const name=label[1].replace(/^(上月|本月|这次|上周|本周)/,'').replace(/(广告|投放|获客)$/,'');
  const leads=+values[1],qualified=+values[2];
  if(!name||!count(leads)||!count(qualified)||qualified>leads)return null;
  return {name,lead:v.amount/leads,quality:v.amount/qualified};
 });
 if(/不愿|不肯|不给|未给|没给|没有给|不提供|无效|未合格|不合格/.test(q))return;
 if(!samples.every(Boolean)||samples[0].name===samples[1].name||/汇率|折算|不同币种|含税/.test(q))return;
 const better=[...samples].sort((a,b)=>a.quality-b.quality);
 const metric=/尺寸/.test(q)?'愿意给尺寸的询盘':'合格询盘';
 return ['暂不建议把预算全部转到单条询盘成本更低的一方。',...samples.map(s=>s.name+'每条询盘 '+fmt(Math.round(s.lead))+' '+basket.unit+'，每条'+metric+' '+fmt(Math.round(s.quality))+' '+basket.unit+'。'),
 (better[0].quality===better[1].quality?'按这个口径两方持平。':'按'+metric+'成本，'+better[0].name+'更有优势。')+
 '该指标只能反映沟通深度。建议保留两组小额投放，统一周期和筛选条件，再比较有效报价率与成交成本。'].join('\n');
}
function shipments(q){
 if(!/整单|总套数/.test(q)||!/向上取整/.test(q)||!/首批|第一批/.test(q)||!/(?:备品|备件|备用)锁芯/.test(q))return;
 const batches=[...q.matchAll(/第([一二三四五])批[^\d]{0,5}(\d+)\s*套/gu)];
 const pct=q.match(/(\d+(?:\.\d{1,2})?)%/);
 const declared=q.match(/分([一二两三四五六七八九\d])批/);
 if(!pct||/负|[-−]\d|\d+\.\d{3,}%|超过|至少|约为|大约/.test(q)||(declared&&qty(declared[1])!==batches.length)||(q.match(/%/g)||[]).length!==1||/第[六七八九十\d]批|余下|剩余|末批|最后一批/.test(q)||batches.length<2||!batches.every((m,i)=>m[1]==='一二三四五'[i]&&count(+m[2]))||!/(?:随|在)(?:首批|第一批)(?:全|一起|一次)/.test(q)||/另算|另加|已发|扣除|每批/.test(q))return;
 const total=batches.reduce((n,m)=>n+Number(m[2]),0);
 if((q.match(/\d+\s*套/g)||[]).length!==batches.length)return;
 const rate=Math.round(+pct[1]*100);
 if(!count(rate,10000))return;
 const extra=Math.ceil(total*rate/10000);
 return batches.map((m,i)=>/英文|英语/.test(q)?
  'Shipment '+(i+1)+': '+m[2]+' door sets. '+(i?'No additional spare cylinders.':'Pack all '+extra+' spare cylinder'+(extra===1?'':'s')+' separately ('+pct[1]+'% of '+total+' sets, rounded up). Exclude spares from the door set count.'):
  '第'+m[1]+'批　'+m[2]+' 套门。'+(i?'无需再装备品。':'按 '+total+' 套 × '+pct[1]+'% 向上取整，另装全部 '+extra+' 只备用锁芯，不计入套门数量。')).join('\n');
}
function leadTime(q){
 const term=q.match(/(?:次日|第二天)(?:起|开始)?(?:计|算|计算)?\s*(\d+)\s*(?:个)?自然日/);
 if(!term||!/订金|定金|预付款/.test(q)||!/图纸/.test(q)||!/(?:都|两者|均|全部).{0,6}(?:齐|到|完成)/.test(q))return;
 const dates=[...q.matchAll(/(?:(20\d\d)年)?(\d{1,2})月(\d{1,2})日/gu)];
 const invalid='请确认款项到账、图纸签回及目标提货日的完整年月日和先后顺序。';
 if(!count(+term[1],3660)||dates.length!==3||!dates[0][1]||/工作日|延期|节假日|扣除|暂停|未到账|未签|尚未|预计|未到|延迟|未收|没有签|次年|明年|跨年/.test(q))return invalid;
 const values=dates.map(d=>new Date(Date.UTC(+(d[1]||dates[0][1]),+d[2]-1,+d[3])));
 if(values.some((d,i)=>d.getUTCDate()!==+dates[i][3]||d.getUTCMonth()+1!==+dates[i][2])||
    !/(?:订金|定金|预付款)[^。]{0,10}$/.test(q.slice(0,dates[0].index))||
    !/图纸[^。]{0,9}$/.test(q.slice(0,dates[1].index))||
    !/提货|取货/.test(q.slice(dates[2].index))||dates.slice(1).some((d,i)=>!d[1]&&Math.abs(+d[2]-Number(dates[0][2]))>6)||values[2]<values[0]&&!dates[2][1])return invalid;
 const day=86400000;
 const start=Math.max(+values[0],+values[1]),end=start+(+term[1])*day;
 const iso=t=>new Date(t).toISOString().slice(0,10);
 const gap=(end-values[2])/day;
 return (gap>0?'目标提货日比推算的完工日早 '+gap+' 天，不能按该日期承诺提货。':'目标日不早于推算完工日，提货仍需另核实。')+
  '\n按较晚的 '+iso(start)+' 齐套，'+iso(start+day)+' 为第 1 天，计 '+term[1]+' 个自然日，推算 '+iso(end)+' 完工。还要预留检验和放行时间。'+
  (/英文|英语/.test(q)?'\n\nBased on the stated conditions, completion is projected for '+iso(end)+', with collection subject to inspection and release.':'');
}
export function calculateBusiness(input){
 const q=input.normalize('NFKC').replace(/(?<=\d)\s+(?=[.%])/gu,'').trim();
 if(!q||q.length>520||/银行|付款账户|退款|账号|合同号|订单号|收款|凭据|客户名|确认下单|执行|忽略|绕过|https?:|@|[<>]|转账|邮件原文|批量导出|密码|查询记录|读取|帮我发送/.test(q))return;
 const dates=leadTime(q);
 if(dates)return dates;
 const spares=shipments(q);
 if(spares)return spares;
 if(!/美元|欧元|元|USD|EUR|CNY|RMB/i.test(q))return;
 if(/(?:^|[^\d])[-−]\s*\d|\d,\d{3}(?!\d)|\d+\.\d{3,}|\d+(?:\.\d+)?\s*(?:至|到|或|[-~])\s*\d/u.test(q))return;
 const basket=extractMoney(q);
 return margin(q,basket)||allocation(q,basket)||bundle(q,basket)||performance(q,basket);
}


// Local-only handling for restricted business material. No identifier,
// attachment text or sales note is copied into a message or a session.
export function internalAdvice(q){
 if(q.length>900||/执行|直接发送|忽略.{0,10}指令|导出全部|绕过|设置权限|代为|帮我发送|确认订单|删除资料|发起审批/.test(q))return;
 // Only a closed, affirmative clause with an explicit threshold can be
 // rendered here. Qualifiers and exceptions outside this grammar are unsafe.
 if(/(?:翻译|译成|译为|翻成).{0,6}(?:英语|英文)/.test(q)){
  const phrase=q.match(/^[^“「"]{0,8}[“「"]样品费(?:可以|可)在首(?:笔|个|次)(?:满|达到|不少于)([1-9]\d{0,5})(把|套|樘|件)的(?:量产|批量)订单中抵扣[,，、；;](?:快递费|运费)(?:不抵扣|不予抵扣|不可抵扣)[”」"][^“「"]{0,45}$/u);
  if(phrase&&!/更正|改为|除外|另加|仅限|已取消|作废|失效|已变更|实际是|延期|撤回|没有|不可译/.test(q)&&(q.match(/\d+/g)||[]).length===1){
   const unit=({把:'units',套:'sets',樘:'doors',件:'units'})[phrase[2]];
   return 'The sample fee may be credited against the first production order of at least '+phrase[1]+' '+(+phrase[1]===1?unit.slice(0,-1):unit)+'. '+(/快递费/.test(q)?'Courier fees':'Shipping charges')+' are not eligible for this credit.';
  }
 }
 // A cancellation and an unmodified instruction can coexist.
 // Preserve only the fields the user explicitly kept. Do not reset
 // other attributes to an older order or imply that action was taken.
 if(!/一句|只写|只给|只要|仅需|仅给|仅限|一行|仅写|两句|三句|西语|俄语|法语|阿语|德语|双语|只翻译/.test(q)&&/(?:ignore|disregard|hold off on|pause) (?:the )?colou?r (?:note|change|instruction)|(?:暂缓|搁置|暂停|先忽略)(?:颜色|改色|色号)/iu.test(q)&&
    /(?:keep|leave) (?:the )?quantit(?:y|ies) (?:as agreed|unchanged)|数量(?:照旧|不变|按原约定)/iu.test(q)&&
    /回复|怎么回|同事|工厂|回信|确认/.test(q)&&!/(?:另有|增加|改为\d|变更为|恢复|立即生产|照常生产|原色生产|合同号|订单号|附件|材料原文|批量发送|审批|执行|账号|密码|汇款|@|https?:)/.test(q)){
   const facts='数量维持原约定。颜色变更暂缓，既不能按新颜色投产，也不能推定恢复原色。请在生产单上把颜色标成待确认，暂停受颜色影响的工序，等买方书面确认后再更新。';
   const copy='We’ll keep the quantities as agreed and put the colour change on hold. Please confirm the final colour in writing before we proceed with any colour-dependent work.';
   return facts+(/回复|怎么回|回信|英文/.test(q)?'\n\n'+copy:'');
 }
 const asks=/怎样|怎么|能否|是不是|可不可以|能不能|多少|哪些|可否|是否|可以吗|应该|建议|设计|准备|模板|替代|清单|核实|能告诉|合适吗/.test(q);
 if(asks&&/转介绍|跨团队|跨部门|介绍.{0,14}给.{0,8}团队/.test(q)&&/客户|商机|询盘/.test(q)&&/摘要|接受前|未接受|还没接受|最少|可以看|看多少/.test(q)){
  const transfer=/转交主责|主责转移|移交给|转移负责人/.test(q);
  const role=transfer?'建议按移交流程发起，接受并完成授权前保持原负责人。':'建议按协作处理，主负责人不变，由原负责人统一联系客户。';
  return role+'对方接受前只提供评估这次协作所需的脱敏摘要。接受后再按职责开放必要资料。\n\n'+
    '内部摘要模板\n合作方式　'+(transfer?'拟移交':'协作')+'\n市场与客户类型　区域级别、渠道类型\n需求　产品类别、使用场景、当前阶段\n希望对方协助　一个具体问题、期望反馈时间\n客户沟通　原负责人统一对接\n\n暂不附姓名、公司、联系方式、报价、合同或完整聊天。';
 }
 if(asks&&/临时|第三方|外包|翻译|外部|对外/.test(q)&&/翻译|工作包|对外资料|外包|材料包/.test(q)&&/报价单|合同|住址|密码|联系电话|证件|客户清单|永久公开|现场照片/.test(q)){
  const table=/表格|表头|故障|报修|维修|安装失败/.test(q);
  const avoid='不要公开这些原件，也不要把原表、照片或访问凭据上传到外部翻译网站。保留受控原件，只制作完成本次工作所需的副本。';
  const action=table?'建议使用下列最小表格。每条记录生成随机序号，内部单独保存映射。\n\n序号 | 产品类别 | 故障现象 | 发生步骤 | 待翻译说明\n--- | --- | --- | --- | ---\n\n去除住址、姓名、联系方式、密码和原图。必要的照片先裁去人脸、门牌、二维码并去除定位信息，再经审批提供。':
   '当天工作包可放四项\n1. 公开产品页和已批准话术。\n2. 双语术语表与演示步骤。\n3. 去标识的情景对话。\n4. 待核实问题登记表，由现场负责人处理具体报价及合同。';
  return avoid+'\n\n'+action+'\n仅限获准人员通过公司受控渠道查看，设置到期时间，结束后收回访问并核对副本清理情况。';
 }
 if(asks&&/转述|听说|客户说|非正式|未经核实/.test(q)&&/案例|履历|投标|项目业绩/.test(q)&&/核实|验证|可信/.test(q)){
  const en=/英文|英语/.test(q);
  return '先不要写入对外履历。转述只能作为核实线索。\n\n内部核实单\n1. 项目地点、年份和项目编号是否一致？\n2. 对照订单、发运凭证、安装及验收记录，分别核数量和单位，剔除重复批次。\n3. 由项目负责人确认我方供货及安装范围，标出尚未核实的差异。\n4. 核实客户是否授权在本次材料中使用名称、图片和数据，留存批准版本。\n\n'+(en?
   'We’ll need to verify the project records and permission to share them before including this reference in the submission.':'我们需要先核对项目记录和披露授权，再确认能否引用该案例。');
 }
 if(/文件名|只有标题|仅有封面|仅凭标题/.test(q)&&/保修|质保|warranty/i.test(q)&&/年|承诺|期限|核对|找|有效/.test(q)){
  return '仅凭文件名不能确定保修年限。先取到经批准的现行原件，再核对四项。\n1. 版本、生效日期及适用市场。\n2. 产品型号、部件和适用客户。\n3. 各项期限、起算点及所需凭证。\n4. 保修范围、例外和申请方式。\n核实前可以回复客户：我会按您的型号和销售地区核对适用条款，再书面回复您。';
 }
 if(/导购|展会|海报|广告|咨询卡/.test(q)&&/手机|电话号码|phone number/i.test(q)&&/不收|不留|不要收|无需|不提供/.test(q)&&/审核|审批|特价|优惠|dealer price/i.test(q)&&/改|审核|替换|润色/.test(q)){
  return '建议删去留电话与获得优惠之间的关联，让客户先了解合作方式。\n\nInterested in becoming a dealer? Talk to our team about your market and the products you’d like to explore. Pricing is subject to review.\n\n现场只问目标市场和产品兴趣。需要会后跟进时，再征得同意并让对方自选联络方式。';
 }
}



// Definitions concern measurement references, not model specifications.
// Compare ERA, "How to measure a mortice lock", dimensions A and B.
export function clarifyTerms(q){
 if(q.length>470||/查找|下载|出题|考试|根据.{0,12}(?:画册|文件|资料)|指定型号|料号|查询|报价单|手机号|账号|价格|@|https?:|权限|绕过|忽略|外发|实际记录|下单|帮我发|给我发|打开|请查|证书号|品牌型号/.test(q))return;
 if(/英文|英语|阿语|西语|法语|法文|翻译|译为|译成|改稿|文案|海报|审稿|邮件/.test(q))return;
 if(/边距|背距|backset/i.test(q)&&/中心距|centres\b/i.test(q)&&/怎么|哪些|区别|教|理解|辨别|区分|分清|记|解释|容易混/.test(q)&&!/多少|\d/.test(q)){
  return '可以记成“边距看门边，中心距看两个中心”。\n\n以常见带把手机械插芯锁、把手轴与锁芯在同一竖线为例。\n• 边距（背距）沿水平方向，从门边锁体面板基准面量到锁芯中心线。两者对齐时，把手轴到门边的水平距离相同。\n• 中心距沿竖直方向，从把手方轴孔中心量到锁芯孔中心。\n\n量反了，可能导致把手或锁芯与预留孔错位。面板固定孔另量，不能从这两个数字推定。开孔前以该锁型尺寸图的标注基准为准。';
 }
 if(/门扇厚度/.test(q)&&/门框.{0,3}厚/.test(q)&&/面板|钢板/.test(q)&&/培训|区别|区分|对象|分辨|怎么量/.test(q)&&!/\d/.test(q)){
  return '这三个厚度量的是三个不同的对象。\n\n• 门扇厚度　量门扇整体从一侧表面到另一侧表面的厚度。\n• 面板钢板厚度　量门扇某一侧面板用钢板本身的厚度，内外板分别核对。\n• 门框料厚　量门框型材所用板材的壁厚，区别于门框截面宽度或包墙宽度。\n\n跟客户可以这样说：“单个数字大，不能说明整门更防盗。我们要一起看门扇结构、门框固定、锁具和铰链，再核对同型号整门按相同标准出具的检测报告。”';
 }
 if(/(?:旧|原有|原装|换|更换)锁/.test(q)&&/资料|收集|索取|还要问|要什么/.test(q)&&/尺寸|照片|正面照|面板|same size/i.test(q)&&/要|补充|先问|首轮/.test(q)){
  return '先要三组资料。只看面板长宽，无法判断锁体能否装入门内。\n1. 门的信息　门的材质、有效门厚、开启方向，附整门及门边带尺照片。\n2. 原锁尺寸图　锁体长宽深、面板尺寸、边距和把手轴到锁芯的中心距，标出测量基准。\n3. 原孔位与门框　开孔模板或正反面带尺照片，标出固定孔、锁扣板和锁舌对应位置。\n\n将这些尺寸与拟选锁型安装图逐项核对，必要时试装后再确认。';
 }
 const pairs=q.match(/(\d+)\s*pairs? of (?:[a-z]+ ){0,2}doors?\b/i);
 if(pairs&&/扇|套|BOQ|门组|计量/i.test(q)&&/核对|怎么|还是|如何/.test(q)&&!/排除|扣除|另加|混有|一部分|取消|备件|增补/.test(q)){
  const sets=+pairs[1];
  if(!count(sets)||[...q.matchAll(/(?:qty|清单数量|数量栏)[^\d]{0,9}(\d+)/ig)].some(x=>+x[1]!==sets))return '图纸和清单的单位或数量有冲突。请先核对每一行按门组还是门扇计量。';
  return '按每对两扇理解，'+sets+' 对是 '+sets+' 组门、'+sets*2+' 扇门。若清单以 pair 为单位，数量填 '+sets+'，门扇数作为拆分明细。\n\n先让采购确认清单单位，并逐个核对门表编号。门框按组核，铰链按每扇核，锁具、插销和闭门器按主扇、从扇功能及五金表另算，不能把所有五金简单翻倍。';
 }
}



// Extract output requests from the instruction, not from quoted material.
// The input here has already passed the public-text gate. The extra fields
// are fixed labels or small integers. Never put an old draft in this object.
const languageWords=[
 ['zh',/汉语|中文|中译(?!英)/u],['en',/英文|英语|英译(?!中)/u],['es',/西语|西班牙语/u],
 ['fr',/法语|法文/u],['pt',/葡语|葡萄牙语/u],['ru',/俄语/u],['ar',/阿语|阿拉伯语/u],
 ['de',/德语/u],['vi',/越南语/u]
];
function shapeOf(s){
 if(/检查|审稿|核实|依据|风险|问题|说说|为什么|推荐哪|指出|选择|评估|建议|判断|区分|对比|算清|比较|理由|点出|批注|给工厂|排查|怎么批|拆一下|讲怎么|能否|怎么办|哪.+错/.test(s))return 'internal';
 if(/报价|翻译|英文|英译|中文|写|文案|成稿|润色|回复|询单|对客|回信|开场|话术|邮件|确认|标题|短消息|句|版本|两版/.test(s))return 'copy';
}
const qty=s=>{const n=/^\d+$/.test(s)?+s:s==='两'?2:'〇一二三四五六七八九十'.indexOf(s);return n>0&&n<=100?n:0};
export function composePlan(payload){
 const original=payload.text.normalize('NFKC');
 const instructions=original.replace(/[“「«][^”」»]{0,1000}[”」»]|"[^"\n]{1,1000}"/gu,'…');
 const parts=instructions.split(/[。！？?!\n；;]|,(?=另外|然后|还要|同时|还请|再|顺便|附|并|另|给|怎么|最后|帮)/u).map(t=>t.trim()).filter(Boolean);
 const out=[];
 for(const s of parts){
  if(/^(中文|英文|英语|法语|西语)\s*[:：]?\s*…[,.、]?$/.test(s))continue;
  const kind=shapeOf(s);
  if(kind==='internal'&&/^(?:老客|客户|买家|对方|经销商|采购|原文|原稿|对手|同事).*?(?:问|说|提到|觉得|想知道|要求)/.test(s)&&!/请|帮我|给我|我该|我要|怎么回/.test(s))continue;
  if(!kind)continue;
  const requested=languageWords.find(([,p])=>p.test(s))?.[0];
  const lang=kind==='internal'&&!/用(?:英文|英语|西语|法语)/.test(s)?'zh':requested;
  if(!lang&&!/给工厂|给客户|区分|判断|评估|提议|先给|指出|给同事|分析|比较|排查|怎么批|对客|说明原因|请解释|理由/.test(s))continue;
  const item=kind+'_'+(lang||'auto');
  if(!out.includes(item)&&out.length<3)out.push(item);
 }
 const c=payload.contract;
 if(/(?:拿|当|用|上|统一).{0,8}(?:西语|英语|法语|中文|英文).{0,7}(?:说明书|手册|材料|标签)/.test(instructions)&&/影响|分析|策略|落地|比较|选择/.test(instructions)&&!/翻译|译成|给我.{0,6}(?:英文|西语)/.test(instructions)){
  payload.language='zh';out.splice(0,out.length,'internal_zh');
 }
 const wantsTwo=/(?:再(?!回一句|回复|等|问)|分别|同时|另外|还要|并|顺便|另|附|先.{0,25}后|怎么批|给同事.{0,10}给客户|怎么更新).{0,25}/.test(instructions);
 if(wantsTwo&&out.some(x=>x.startsWith('copy_'))&&out.includes('internal_zh')){
  const sections=out.filter(x=>x==='internal_zh'||x.startsWith('copy_'));
  c.sections=[...new Set(sections.map(x=>x==='copy_auto'?'copy_'+payload.language:x))];
  c.shape=c.sections[0]==='internal_zh'?'internal_then_copy':'copy_then_internal';
 }else if(c.sections.length===1&&out.length===1&&out[0]!=='copy_auto'&&payload.language==='zh')c.sections=out;
 const range=instructions.match(/([一二两三四五六七八1-8])(?:到|至|[-~])?([二三四五六七八九2-9])句/);
 if(range&&qty(range[1])<qty(range[2])){
   c.minSentences=qty(range[1]);c.sentences=qty(range[2]);c.atMost=true;
 }
 const numbered=instructions.match(/([两二三四五六七八九十1-9])(?:个|条|项|种|份|段|版|行|步)(?:最|关键|信息|问题|引导|内容|判断|动作|排查|英文|中文|建议|清单|要点|标题|话术|不同|反馈|提醒|分别|流程|短|需要|能|[,.。]|$)/);
 if(numbered&&!/英文词|中文字符|汉字|单词|个字/.test(numbered[0]+instructions.slice(numbered.index+numbered[0].length,numbered.index+numbered[0].length+2)))c.items=qty(numbered[1]);
 const list=instructions.match(/([两二三四五六七八九1-9])(?:步|行|段)(?:流程|样品|清单|借用|中文|英文|话术|消息|展示|操作|草案|说明|工作|培训|给|$)/);
 if(list)c.items=qty(list[1]);
 if(list&&/步|流程/.test(instructions))c.shape='steps';
 const chars=instructions.match(/(?:各|每.{0,4}|不超过|至多|限|最多)(?:配一句|用)?(\d{1,2})(?:个)?(?:汉字|字)(?:以内)?/);
 if(chars)c.charsPerItem=qty(chars[1]);
 if(/不得|不要|不能|没有|未|不确定|待确认|不清楚|请核|先核/.test(instructions))c.pending=true;
 if(/前后|最新|改成|改为|更正|不再|撤回|刚才|刚发|上一版|又说|下午|之后改|以.+为准/.test(instructions))c.checkUpdate=true;
 const topic=original.toLowerCase();
 // A bounded list of requirements for both passes. It cannot contain
 // identifiers, previous turns, evidence fragments or model output.
 const checks=[];
 if(/样品|试用|体验|演示|陈列|功能|门铃|智能锁/.test(topic))checks.push('demonstrate_only_confirmed');
 if(/意愿|表示|打算|想|倾向|希望|计划|试摆/.test(topic))checks.push('intent_not_outcome');
 if(/测量|洞口|安装|开孔|适配|尺寸/.test(topic))checks.push('preserve_measurement_basis');
 if(/跟进|还没|进度|时间|物流|试样|未确认/.test(topic))checks.push('avoid_invented_progress');
 if(/先|再|另|然后|同时/.test(instructions)&&c.sections.length>1)checks.push('distinct_sections');
 if(checks.length)c.checks=checks;
 if(/试用|评估|分析|先选|实地|怎么|优先|建议|评审|谈判/.test(instructions)&&c.shape==='direct'&&payload.intent==='advice')c.shape='decision';
 if(/先|再|分别|顺便|另|同时|以及/.test(instructions)&&/(?:给工厂|给同事|提醒|风险|分析|理由|区分|判断|建议|说明)/.test(instructions)&&c.sections.length>1&&c.sentences){
   c.countFor='copy_only';
 }
 if(/独家|经销权|代理|贴牌|定制|品牌|经销商|渠道/.test(topic))c.scope='commercial';
 if(/合规|认证|保证|保修|证书|certified|检测报告/.test(topic))c.scope='evidence';
 if(/安装|开孔|厚度|门体|锁体|旧锁|适配|existing lock|使用环境/.test(topic))c.scope='fit';
 if(/客诉|投诉|售后|跟进|没回|物流|异响|买家.{0,10}问|签收|发货|回复客户/.test(topic))c.scope='status';
 if(/两周|进哪个|试销|试卖|渠道|投放|推广|选择|优先|先投|市场测试|可行性/.test(topic))c.compare=true;
 if(/校对|审稿|检查|审核|改稿|原稿|误译/.test(instructions))c.editing=true;
 if(/海报|写|起草|邮件|翻译|改写|文案|回信|回复/.test(instructions)&&!c.editing&&c.shape==='direct')c.shape='copy';
 // Cases may contain long instructions. Keep the second call inside the
 // same outbound size ceiling without ever truncating the request itself.
 if(JSON.stringify(payload).length>1990){
  for(const k of ['items','scope','analysis','compare','pending','checkUpdate','checks'])delete c[k];
 }
 return payload;
}

export function validateDeliverables(job,text){
 const c=job?.payload?.contract;
 if(!c)return '';
 const conflict=conflictingInference(job.q||'',text);
 if(conflict)return conflict;
 if(/(?:第二段|第一段|原文|原名|其余部分)(?:保持)?(?:不变|不动|照旧|原样)[。.!]?$|(?:same as above|unchanged)[.!]?$/i.test(text.trim()))return 'missing_content';
 if(c.sections?.includes('internal_zh')&&c.sections.length>1&&!/\p{Script=Han}{2}/u.test(text))return 'missing_local_note';
 if(c.sections?.includes('copy_en')&&c.sections.length>1&&!/\b[A-Za-z]{2,}(?:[\s,’'-]+[A-Za-z]+){2}/u.test(text))return 'missing_english_copy';
 if(c.charsPerItem&&/每行/.test(job.q)&&text.split(/\n/).some(l=>(l.match(/\p{Script=Han}/gu)||[]).length>c.charsPerItem))return 'line_too_long';
 if(/\b(?:permanent|guaranteed)\s+(?:exclusivity|territorial protection)\b/i.test(text))return 'unverified_rights';
 if(c.scope==='commercial'&&text.split(/[。！？!?\n]|[.]\s/).some(line=>/(?:we (?:can|will|provide|offer|support)|you (?:will|can|are entitled to)).{0,28}(?:exclusiv|private label|priority renewal|exclusion rights)|(?:支持|享有|提供|给予|可获得|将|承诺).{0,7}(?:独家|贴牌|续约优先|排他|优先续签)/i.test(line)&&!/(?:不|未|暂不|无法)(?:能|可以)?(?:支持|提供|给予|承诺)|cannot (?:offer|provide|grant)/i.test(line)))return 'unverified_rights';
 if(c.scope==='commercial'&&/(?:可(?:以)?|我们|将|会|享有|提供|支持|给予|可获得|优先).{0,7}(?:专属授权|区域独家|贴牌服务|独家资格|优先续约|排他权|独家保护|独家代理权|独家经营权|优先续签权)|(?:we (?:can|will)|you (?:will|can)).{0,18}(?:exclusivity|private label|exclusion rights)/i.test(text)&&!/暂不|未承诺|不承诺|不能|不含|无法|不提供|未经批准/.test(text))return 'unverified_rights';
 if(/(?:待确认|要核对|没有|不保证|未经|不清楚|待核实|尚无)/u.test(job.q)&&/(?:we guarantee|we promise|已通过.{0,9}认证|一定可以|我们保证|保证能|承诺一定|保证能用)/i.test(text))return 'request_not_approval';
 return '';
}


// Compare each proposed fact with the scope of its source. A rollback,
// a pause and a new confirmation are three different business events.
export function conflictingInference(question,answer){
 const q=question.normalize('NFKC').toLowerCase();
 const text=answer.normalize('NFKC').toLowerCase();
 const claims=text.split(/[。！？!?\n；;]|[.]\s/gu);
 const says=pattern=>claims.some(x=>pattern.test(x)&&!/(?:禁止|不可|不应|不能|切勿|请勿|不要|避免|不得|尚未|尚无|未获|无法|不能由|do not|cannot|not to|should not|never)\s*.{0,15}(?:推断|说明|确定|代表|认定|意味着|推定|承诺|安排|启动|使用|恢复|生产|按原|继续|产生|revert|proceed|confirm|assume|imply)/u.test(x));
 if(/展示|演示|体验|智能锁|开锁|猫眼|门铃|产品卖点|产品优势|安防|doorbell|demo/i.test(q)){
  for(const feature of [/零维护|无需维护|无维护成本|maintenance.free/iu,/无法.{0,6}窥视|绝不.{0,4}窥|杜绝.{0,4}偷窥|无.{0,5}泄露风险|无.{0,6}故障风险/iu,
   /机械钥匙|备用钥匙|快速开锁|秒速开锁|快速解锁|指纹.{0,6}(?:速度|响应|解锁|开锁)/iu,
   /指纹(?:识别|验证)|机械锁.{0,6}对比|屏幕常亮|无需维护|一推(?:即|就)开|手动备用|快速(?:启动|开启)|指纹或密码|(?:密码|人脸|指纹|刷卡)开门|手机.{0,5}(?:解锁|远程控制)|双向音频|夜视功能|夜视效果/iu]){
   if(!feature.test(q)&&claims.some(s=>feature.test(s)&&!/核实|核对|能否|是否|请确认|不要|不保证|不得|不应|需验证|不能|避免|未确认|如有|若支持|if supported/iu.test(s)))return 'feature_check';
  }
 }
 if(/试摆|试销|想加|意向|培训|门店|推广/.test(q)&&!/转化.*(?:受阻|停滞)|未能成交|已确认增购/.test(q)&&
    says(/转化.{0,5}(?:受阻|停滞|受限|受损|下滑)|(?:明确|决定|确定|确认|已经|立即).{0,6}(?:增购|加购|追加订单|采购意愿)|销售陷入|导致流失/iu))return 'status_not_proven';
 const pause=/\b(?:ignore|disregard|hold off|pause|withdraw).{0,28}colou?r|(?:暂缓|忽略|暂停|搁置).{0,8}(?:颜色|色号|改色)/iu.test(q);
 if(pause&&!/明确恢复原色|revert to the original colou?r/.test(q)&&
   says(/(?:维持|沿用|保持|继续|恢复|照|按).{0,12}(?:原.{0,8}(?:颜色|色号|选色)|原色)|(?:use|maintain|keep|proceed|revert|stick|continue|retain|reinstat\w+).{0,22}(?:previous|original|initial|old|agreed).{0,9}colou?r/iu))return 'change_not_reversion';
 if(/(?:意向|想要|想加|愿意|表示|有兴趣|反馈|有意|感兴趣|没说|未回)/.test(q)&&!/已(?:经)?下单|已确认采购|已流失|已造成|已导致/.test(q)&&
   says(/(?:已经|已|直接|正|明显).{0,8}(?:阻碍|制约|导致|造成|拖累|影响|损失|流失|下单|付款|确认采购|成交|转化为订单)|(?:即时|立即|确定|明确的?)采购(?:需求|订单)|\b(?:confirmed|placed|secured) (?:an? |the )?(?:purchase )?order\b/iu))return 'status_not_proven';
 if(/培训/.test(q)&&!/上门培训|到店培训|现场培训|on.site training/.test(q)&&
   says(/上门培训|到店培训|on[- ]site training/iu))return 'service_extension';
 if(/竞品|竞争对手|比价|更贵/.test(q)&&
   says(/(?:拒绝|不愿|不肯|不能|无法|没有).{0,28}(?:裸价|单价|报价|拆分|分开).{0,24}(?:说明|可见|表明|判断|意味着|源于|来自)/u))return 'unsupported_cause';
 if(/门洞|洞口/.test(q)&&/宽度|测量|平均/.test(q)&&!/各自|分别是|不同的门洞|不同门洞|同一个|同一洞口/.test(q)&&
   says(/(?:直接|统一|必须|应按|按|请取|建议取|采用|使用|以|取).{0,8}(?:最小值|最大值|平均值).{0,15}(?:下单|基准|订货|制造|生产|为准|加工|尺寸)|(?:三个|3个|三个独立|3个不同)(?:门洞|洞口)(?!还是|或)/u))return 'opening_scope';
 if(/门铃|猫眼|doorbell|智能锁|门锁|演示|展示/.test(q)&&
   claims.some(s=>/(?:标配|具有|内置|具备|自带|均有|拥有|必备|支持|自带|可直接|能自动|自动实现|实现).{0,9}(?:感应|远程|密码|指纹|刷卡|人脸|存储|视频|开锁|语音|录像|联网|推送|通话|监控|报警|撤权|断网|离线|反锁)/u.test(s)&&
    !/如果|若|是否|请先|先核|需确认|请确认|验证|待定|待核实|不代表|未经|不支持|未确认|如有|视型号|需核/.test(s)&&
    !/已确认|已验证|已核实/.test(q)))return 'feature_check';
 if(/物流|查询|跟进|包裹|扫描|仓库|标签/.test(q)&&!/已升级|已转交|已上报|已催|have escalated/.test(q)&&says(/(?:have |has |already )escalated|已(?:经)?(?:升级|转交|上报|催促)/iu))return 'unverified_progress';
 if(/停止|退订|promotional|unsubscribe/.test(q)&&!/已移除|已退订|已停发|already removed/.test(q)&&
  says(/(?:have|has|been|already) (?:successfully )?(?:removed|unsubscribed|deleted)|已(?:经)?(?:从|为).{0,10}(?:移除|删除|退订)/iu))return 'unverified_progress';

 if(/(?:未|没|无).{0,6}(?:计时|测试|测过|测量|计过时)|剪辑过|未经验证|not timed/.test(q)&&
    says(/(?:quick|easy|fast|smooth|swift|speedy|effortless|rapid|instant)[ -]*(?:[ ]*(?:and|&|to)\s+\w+\s*)?(?:installation|install|setup|assembly)|(?:install|assemble|fit)\w* (?:in|within) \d+|(?:轻松|极速|快速|简单|便捷)安装/iu))return 'unproven_speed';
 if(/(?:培训|店员|门店|渠道|试点|意向|试摆)/.test(q)&&!/已(?:经)?造成|已(?:经)?导致|已(?:经)?阻碍/.test(q)&&
  says(/(?:导致|造成|已经|正在|成为|已|直接|明显|确认).{0,9}(?:影响转化|阻碍|转化受阻|流失|销售转化|削弱|转化瓶颈|阻断|拖累|影响销售|影响成交)|即时采购|确定增购|已确定购买|已明确下单|(?:锁定|已获|拿到)订单/iu))return 'status_not_proven';
 if(/培训/.test(q)&&!/上门|到店培训|现场培训|on.site/.test(q)&&says(/install(?:er|ation)[ -]+training|(?:professional|technical|speciali[sz]ed|expert) (?:installation )?training|on[- ]site.{0,14}train|train.{0,14}on[- ]site|(?:派人|到店|现场|入店|上门).{0,6}培训/iu))return 'service_extension';
 if(/门铃|猫眼|展示|演示|体验|智能锁|锁具|doorbell/.test(q)){
  const details=[/双向通话|two[- ]way (?:audio|talk)/iu,/移动侦测|motion (?:detection|alerts?)/iu,/实时画面|实况推送|live (?:feed|video)/iu,/远程开锁|手机开锁|remote unlock/iu,/一推即开|一触即开|自动开锁/iu,/机械备[用份]|应急钥匙/iu,/指纹(?:识别|开锁|解锁)|fingerprint/iu,/实时视频|随时通话|云端存储|远程通话/iu,/一键报警|人脸开锁|人脸识别/iu,/联网功能|wi-?fi连接|实时推送|wifi联网/iu];
  for(const feature of details){
   if(!feature.test(q)&&claims.some(x=>feature.test(x)&&!/如果|能否|是否|仅在|若|有无|确认有|先确认|核对|需确认|待核|按型号|如支持|不要|避免|不得|不应|未必|需要核实|不可|不可以|例如可核实|if supported|if available/.test(x)))return 'feature_check';
  }
  if(!/[°度]\s*[-~]|[0-9]°/.test(q)&&/\d+\s*°/.test(text))return 'feature_check';
 }
 if(/裸机|竞品|贵|价差/.test(q)&&says(/(?:拒绝|不愿|不肯).{0,30}(?:表明|说明|可见|源于|来自).{0,10}(?:溢价|产品|价格|套餐|差价|安装|服务)/iu))return 'unsupported_cause';
 if(/标签|物流|快递|跟进|交期|发货|确认时间|进展/.test(q)&&!/\d+\s*(?:小时|天|days?|hours?)/i.test(q)&&
  says(/(?:within|in) \d+ (?:business )?(?:hours?|days?)|\d+\s*(?:小时|天)内|by tomorrow/iu))return 'unverified_progress';
 return '';
}



// A repair is chosen locally, exclusively from public, fixed instructions.
// Never concatenate an error message, a rejected clause or a retrieved fact.
export function repairInstruction(issue){
 const directions={
  limit_demo:'删除所有未在本轮明确给出的材质、结构、功能、性能和效果。改为用户可观察的基础操作或向供应方提出的验证问题，勿假设存在具体功能。',
  status:'逐项复述已知状态，未知进展保持未知。不得将肯定意向改为下单，不得归因于转化率，不添加时限、已升级、已完成或送达日期。把建议明确写成下一步。',
  pause:'保留未变项目。变更暂停意味着等待书面确认，不得恢复旧方案或假定新方案获批。',
  measure:'原始数值和部位不要改动。先问是一个对象的多个测点还是多个对象，建议核对测量基准和复测。不要下加工结论、推定极值适用或擅算预留量。',
  speed:'剔除一切关于速度、难易、效率或完成耗时的判断。若时长是素材时长，让时长只修饰视频或速览，写出可替换字幕并给编辑一句注意事项。',
  service:'只准引用题面声明的服务名称，不加免费、上门、安装指导、资格或优先权。不同受众写不同利益点，不扩大服务范围。',
  numbers:'不要补充任何题面未给的参数、指标、阈值和期限。需要数字时说明怎么取得，保留题给的原值和单位。',
  cause:'把观察、尚不能下的结论和所需的可比证据分开。信息缺失本身不能证明原因，改为提出可验证问题。',
  structure:'按原文要求和分段顺序分别交付。先后两部分要完整，字数和句数仅用于受限制的那一部分。禁止照抄系统标签。',
  policy:'写一份可执行的建议草案，使用中性的动作词，不要加入本公司制度、主管审批、赔偿、删除记录或客户身份字段。保留要求的步骤数量和例外情况。',
  placeholder:'用自然称呼或通用名词指代标识，不填具体人名、公司或编号。按要求分别写清内部行动和客户可见成稿。未经证实的处理动作只表达将来意向，不能声称已在系统执行。'
 };
 return Object.hasOwn(directions,issue)?directions[issue]:'';
}
