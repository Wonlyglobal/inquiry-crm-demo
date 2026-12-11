import {matchingNamedMaterials} from './named-material.mjs';
import {exportModelCodes,materialModelCodes} from './product-input.mjs';

const INDEX={bucket:'agent-private-knowledge',path:'smart-lock-foldout-current-v1.json'};
const MODEL=/^[A-Z]{1,4}\s?\d{1,4}(?:\s?(?:Pro|Max|Lite|Plus))?(?:-[A-Z0-9]{1,6})?$/i;
export const FOLDOUT_CATALOGUE='smart-lock-foldout';

// Only a single explicitly named model and a general feature request use the foldout route.
export function foldoutFeatureModel(value){
 const question=String(value||'').normalize('NFKC').trim().replace(/^(?:换成|那就|那)\s*/,'');
 const match=question.match(/^(?:请问\s*)?(.+?)\s*(?:的\s*)?(?:有哪些功能|有什么功能|主要功能是什么|有哪些主要功能|主要功能|功能介绍)[。？！?!]?$/u);
 const model=match?.[1].trim();
 return model&&MODEL.test(model)?model:null;
}

export const foldoutModelKey=model=>model.normalize('NFKC').toUpperCase().replace(/\s+/g,'').replace(/^([A-Z]+)-(\d)/,'$1$2');
export function matchFoldoutFeatures(foldout,model){
 if(!foldout||foldout.exportSuffix!=='-G'||!model)return null;
 const asked=foldoutModelKey(model);
 const selected=foldout.products.find(row=>{
  if(typeof row?.model!=='string')return false;
  const key=foldoutModelKey(row.model);
  return key.endsWith('-G')&&(asked===key||asked===key.slice(0,-2));
 });
 return selected?foldout.products.filter(row=>typeof row?.model==='string'&&foldoutModelKey(row.model)===foldoutModelKey(selected.model)):null;
}

export function foldoutAliasQuestion(value){
 const q=String(value||'').normalize('NFKC');
 if(!/什么关系|关系是什么|同一个型号|同一款|同款|是否一样/u.test(q))return null;
 const pairs=[...q.matchAll(/\b([A-Z]{1,4}\d{1,4}(?:\s?(?:Pro|Max|Lite|Plus))?)(-G)?\b/gi)];
 if(pairs.length!==2)return null;
 const [a,b]=pairs;
 if(Boolean(a[2])===Boolean(b[2])||foldoutModelKey(a[1])!==foldoutModelKey(b[1]))return null;
 return a[2]?b[1]:a[1];
}

export function foldoutAliasReply(foldout,oldModel){
 const matches=matchFoldoutFeatures(foldout,oldModel);
 if(!matches)return '当前没有可核对的正式折页条目，暂不能确认这两个名称的对应关系。';
 const formal=matches[0].model;
 const pages=[...new Set(matches.map(row=>row.page))].join('、');
 return `旧画册里写作 ${oldModel}，正式海外折页写作 ${formal}。这是同一基础型号的新旧命名。具体配置按各自版本核对。\n出处：《${foldout.file.name}》第 ${pages} 页。`;
}

