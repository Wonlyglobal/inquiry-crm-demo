import {matchingNamedMaterials} from './named-material.mjs';

const INDEX={bucket:'agent-private-knowledge',path:'smart-lock-foldout-current-v1.json'};
const MODEL=/^[A-Z]{1,4}\s?\d{1,4}(?:\s?(?:Pro|Max|Lite|Plus))?(?:-[A-Z0-9]{1,6})?$/i;
export const FOLDOUT_CATALOGUE='smart-lock-foldout';

// Only a single explicitly named model and a general feature request use the foldout route.
export function foldoutFeatureModel(value){
 const question=String(value||'').normalize('NFKC').trim();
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
 if(!/什么关系|同一个型号|同一款|同款|是否一样/u.test(q))return null;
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

export async function loadCatalogFoldout(admin,loadAuthorized,{exactName,featureModel}={}){
 const {data,error}=await admin.storage.from(INDEX.bucket).download(INDEX.path);
 if(error||!data||data.size>24000)return null;
 const record=JSON.parse(await data.text());
 if(record?.schema!=='smart-lock-foldout-v1'||typeof record.name!=='string'||!/^.{1,115}\.pdf$/iu.test(record.name)||
  !/^[a-f0-9]{64}$/.test(record.sha256)||!Array.isArray(record.products)||record.products.length>24||
  (exactName&&record.name.normalize('NFKC')!==exactName.normalize('NFKC')))return null;
 if(featureModel&&!matchFoldoutFeatures(record,featureModel))return null;
 const authorized=await loadAuthorized(record.name);
 if(authorized.status!=='available')return null;
 const asset=matchingNamedMaterials(authorized,{name:record.name}).find(item=>item.document?.sha256===record.sha256);
 if(!asset||asset.document.status!=='ready')return null;
 const products=record.products.flatMap(row=>{
  if(typeof row?.model!=='string'||!MODEL.test(row.model)||!Number.isInteger(row.page)||row.page<1||row.page>asset.document.pages_total)return [];
  const specs=Object.fromEntries(Object.entries(row.specs||{}).filter(([key,value])=>['Type','Key features','Unlocking','Colour','Applications'].includes(key)&&typeof value==='string'&&value.length<=180&&!/[\r\n]/.test(value)));
  return [{model:row.model,page:row.page,specs,category:'smart_lock',catalog:FOLDOUT_CATALOGUE}];
 });
 if(products.length!==record.products.length||!products.length)return null;
 const exportSuffix=record.exportSuffix==='-G'?record.exportSuffix:'';
 return {products,exportSuffix,pageCount:asset.document.pages_total,source:{id:FOLDOUT_CATALOGUE,edition:typeof asset.versionLabel==='string'?asset.versionLabel:''},file:{id:asset.id,name:asset.name,type:asset.type}};
}

export function foldoutPageReply(foldout,page){
 if(page>foldout.pageCount)return {answer:`这份折页共 ${foldout.pageCount} 页。`,materials:[foldout.file]};
 const models=foldout.products.filter(row=>row.page===page).map(row=>row.model);
 const answer=models.length?`第 ${page} 页列出 ${models.length} 款智能锁。\n${models.map((model,index)=>`${index+1}. ${model}`).join('\n')}`:`第 ${page} 页没有可核对的型号清单。`;
 return {answer:`${answer}\n来源：《${foldout.file.name}》第 ${page} 页。`,materials:[foldout.file]};
}
