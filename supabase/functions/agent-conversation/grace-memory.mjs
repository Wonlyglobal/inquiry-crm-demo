// Task memory contains only enumerated concepts from a public exercise.
// No prompt text, names, asset IDs, retrieved facts, approval status or
// unrestricted model-generated summaries can be replayed across turns.
const lexicon=[
 ['display',/展架|展示架|陈列|display stand/i],['prototype',/样品|样件|样板|sample\b/i],
 ['finish',/饰面|表面|涂层|finish(?:es)?\b/i],['handle',/把手|拉手|handle\b/i],
 ['oak',/橡木|橡树|\boak\b/i],['veneer',/贴皮|木皮|\bveneer\b/i],
 ['packaging',/包装|纸箱|纸盒|箱体|carton/i],['label',/标签|标贴|label\b/i],
 ['hardware',/五金|hardware/i],['cover',/盖子|箱盖|盒盖/i],['frame',/门框|door frame/i],
 ['clearance',/净空|净宽|净高|clearance/i],['installation',/安装|install/i],
 ['alert',/报警|告警|警报|\balert\b/i],['door_ajar',/虚掩|门未关|door ajar/i],
 ['dispatch',/发货|发运|出库|dispatch/i],['delivery',/送货|送达|收货|delivery/i],
 ['inspection',/验收|查验|检查|inspection/i],['damage',/破损|损坏|磕碰|damage/i],
 ['warranty',/质保|保修|warranty/i],['support',/售后|客服|after.sales/i],
 ['meeting',/会议|讲座|线上会|培训|webinar/i],['appointment',/预约|约见|约个|约时间/i],
 ['visitor',/到访|参观|访客|来宾|visitor/i],['demo',/演示|体验|试用|demo\b/i],
 ['trial',/试点|试摆|试销|pilot\b/i],['store',/门店|分店|店长|展厅|showroom/i],
 ['register',/报名|登记|注册|registration/i],['subscription',/订阅|订退|subscribe/i],
 ['callback',/回拨|回访|回电话|callback/i],['feedback',/反馈|意见|问卷|feedback/i],
 ['layout',/排版|换行|版式|布局|layout/i],['terminology',/术语|用词|译名/i],
 ['comparison',/对照|对比|比较|比较图|compare/i],['email_subject',/主题行|邮件主题|subject line/i],
 ['notice',/告示|标牌|指示牌|提示牌|告知|告示牌|notice\b/i],
 ['request_permission',/同意|授权|许可|permission/i],['change',/变更|调整|改动|更正|修改/i],
 ['verify',/待定|尚未|未定|未确认|没确认|没确定|待确认|不确定|核对|核实|先确认/i],
 ['repeat_purchase',/复购|回购|repeat purchase/i],['funnel',/留资|转化|成交率/i],
 ['inventory',/库存|盘点|补货/i],['group',/分组|各组|一组|两组|两项|重叠|分群/i],
 ['agent',/代理商|代理权|代理人/i],['installer',/安装商|安装工|安装方|施工方/i],
 ['factory',/工厂|制造商|厂家|供方|供应商/i],['property',/物业|运营商/i]
];
export const followsWork=q=>q.length<=260&&/^(?:对方|客户|他们|供方|现场|门店|店长|工厂|安装商|采购|刚才|我|现在|今天|又|再|另|刚|还有|另外|补充|更新|改了|那就|改正|接着|沿用|请继续|他们那边|对面|这次|他|她|刚收到).{0,25}(?:回复|答复|澄清|补充|明确|改|说|更正|原来|调整|接受|拒绝|确认|不变|同意|仍|保留|接着|那条|另外|提到|赶不上|新版|重新|最新|继续|还是|之前)|^(?:补充|新增|更正|更新|改正|改了|刚确认|刚收到|按这个|照这个|在此基础上|承接上文|接着|沿用|追加|再来|follow.up\b|keep the|same as|now change)/iu.test(q);
export function captureTurn(job){
 const text=job?.payload?.text;
 if(typeof text!=='string'||job.hidden?.length||job.type!=='model')return [];
 const notes=[];
 for(const [name,rx] of lexicon){
  const hit=rx.exec(text);
  if(!hit)continue;
  const before=text.slice(Math.max(0,hit.index-9),hit.index);
  // Negation marks exclusions from the output, never a negative product fact.
  const excluded=/(?:不再|不要|别|不必|无需|不用|去掉|删除|取消)(?:提到?|写|说|包含|再提|加上|讲|加|保留|展示)?(?:这个|原来的)?$/u.test(before);
  notes.push([hit.index,excluded?'omit:'+name:name]);
 }
 return notes.sort((a,b)=>a[0]-b[0]).slice(0,9).map(row=>row[1]);
}
export function remember(job){
 const changes=captureTurn(job);
 const before=job.revision&&Array.isArray(job.memory)?job.memory:[];
 const names=new Set(changes.map(s=>s.replace(/^omit:/,'')));
 const earlier=before.map(row=>row.filter(s=>!names.has(s.replace(/^omit:/,'')))).filter(row=>row.length);
 return (changes.length?[...earlier,changes]:earlier).slice(-3);
}