export function foldoutFeatureCheck(value){
 const q=String(value||'').normalize('NFKC').trim();
 const m=q.match(/^(?:请问\s*)?(.+?)\s*(?:的\s*)?(?:有没有|是否支持|有无|支持)(?:\s*)(猫眼|逗留抓拍|徘徊侦测)(?:和|及|、)?(猫眼|逗留抓拍|徘徊侦测)?(?:吗)?[？?。]?$/u)
  ||q.match(/^(.+?)\s*的\s*(猫眼|逗留抓拍|徘徊侦测)(?:和|及|、)?(猫眼|逗留抓拍|徘徊侦测)?(?:有吗|支持吗)[？?。]?$/u);
 const model=m?.[1].trim();
 return model&&MODEL.test(model)?{model,features:m.slice(2).filter(Boolean)}:null;
}
export function foldoutFeatureCheckReply(check,rows,foldout,legacy=[]){
 const evidence={'微信小程序离线码':/微信小程序.{0,6}离线(?:密码|码)|WeChat.{0,24}offline (?:passcode|code)/i,'猫眼':/猫眼|door\s*viewer|peephole/i,'逗留抓拍':/逗留抓拍|徘徊抓拍|loiter(?:ing)?.{0,35}(?:snapshot|capture)/i,'徘徊侦测':/徘徊(?:侦测|检测)|loiter(?:ing)?.{0,15}detect/i};
 const negative=/不支持|没有|无此|无猫眼|无逗留|不带|未配|无法|不提供|not supported|without|no /i;
 const featureFields=/特色功能|主要功能|标准功能|^Key features$|^Unlocking$|^Signature features$|^Standard features$/i;
 const entries=source=>Object.entries(source.specs||{}).filter(([label])=>featureFields.test(label)).flatMap(([,value])=>String(value).split(/[+·、；;，,]/));
 const official=rows.flatMap(entries),references=[];
 const lines=check.features.map(name=>{
  const matched=official.filter(entry=>evidence[name].test(entry));
  const yes=matched.some(entry=>!negative.test(entry)),no=matched.some(entry=>negative.test(entry));
  const result=yes&&no?'折页条目写法不一致，需核对配置。':yes?'正式折页明确列出。':no?'正式折页写明不支持或未配备。':'正式折页未找到明确说明。';
  const old=legacy.filter(row=>entries(row).some(entry=>evidence[name].test(entry)&&!negative.test(entry)));
  const oldRefs=[...new Set(old.map(row=>row.title+'第 '+row.page+' 页'))];
  references.push(...oldRefs);
  return '- '+name+'：'+result+(oldRefs.length?'旧版 '+oldRefs.join('、')+' 有列出。':'');
 });
 const pages=[...new Set(rows.map(row=>row.page))].join('、');
 return '按正式海外折页核对 '+rows[0].model+'。\n'+lines.join('\n')+'\n出处：《'+foldout.file.name+'》第 '+pages+' 页'+([...new Set(references)].length?'；'+[...new Set(references)].join('、'):'')+'。';
}

export function foldoutNamingQuestion(value){
 const q=String(value||'').normalize('NFKC');
 return /(?:智能锁|型号|海外版)/u.test(q)&&/(?:型号.*(?:命名|后缀)|(?:命名|后缀).*规则|[-－]G.{0,10}(?:什么意思|是什么意思|表示什么|代表什么)|(?:海外版|海外型号).{0,20}(?:都加|都带|后缀|怎么命名))/iu.test(q);
}

export function foldoutNamingReply(foldout){
 if(!foldout?.exportSuffix)return '目前没有可核对的海外版型号命名资料。';
 const models=foldout.products.filter(row=>row.model.endsWith(foldout.exportSuffix));
 const names=models.map(row=>row.model).join('、');
 return `按最新命名规则，王力海外版智能锁型号统一以 ${foldout.exportSuffix} 结尾。${names?`本次正式折页列出的海外版型号有 ${names}。`:''}回答会为旧画册的海外版型号补上后缀，出处保留原名。具体配置按完整型号核对。`+(models.length?`\n来源：《${foldout.file.name}》第 ${[...new Set(models.map(row=>row.page))].join('、')} 页。`:'');
}

// This page heading was checked against the formal PDF. Require the same authorized bytes.
const RECORD_PAGE_BY_HASH={
 '0a255a5f3d22a018e48b5bca2615482c65e90c46f3ab15d821a3ac4d2c1cb0c1':1,
};
export function foldoutFactQuestion(value){
 const q=String(value||'').normalize('NFKC').trim();
 if(/吉尼斯|guinness/i.test(q)&&/王力|WONLY|我司|我们公司/i.test(q)&&
    /哪(?:一)?(?:项|个)|什么|获得|创下|保持|英文|中文/.test(q)&&
    !/多少(?:小时|分钟)|多久|哪一年|什么时候|哪天/.test(q))return {kind:'record'};
 const generation=q.match(/([1-9一二三四五六七八九])\s*[.点]\s*(?:0|零)/u)?.[1];
 const models=materialModelCodes(q);
 if(models.length===1&&/(?:属于|归到|是哪|是几|第几|算哪|是啥).{0,15}(?:系列|几点零|几代|哪代)|几点零|(?:哪个|哪一|什么)系列/.test(q)){
  return {kind:'series',model:exportModelCodes(q)[0]||models[0]};
 }
 if(generation&&!models.length&&/什么锁|哪些(?:锁|智能锁|型号)|哪(?:个|款|些款)|有哪些/.test(q)&&/锁|系列|型号/.test(q))return {kind:'series_models',generation:(Number(generation)||'一二三四五六七八九'.indexOf(generation)+1)+'.0'};
 return null;
}

