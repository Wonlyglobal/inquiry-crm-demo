import {CATALOG_TITLES} from './agent-actions.mjs';
import {FOLDOUT_CATALOGUE,foldoutModelKey} from './catalog-foldout.mjs';
import {presentMaterialAnswer} from './material-chinese.mjs';

const TITLES={...CATALOG_TITLES,[FOLDOUT_CATALOGUE]:'智能锁正式折页'};

const FEATURE_FIELDS=[/^(?:特色功能|signature features)$/i,/^(?:主要功能|key features)$/i,/^(?:标准功能|standard features)$/i,/^(?:开锁方式|unlocking)$/i];
const LOCK_FIELDS=[
 ['类型',/^(?:类型|type)$/i],
 ['版本',/^(?:版本|version)$/i],
 ['特色功能',FEATURE_FIELDS[0]],
 ['主要功能',FEATURE_FIELDS[1]],
 ['常用开锁与控制',/^(?:开锁方式|unlocking|标准功能|standard features)$/i],
 ['适用场景',/^(?:适用场景|应用场景|applicable scenarios?|applications?|use cases?)$/i],
 ['海外配置',/^(?:海外配置|overseas configuration)$/i],
 ['支持语言',/^(?:支持语言|supported languages?)$/i],
 ['海外版本',/^(?:海外版本|international versions?)$/i],
 ['颜色',/^(?:颜色|colou?r)$/i],
 ['可选颜色',/^(?:可选颜色|optional colou?rs)$/i],
 ['适配锁体',/^(?:兼容锁体|适配锁体|compatible lock bod(?:y|ies))$/i],
];

