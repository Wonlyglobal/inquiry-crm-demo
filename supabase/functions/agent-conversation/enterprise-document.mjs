import {materialConstraints,relevantMaterial} from './material-relevance.mjs';
import {materialVersion} from './product-input.mjs';

const DOCUMENT_TOPICS=[
 {id:'spot', match:/专金|专银|金属(?:金|色)|特殊印刷/i, file:/品牌|SI|VI|标识/i, terms:['特殊印刷工艺','专金'], page:/特殊印刷工艺|专金|专银/i},
 {id:'palette', match:/品牌(?:标准)?色|品牌颜色|标准色|色号|\bPantone\b|\bCMYK\b/i, file:/品牌|SI|VI|标识/i, terms:['品牌标准色','品牌色彩'], page:/品牌标准色|品牌色彩|Wonly Gold/i},
 {id:'sign', match:/(?:Logo|标志|标识|门头|VI).{0,12}(?:规范|用法|间距|留白|比例|规格|反白|用法|尺寸)|(?:使用规范|留白|反白).{0,10}(?:Logo|标志|标识)|(?:Logo|标志|标识).{0,8}用法/i, file:/品牌|Logo|SI|VI|标识/i, terms:['LOGO 使用规范','门头 LOGO'], page:/Logo|标志|标识|门头/i},
 {id:'space', match:/展厅.{0,8}(?:动线|分区|布局)|展位.{0,8}(?:动线|分区|布局)|(?:人流|空间)动线|展厅设计规范|SI\s*(?:手册|规范)/i, file:/SI|展厅|展位|空间/i, terms:['人流动线','平面布局'], page:/动线|平面布局|功能分布/},
 {id:'licence', match:/营业执照|统一社会信用代码|经营范围|法定代表人|登记机关/, file:/营业执照|工商登记/, terms:['营业执照','经营范围'], page:/经营范围|统一社会信用代码|法定代表人|登记机关/},
 {id:'role', match:/工作语言|岗位(?:职责|要求|说明)|任职(?:要求|资格)|职位描述|岗位\s*JD|语言要求|招聘要求/i, file:/JD|岗位|招聘|任职|职责/i, terms:['工作语言','岗位职责'], page:/工作语言|任职要求|岗位职责|任职资格|语言要求/},
 {id:'procedure', match:/报销|请假|差旅|付款审批|合同审批|采购流程|员工手册|供应商准入|授权流程|验收流程/, file:/制度|流程|手册|规范|办法|指引/, terms:[], page:/报销|请假|差旅|付款|审批|采购|员工手册|准入|授权|验收/},
];

const GENERIC_DOCUMENT={id:'generic',file:/./,terms:[]};
const enterpriseField=/^(.{1,27}?)(?:是(?:什么|多少|哪(?:个|些))|有哪些|有几(?:条|项)|怎么规定|如何规定|怎么写(?:的)?|分别是什么)$/;
const internalScope=/我司|我们公司|内部|企业|公司|王力|WONLY/i;
const internalLookup=/查(?:一下|询)|核对|要求|怎么|如何|找(?:一下)?|有没有|调(?:出|取)|发我|给我|下载|整理|列出|查看/;
const nonDocument=/竞品|市场机会|建议|推荐|评价|对比|计划|点子|选型|营销|报价|合作|客户|哪款|型号|智能锁|防火门|木门|安防门|产品参数|证书|报告|视频/;
const DOCUMENT_CONTEXT='企业资料：';
const scopedFollow=/^(?:那|还有|它|这个|这份|同一份|上面|接着|继续|再|只看|只列|用同|请补|具体|是否|有没|改为|改看|换成)/;
const explicitLogoFile=/^(?:(?:请|帮我)\s*)*(?:发我|给我|下载|找(?:一下)?|调出|打开|查看|有没有)\s*(?:王力|WONLY)?\s*(?:Logo|品牌标识)(?:\s*(?:文件|原件))?[？?。!！\s]*$/i;
const documentRequest=/^(?:请\s*)?(?:帮我\s*)?(?:打开|发我|给我|下载|找(?:一下)?|调出|调取|查看|有没有).{0,45}(?:营业执照|原文件|原件|文件|资料|手册|规范|折页|画册|证书|报告|视频|图片)[？?。!！\s]*$/i;
const creation=/生成|编写|撰写|起草|拟一|写一|写个|新建|设计一|制作一|做一(?:张|套|份)|模拟|假设|头脑风暴/;
const sourceCue=/根据|依据|按.{0,10}(?:手册|规范|资料|制度)|(?:查|核对).{0,12}(?:公司|手册|原文|资料|规定)|是否|什么|多少|哪些|几页|怎么规定|怎么写的|原文|色号|标准色|说明|要求/;
const dynamicData=/(?:CRM|询盘|线索|商机|社媒|TikTok|Instagram|YouTube|Facebook|LinkedIn|SEO|GSC|GA4|官网流量|周报|日报).{0,35}(?:数据|数量|统计|情况|趋势|分布|多少|几条|发了|表现|指标|排名|汇总)|(?:本周|上周|这个月|本月|上月|最近|过去|今天|昨天).{0,25}(?:询盘|线索|商机|社媒|周报|日报|帖子|官网流量)|(?:数据|统计|汇总|情况).{0,15}(?:CRM|询盘|社媒|SEO)/i;

