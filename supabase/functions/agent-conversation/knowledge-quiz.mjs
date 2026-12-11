import {rejectsQuiz} from './product-selling-points.mjs';
import {companyListingAnswer} from './company-listing-turn.mjs';
import {foldoutFactReply,foldoutModelKey} from './catalog-foldout.mjs';
import {trainingAnswer} from './training-answer.mjs';
import {doorPanelFields,hollowGlassOption} from './product-field-answers.mjs';
import {factChinese} from './catalog-fact-answer.mjs';
import {quizConcept,steelQuizCandidates,steelQuizFocus} from './steel-quiz.mjs';

const CREATE=/(?:准备|设计|编写|拟|出|给|列).{0,45}(?:问题|考题|练习题|知识题|测验|道[^，。？！]{0,30}题|个题)|出题/u;
const COMPANY=/公司|企业|王力|WONLY/iu;
const PRODUCT=/产品|智能锁|门窗|木门|防火门|钢[质制]?门/u;
const NUMBER='[0-9]{1,2}|[一二两三四五六七八九]?十[一二三四五六七八九]?|[一二两三四五六七八九]';
const COUNT=new RegExp(`(${NUMBER})\\s*(?:道|个\\s*(?:题|问题|考题|练习)|题)`,'u');
const GROUP_LABEL='企业|公司|智能锁|静音木门|木门|钢[质制]?门';
const GROUP_COUNT=new RegExp(`(${NUMBER})\\s*(?:道|个|题)\\s*(?:关于|有关|针对)?\\s*(${GROUP_LABEL})`,'gu');
const GROUP_TRAILING_COUNT=new RegExp(`(${GROUP_LABEL})(?:知识)?\\s*(${NUMBER})\\s*(?:道|个|题)`,'gu');
const EACH_COUNT=new RegExp(`(?:每类|各|分别)\\s*(?:出|准备|给)?\\s*(${NUMBER})\\s*(?:道|个|题)`,'u');
const GROUPS={企业:'企业',公司:'企业',智能锁:'智能锁',静音木门:'木门',木门:'木门',钢质门:'钢质门',钢制门:'钢质门',钢门:'钢质门'};
const LOCK_ENGLISH='门锁英文';
const ENGLISH_LABEL='(?:门锁|智能锁|五金)?(?:相关)?(?:专业)?(?:英文|英语)(?:专业)?(?:术语|词汇|词义)?';
const ENGLISH_COUNT=new RegExp(`(?:${ENGLISH_LABEL}\\s*(${NUMBER})\\s*(?:道|个|题)|(${NUMBER})\\s*(?:道|个|题)\\s*${ENGLISH_LABEL})`,'u');
const ENGLISH_ORDINALS=/第\s*(?:9|九)\s*(?:题\s*)?[、和及与，,]\s*(?:第\s*)?(?:10|十)\s*题/u;
const LOCK_TERMS=[
 {
  id:'en-backset',
  question:'客户说 “I need a lock with a 60 mm backset.” 这里的 backset 是什么意思？60 mm 从哪里量到哪里？',
  answer:'backset 是锁距。60 mm 指从门扇的锁边水平量到把手方轴的中心线。部分锁具以锁芯中心线为基准，实际开孔以该型号的安装图为准。',
  source:'《Windsor 1143/1403 锁体安装说明》第 1 页（步骤 5–6）；《Schlage Touch BE375 安装说明》第 1 页（门扇开孔图）。',
 },
 {
  id:'en-bolt-strike',
  question:'安装说明里写着 “Make sure the deadbolt fully extends into the strike plate.” deadbolt 和 strike plate 分别是什么意思？',
  answer:'deadbolt 是锁闭时伸出的方舌，strike plate 是门框上的锁扣板。整句话是说，要确认方舌能完全伸入锁扣板的孔内。',
  source:'《Schlage Touch BE375 安装说明》第 3 页（安装锁扣板及测试方舌）；Schlage 安装指南“Testing the lock”第 3 步。',
 },
];
const CHINESE_DIGITS='零一二三四五六七八九';
const MAX_QUESTIONS=24;
const MAX_CONTEXT_LENGTH=500;
const CONTEXT='knowledge-quiz:v1|';
const STEEL_TOPIC_ID=/^st-(?:grade|core|hinge|pinch|power|release|lock|video):[A-Z0-9-]{2,25}$/u;
const QUESTION_ID=/^(?:en-backset|en-bolt-strike|record|company-(?:date|founding|exchange|code|listing-review|factory-review|record-review)|wood-flat-structure|(?:offline|series|wg|wc|sl|sf|sc|sq):[A-Z0-9-]{2,25})$/u;
export const QUIZ_WOOD_LOOKUP='平开木门的三项主要结构是什么';
const WOOD_STRUCTURE=/平开(?:木)?门|结构|组成|门套/u;
function questionNumber(word){
 if(/^[0-9]+$/u.test(word))return Number(word);
 const [tens,ones]=word.replace('两','二').split('十');
 if(ones===undefined)return CHINESE_DIGITS.indexOf(tens);
 return 10*(tens?CHINESE_DIGITS.indexOf(tens):1)+(ones?CHINESE_DIGITS.indexOf(ones):0);
}
function quizContext(items,cursor=0){
 return CONTEXT+cursor+'|'+items.join(',');
}
function readQuizContext(history){
 const context=String(history?.at(-1)||'');
 if(!context.startsWith(CONTEXT))return null;
 const [position,list,extra]=context.slice(CONTEXT.length).split('|');
 const items=list?.split(',')||[];
 const cursor=Number(position);
 if(extra!==undefined||!items.length||items.length>MAX_QUESTIONS||!items.every(id=>QUESTION_ID.test(id)||STEEL_TOPIC_ID.test(id))||
   new Set(items).size!==items.length||!Number.isInteger(cursor)||cursor<0||cursor>items.length)return null;
 return {items,cursor};
}