function localizedField(label,value){
 if(typeof value!=='string'||!value.trim()||/[\r\n]/.test(value))return '';
 const prefix=`   • ${label}：`;
 const localized=presentMaterialAnswer(prefix+value.trim().replace(/(\d+(?:\.\d+)?)\s*["″](?=\s|$)/g,'$1英寸'));
 if(!localized.startsWith(prefix)||localized.includes('\n'))return '';
 return localized.slice(prefix.length);
}

function modelFeature(specs){
 const fields=Object.entries(specs||{});
 for(const field of FEATURE_FIELDS){
  const value=fields.find(([name])=>field.test(name.trim()))?.[1];
  if(typeof value!=='string'||value.length>110)continue;
  const localized=localizedField('主要功能',value);
  if(localized)return `   • 主要功能：${localized}`;
 }
 return '';
}

function lockFields(specs){
 const fields=Object.entries(specs||{});
 return LOCK_FIELDS.flatMap(([label,pattern])=>{
  const value=fields.find(([name])=>pattern.test(name.trim()))?.[1];
  // Split complete catalogue feature phrases without stripping qualifiers in parentheses.
  const isList=['特色功能','主要功能','常用开锁与控制'].includes(label);
  const fragments=isList&&typeof value==='string'?value.split(/\s*[+·、]\s*(?![^()]*\))/u):[value];
  const translated=fragments.map(fragment=>localizedField(label,fragment));
  const visible=[...new Set(translated.filter(fragment=>fragment&&fragment.length<=110))];
  if(!visible.length)return [];
  const items=new Map(visible.map(fragment=>[fragment.normalize('NFKC').toLowerCase().replace(/\s+/g,''),fragment]));
  // Keep partially translated entries separate from complete ones with the same visible phrases.
  const omitted=fragments.filter((_,index)=>!translated[index]||translated[index].length>110);
  const key=JSON.stringify([[...items.keys()].sort(),omitted.map(fragment=>fragment.trim().toLowerCase()).sort()]);
  const text=visible.slice(0,12).join('、');
  return [{label,key,text,items,hasOmissions:omitted.length>0}];
 });
}

function lockDetails(rows,{featureOnly=false}={}){
 const fields=new Map();
 for(const row of rows)for(const {label,key,text,items,hasOmissions} of lockFields(row.specs)){
  if(!fields.has(label))fields.set(label,new Map());
  const values=fields.get(label);
  if(!values.has(key))values.set(key,{text,items,hasOmissions,rows:[]});
  values.get(key).rows.push(row);
 }
 const lines=[];
 const typeValues=fields.get('类型');
 const type=typeValues?.size===1?[...typeValues.values()][0].text:'';
 const catalogueCount=new Set(rows.map(row=>row.catalog)).size;
 const labels=featureOnly?['主要功能','特色功能','常用开锁与控制']:LOCK_FIELDS.map(([label])=>label);
 for(const label of labels){
  const values=[...(fields.get(label)?.values()||[])];
  if(!values.length||(label==='类型'&&type))continue;
  if(values.length===1){
   const [{text,rows:fieldRows}]=values;
   const names=[...new Set(fieldRows.map(row=>TITLES[row.catalog]))];
   const attribution=featureOnly?`（${cataloguePages(fieldRows)}）`:catalogueCount>1&&names.length===1?`（${names[0]}列出）`:'';
   lines.push(`   • ${label}：${text}${attribution}`);
   continue;
  }
  const shared=[...values[0].items].filter(([key])=>values.every(value=>value.items.has(key)));
  const sharedKeys=new Set(shared.map(([key])=>key));
  const entries=shared.length?[`共同列出${shared.slice(0,12).map(([,text])=>text).join('、')}`]:[];
  for(const {items,hasOmissions,rows:fieldRows} of values){
   const additional=[...items].filter(([key])=>!sharedKeys.has(key)).slice(0,12).map(([,text])=>text).join('、');
   if(additional)entries.push(`${cataloguePages(fieldRows)}${shared.length?'另列':'写作'}${additional}`);
   if(hasOmissions)entries.push(`${cataloguePages(fieldRows)}的部分条目待核对`);
  }
  lines.push(`   • ${label}：${entries.join('；')}`);
 }
 return {type,lines};
}

function cataloguePages(rows,editions){
 const sources=new Map();
 for(const {catalog,page} of rows){
  if(!sources.has(catalog))sources.set(catalog,new Set());
  sources.get(catalog).add(page);
 }
 return [...sources].map(([id,pages])=>`${TITLES[id]}${editions?.get(id)?`（${editions.get(id)}）`:''}第${[...pages].sort((a,b)=>a-b).join('、')}页`).join('、');
}

export function compareFoldoutFeatures(rows,foldout,catalog){
 const model=rows[0].model;
 const base=foldoutModelKey(model).slice(0,-2);
 const legacy=(catalog?.products||[]).filter(row=>row.category==='smart_lock'&&TITLES[row.catalog]&&
  Number.isInteger(row.page)&&row.page>0&&typeof row.model==='string'&&
  foldoutModelKey(row.model).replace(/-G$/,'')===base);
 const {lines}=lockDetails([...rows,...legacy],{featureOnly:true});
 if(!lines.length)return null;
 const names=[...new Set(legacy.map(row=>row.model).filter(name=>name!==model))];
 const intro=`${model}（海外版）${names.length?`，旧画册型号写作 ${names.join('、')}`:''}。`;
 const pages=[...new Set(rows.map(row=>row.page))].sort((a,b)=>a-b).join('、');
 const refs=[`来源：《${foldout.file.name}》第${pages}页`];
 if(legacy.length)refs.push(`来源：${cataloguePages(legacy,new Map((catalog.sources||[]).map(({id,edition})=>[id,edition])))}`);
 return `${intro}\n${lines.join('\n')}\n${refs.join('\n')}`;
}

export function conciseCatalogList(intent,catalog,supplementary){
 if(intent?.kind!=='list'||!catalog)return null;
 const smartLocks=intent.categories.length===1&&intent.categories[0]==='smart_lock';
 const suffix=smartLocks&&catalog.exportSuffix==='-G'?catalog.exportSuffix:'';
 const models=new Map();
 for(const row of catalog.products||[]){
  if(!intent.categories.includes(row.category)||typeof row.model!=='string'||!row.model.trim())continue;
  const original=row.model.replace(/\s+/g,' ').trim();
  const legacy=suffix&&row.catalog!==FOLDOUT_CATALOGUE&&!original.toUpperCase().endsWith(suffix);
  const display=legacy?original+suffix:original;
  const key=display.toUpperCase().replace(/[\s_-]/g,'');
  if(!models.has(key))models.set(key,{display,rows:[]});
  models.get(key).rows.push({...row,legacyOriginal:legacy?original:''});
 }
 if(!models.size)return '这次画册索引未找到可确认的型号，暂时不能列出；不代表没有对应产品。';
 const shown=[...models.values()].slice(0,12);
 const sources=[];
 const modelSources=[];
 const comparedCatalogues=new Set();
 const editions=new Map((catalog.sources||[]).map(({id,edition})=>[id,edition]));
 const entries=shown.map(({rows,display:model},index)=>{
  const cited=rows.filter(row=>TITLES[row.catalog]&&Number.isInteger(row.page));
  sources.push(...cited);
  if(smartLocks){
   const {type,lines}=lockDetails(cited);
   const titles=new Set(cited.map(row=>TITLES[row.catalog]));
   if(titles.size>1)for(const title of titles)comparedCatalogues.add(title);
   if(cited.length){
    const originalNames=[...new Set(cited.map(row=>row.legacyOriginal).filter(Boolean))];
    modelSources.push(`来源：${model} · ${cataloguePages(cited,editions)}${originalNames.length?`（旧画册原名 ${originalNames.join('、')}）`:''}`);
   }
   const global=rows.some(row=>row.catalog===FOLDOUT_CATALOGUE&&catalog.exportSuffix&&row.model.endsWith(catalog.exportSuffix));
   const label=[global?'海外版':rows.some(row=>row.legacyOriginal)?'旧画册型号，按新规则标注':'',type].filter(Boolean).join(' · ');
   return [`${index+1}. ${model}${label?`（${label}）`:''}`,...lines].join('\n');
  }
  const feature=cited.map(row=>modelFeature(row.specs)).find(Boolean);
  return [`${index+1}. ${model}`,feature].filter(Boolean).join('\n');
 });
 const refs=cataloguePages(sources,editions);
 const summary=`收录 ${models.size} 个型号`+(models.size>shown.length?`，先列 ${shown.length} 个。`:'。');
 const foldoutNote=sources.some(row=>row.catalog===FOLDOUT_CATALOGUE)?'先列正式折页中的型号，再补充其他画册的型号。':'';
 const method=comparedCatalogues.size?`已对照${[...comparedCatalogues].join('、')}中的同型号资料。各画册的配置写法有差异时逐项列出。`:'';
 const naming=catalog.exportSuffix==='-G'?'按最新命名规则，王力海外版智能锁型号统一以 -G 结尾。旧画册型号按新规则补后缀，出处保留原名。':'';
 const intro=smartLocks?`王力海外画册${summary}${naming}${foldoutNote}${method}选型时可先比较识别方式、猫眼和远程功能，再核对锁体适配。`:`画册${summary}`;
 const status=supplementary?.status==='available'?'画册索引尚未人工核验。':'画册索引尚未人工核验，物料库补充检索未完成。';
 const citations=smartLocks&&modelSources.length?[...modelSources,`来源：${status}`]:[`来源：${refs||'已收录版本'}。${status}`];
 return `${intro}\n\n${entries.join('\n\n')}\n\n${citations.join('\n')}`;
}

export function catalogueSalesQuestion(question){
 const q=String(question||'').normalize('NFKC');
 if(/^(?:请问)?(?:王力|WONLY)(?:主要)?(?:卖|生产|提供)(?:什么|哪些产品)[？?，,。\s]+(?:我)?(?:第一次|首次).{0,20}(?:客户|介绍)/i.test(q))return 'intro';
 if(/画册(?:版本)?|折页/.test(q)&&/区别|对比|差别/.test(q))return 'compare';
 return '';
}

export function catalogueSalesReply(kind,models,catalog,foldout){
 if(kind==='intro'){
  const categories=[['security_door','防盗门'],['smart_door','智能门'],['wooden_door','木门'],['smart_lock','智能锁'],['hospital_door','医用门'],['school_door','学校门'],['fire_window','防火窗']];
  const found=categories.flatMap(([id,name])=>{
   const row=catalog?.products?.find(r=>r.category===id&&TITLES[r.catalog]&&Number.isInteger(r.page));
   return row?[{name,row}]:[];
  });
  if(!found.length)return '暂未读到可引用的画册品类。';
  return '按已收录画册，王力产品包括'+found.map(x=>x.name).join('、')+'。首次沟通可以先问客户在找哪个品类、安装在哪里，再发对应画册。\n出处：'+cataloguePages(found.map(x=>x.row))+'。';
 }
 if(models.length!==2)return null;
 const key=model=>foldoutModelKey(model).replace(/-G$/,'');
 const pool=[...(foldout?.products||[]),...(catalog?.products||[])].filter(r=>r.category==='smart_lock'&&TITLES[r.catalog]&&Number.isInteger(r.page)&&r.page>0);
 const matches=models.map(model=>pool.filter(r=>key(r.model)===key(model)));
 if(!matches.every(rows=>rows.length))return null;
 const versions=[...new Set(matches.flat().map(r=>r.catalog))];
 const lines=['按同一字段对照 '+models.join(' 和 ')+'。','| 画册版本 | 字段 | '+models.join(' | ')+' |','| --- | --- | --- | --- |'];
 const refs=[];
 for(const version of versions){
  const rows=matches.map(list=>list.filter(row=>row.catalog===version));
  const edition=catalog?.sources?.find(source=>source.id===version)?.edition;
  const title=TITLES[version]+(edition?'（'+edition+'）':'');
  const fields=rows.map(list=>list.flatMap(row=>lockFields(row.specs)));
  for(const label of ['主要功能','特色功能','常用开锁与控制','颜色','适配锁体']){
   if(!fields.some(list=>list.some(f=>f.label===label)))continue;
   const cells=fields.map(list=>[...new Set(list.filter(f=>f.label===label).map(f=>f.text.replace(/\|/g,'／')))].join('；')||'本版未列明');
   lines.push('| '+[title,label,...cells].join(' | ')+' |');
  }
  refs.push((version===FOLDOUT_CATALOGUE?foldout.file.name:title)+'第'+[...new Set(rows.flat().map(row=>row.page))].join('、')+'页');
 }
 return lines.length>3?lines.join('\n')+'\n\n出处：'+refs.join('、')+'。':null;
}