// Interpret a reviewer-selected evidence need only within the current
// approved scope. A category cannot add a retrieval, a fact or a reference.
const dimensions={
 wood:['seal','quiet'],steel:['steel'],company:['range','design','bases'],
 channel:['training','pricing','leads'],lock:['range']
};
export function requestsFor(subject,choice){
 if(!Object.hasOwn(dimensions,subject)||!Array.isArray(choice)||choice.length>2||
    !choice.every(x=>typeof x==='string'&&dimensions[subject].includes(x)))return [];
 return [...new Set(choice)];
}

// Accept a derived percentage only when its operands can be checked from
// comparable counts in the prompt. Do not grant permission for other units.
export function derivedPercent(text,answer){
 if(!/(?:复购|转化|留存|报名|到场|回收|成交|合格|参与|回复|完成|响应)率/.test(text)||
    /预测|增长|下降|同比|环比|折扣|售价|承诺|预计|保证|供应|性能|提升/.test(text+answer))return false;
 const counts=[...text.matchAll(/(?<![\d.\-])(\d{1,5})\s*(家|人|组|批|位|单|件|份|个|次)/gu)];
 if(![2,4].includes(counts.length)||new Set(counts.map(m=>m[2])).size!==1)return false;
 const ratios=[];
 for(let i=0;i<counts.length;i+=2){
  const a=Number(counts[i][1]),b=Number(counts[i+1][1]);
  if(!a||a<b)return false;
  ratios.push(100*b/a);
 }
 const values=[...answer.matchAll(/(?<![\d.\-])(\d{1,3})(?:\.(\d{1,2}))?\s*%/g)];
 if(!values.length||values.length!==(answer.match(/%/g)||[]).length)return false;
 return values.every(m=>ratios.some(n=>Number(n.toFixed(m[2]?.length||0))===parseFloat(m[0])));
}