export function knowledgeQuizFollowup(value,history){
 const current=readQuizContext(history);
 if(!current)return null;
 const q=String(value||'').normalize('NFKC').trim().replace(/[。？！?!\s]+$/u,'');
 if(!q||q.length>160||/换题|换一套|重出|出题|第.{0,5}(?:页|章)|客户/u.test(q))return null;
 const numbers=[...q.matchAll(new RegExp(`第\\s*(${NUMBER})\\s*(?:道)?题`,'gu'))].map(match=>questionNumber(match[1]));
 if(numbers.length&&(/答案|怎么答|怎么回答|怎么说/u.test(q)||/^(?:那|再说|再讲)?第.{1,5}题(?:呢|是什么)?$/u.test(q))){
  return {...current,numbers:[...new Set(numbers)]};
 }
 if(/^(?:那|再说|接着说|接着答)?下一(?:道)?题(?:的答案(?:是什么)?|答案是什么|怎么答|呢)?$/u.test(q)){
  return {...current,numbers:[current.cursor+1]};
 }
 return null;
}

export function knowledgeQuizRequest(value){
 const q=String(value||'').normalize('NFKC').trim();
 if(rejectsQuiz(q)||/根据我(?:上传|发)|《[^》]+》|题库第|客户问了|我要回复|竞品|其他公司/u.test(q))return null;
 const english=q.match(ENGLISH_COUNT);
 const categories=english?q.replace(english[0],' '):q;
 const grouped=new Map();
 const addGroup=(name,countWord,focus='')=>{
  const label=GROUPS[name],count=questionNumber(countWord),key=label+'|'+focus;
  if(count>0)grouped.set(key,{label,count:(grouped.get(key)?.count||0)+count,...(focus?{focus}:{})});
 };
 const addMatches=(pattern,trailing=false)=>{
  for(const match of categories.matchAll(pattern)){
   const [count,name]=trailing?[match[2],match[1]]:match.slice(1);
   const suffix=categories.slice(match.index+match[0].length);
   const focus=suffix.match(/^\s*(?:考察|考查|考|侧重|聚焦)\s*([^，,、。；;！？!?]{1,24})/u)?.[1]||'';
   addGroup(name,count,focus);
  }
 };
 const each=categories.match(EACH_COUNT);
 if(each){
  const labels=[...categories.matchAll(new RegExp(GROUP_LABEL,'gu'))].map(match=>GROUPS[match[0]]);
  if(new Set(labels).size>1)for(const label of new Set(labels))addGroup(label,each[1]);
 }else{
  addMatches(GROUP_COUNT);
  if(!grouped.size)addMatches(GROUP_TRAILING_COUNT,true);
 }
 const groups=[...grouped.values()];
 const writtenTotal=q.match(new RegExp(`(?:一套|总共|一共|共计|共)\\s*(${NUMBER})\\s*(?:道|个|题)`,'u'))?.[1];
 const groupTotal=groups.reduce((sum,group)=>sum+group.count,0);
 const hasTerms=/英文|英语|术语|词汇|backset|deadbolt|strike\s+plate/iu.test(q);
 const specifiesLastTwo=ENGLISH_ORDINALS.test(q)||/第\s*(?:9|九)\s*题/u.test(q)&&/第\s*(?:10|十)\s*题/u.test(q);
 const englishCount=english&&(groupTotal>0||/门锁|智能锁|五金|backset|deadbolt|strike\s+plate/iu.test(q))?
  questionNumber(english[1]||english[2]):0;
 const numberedEnglish=groupTotal===8&&hasTerms&&specifiesLastTwo;
 if(englishCount>0||numberedEnglish)groups.push({label:LOCK_ENGLISH,count:numberedEnglish?2:englishCount});
 const explicitlyGrouped=groups.length>1||groups.some(group=>group.label!=='企业'||group.focus);
 const wantsQuestions=CREATE.test(q)||explicitlyGrouped&&/^(?:请|帮我|麻烦)?(?:准备|设计|编写|拟|出|给|列)/u.test(q)&&/问题|考题|练习题|知识题|测验/u.test(q);
 if(!wantsQuestions)return null;
 const answers=!/不要(?:附|给|写)?答案|不(?:给|带|附)答案|只(?:给|列|要)(?:题目|问题)/u.test(q)&&/答案|问答/u.test(q);
 if(explicitlyGrouped){
  const allocated=groups.reduce((sum,group)=>sum+group.count,0);
  const count=writtenTotal?questionNumber(writtenTotal):allocated;
  return {count:Math.max(count,allocated),answers,groups};
 }
 if(!COMPANY.test(q)||!PRODUCT.test(q))return null;
 const countWord=q.match(COUNT)?.[1];
 const count=countWord?questionNumber(countWord):5;
 if(count<1)return null;
 return {count,answers};
}

