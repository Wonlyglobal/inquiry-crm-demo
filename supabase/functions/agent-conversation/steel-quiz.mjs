import {foldoutModelKey} from './catalog-foldout.mjs';

const TOPICS=[
 {key:'grade',focus:/防盗|等级/u,field:'Burglary resistance',label:'防盗等级',value:/^(?:Grade\s*([1-4])|([1-4])\s*级)$/iu,
  ask:'客户填写防盗要求时，可以按画册填写哪个防盗等级？',answer:m=>`防盗等级为 ${m[1]||m[2]} 级。`},
 {key:'core',focus:/门芯|填充/u,field:'Core fill',label:'门芯填充',value:/^(?:Standard fill with steel mesh frame|标准填充(?:配|带|加)钢网骨架)$/iu,
  ask:'客户问门芯除了填充材料，还有什么骨架？',answer:()=> '画册列出标准填充，配钢网骨架。'},
 {key:'hinge',focus:/合页|铰链/u,field:'Hinges',label:'合页',value:/^(?:Concealed-mount hinges|隐藏式合页|暗装合页)$/iu,
  ask:'客户希望合页隐藏安装，这款门配的是什么合页？',answer:()=> '配隐藏式合页。'},
 {key:'pinch',focus:/防夹/u,field:'Key features',label:'防夹',value:/(?:^|[·；;、])\s*(?:Physical anti-pinch|物理防夹)\s*(?:$|[·；;、])/iu,
  ask:'给客户介绍关门防夹时，资料明确列的是哪种防夹？',answer:()=> '资料列出物理防夹。'},
 {key:'power',focus:/供电|备用电池/u,field:'Power',label:'供电',value:/^(?:220 V\/24 V mains \+ 4200 mAh backup lithium battery|220\s*V\/24\s*V\s*(?:市电|供电)\s*\+\s*4200\s*mAh\s*备用锂电池)$/iu,
  ask:'客户做电源预留和断电方案时，应该核对哪两项供电配置？',answer:()=> '资料列出 220 V／24 V 市电供电，配 4200 mAh 备用锂电池。'},
 {key:'release',focus:/室内开门|机械释放|室内解锁/u,field:'Inside release',label:'室内开门',value:/^(?:Electronic button \+ mechanical release|电子按键\s*\+\s*机械释放)$/iu,
  ask:'站在门内时，资料列出哪两种开门方式？',answer:()=> '电子按键和机械释放。'},
 {key:'lock',focus:/锁体/u,field:'Lock body',label:'锁体',value:/^([A-Z]\d{3,5}(?:-\d{1,3})?)\s+(?:high-security lock body, 0\.8 s unlock|高安全锁体，0\.8秒开锁)$/iu,
  ask:'售后要核对配件，资料上写的锁体型号是什么？',answer:m=>`锁体型号为 ${m[1].toUpperCase()}。`},
 {key:'video',focus:/录像|云存储/u,field:'Video storage',label:'视频存储',value:/^(?:(\d+)-day rolling cloud storage \(optional\)|可选\s*(\d+)\s*天循环云存储)$/iu,
  ask:'客户想保留门外录像，这款门的循环云存储是选配还是标配？能保留几天？',answer:m=>`可选 ${m[1]||m[2]} 天循环云存储。`},
];
const CATALOGUES={c1:'工程画册',c2:'零售画册'};
const TRAINING_FILE=/(?:钢[质制]?门|防盗(?:安全)?门|入户门).*(?:培训|产品介绍|安装|技术)|(?:培训|产品介绍|安装|技术).*(?:钢[质制]?门|防盗(?:安全)?门|入户门)/u;
const STEM=/^(?:型号|Model)\s*[:：]\s*(.+)$/iu;
export const STEEL_TRAINING_QUERIES=['钢质门产品培训','防盗安全门产品介绍和安装培训'];

export function steelQuizFocus(focus,item){
 return TOPICS.some(topic=>item.id.startsWith(`st-${topic.key}:`)&&topic.focus.test(focus));
}

function trainingRows(results,knownModels){
 const rows=[];
 for(const result of results||[]){
  if(result?.evidence_gate?.version!==1)continue;
  for(const asset of result.assets||[]){
   if(asset.isCurrentVersion!==true||!TRAINING_FILE.test(asset.name||''))continue;
   for(const page of asset.document?.pages||[]){
    if(page.truncated||!Number.isInteger(page.page)||page.page<1)continue;
    for(const chunk of page.chunks||[]){
     const [header,...lines]=chunk.normalize('NFKC').split('\n').map(line=>line.trim()).filter(Boolean);
     const exactModel=header?.match(STEM)?.[1]||header;
     const model=exactModel&&knownModels.get(foldoutModelKey(exactModel));
     if(!model||lines.some(line=>STEM.test(line)))continue;
     for(const line of lines){
      const [,label,value]=line.match(/^([^:：]+)[:：]\s*(.+)$/u)||[];
      const topic=TOPICS.find(field=>field.label===label||field.field===label);
      if(topic)rows.push({model,topic,value,source:`《${asset.name}》第 ${page.page} 页`});
     }
    }
   }
  }
 }
 return rows;
}

export function steelQuizCandidates(catalogRows,steelTraining){
 const knownModels=new Map();
 for(const row of catalogRows){
  if(/^\d+(?:\.\d+)?\s*mm\s+(?:engraved\s+)?steel\s+(?:sheet|panel)\b/i.test(row.specs?.['Door leaf']||'')){
   knownModels.set(foldoutModelKey(row.model),row.model);
  }
 }
 const rows=trainingRows(steelTraining,knownModels);
 for(const row of catalogRows){
  const model=knownModels.get(foldoutModelKey(row.model));
  if(!model)continue;
  for(const topic of TOPICS){
   rows.push({model,topic,value:row.specs?.[topic.field],source:`${CATALOGUES[row.catalog]} PDF第${row.page}页`});
  }
 }
 const questions=new Map();
 for(const {model,topic,value,source} of rows){
  if(typeof value!=='string')continue;
  const match=value.trim().normalize('NFKC').match(topic.value);
  if(!match)continue;
  const id=`st-${topic.key}:${foldoutModelKey(model)}`;
  const answer=topic.answer(match);
  if(!questions.has(id))questions.set(id,{id,model,question:`关于 ${model}，${topic.ask}`,answer,refs:new Set([source])});
  else {
   const item=questions.get(id);
   if(item?.answer===answer)item.refs.add(source);
   else questions.set(id,null);
  }
 }
 const modelUses=new Map();
 return TOPICS.flatMap(topic=>{
  const items=[...questions.values()].filter(item=>item?.id.startsWith(`st-${topic.key}:`));
  items.sort((left,right)=>(modelUses.get(left.model)||0)-(modelUses.get(right.model)||0));
  if(items.length)modelUses.set(items[0].model,(modelUses.get(items[0].model)||0)+1);
  return items.map(({refs,model,...item})=>({...item,source:[...refs].join('、')+'。'}));
 });
}

export function quizConcept(item){
 const [prefix]=item.id.split(':');
 if(['sl','sc'].includes(prefix))return 'steel-panel-thickness';
 if(['sq','sf'].includes(prefix))return 'steel-panel-finish';
 return prefix.startsWith('st-')?prefix:item.id;
}