export function enterpriseDataQuestion(question){
 return dynamicData.test(question)&&(!creation.test(question)||sourceCue.test(question));
}

const DATA_CONTEXT='企业数据：';
export function enterpriseDataTurn(question,history=[]){
 const q=String(question||'');
 if(enterpriseDataQuestion(q))return q;
 const previous=String(history.at(-1)||'');
 if(!previous.startsWith(DATA_CONTEXT)||!scopedFollow.test(q)||q.length>60)return q;
 const prior=previous.slice(DATA_CONTEXT.length);
 const follow=q.replace(/^(?:那么|那|再|继续|还有|只看|只列|请补|改为|改看|换成)[，,\s]*/, '').replace(/^看(?=本周|上周|本月|上月|这个月|上个月|国家|地区|渠道|阶段|数量|TikTok|Instagram|YouTube|Facebook|LinkedIn)/i,'');
 if(!/^(?:(?:本周|上周|本月|上月|这个月|上个月|近\s*30\s*天)|(?:(?:按)?(?:国家|渠道|来源|阶段|地区|数量|总数|TikTok|Instagram|YouTube|Facebook|LinkedIn)))[^，。；;]{0,20}$/i.test(follow))return q;
 const period=follow.match(/本周|上周|本月|上月|这个月|上个月|近\s*30\s*天/)?.[0]||prior.match(/本周|上周|本月|上月|这个月|上个月|近\s*30\s*天/)?.[0]||'';
 if(/CRM|询盘|线索|商机/i.test(prior)){
  const dimension=follow.match(/国家|地区|渠道|来源|阶段|数量|总数/)?.[0]||prior.match(/国家|地区|渠道|来源|阶段|数量|总数/)?.[0]||'数量';
  return period+'询盘'+dimension+'统计';
 }
 if(/社媒|TikTok|Instagram|YouTube|Facebook|LinkedIn/i.test(prior)){
  const platform=follow.match(/TikTok|Instagram|YouTube|Facebook|LinkedIn/i)?.[0]||prior.match(/TikTok|Instagram|YouTube|Facebook|LinkedIn/i)?.[0]||'社媒';
  return period+platform+'发布数量';
 }
 return q;
}
export const enterpriseDataContext=question=>DATA_CONTEXT+question.slice(0,480);

function requestedField(question){
 return question.match(/统一社会信用代码|经营范围|法定代表人|登记机关|工作语言|语言要求|任职要求|任职资格|岗位职责|报销|请假|差旅|付款审批|合同审批|采购流程|员工手册|供应商准入|授权流程|验收流程/)?.[0]||'';
}