function candidate(id,question,reply){
 const [answer,source]=String(reply||'').split('\n出处：');
 if(!source||/暂未|未找到|不同记载|不一致/u.test(answer))return null;
 return {id,question,answer,source};
}

export function quizNeedsWoodTraining(request,followup){
 if(followup)return followup.items.includes('wood-flat-structure');
 return request?.groups?.some(group=>group.label==='木门'&&(!group.focus||WOOD_STRUCTURE.test(group.focus)))||false;
}

export function quizNeedsSteelTraining(request,followup){
 if(followup)return followup.items.some(id=>STEEL_TOPIC_ID.test(id));
 return request?.groups?.some(group=>group.label==='钢质门')||false;
}

function businessCompanyQuiz(sources,company){
 const listing=candidate('company-listing-review',
  '同事把王力创立年份当成了上市年份。给客户的公司简介应该怎样更正？请说出创立年份、上市日期、交易所和股票代码。',
  companyListingAnswer({fields:['founding','date','exchange','code']},sources.catalog));
 const factoryRows=(sources.catalog?.facts||[]).filter(row=>row.topic==='factory'&&row.catalog==='c2'&&Number.isInteger(row.page)&&row.page>0)
  .map(row=>({page:row.page,answer:factChinese(String(row.text||''))}))
  .filter(row=>row.answer?.includes('永康工厂'));
 const factoryAnswers=new Set(factoryRows.map(row=>row.answer));
 const factory=factoryAnswers.size===1&&{
  id:'company-factory-review',
  question:'客户把永康工厂获评“未来工厂”和获工信部 5G 工厂认证写成了同一年。按画册应该怎样核对这两个年份？',
  answer:factoryRows[0].answer,
  source:[...new Set(factoryRows.map(row=>`零售画册 PDF第${row.page}页`))].join('、')+'。',
 };
 const record=company.find(item=>item.id==='record');
 const recordReview=record&&{...record,id:'company-record-review',
  question:'客户看到吉尼斯纪录后，问能否写成“王力所有门锁都获得国际认证”。你会怎么回复？请说出真实纪录的中英文名称。',
  answer:`这项纪录对应开锁直播，不能据此确认所有产品的认证。请按具体型号核对认证文件。${record.answer}`};
 return [listing,factory,recordReview,...company.filter(item=>item.id!=='record'&&!listing)].filter(Boolean);
}

