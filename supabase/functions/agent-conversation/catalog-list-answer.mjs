import {CATALOG_TITLES} from './agent-actions.mjs';
import {presentMaterialAnswer} from './material-chinese.mjs';

const FEATURE_FIELDS=[/^(?:特色功能|signature features)$/i,/^(?:主要功能|key features)$/i,/^(?:标准功能|standard features)$/i,/^(?:开锁方式|unlocking)$/i];

function modelFeature(specs){
 const fields=Object.entries(specs||{});
 for(const field of FEATURE_FIELDS){
  const value=fields.find(([name])=>field.test(name.trim()))?.[1];
  if(typeof value!=='string'||!value.trim()||value.length>110||/[\r\n]/.test(value))continue;
  const line=`   • 主要功能：${value.trim()}`;
  const localized=presentMaterialAnswer(line);
  if(localized.startsWith('   • 主要功能：'))return localized;
 }
 return '';
}

export function conciseCatalogList(intent,catalog,supplementary){
 if(intent?.kind!=='list'||!catalog)return null;
 const models=new Map();
 for(const row of catalog.products||[]){
  if(!intent.categories.includes(row.category)||typeof row.model!=='string'||!row.model.trim())continue;
  const key=row.model.toUpperCase().replace(/[\s_-]/g,'');
  if(!models.has(key))models.set(key,[]);
  models.get(key).push(row);
 }
 if(!models.size)return '这次画册索引未找到可确认的型号，暂时不能列出；不代表没有对应产品。';
 const shown=[...models.values()].slice(0,12);
 const sources=new Map();
 const entries=shown.map((rows,index)=>{
  let feature='';
  for(const row of rows){
   if(!CATALOG_TITLES[row.catalog]||!Number.isInteger(row.page))continue;
   if(!sources.has(row.catalog))sources.set(row.catalog,new Set());
   sources.get(row.catalog).add(row.page);
   feature ||= modelFeature(row.specs);
  }
  const model=rows[0].model.replace(/\s+/g,' ').trim();
  return [`${index+1}. ${model}`,feature].filter(Boolean).join('\n');
 });
 const refs=[...sources].map(([id,pages])=>`${CATALOG_TITLES[id]}第${[...pages].sort((a,b)=>a-b).join('、')}页`).join('；');
 const edition=catalog.sources?.find(s=>sources.has(s.id))?.edition;
 const summary=`画册收录 ${models.size} 个型号`+(models.size>shown.length?`，先列 ${shown.length} 个。`:'。');
 const status=supplementary?.status==='available'?'画册索引尚未人工核验。':'画册索引尚未人工核验，物料库补充检索未完成。';
 return `${summary}\n\n${entries.join('\n\n')}\n\n来源：${edition||'已收录版本'}${refs?'，'+refs:''}。${status}`;
}