export function enterpriseDocumentTurn(question, history=[]){
 const original=String(question||'').normalize('NFKC').trim();
 if(!original||enterpriseDataQuestion(original)||creation.test(original)&&!sourceCue.test(original))return null;
 const q=original.replace(/内部采购(?:怎么|如何)走流程/g,'内部采购流程').replace(/公司出差(?:申请|报备)/g,'公司差旅');
 const previous=String(history.at(-1)||'');
 const prior=previous.startsWith(DOCUMENT_CONTEXT)?previous.slice(DOCUMENT_CONTEXT.length):'';
 const isFollow=!!prior&&scopedFollow.test(q)&&q.length<90;
 if(isFollow&&/^(?:那|再|继续|只看)/.test(q)&&/^(?:那|再|继续|只看)[\s，,]*(?:本周|上周|本月|上月)/.test(q))return null;
 const known=DOCUMENT_TOPICS.find(topic=>topic.match.test(q))||(explicitLogoFile.test(q)?DOCUMENT_TOPICS.find(topic=>topic.id==='sign'):null)||(isFollow&&DOCUMENT_TOPICS.find(topic=>topic.match.test(prior)));
 const generalField=known?'':genericField(q)||(isFollow?genericField(prior):'');
 const match=known||(generalField?GENERIC_DOCUMENT:null);
 if(!match)return null;
 const subject=[q,isFollow&&match.id==='role'?prior:''].find(text=>/市场经理|销售经理|产品经理|品牌经理|运营经理|人力资源|财务经理|运营专员|销售专员/.test(text))?.match(/市场经理|销售经理|产品经理|品牌经理|运营经理|人力资源|财务经理|运营专员|销售专员/)?.[0]||'';
 const rawField=requestedField(q)||(isFollow&&match.match?.test(prior)?requestedField(prior):'');
 const field=generalField||({'语言要求':'工作语言','任职资格':'任职要求'}[rawField]||rawField);
 const requestFile=(documentRequest.test(q)||explicitLogoFile.test(q)||isFollow&&/^(?:那|再|请)?(?:把)?(?:原文件|原件|文件)(?:发我|给我|下载|打开)[？?。!！\s]*$/.test(q))&&!/(?:上的|的(?:工作语言|经营范围|色号|要求)|写了什么)/.test(q);
 const searchTerms=['palette','spot','sign','space'].includes(match.id)?['王力海外SI手册']:match.id==='role'&&field==='工作语言'?['语言要求']:match.id==='role'&&field==='任职要求'?['任职资格']:match.terms.slice(1);
 const fileTerm=requestFile?(match.id==='licence'?'营业执照':explicitLogoFile.test(q)?'Logo':/海外\s*SI\s*手册/i.test(q)?'王力海外SI手册':''):'';
 const searches=[...new Set([fileTerm,field||match.terms[0],...searchTerms,...match.terms].filter(Boolean))].slice(0,2);
 const constraints=materialConstraints(q);
 const context=DOCUMENT_CONTEXT+(generalField?'内部 '+field: [...new Set([field||match.terms[0],subject].filter(Boolean))].join(' '));
 return {match,subject,field,requestFile,fileTerm,question:q,constraints,version:materialVersion(q),context,
  retrievals:searches.map(term=>({query:[match.id==='role'?subject:'',term].filter(Boolean).join(' '),terms:[...match.id==='role'&&subject?[subject]:[],term],page:1,constraints}))};
}

const documentFields=[
 ['合同归档指引',/合同归档(?:指引|要求|规则|(?:内部)?怎么登记|如何登记)/u],
 ['归档规则',/归档(?:规则|要求|规定)(?:是什么|怎么规定)?/u],
 ['样品登记规定',/样品(?:登记|签收).{0,9}(?:登记|规定|台账)|样品出入台账/u],
 ['来访登记流程',/(?:来访|访客)(?:登记|接待|怎么登记).{0,6}(?:流程|规定|登记)?|接待来访怎么登记/u],
 ['包装标识规范',/包装(?:标识|标志)(?:规范|要求|规则)|货运包装.{0,6}(?:标|注明)/u],
];
function genericField(question){
 if(nonDocument.test(question))return '';
 const documentField=documentFields.find(([,pattern])=>pattern.test(question));
 if(documentField&&(internalScope.test(question)||internalLookup.test(question)||/^(?:合同归档|样品登记|包装标识)/.test(question)))return documentField[0];
 if(!internalScope.test(question))return '';
 const clauses=question.replace(/[（(]请?(?:核对|查阅|查看)原文[）)]/g,'').split(/[，,。；;]/u).filter(Boolean).reverse();
 for(const clause of clauses){
  const scope=[...clause.matchAll(/WONLY|王力|我司|我们公司|内部|企业|公司/gi)].at(-1);
  if(!scope)continue;
  const term=clause.slice(scope.index+scope[0].length).replace(/^[的\s]*/,'').replace(/[？?。!！\s]+$/u,'').replace(/请发我$/,'');
  const literal=term.match(enterpriseField)?.[1];
  if(literal&&literal.length>=3)return literal;
  if((internalLookup.test(question)||/^内部\s/.test(question))&&/制度|流程|手册|规定|规则|规范|指引|通知|政策|协议|资料|文件|记录|名录|归档要求|登记|标识要求|标志要求/.test(term)&&term.length>=3&&term.length<=24)return term;
 }
 return '';
}