function quizCandidates({catalog,foldout},allModels=false){
 const company=[
  candidate('record','王力获得了哪项吉尼斯世界纪录？',foldoutFactReply(foldout,{kind:'record'})),
  ...[
   ['date','王力安防在哪一年上市？'],
   ['founding','王力创立于哪一年？'],
   ['exchange','王力安防在哪家交易所上市？'],
   ['code','王力安防的股票代码是多少？'],
  ].map(([field,question])=>candidate('company-'+field,question,companyListingAnswer({fields:[field]},catalog))),
 ].filter(Boolean);
 const distinct=new Map((foldout?.products||[]).filter(row=>/-G$/i.test(row.model)).map(row=>[foldoutModelKey(row.model),row]));
 const products=[];
 const offlineRows=[...distinct.values()].filter(row=>String(row.specs?.['Key features']||'').split(/[+·、；;，,]/u).some(feature=>feature.trim()==='微信小程序离线码'));
 for(const offline of allModels?offlineRows:offlineRows.slice(0,1)){
  products.push(candidate('offline:'+foldoutModelKey(offline.model),`${offline.model} 在正式折页上列出了哪种离线开锁方式？`,
   `支持微信小程序离线码。\n出处：《${foldout.file.name}》第 ${offline.page} 页。`));
 }
 const usedSeries=new Set();
 for(const row of distinct.values()){
  const type=row.specs?.Type;
  if(!type||!allModels&&usedSeries.has(type))continue;
  const item=candidate('series:'+foldoutModelKey(row.model),`${row.model} 属于哪个智能锁系列？`,foldoutFactReply(foldout,{kind:'series',model:row.model}));
  if(item){products.push(item);usedSeries.add(type);}
 }
 return {company,products};
}

