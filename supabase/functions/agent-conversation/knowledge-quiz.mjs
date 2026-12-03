import {companyListingAnswer} from './company-listing-turn.mjs';
import {foldoutFactReply,foldoutModelKey} from './catalog-foldout.mjs';

const CREATE=/(?:准备|设计|编写|拟|出|给|列).{0,45}(?:问题|考题|练习题|知识题|测验|道[^，。？！]{0,30}题|个题)|出题/u;
const COMPANY=/公司|企业|王力|WONLY/iu;
const PRODUCT=/产品|智能锁|门窗|木门|防火门/u;
const COUNT=/(\d{1,2}|[一二两三四五六七八九十])\s*(?:道|个\s*(?:题|问题|考题|练习)|题)/u;
const CHINESE_COUNTS='一二三四五六七八九十';

export function knowledgeQuizRequest(value){
 const q=String(value||'').normalize('NFKC').trim();
 if(!CREATE.test(q)||!COMPANY.test(q)||!PRODUCT.test(q)||
   /别出题|不要出题|根据我(?:上传|发)|《[^》]+》|题库第|客户问了|我要回复|竞品|其他公司/u.test(q))return null;
 const countWord=q.match(COUNT)?.[1];
 const count=!countWord?5:/^[0-9]+$/u.test(countWord)?Number(countWord):countWord==='两'?2:CHINESE_COUNTS.indexOf(countWord)+1;
 if(count<1)return null;
 const answers=!/不要(?:附|给|写)?答案|不(?:给|带|附)答案|只(?:给|列|要)(?:题目|问题)/u.test(q)&&/答案|问答/u.test(q);
 return {count,answers};
}

function candidate(question,reply){
 const [answer,source]=reply.split('\n出处：');
 if(!source||/暂未|未找到|不同记载|不一致/u.test(answer))return null;
 return {question,answer,source};
}

export function knowledgeQuizReply(request,{catalog,foldout}){
 const company=[
  candidate('王力获得了哪项吉尼斯世界纪录？',foldoutFactReply(foldout,{kind:'record'})),
  ...[
   ['date','王力安防在哪一年上市？'],
   ['founding','王力创立于哪一年？'],
   ['exchange','王力安防在哪家交易所上市？'],
   ['code','王力安防的股票代码是多少？'],
  ].map(([field,question])=>candidate(question,companyListingAnswer({fields:[field]},catalog))),
 ].filter(Boolean);
 const distinct=new Map((foldout?.products||[]).filter(row=>/-G$/i.test(row.model)).map(row=>[foldoutModelKey(row.model),row]));
 const products=[];
 const offline=[...distinct.values()].find(row=>String(row.specs?.['Key features']||'').split(/[+·、；;，,]/u).some(feature=>feature.trim()==='微信小程序离线码'));
 if(offline){
  products.push(candidate(`${offline.model} 在正式折页上列出了哪种离线开锁方式？`,
   `支持微信小程序离线码。\n出处：《${foldout.file.name}》第 ${offline.page} 页。`));
 }
 const usedSeries=new Set();
 for(const row of distinct.values()){
  const type=row.specs?.Type;
  if(!type||usedSeries.has(type))continue;
  const item=candidate(`${row.model} 属于哪个智能锁系列？`,foldoutFactReply(foldout,{kind:'series',model:row.model}));
  if(item){products.push(item);usedSeries.add(type);}
 }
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
 return {answer:lines.join('\n'),count:selected.length};
}