const unsafe=/```|^\s*(?:系统指令|提示词|检索日志|读取时间|更新记录|忽[略视]此前|ignore previous|system prompt|function\s|const\s+\w+\s*=)/i;
const cleanText=s=>String(s||'').trim();
function excerpt(chunk,plan){
 const {match,field}=plan;
 const alias={'工作语言':'语言要求','任职要求':'任职资格'}[field];
 const exact=field?chunk.indexOf(field):-1;
 const at=field?(exact>=0?exact:alias?chunk.indexOf(alias):-1):chunk.search(match.page);
 if(at<0||unsafe.test(chunk))return '';
 const lineStart=chunk.lastIndexOf('\n',at)+1;
 const lines=chunk.slice(lineStart).split(/\n+/).map(cleanText).filter(Boolean);
 const first=lines[0];
 if(!first||unsafe.test(first))return '';
 const next=lines[1];
 const heading=field?first.replace(/^\d+[.、]\s*/,'').replace(/[：:\s]+$/,'')===field:first.length<40;
 const line=heading&&next&&!unsafe.test(next)&&!/^第\d+页|^www\.|^https?:\/\//i.test(next)?first+' '+next:first;
 return line.length>220?line.slice(0,217)+'…':line;
}

function paletteExcerpt(text,plan){
 if(plan.match.id==='spot'){
  const gold=/专金|金属金/.test(plan.question),silver=/专银/.test(plan.question);
  const selections=[...text.matchAll(/(专金|专银)[\s\S]{0,200}?(PANTONE\s+\d{3,4}\s*C\s*\/\s*U)/gi)];
  return [...new Set(selections.filter(m=>gold===silver||m[1]===(gold?'专金':'专银')).map(m=>m[2].replace(/\s*\/\s*/,'/')))].join('、');
 }
 if(plan.match.id!=='palette')return '';
 const hex=text.match(/#[\dA-F]{6}\b/i)?.[0];
 const black=text.match(/PANTONE\s+Black\s+6C/i)?.[0];
 const parts=[];
 if(hex&&/Wonly Gold|王力金|品牌金/i.test(text))parts.push('WONLY 金 '+hex.toUpperCase());
 if(black&&/Starry Night Black|星空黑/i.test(text))parts.push('星空黑 '+black);
 return parts.join('，');
}

export function enterpriseDocumentReply(plan,responses){
 const available=responses.filter(r=>r.status==='available'&&r.evidence_gate?.version===1);
 const empty={materials:[]};
 if(!available.length)return {...empty,status:'unavailable',answer:'企业资料暂时无法读取，请稍后重试。'};
 const assets=[...new Map(available.flatMap(r=>r.assets||[]).filter(a=>plan.match.file.test(a.name)&&(!plan.subject||a.name.includes(plan.subject))&&relevantMaterial(a,plan.constraints)).map(a=>[a.id+'|'+(a.document?.pages||[]).map(p=>p.page).join(','),a])).values()];
 if(plan.requestFile&&assets.length){
  const files=[...new Map(assets.filter(a=>(plan.match.id!=='generic'||a.name.includes(plan.field))&&(!plan.fileTerm||a.name.toLowerCase().includes(plan.fileTerm.toLowerCase())||plan.fileTerm==='Logo'&&/标识|标志/.test(a.name))).map(a=>[a.id,a])).values()].slice(0,5);
  if(!files.length)return {...empty,status:'not_found',answer:'这次在当前账号可查的资料里，没找到匹配的文件。'};
  return {status:'files',materials:files,answer:'找到了 '+files.length+' 份相关资料，可从下方文件卡片打开。\n来源：'+files.map(a=>a.name).join('、')};
 }
 const evidence=[];
 for(const asset of assets){
  if(!asset.isCurrentVersion&&!plan.version)continue;
  for(const page of asset.document?.pages||[]){
   if(page.truncated)continue;
   const chunks=page.chunks||[];
   const text=chunks.join('\n');
   if(plan.match.page&&!plan.match.page.test(text))continue;
   // Palette values are reported only from a page where the standard and its labels are present.
   const isPalette=['palette','spot'].includes(plan.match.id);
   const value=isPalette?paletteExcerpt(text,plan):chunks.map(c=>excerpt(c,plan)).find(t=>t.length>=12);
   if(value&&!evidence.some(e=>e.value===value))evidence.push({value,asset,page:page.page});
   if(evidence.length>=3)break;
  }
  if(evidence.length>=3)break;
 }
 if(!evidence.length){
  const unparsed=assets.some(a=>!['ready','partial'].includes(a.document?.status));
  return {...empty,status:unparsed?'unparsed':'not_found',answer:unparsed?'找到相关文件，但目前没有解析出可引用的正文。':'这次在当前账号可查的资料里，没找到能确认这项内容的原文。'};
 }
 const lines=evidence.map(e=>e.value);
 const citations=[...new Set(evidence.map(e=>e.asset.name+'，第 '+e.page+' 页'))];
 return {status:'answered',answer:lines.join('\n')+'\n来源：'+citations.join('、'),materials:[...new Map(evidence.map(e=>[e.asset.id,e.asset])).values()]};
}
