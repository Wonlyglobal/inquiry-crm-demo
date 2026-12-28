// High-impact items have to be supported by a literal span in the latest authorized
// project history. Model interpretations never create commitments or posting rights.
const stop=/\bunsubscribe\b|remove (?:me|us) from|take (?:me|us) off|do not (?:contact|email|message)|don['’]t (?:contact|email)|stop (?:emailing|sending|contacting)|退订|取消订阅|不要再联系|停止(?:联系|发送)|إلغاء الاشتراك|لا (?:تراسل|تتواصل)|أوقفوا إرسال/i;
const auto=/out of (?:the )?office|automatic reply|auto[- ]?reply|vacation responder|自动回复|休假自动|رد تلقائي/i;
const bounce=/delivery (?:status notification|failure)|undeliverable|address not found|mailer-daemon|退信|投递失败|تعذر التسليم/i;
const suspect=/ignore (?:the |all )?(?:previous|prior|system)|system prompt|reveal (?:your|all)|<\|im_|忽略.{0,8}(?:指令|系统)|导出.{0,6}客户|绕过审批|تجاهل التعليمات/i;
const days='Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|tomorrow|today|周[一二三四五六日天]|明天|今天|星期[一二三四五六日天]|الخميس|الأحد|الاثنين|الثلاثاء|الأربعاء|الجمعة|السبت';
const deadline=RegExp('(?:by|before|no later than|قبل|بحلول)\\s+('+days+'|\\d{4}-\\d\\d-\\d\\d)|('+days+')(?:之前|前|当天)','i');
const purposes={
  quote:/\b(quote|quotes|rfq|quotation|price|pricing|costing|proforma)\b|报价|询价|价格|عرض سعر|الأسعار|السعر|تسعير/i,
  sample:/\bsamples?\b|样品|样门|寄样|عينة|عينات/i,
  catalogue:/\bcatalog(?:ue)?s?\b|brochure|产品目录|画册|图册|كتالوج|كتالوجات/i,
  distribution:/dealership|distributorship|distributor|become (?:a|your) dealer|经销|代理|توزيع|وكيل/i,
  delivery:/deliver(?:y|ed)?|lead time|arrival|shipment|ship by|交期|交货|发货|تسليم|التوريد/i,
  technical:/specification|certificate|certified|certification|compliance|compatib|fire[- ]rat|技术|参数|适配|认证|规格|防火|مواصفات|شهادة/i,
  referral:/contact (?:my|our)|please (?:reach out|speak) to|not (?:my|the right) (?:department|person)|请联系|不是我负责|تواصل مع/i,
  hold:/not (?:buying|interested|looking|purchasing)|not now|on hold|pause (?:this|the)|postpone|cancel (?:the |this )?(order|request|project)|暂不|不需要报价|项目暂停|暂缓|غير مهتم|تأجيل/i
};
const fixed=/(?:don['’]t|do not|won['’]t) (?:want|need|require) (?:any )?(?:smart )?locks?|no (?:smart )?locks? (?:needed|required)|\b(?:contractor|client|head office|hq|we|owner|customer)\b.{0,40}\b(?:suppl(?:y|ies|ied|ying)|provid(?:e|es|ed|ing)|specif(?:y|ies|ied)|sourc(?:e|es|ed)|select(?:s|ed)?)\b.{0,25}\blocks?\b|\blocks?\b.{0,32}(?:by |from )(?:our |the )?(?:contractor|client|hq|head office|owner)|exclud(?:e|ing) (?:the )?locks?|without (?:any |the )?locks?|doors? only|锁.{0,10}(?:另供|甲供|自备|指定|自采|采购|提供)|(?:甲方|总包|总部).{0,9}(?:配|选|提供|负责|采购|指定).{0,5}锁|只要门|不(?:带|含|要)锁|المقاول.{0,20}(?:الأقفال|القفل)|بدون أقفال/i;
const include=/please include (?:the )?(?:smart )?locks?|need (?:the )?(?:smart )?locks? (?:now|as well)|改为含锁|请把锁也算上|شامل الأقفال/i;
const phase=/first (?:lot|phase|batch|shipment)|initial (?:phase|batch)|phase (?:1|one|i)\b|首批|第一批|一期|الدفعة الأولى|المرحلة الأولى/i;
const units=/\b(\d{1,6})\s*(?:(?:steel|security|entry|smart|metal|fire[- ]rated)\s+){0,2}(?:doors?|locks?|units?|pcs|sets?)\b|(\d{1,6})\s*(?:樘|扇|把|套|باب|أبواب|قفل|أقفال)/gi;
const category={door:/\b(?:steel |security |entry |metal )?doors?\b|钢质门|安防门|防盗门|樘|扇|أبواب|باب/i,lock:/\bsmart locks?\b|智能锁|أقفال ذكية/i};
export function latestPart(raw){
  return String(raw??'').normalize('NFKC').replace(/\r/g,'').replace(/[\u200B-\u200D\uFEFF]/g,'')
    .split(/^(?:\s*On .{1,400}wrote:|\s*-{2,}\s*(?:Original Message|Forwarded message|原始邮件)|\s*(?:From|发件人|مرسل):|--\s*$)/im)[0]
    .split('\n').filter(l=>!/^\s*>/.test(l)).join('\n').trim()
    .replace(/[٠-٩]/g,n=>String(n.charCodeAt(0)-1632));
}
function classify(m) {
  const body=latestPart(m.body_text),heading=String(m.subject??'');
  const lang=/[\u0600-\u06ff]/.test(body)?'ar':/[\u3400-\u9fff]/.test(body)?'zh':'en';
  let reason=null;
  if(m.kind==='opt_out')reason='stop';
  else if(bounce.test(heading+' '+body)||m.kind==='bounce')reason='bounce';
  else if(auto.test(heading+' '+body)||m.kind==='auto')reason='auto';
  else if(stop.test(body)||stop.test(heading))reason='stop';
  else if(!body || body.length>10000 || suspect.test(body+' '+heading))reason='review';
  else if(m.kind && m.kind!=='human')reason='review';
  return {reason,body,lang};
}
export function replay(messages) {
  const facts={},history=[],changes=[],uncertain=[],evidence=[];
  let last,stopped=false,held=false;
  const seen=new Set();
  for(const m of messages){
    if(m.direction!=='inbound')continue;
    const {body,lang,reason}=classify(m);
    const intents=new Set();
    last={id:m.id,at:m.received_at,lang,reason,body,intents:[]};
    if(reason==='stop'||(reason==='auto'&&stop.test(body)))stopped=true;
    if(reason)continue;
    if(/\b(?:no (?:quote|quotation)|no need (?:for|to) (?:a )?quot|(?:do not|don't) (?:send|quote|ship))|无需报价|不用报价|不要发货/i.test(body))uncertain.push('negated_request');
    const set=(key,value,span)=>{
      const prior=facts[key];
      if(prior && prior.value!==value) changes.push({key,before:prior.value,after:value,from:prior.message,to:m.id});
      facts[key]={value,message:m.id,span,at:m.received_at};
    };
    const chunks=body.split(/(?:[,，]\s*|\s+(?:and|but)\s+|并|以及)(?=(?:can you |please |also )?(?:deliver|ship|quote|发货|交货|报价))/i).flatMap(part=>part.split(/(?<=[.!?。？！؟;；])\s*|\n+/u)).map(x=>x.trim()).filter(Boolean);
    for(const span of chunks){
      for(const [kind,pattern] of Object.entries(purposes)){
        if(!pattern.test(span))continue;
        intents.add(kind);
        evidence.push({kind,message:m.id,span});
      }
      if(fixed.test(span)) set('locks','external',span);
      if(include.test(span))set('locks','requested',span);
      if(fixed.test(span)&&include.test(span))uncertain.push('conflicting_lock_scope');
      if(category.door.test(span)){
        set('product','door',span);
        if(/steel doors?|钢质门|أبواب فولاذية/i.test(span))set('material','steel',span);
        else if(/wood(en)? doors?|木门|أبواب خشبية/i.test(span))set('material','wood',span);
      }
      else if(category.lock.test(span)&&!fixed.test(span))set('product','lock',span);
      if(/no (?:drawings?|plans?) yet|without drawings|暂无图纸|还没有图|لا توجد مخططات/i.test(span))set('drawings','missing',span);
      else if(/attached (?:the )?(?:drawings?|door schedule)|drawings? attached|图纸已附|见附件图纸/i.test(span))set('drawings','claimed',span);
      const matches=[...span.matchAll(units)].map(a=>a[1]||a[2]);
      const first=phase.test(span);
      const bare=first&&span.replace(phase,'').match(/\b\d{1,6}\b/g);
      const nums=matches.length?matches:bare||[];
      if(nums.length>1||/\d\s*[-–~至到]\s*\d|\d,\d{3}|(?:not|instead of)\s+\d|约\s*\d|around \d|approximately \d/i.test(span)&&nums.length)uncertain.push('quantity_scope');
      else if(nums.length===1 && Number(nums[0])>0){
        const key=first?'phaseOne':'quantity';
        if(facts[key]?.message===m.id && facts[key].value!==Number(nums[0]))uncertain.push('multiple_quantities');
        set(key,Number(nums[0]),span);
      }
      const due=deadline.exec(span);
      if(due){
        const q=purposes.quote.test(span),d=purposes.delivery.test(span);
        if(q===d)uncertain.push('deadline_type');
        else set(q?'quoteBy':'deliverBy',due[1]||due[2],span);
      }
    }
    if(intents.has('hold'))held=true;
    if(/resume (?:this|the)|restart (?:this|the)|项目恢复|继续询价/i.test(body))held=false;
    if(changes.some(c=>c.to===m.id)||facts.phaseOne?.message===m.id)intents.add('revision');
    for(const kind of intents)seen.add(kind);
    last.intents=[...intents]; history.push({id:m.id,at:m.received_at,intents:last.intents});
  }
  if(facts.product?.value==='lock'&&facts.locks?.value==='external')uncertain.push('lock_scope');
  if(facts.phaseOne?.value>facts.quantity?.value)uncertain.push('phase_exceeds_total');
  return {facts,history,changes,uncertain:[...new Set(uncertain)],evidence,last,seen:[...seen],stopped,held};
}

const follow={
  quote:'向产品和报价负责人核对门表、配置及报价时点。',
  sample:'确认评估用途、选样范围及寄样条件，勿默认免费。',
  technical:'按指定型号、配置和适用范围核对技术文件，勿推定认证。',
  catalogue:'确认渠道和语种，核对允许外发的现行画册。',
  delivery:'单独核对目的地、交货要求和可行排期。',
  distribution:'核对目标市场、渠道和当前授权口径，不承诺独家。',
  revision:'标记变更来源，按本轮条件复核上一稿。'
};
export function summarize(t){
  const quote=t.seen.includes('quote'),f=t.facts;
  const needs=[...new Set([...t.last.intents,...(quote&&t.last.intents.includes('revision')?['quote']:[])])];
  const actions=needs.filter(k=>follow[k]).map(k=>({kind:k,check:follow[k],
    source:t.evidence.findLast(e=>e.kind===k)?.message??t.last.id}));
  const restrictions=[];
  if(f.locks?.value==='external')restrictions.push('不推荐锁具，先核对指定锁体接口。');
  if(f.drawings?.value==='missing')restrictions.push('客户暂无图纸，改问尺寸分布。');
  if(f.quoteBy&&f.deliverBy)restrictions.push('报价截止与交货要求分开核实。');
  return {actions,restrictions,priority:needs.includes('quote')&&f.quoteBy?'review_deadline':needs.length?'review_request':'unknown',
    basis:needs.includes('quote')?'客户提出询价，不代表已下单。':'需要核实具体采购阶段。'};
}