// The model can label a measure and request its reuse by opaque position.
// Values remain in the short-lived local store. All text on the wire is
// newly generated from enum keys, never copied from a previous utterance.
const roles=['total','component','overlap','remaining','excluded','baseline','returned','requested','received','missing','intro','presentation','demonstration','discussion','questions','break','closing','travel','installation','collection','return','unknown'];
const units={'分钟':'min','小时':'h','件':'items','组':'groups','把':'pieces','个':'units','套':'sets','段':'sections','箱':'boxes','家':'stores','人':'people','份':'copies','樘':'doors'};
export function measures(job){
 if(!job?.payload?.text||job.hidden?.length||job.localEdit||job.needsEvidence||/\[\[V/iu.test(job.payload.text))return [];
 const text=job.payload.text;
 if(/编号|编码|型号|规格|认证|密码|开锁|人员|合同|口令|单号|客户编号|保密|库存|金额|费用|价格|绩效|地址|电话|账号|代码|政策|营业额|真实|授权|登录|条款|承诺|折扣|定金|预算|配额|销售额|产能|工资|底价|加密|订单|验证码|https?:|\[code\]|\[name\]|\b(?:pin|code|serial|account|private|password|phone)\b/iu.test(text))return [];
 const out=[];
 for(const m of text.matchAll(/(?<![\dA-Za-z.+\-])([1-9]\d{0,3})\s*(分钟|小时|件|组|把|个|套|段|箱|家|人|份|樘)(?!内|后|前|月|小时|工作日|英文|标题|词|字|问题|理由|好处|卖点|版本|建议|方案|要点|段落|人)/gu)){
  out.push({value:Number(m[1]),unit:units[m[2]]});
 }
 return out.length>6?[]:out;
}
export function labelMeasures(job,tags){
 const current=measures(job);
 if(!Array.isArray(tags)||tags.length!==current.length)return [];
 return current.map((row,i)=>({...row,role:tags[i]})).filter(row=>roles.includes(row.role)&&row.role!=='unknown');
}
export function combineMeasures(previous,changes){
 // Ambiguous repeats cannot silently assign a value to the wrong object.
 const key=x=>x.unit+'/'+x.role;
 const kept=previous.filter(x=>!changes.some(y=>key(y)===key(x)));
 return [...kept,...changes.filter(x=>changes.filter(y=>key(y)===key(x)).length===1)].slice(-6);
}
export function measureHints(job){
 const out={};
 const current=measures(job);
 if(current.length)out.measureUnits=current.map(x=>x.unit);
 if(job.revision&&job.localMeasures?.length&&!job.localEdit&&!job.needsEvidence){
  out.priorMeasures=job.localMeasures.map(({role,unit},i)=>({key:'V'+(i+1),role,unit}));
 }
 return out;
}
export const measureInstruction="若有 measureUnits，按本轮数量出现顺序标注单位对应任务角色，在审稿 JSON 用 roles 数组返回，长度与其相同。只可选 "+roles.join(',')+"，角色不明请用 unknown。";
// The only supported arithmetic on prior measures is conservation of a
// duration (two slots, same units, a single new duration in the brief).
// The reviewer chooses which slot changed. The totals never leave the vault.
export function transfer(job,choice,changes){
 const slots=job.localMeasures;
 if(!job.revision||!slots||!Array.isArray(choice)||choice.length!==2||
    !choice.every(x=>typeof x==='string'&&/^V[1-6]$/.test(x))||choice[0]===choice[1]||
    changes.length!==1||!/(?:挪|调给|补给|加给|转给|让给|分给|时长不变|总时间不变|保持总时长|总时长保持|reallocate|move the time)/iu.test(job.payload.text))return null;
 const [from,to]=choice.map(x=>slots[Number(x.slice(1))-1]);
 const update=changes[0];
 if(!from||!to||from.unit!==to.unit||!['min','h'].includes(from.unit)||
    update.role!==from.role||update.unit!==from.unit||update.value>=from.value)return null;
 return {...to,value:to.value+from.value-update.value};
}
export function restoreMeasures(job,text,changes){
 if(!/\[\[V/i.test(text))return text;
 if(!job.revision||job.localEdit||job.needsEvidence||!job.localMeasures?.length)return '';
 let bad=false;
 const filled=text.replace(/\[\[V([1-6])\]\]/gu,(token,i,offset)=>{
  const before=job.localMeasures[Number(i)-1];
  const replacement=before&&changes.find(x=>x.unit===before.unit&&x.role===before.role);
  const row=replacement||before;
  const right=text.slice(offset+token.length);
  const left=text.slice(Math.max(0,offset-12),offset);
  const forms={min:/^\s*(?:分钟|mins?\b|minutes?\b)/iu,h:/^\s*(?:小时|hours?\b|hrs?\b)/iu,
   items:/^\s*(?:件|items?\b)/iu,groups:/^\s*(?:组|groups?\b)/iu,pieces:/^\s*(?:把|pieces?\b)/iu,
   units:/^\s*(?:个|units?\b)/iu,sets:/^\s*(?:套|sets?\b)/iu,sections:/^\s*(?:段|sections?\b)/iu,
   boxes:/^\s*(?:箱|boxes\b|box\b)/iu,stores:/^\s*(?:家|stores?\b)/iu,people:/^\s*(?:人|people\b)/iu,
   copies:/^\s*(?:份|copies\b|copy\b)/iu,doors:/^\s*(?:樘|doors?\b)/iu};
  if(!row||!forms[row.unit]?.test(right)||/[\d+×=÷\-*/.]\s*$/.test(left))bad=true;
  if(!row||replacement&&!replacement.adjusted)bad=true;
  return row?String(row.value):'';
 });
 if(bad||/\[\[V/i.test(filled))return '';
 return filled;
}
// Arithmetic strings are often mistaken for phone numbers. Hide only
// locally verified equations from output-only PII checks. No eval, no
// arbitrary identifiers and no change to outbound request screening.
export function maskEquation(job,text){
 if(!/算式|计算|列式|算出|求和|算一/.test(job.payload.text))return text;
 const inputs=new Set(job.values);
 return text.replace(/(?<![0-9.+\-()])[\d()][\d \t()+\-×÷]{2,76}=[ \t]*\d{1,6}(?![\d.])/gu,original=>{
  const [lhs,rhs]=original.replace(/[ \t]/g,'').split('=');
  const tokens=lhs.match(/\d+|[()+\-×÷]/g);
  if(!tokens||tokens.length>32||!/[+×÷\-]/.test(lhs))return original;
  let i=0,used=0;
  const atom=()=>{
   const n=tokens[i++];
   if(n==='('){
    const value=sum();
    return tokens[i++]===')'?value:NaN;
   }
   if(!/^\d{1,4}$/.test(n)||(!inputs.has(n)&&n!=='2'))return NaN;
   if(inputs.has(n))used++;
   return Number(n);
  };
  const term=()=>{
   let v=atom();
   while(['×','÷'].includes(tokens[i])){
    const op=tokens[i++],r=atom();
    v=op==='×'?v*r:v/r;
   }
   return v;
  };
  const sum=()=>{
   let v=term();
   while(['+','-'].includes(tokens[i])){
    const op=tokens[i++],r=term();
    v=op==='+'?v+r:v-r;
   }
   return v;
  };
  const value=sum();
  return used>=2&&i===tokens.length&&Number.isSafeInteger(value)&&value===Number(rhs)?' equation ':original;
 });
}