function doorQuizCandidates({catalog,woodTraining,steelTraining},includeLegacy=false){
 const woodCraft=new Map(),woodGlass=new Map(),steel=new Map(),steelFinishes=new Map();
 const steelRows=[];
 const catalogues={c1:'工程画册',c2:'零售画册',c3:'静音木门画册'};
 function add(pool,prefix,row,question,answer){
  const id=prefix+':'+foldoutModelKey(row.model);
  if(!QUESTION_ID.test(id))return;
  const item={id,question:row.model+' '+question,answer,source:`${catalogues[row.catalog]} PDF第${row.page}页。`};
  if(!pool.has(id))pool.set(id,item);
  else if(pool.get(id)?.answer!==answer)pool.set(id,null);
 }
 for(const row of catalog?.products||[]){
  if(typeof row.model!=='string'||!catalogues[row.catalog]||!Number.isInteger(row.page)||row.page<1)continue;
  if(row.category==='wooden_door'&&row.catalog==='c3'){
   const glass=hollowGlassOption(row);
   const craft=String(row.specs?.Craft||'').match(/^(\d+)\s*mm\s+Ultra-Clear (?:Double-Sided Sandblast|Fluted Single-Sided Sandblast)$/i);
   if(glass)add(woodGlass,'wg',row,'遇到客户指定要中空玻璃时，应确认哪组可选玻璃规格？',`可选 ${glass} 中空玻璃。`);
   if(craft)add(woodCraft,'wc',row,'在静音木门画册中列出的超白玻璃厚度是多少？',`${craft[1]} mm。`);
  }
  if(['security_door','smart_door'].includes(row.category)&&row.catalog!=='c3'){
   steelRows.push(row);
   const panel=doorPanelFields(row);
   if(panel)add(steel,'sl',row,'的钢质门扇面板厚度是多少？',`${panel.thickness} mm。`);
   if(panel?.copperFinish){
    add(steelFinishes,'sq',row,'的客户看了样门，要求报价写成铜板。画册列的基材和外观处理分别是什么？',
     '画册列的是钢板和仿铜饰面。报价应写钢板仿铜饰面。');
    if(includeLegacy)add(steelFinishes,'sf',row,'的钢质门扇面板采用什么外观处理？','仿铜饰面。');
   }
  }
 }
 const [firstCraft,...moreCraft]=[...woodCraft.values()].filter(Boolean);
 const [firstGlass,...moreGlass]=[...woodGlass.values()].filter(Boolean);
 const structure=woodTraining&&candidate('wood-flat-structure',
  '客户拿到平开木门报价，问整套门除了门扇还包含哪些主要结构。你会怎么解释三项组成？',
  trainingAnswer(woodTraining,QUIZ_WOOD_LOOKUP));
 const max=steel.get('sl:X50MAX'),pro=steel.get('sl:X50PRO');
 const maxThickness=parseFloat(max?.answer),proThickness=parseFloat(pro?.answer);
 const comparison=max&&pro&&maxThickness!==proThickness&&{
  id:'sc:X50MAX-X50PRO',
  question:'客户选门时只关心钢质门扇面板的厚度。X50 Max 和 X50 Pro 的面板分别多厚？哪一款更厚？',
  answer:`X50 Max 为 ${max.answer.replace(/。$/u,'')}，X50 Pro 为 ${pro.answer.replace(/。$/u,'')}；${maxThickness>proThickness?'X50 Max':'X50 Pro'} 更厚。`,
  source:`${max.source.replace(/。$/u,'')}、${pro.source}`,
 };
 return {
  木门:(structure?[structure,firstGlass,firstCraft,...moreCraft,...moreGlass]:[firstCraft,firstGlass,...moreCraft,...moreGlass]).filter(Boolean),
  钢质门:[...steelFinishes.values(),comparison,...steelQuizCandidates(steelRows,steelTraining).filter(item=>STEEL_TOPIC_ID.test(item.id)),...steel.values()].filter(Boolean),
 };
}

function focusCandidates(group,items){
 if(!group.focus)return items;
 const fields={
  企业:[[/上市|股票|交易所/u,/^company-(?:listing-review|date|exchange|code)$/], [/成立|创立/u,/^company-(?:listing-review|founding)$/], [/工厂|5G/iu,/^company-factory-review$/], [/吉尼斯|纪录/u,/^(?:company-record-review|record)$/]],
  智能锁:[[/开锁|解锁|离线码/u,/^offline:/], [/系列|几点零/u,/^series:/]],
  木门:[[WOOD_STRUCTURE,/^wood-flat-structure$/], [/中空玻璃/u,/^wg:/], [/玻璃.*厚度|超白玻璃/u,/^wc:/]],
  钢质门:[[/厚度|多厚/u,/^(?:sl|sc):/], [/饰面|外观|仿铜/u,/^sq:/]],
 };
 const matched=fields[group.label]?.filter(([term])=>term.test(group.focus))||[];
 if(group.label==='钢质门'&&!matched.length)return items.filter(item=>steelQuizFocus(group.focus,item));
 return matched.length?items.filter(item=>matched.every(([,id])=>id.test(item.id))):[];
}

function canAppend(selected,item){
 return selected.length<MAX_QUESTIONS&&quizContext([...selected.map(row=>row.id),item.id],MAX_QUESTIONS).length<=MAX_CONTEXT_LENGTH;
}

