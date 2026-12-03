import {findModels} from './catalog-knowledge.mjs';
import {materialModelCodes,materialVersion} from './product-input.mjs';
import {woodStructureField} from './document-topic.mjs';
import {foldoutModelKey} from './catalog-foldout.mjs';

const CATALOGUES={c1:'工程画册',c2:'零售画册',c3:'静音木门画册'};
const DOOR_PANEL=/^(\d+(?:\.\d+)?)\s*mm\s+(?:engraved\s+)?steel\s+(?:sheet|panel)\b/i;
const GLASS_OPTION=/^(\d+)\s*mm\s*\+\s*(\d+)A\s*\+\s*(\d+)\s*mm\s+hollow glass available$/i;
const COPPER_FINISH=/\bwith copper-look finish$/i;

export function doorPanelFields(row){
 if(!['security_door','smart_door'].includes(row.category))return null;
 const panel=String(row.specs?.['Door leaf']||'').trim();
 const thickness=panel.match(DOOR_PANEL)?.[1];
 return thickness?{thickness,copperFinish:COPPER_FINISH.test(panel)}:null;
}

export function hollowGlassOption(row){
 if(row.category!=='wooden_door'||row.catalog!=='c3')return '';
 const glass=String(row.specs?.['Glass option']||'').trim().match(GLASS_OPTION);
 return glass?`${glass[1]} mm + ${glass[2]}A + ${glass[3]} mm`:'';
}

export function productFieldQuestion(question){
 const q=String(question||'').normalize('NFKC').trim();
 if(!q||q.length>150||materialVersion(q)||/《[^》]+》|\.(?:pdf|pptx?|docx?)\b|^物料\s*[:：]|写一(?:段|封|份)|起草|翻译|现售|在售|库存|含税|认证|防火|价格|多少钱|安装|别回答/u.test(q))return '';
 const models=materialModelCodes(q);
 if(!models.length&&!/(?:2|3)\.0|双台阶|钢木防变形/u.test(q)&&woodStructureField(q)==='door')return 'wood-structure';
 if(models.length===1&&/中空玻璃/u.test(q)&&/可选|选配|能选|能不能选|可以选|支持|规格|适配/u.test(q))return 'wood-glass';
 if(models.length===1&&/仿铜|铜板|铜门|铜色/u.test(q)&&/报价|钢板|材质|基材|饰面|铜板吗/u.test(q))return 'panel-finish';
 if(models.length>=1&&models.length<=2&&/门扇面板|门扇钢板|钢质面板|钢板面板/u.test(q)&&/厚度|多厚|更厚|较厚|最厚|几毫米/u.test(q))return 'panel-thickness';
 return '';
}

export function productCatalogueFieldAnswer(kind,question,catalog){
 if(!catalog)return null;
 const models=findModels(question,catalog);
 const requested=materialModelCodes(question).map(foldoutModelKey);
 if(!models.length||models.length!==requested.length||!models.every(model=>requested.includes(foldoutModelKey(model))))return null;
 const refs=new Set();
 const entries=[];
 const label={
  'wood-glass':'中空玻璃选配规格','panel-thickness':'钢质门扇面板厚度','panel-finish':'钢质门扇面板的仿铜饰面',
 }[kind];
 for(const model of models){
  const rows=catalog.products.filter(row=>typeof row.model==='string'&&foldoutModelKey(row.model)===foldoutModelKey(model)
   &&row.confidence!=='low'&&CATALOGUES[row.catalog]&&Number.isInteger(row.page)&&row.page>0);
  const values=new Map();
  for(const row of rows){
   const panel=doorPanelFields(row);
   const value=kind==='wood-glass'?hollowGlassOption(row):kind==='panel-thickness'?panel?.thickness:
    panel?.copperFinish?'钢板仿铜饰面':'';
   if(!value)continue;
   const key=kind==='panel-thickness'?Number(value):value;
   if(!values.has(key))values.set(key,value);
   refs.add(`${CATALOGUES[row.catalog]} PDF第${row.page}页`);
  }
  if(values.size>1)return `画册对 ${model} 的${label}有不同记录，需按对应版本核对。\n出处：${[...refs].join('、')}。`;
  entries.push({model,value:values.values().next().value});
 }
 if(entries.every(entry=>!entry.value))return null;
 const cite='\n出处：'+[...refs].join('、')+'。';
 const [{model,value}]=entries;
 if(kind==='wood-glass')return `可以。静音木门画册列出 ${model} 可选 ${value} 中空玻璃。`+cite;
 if(kind==='panel-finish')return `按画册，${model} 的门扇面板基材是钢板，外观为仿铜饰面。报价单可写“钢板仿铜饰面”。`+cite;
 const lines=entries.map(entry=>entry.value?`${entry.model} 的钢质门扇面板为 ${entry.value} mm。`:`画册暂未查到 ${entry.model} 的钢质门扇面板厚度。`);
 if(entries.length===2&&entries.every(entry=>entry.value)){
  const [left,right]=entries;
  const diff=Number(left.value)-Number(right.value);
  lines.push(diff?`${diff>0?left.model:right.model} 的门扇面板更厚。`:'两款面板厚度相同。');
 }
 return lines.join('\n')+cite;
}
