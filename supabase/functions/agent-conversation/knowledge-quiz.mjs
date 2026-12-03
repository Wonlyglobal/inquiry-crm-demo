import {companyListingAnswer} from './company-listing-turn.mjs';
import {foldoutFactReply,foldoutModelKey} from './catalog-foldout.mjs';

const CREATE=/(?:准备|设计|编写|拟|出|给|列).{0,45}(?:问题|考题|练习题|知识题|测验|道[^，。？！]{0,30}题|个题)|出题/u;
const COMPANY=/公司|企业|王力|WONLY/iu;
const PRODUCT=/产品|智能锁|门窗|木门|防火门/u;
const COUNT=/(\d{1,2}|[一二两三四五六七八九十])\s*(?:道|个\s*(?:题|问题|考题|练习)|题)/u;
const CHINESE_COUNTS='一二三四五六七八九十';
const CONTEXT='knowledge-quiz:v1|';
const QUESTION_ID=/^(?:record|company-(?:date|founding|exchange|code)|(?:offline|series):[A-Z0-9-]{2,25})$/u;
function questionNumber(word){
 if(/^[0-9]+$/u.test(word))return Number(word);
 if(word==='两')return 2;
 if(word.length>1&&word.startsWith('十'))return 11+CHINESE_COUNTS.indexOf(word[1]);
 return CHINESE_COUNTS.indexOf(word)+1;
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
 if(extra!==undefined||!items.length||items.length>24||!items.every(id=>QUESTION_ID.test(id))||
   new Set(items).size!==items.length||!Number.isInteger(cursor)||cursor<0||cursor>items.length)return null;
 return {items,cursor};
}

export function knowledgeQuizFollowup(value,history){
 const current=readQuizContext(history);
 if(!current)return null;
 const q=String(value||'').normalize('NFKC').trim().replace(/[。？！?!\s]+$/u,'');
 if(!q||q.length>160||/换题|换一套|重出|出题|第.{0,5}(?:页|章)|客户/u.test(q))return null;
 const numbers=[...q.matchAll(/第\s*(\d{1,2}|十[一二三四五六七八九]|[一二两三四五六七八九十])\s*(?:道)?题/gu)].map(match=>questionNumber(match[1]));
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
 if(!CREATE.test(q)||!COMPANY.test(q)||!PRODUCT.test(q)||
   /别出题|不要出题|根据我(?:上传|发)|《[^》]+》|题库第|客户问了|我要回复|竞品|其他公司/u.test(q))return null;
 const countWord=q.match(COUNT)?.[1];
 const count=countWord?questionNumber(countWord):5;
 if(count<1)return null;
 const answers=!/不要(?:附|给|写)?答案|不(?:给|带|附)答案|只(?:给|列|要)(?:题目|问题)/u.test(q)&&/答案|问答/u.test(q);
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

export function knowledgeQuizReply(request,sources){
 const {company,products}=quizCandidates(sources);
 const selected=[];
 for(let i=0;i<Math.max(company.length,products.length)&&selected.length<request.count;i++){
  if(company[i])selected.push(company[i]);
  if(products[i]&&selected.length<request.count)selected.push(products[i]);
 }
 if(!selected.length)return {answer:'目前没有读到可核对的公司或产品资料，暂时无法据此出题。',count:0};
 const questions=selected.map((item,i)=>`${i+1}. ${item.question}`);
 const lines=[selected.length<request.count?`目前能根据已核对资料出 ${selected.length} 道题。`:`给你 ${selected.length} 道公司和产品知识题。`,...questions];
 if(request.answers){
  lines.push('', '参考答案',...selected.map((item,i)=>`${i+1}. ${item.answer}`),
   '\n出处：'+selected.map((item,i)=>`第 ${i+1} 题 ${item.source.replace(/。$/u,'')}`).join('；')+'。');
 }
 return {answer:lines.join('\n'),count:selected.length,context:quizContext(selected.map(item=>item.id))};
}

export function knowledgeQuizAnswer(turn,sources){
 const {company,products}=quizCandidates(sources,true);
 const candidates=new Map([...company,...products].map(item=>[item.id,item]));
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
