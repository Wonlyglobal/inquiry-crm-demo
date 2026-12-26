const prompts={
 en:{
  quote:'Thank you for your inquiry.',revision:'Thanks for the update.',sample:'Thank you for asking about a sample.',
  catalogue:'Thank you for your interest in our catalogue.',technical:'Thank you for sharing your technical requirements.',
  distribution:'Thank you for your interest in working with us.',delivery:'Thank you for asking about timing.',
  missing:'Could you share the approximate opening sizes and how many doors you need in each size?',
  drawings:'Could you confirm which opening types in the schedule we should prioritize?',
  fixed:'Could you share the door schedule and the specified lock preparation so we can check compatibility?',
  schedule:'Could you share the door schedule or the approximate opening sizes?',
  display:'Would the sample be for a showroom display or a project evaluation?',
  channel:'Which city and sales channel would you like to cover first?',
  purpose:'Is this for showroom selection or a specific project?',
  lock:'What type of door and lock body are you working with?',
  timing:'Which destination and required arrival date should we check?',
  technicalCheck:'Which project specification should we check against?',
  further:'Which requirement should we check first?'
 },
 zh:{
  quote:'感谢询价。',revision:'收到您更新的要求。',sample:'感谢您咨询样品。',catalogue:'收到您的画册需求。',technical:'收到您的技术要求。',distribution:'感谢您的合作意向。',delivery:'收到您的交期咨询。',
  missing:'图纸还没准备好，能否先提供大致洞口尺寸和每种尺寸对应的数量？',drawings:'请问门表里需要我们优先核对哪些门型？',
  fixed:'能否提供门表和指定锁体的开孔要求，方便我们核对适配情况？',schedule:'能否提供门表或大致洞口尺寸？',display:'样品用于展厅展示还是工程评估？',channel:'您希望先在哪座城市、通过哪种渠道销售？',
  purpose:'这次选型是用于展厅还是具体项目？',lock:'请问目前的门型和锁体规格是什么？',timing:'请问目的地和期望到货日期是什么？',technicalCheck:'请问需要我们核对哪项项目规范？',further:'您最希望我们先核对哪项要求？'
 },
 ar:{
  quote:'شكرًا لطلب عرض السعر.',revision:'شكرًا لتوضيح المتطلبات.',sample:'شكرًا لاهتمامكم بالعينة.',catalogue:'شكرًا لاهتمامكم بالكتالوج.',technical:'شكرًا لتوضيح المتطلبات الفنية.',distribution:'شكرًا لاهتمامكم بالتعاون معنا.',delivery:'شكرًا لاستفساركم عن موعد التسليم.',
  missing:'هل يمكنكم مشاركة الأبعاد التقريبية للفتحات وعدد الأبواب لكل مقاس؟',drawings:'ما أنواع الأبواب التي تودون أن نراجعها أولًا في الجدول؟',
  fixed:'هل يمكنكم إرسال جدول الأبواب ومواصفات تجهيزات الأقفال المحددة للتحقق من التوافق؟',schedule:'هل يمكنكم إرسال جدول الأبواب أو المقاسات التقريبية للفتحات؟',
  display:'هل العينة للعرض في صالة البيع أم لتقييمها في مشروع؟',channel:'ما المدينة وقناة البيع اللتان تودون البدء بهما؟',
  purpose:'هل الاختيار لصالة العرض أم لمشروع محدد؟',lock:'ما نوع الباب وجسم القفل المستخدم حاليًا؟',timing:'ما وجهة الشحن وتاريخ الوصول المطلوب؟',technicalCheck:'ما المواصفة المطلوب مراجعتها للمشروع؟',further:'ما المتطلب الذي تودون أن نراجعه أولًا؟'
 }
};
function safeQuestion(key,t) {
  const f=t.facts;
  if(key==='sample')return 'display';
  if(key==='distribution')return 'channel';
  if(key==='catalogue')return 'purpose';
  if(key==='delivery')return f.deliverBy?'further':'timing';
  if(f.drawings)return f.drawings.value;
  if(f.locks?.value==='external')return 'fixed';
  if(key==='technical')return 'technicalCheck';
  if(f.product?.value==='lock')return 'lock';
  return f.product?'schedule':'further';
}
function draftLocally(t,key,question) {
  const lang=t.last.lang,words=prompts[lang],f=t.facts;
  const q=f.phaseOne?.value??f.quantity?.value;
  const phase=!!f.phaseOne;
  const noLock=f.locks?.value==='external';
  const scope=['quote','revision'].includes(key)||t.last.intents.includes('quote');
  const chunks=[words[key]];
  if(scope&&q){
    const product=f.product?.value;
    const label=product==='door'?(f.material?.value==='steel'?'steel doors':'doors'):product==='lock'?'locks':'units';
    const unit=product==='door'?'樘':product==='lock'?'把':'件';
    chunks.push(lang==='en'?'I understand '+(phase?'phase one covers ':'you need ')+q+' '+label+(noLock?', excluding locks':'')+'.':
      lang==='zh'?(phase?'首批':'本次询价')+'按 '+q+' '+unit+(noLock?'考虑，锁具另供':'')+'。':
      (phase?'الكمية في المرحلة الأولى ':'الكمية المطلوبة ')+q+(noLock?'، دون الأقفال':'')+'.');
  }else if(scope&&noLock)chunks.push(lang==='en'?'I understand the locks will be supplied separately.':lang==='zh'?'已了解锁具另供。':'نفهم أن الأقفال ستُورَّد بشكل منفصل.');
  if(scope&&f.quoteBy&&f.quoteBy.message===t.last.id){
    const due=f.quoteBy.value;
    if(lang==='en'&&/^[a-z]+$/i.test(due))chunks.push('I’ve noted that you need the quote by '+due+'.');
    if(lang==='zh'&&/^[\u3400-\u9fff]+$/.test(due))chunks.push('已记下您希望在'+due+'前收到报价。');
    if(lang==='ar'&&/^[\u0600-\u06ff]+$/.test(due))chunks.push('أخذنا في الاعتبار طلبكم استلام عرض السعر بحلول '+due+'.');
  }
  if(scope&&f.quoteBy&&f.quoteBy.message!==t.last.id){
    chunks.push(lang==='zh'?'还需确认原来的报价截止时间是否适用于首批。':lang==='ar'?'يلزم التحقق من الموعد السابق لعرض السعر.':'The revised scope may affect when we can quote.');
  }
  const requestedDelivery=f.deliverBy?.value;
  const timing=requestedDelivery&&/^[A-Za-z]+$/.test(requestedDelivery)?'Delivery by '+requestedDelivery+' depends on the destination and final specifications.':'Delivery timing depends on the destination and final specifications.';
  const checks={
    en:{delivery:timing,technical:'We need the project standard to check which certification applies.',sample:'Sample availability depends on the selected configuration.',catalogue:'The application will help narrow down the relevant catalogue pages.',distribution:'The sales channel will help us assess a possible distribution arrangement.'},
    zh:{delivery:'交期还需结合目的地和最终配置核实。',technical:'技术和认证要求需按项目文件与具体配置逐项核对。',sample:'样品情况需按选定配置核实。',catalogue:'明确用途后便于筛选对应的画册页。',distribution:'明确销售渠道后便于评估合作方式。'},
    ar:{delivery:'يتطلب تحديد موعد التسليم مراجعة الوجهة والمواصفات النهائية.',technical:'يلزم التحقق من متطلبات المشروع وفقًا للمواصفات المحددة.',sample:'يتوقف توفر العينة على المواصفات المختارة.',catalogue:'يساعدنا تحديد الاستخدام على اختيار الصفحات المناسبة من الكتالوج.',distribution:'يساعدنا تحديد قناة البيع على تقييم خيارات التوزيع.'}
  };
  for(const i of t.last.intents)if(checks[lang][i]&&(i!==key||i==='technical'||i==='delivery'))chunks.push(checks[lang][i]);
  if(lang==='en'&&t.last.intents.includes('delivery')&&t.last.intents.includes('technical')&&
      !f.drawings&&!noLock)chunks.push('Could you share the destination and the required standard along with the project specifications?');
  else chunks.push(words[question]);
  return chunks.filter(Boolean).join(lang==='zh'?'':' ');
}

export function replyText(t) {
  if(!t.last || t.stopped || t.held || t.last.reason || t.uncertain.length ||
     t.last.intents.includes('referral') || !t.last.intents.length)return '';
  const key=['quote','revision','sample','technical','catalogue','distribution','delivery']
    .find(k=>t.last.intents.includes(k));
  return key?draftLocally(t,key,safeQuestion(key,t)):'';
}