export function knowledgeQuizReply(request,sources){
 const {company,products}=quizCandidates(sources);
 const selected=[];
 const concepts=new Set();
 const groups=[],shortages=[];
 if(request.groups){
  const pools={[LOCK_ENGLISH]:LOCK_TERMS,企业:businessCompanyQuiz(sources,company),智能锁:products.map(item=>item.id.startsWith('offline:')?
   {...item,question:item.question.replace(/^(.+?) 在正式折页上列出了哪种离线开锁方式？$/u,'客户问不联网时怎样开门。正式折页给 $1 列出了哪种离线开锁方式？')}:item),
   ...doorQuizCandidates(sources)};
  for(const requested of request.groups){
   const {label,count,focus}=requested;
   const group=[];
   for(const item of focusCandidates(requested,pools[label]||[])){
    if(group.length>=count)break;
    const concept=quizConcept(item);
    if(concepts.has(concept)||!canAppend(selected,item))continue;
    concepts.add(concept);
    selected.push(item);
    group.push(item);
   }
   if(group.length)groups.push({label,items:group});
   if(group.length<count)shortages.push(`${label}${focus?`（${focus}）`:''}要求 ${count} 道，本次可提供 ${group.length} 道`);
  }
 }else{
  for(let i=0;i<Math.max(company.length,products.length)&&selected.length<request.count;i++){
   for(const item of [company[i],products[i]]){
    if(item&&selected.length<request.count&&canAppend(selected,item))selected.push(item);
   }
  }
 }
 if(!selected.length)return {answer:shortages.length?`这次暂时无法出题。${shortages.join('；')}。`:'目前没有读到可核对的公司或产品资料，暂时无法据此出题。',count:0};
 const lines=[selected.length<request.count?`目前能根据已核对资料出 ${selected.length} 道题。`:`给你 ${selected.length} 道公司和产品知识题。`];
 let position=0;
 for(const {label,items} of groups.length?groups:[{items:selected}]){
  if(label)lines.push('',label);
  for(const item of items)lines.push(`${++position}. ${item.question}`);
 }
 const unallocated=request.groups?request.count-request.groups.reduce((sum,group)=>sum+group.count,0):0;
 if(unallocated>0)shortages.push(`还差 ${unallocated} 道题未指定类别`);
 if(shortages.length)lines.push('',shortages.join('；')+'。');
 if(request.answers){
  lines.push('', '参考答案',...selected.map((item,i)=>`${i+1}. ${item.answer}`),
   '\n出处：'+selected.map((item,i)=>`第 ${i+1} 题 ${item.source.replace(/。$/u,'')}`).join('；')+'。');
 }
 return {answer:lines.join('\n'),count:selected.length,context:quizContext(selected.map(item=>item.id))};
}

export function knowledgeQuizAnswer(turn,sources){
 const {company,products}=quizCandidates(sources,true);
 const doors=turn.items.some(id=>/^(?:wg|wc|sl|sf|sc|sq):|^wood-flat-structure$/u.test(id)||STEEL_TOPIC_ID.test(id))?Object.values(doorQuizCandidates(sources,true)).flat():[];
 const candidates=new Map([...company,...businessCompanyQuiz(sources,company),...products,...doors,...LOCK_TERMS].map(item=>[item.id,item]));
 const references=[];
 let cursor=turn.cursor;
 const lines=turn.numbers.map(number=>{
  if(number<1||number>turn.items.length)return `这套题共 ${turn.items.length} 道，请问第 1 至 ${turn.items.length} 题。`;
  cursor=number;
  const item=candidates.get(turn.items[number-1]);
  if(!item)return `第 ${number} 题的资料暂时无法核对，请稍后重试。`;
  references.push(`第 ${number} 题 ${item.source.replace(/。$/u,'')}`);
  return `第 ${number} 题　${item.answer}`;
 });
 const answer=[...new Set(lines)].join('\n')+(references.length?'\n出处：'+references.join('；')+'。':'');
 return {answer,count:references.length,context:quizContext(turn.items,cursor)};
}