export function foldoutFactReply(foldout,request){
 if(!foldout)return '暂未取得可核对的正式海外折页，请稍后重试。';
 const cite=pages=>'\n出处：《'+foldout.file.name+'》第 '+[...new Set(pages)].join('、')+' 页。';
 if(request.kind==='record'){
  const page=foldout.recordPage;
  return page?'王力安防获得的是「最长时间技术性开锁」吉尼斯世界纪录。正式英文折页写作 Longest lockpicking live stream (video)。'+cite([page])
   :'本次尚未核对到正式折页中可引用的吉尼斯纪录名称。';
 }
 const type=row=>String(row.specs?.Type||'').trim();
 if(request.kind==='series_models'){
  const matches=foldout.products.filter(row=>type(row).startsWith(request.generation+' '));
  return matches.length?'正式折页的 '+type(matches[0])+'列出 '+[...new Set(matches.map(row=>row.model))].join('、')+'。'+cite(matches.map(row=>row.page))
   :'正式折页中暂未找到 '+request.generation+' 系列的可核对型号。';
 }
 const exact=foldout.products.filter(row=>foldoutModelKey(row.model)===foldoutModelKey(request.model));
 const matches=(exact.length?exact:matchFoldoutFeatures(foldout,request.model)||[]).filter(row=>/^\d+\.0\s+\S+系列$/.test(type(row)));
 const series=[...new Set(matches.map(type))];
 if(series.length===1)return matches[0].model+' 属于 '+series[0]+'。'+cite(matches.map(row=>row.page));
 if(series.length>1)return matches[0].model+' 在正式折页中的系列标注不一致，需核对对应条目。'+cite(matches.map(row=>row.page));
 return '正式折页中暂未找到 '+request.model+' 的可核对系列标注。';
}

export async function loadCatalogFoldout(admin,loadAuthorized,{exactName,featureModel,currentOnly=false}={}){
 const {data,error}=await admin.storage.from(INDEX.bucket).download(INDEX.path);
 if(error||!data||data.size>24000)return null;
 const record=JSON.parse(await data.text());
 if(record?.schema!=='smart-lock-foldout-v1'||typeof record.name!=='string'||!/^.{1,115}\.pdf$/iu.test(record.name)||
  !/^[a-f0-9]{64}$/.test(record.sha256)||!Array.isArray(record.products)||record.products.length>24||
  (exactName&&record.name.normalize('NFKC')!==exactName.normalize('NFKC')))return null;
 if(featureModel&&!matchFoldoutFeatures(record,featureModel))return null;
 const authorized=await loadAuthorized(record.name);
 if(authorized.status!=='available')return null;
 const asset=matchingNamedMaterials(authorized,{name:record.name}).find(item=>item.document?.sha256===record.sha256&&(!currentOnly||item.isCurrentVersion===true));
 if(!asset||asset.document.status!=='ready')return null;
 const products=record.products.flatMap(row=>{
  if(typeof row?.model!=='string'||!MODEL.test(row.model)||!Number.isInteger(row.page)||row.page<1||row.page>asset.document.pages_total)return [];
  const specs=Object.fromEntries(Object.entries(row.specs||{}).filter(([key,value])=>['Type','Key features','Unlocking','Colour','Applications'].includes(key)&&typeof value==='string'&&value.length<=180&&!/[\r\n]/.test(value)));
  return [{model:row.model,page:row.page,specs,category:'smart_lock',catalog:FOLDOUT_CATALOGUE}];
 });
 if(products.length!==record.products.length||!products.length)return null;
 const exportSuffix=record.exportSuffix==='-G'?record.exportSuffix:'';
 const recordPage=RECORD_PAGE_BY_HASH[record.sha256];
 return {products,exportSuffix,recordPage:recordPage<=asset.document.pages_total?recordPage:undefined,pageCount:asset.document.pages_total,source:{id:FOLDOUT_CATALOGUE,edition:typeof asset.versionLabel==='string'?asset.versionLabel:''},file:{id:asset.id,name:asset.name,type:asset.type}};
}

export function foldoutPageReply(foldout,page){
 if(page>foldout.pageCount)return {answer:`这份折页共 ${foldout.pageCount} 页。`,materials:[foldout.file]};
 const models=foldout.products.filter(row=>row.page===page).map(row=>row.model);
 const answer=models.length?`第 ${page} 页列出 ${models.length} 款智能锁。\n${models.map((model,index)=>`${index+1}. ${model}`).join('\n')}`:`第 ${page} 页没有可核对的型号清单。`;
 return {answer:`${answer}\n来源：《${foldout.file.name}》第 ${page} 页。`,materials:[foldout.file]};
}
