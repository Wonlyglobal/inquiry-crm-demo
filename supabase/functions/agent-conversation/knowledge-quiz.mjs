import {companyListingAnswer} from './company-listing-turn.mjs';
import {foldoutFactReply,foldoutModelKey} from './catalog-foldout.mjs';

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
const CHINESE_DIGITS='零一二三四五六七八九';
const MAX_QUESTIONS=24;
const MAX_CONTEXT_LENGTH=500;
const CONTEXT='knowledge-quiz:v1|';
const QUESTION_ID=/^(?:record|company-(?:date|founding|exchange|code)|(?:offline|series|wg|wc|sl|sf):[A-Z0-9-]{2,25})$/u;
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
 if(extra!==undefined||!items.length||items.length>MAX_QUESTIONS||!items.every(id=>QUESTION_ID.test(id))||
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
 if(/别出题|不要出题|根据我(?:上传|发)|《[^》]+》|题库第|客户问了|我要回复|竞品|其他公司/u.test(q))return null;
 const grouped=new Map();
 const addGroup=(name,countWord)=>{
  const group=GROUPS[name],count=questionNumber(countWord);
  if(count>0)grouped.set(group,(grouped.get(group)||0)+count);
 };
 const each=q.match(EACH_COUNT);
 if(each){
  const labels=[...q.matchAll(new RegExp(GROUP_LABEL,'gu'))].map(match=>GROUPS[match[0]]);
  if(new Set(labels).size>1)for(const label of new Set(labels))addGroup(label,each[1]);
 }else{
  for(const [,count,name] of q.matchAll(GROUP_COUNT))addGroup(name,count);
  if(!grouped.size)for(const [,name,count] of q.matchAll(GROUP_TRAILING_COUNT))addGroup(name,count);
 }
 const explicitlyGrouped=grouped.size>1||grouped.size===1&&!grouped.has('企业');
 const wantsQuestions=CREATE.test(q)||explicitlyGrouped&&/^(?:请|帮我|麻烦)?(?:准备|设计|编写|拟|出|给|列)/u.test(q)&&/问题|考题|练习题|知识题|测验/u.test(q);
 if(!wantsQuestions)return null;
 const answers=!/不要(?:附|给|写)?答案|不(?:给|带|附)答案|只(?:给|列|要)(?:题目|问题)/u.test(q)&&/答案|问答/u.test(q);
 if(explicitlyGrouped){
  return {count:[...grouped.values()].reduce((sum,count)=>sum+count,0),answers,groups:[...grouped].map(([label,count])=>({label,count}))};
 }
 if(!COMPANY.test(q)||!PRODUCT.test(q))return null;
 const countWord=q.match(COUNT)?.[1];
 const count=countWord?questionNumber(countWord):5;
 if(count<1)return null;
 return {count,answers};
}

function candidate(id,question,reply){
 const [answer,source]=reply.split('\n出处：');
 if(!source||/暂未|未找到|不同记载|不一致/u.test(answer))return null;
 return {id,question,answer,source};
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

function doorQuizCandidates(catalog){
 const woodCraft=new Map(),woodGlass=new Map(),steel=new Map(),steelFinishes=new Map();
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
   const glass=String(row.specs?.['Glass option']||'').match(/^(\d+)\s*mm\s*\+\s*(\d+)A\s*\+\s*(\d+)\s*mm\s+hollow glass available$/i);
   const craft=String(row.specs?.Craft||'').match(/^(\d+)\s*mm\s+Ultra-Clear (?:Double-Sided Sandblast|Fluted Single-Sided Sandblast)$/i);
   if(glass)add(woodGlass,'wg',row,'在静音木门画册中可选的中空玻璃规格是什么？',`可选 ${glass[1]} mm + ${glass[2]}A + ${glass[3]} mm 中空玻璃。`);
   if(craft)add(woodCraft,'wc',row,'在静音木门画册中列出的超白玻璃厚度是多少？',`${craft[1]} mm。`);
  }
  if(['security_door','smart_door'].includes(row.category)){
   const panel=String(row.specs?.['Door leaf']||'');
   const thickness=panel.match(/^(\d+(?:\.\d+)?)\s*mm\s+(?:engraved\s+)?steel\s+(?:sheet|panel)\b/i);
   if(thickness)add(steel,'sl',row,'的钢质门扇面板厚度是多少？',`${thickness[1]} mm。`);
   if(thickness&&/\bwith copper-look finish$/i.test(panel)){
    add(steelFinishes,'sf',row,'的钢质门扇面板采用什么外观处理？','仿铜饰面。');
   }
  }
 }
 const [firstCraft,...moreCraft]=[...woodCraft.values()].filter(Boolean);
 const [firstGlass,...moreGlass]=[...woodGlass.values()].filter(Boolean);
 return {
  木门:[firstCraft,firstGlass,...moreCraft,...moreGlass].filter(Boolean),
  钢质门:[...steel.values(),...steelFinishes.values()].filter(Boolean),
 };
}

function canAppend(selected,item){
 return selected.length<MAX_QUESTIONS&&quizContext([...selected.map(row=>row.id),item.id],MAX_QUESTIONS).length<=MAX_CONTEXT_LENGTH;
}

export function knowledgeQuizReply(request,sources){
 const {company,products}=quizCandidates(sources);
 const selected=[];
 const groups=[],shortages=[];
 if(request.groups){
  const pools={企业:company,智能锁:products,...doorQuizCandidates(sources.catalog)};
  for(const {label,count} of request.groups){
   const group=(pools[label]||[]).slice(0,count).filter(item=>{
    if(!canAppend(selected,item))return false;
    selected.push(item);
    return true;
   });
   if(group.length)groups.push({label,items:group});
   if(group.length<count)shortages.push(`${label}要求 ${count} 道，本次可提供 ${group.length} 道`);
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
 if(shortages.length)lines.push('',shortages.join('；')+'。');
 if(request.answers){
  lines.push('', '参考答案',...selected.map((item,i)=>`${i+1}. ${item.answer}`),
   '\n出处：'+selected.map((item,i)=>`第 ${i+1} 题 ${item.source.replace(/。$/u,'')}`).join('；')+'。');
 }
 return {answer:lines.join('\n'),count:selected.length,context:quizContext(selected.map(item=>item.id))};
}

export function knowledgeQuizAnswer(turn,sources){
 const {company,products}=quizCandidates(sources,true);
 const doors=turn.items.some(id=>/^(?:wg|wc|sl|sf):/.test(id))?Object.values(doorQuizCandidates(sources.catalog)).flat():[];
 const candidates=new Map([...company,...products,...doors].map(item=>[item.id,item]));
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
