import {matchingNamedMaterials} from './named-material.mjs';

const INDEX={bucket:'agent-private-knowledge',path:'smart-lock-foldout-current-v1.json'};
const MODEL=/^[A-Z]{1,4}\s?\d{1,4}(?:\s?(?:Pro|Max|Lite|Plus))?(?:-[A-Z0-9]{1,6})?$/i;
export const FOLDOUT_CATALOGUE='smart-lock-foldout';

export async function loadCatalogFoldout(admin,loadAuthorized,exactName){
 const {data,error}=await admin.storage.from(INDEX.bucket).download(INDEX.path);
 if(error||!data||data.size>24000)return null;
 const record=JSON.parse(await data.text());
 if(record?.schema!=='smart-lock-foldout-v1'||typeof record.name!=='string'||!/^.{1,115}\.pdf$/iu.test(record.name)||
  !/^[a-f0-9]{64}$/.test(record.sha256)||!Array.isArray(record.products)||record.products.length>24||
  (exactName&&record.name.normalize('NFKC')!==exactName.normalize('NFKC')))return null;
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
 return {products,pageCount:asset.document.pages_total,source:{id:FOLDOUT_CATALOGUE,edition:typeof asset.versionLabel==='string'?asset.versionLabel:''},file:{id:asset.id,name:asset.name,type:asset.type}};
}

export function foldoutPageReply(foldout,page){
 if(page>foldout.pageCount)return {answer:`这份折页共 ${foldout.pageCount} 页。`,materials:[foldout.file]};
 const models=foldout.products.filter(row=>row.page===page).map(row=>row.model);
 const answer=models.length?`第 ${page} 页列出 ${models.length} 款智能锁。\n${models.map((model,index)=>`${index+1}. ${model}`).join('\n')}`:`第 ${page} 页没有可核对的型号清单。`;
 return {answer:`${answer}\n来源：《${foldout.file.name}》第 ${page} 页。`,materials:[foldout.file]};
}
