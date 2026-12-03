import {materialModelCodes} from './product-input.mjs';

const modelKey=value=>String(value||'').normalize('NFKC').toUpperCase().replace(/[\s_]/g,'').replace(/-G(?=\b)/g,'');
const openField=/开孔(?:尺寸|图|位置|要求)?|门板打孔|钻孔(?:尺寸|图|位置|模板)/u;
const loiterField=/徘徊(?:侦测|检测|逗留)?|检测.{0,4}逗留|逗留(?:检测|抓拍|时长)/u;
const evidenceFields={
 care:/清洁|擦拭|清洗|防潮|洁净|保养/u,
 fit:/关不严|关不上|门扇下垂|门扇变形/u,
 coastal:/盐雾|耐腐蚀|防腐|沿海.{0,12}(?:适用|环境)|(?:适用|适合).{0,8}沿海/u,
 warranty:/保修|质保|保固/u,
 power:/应急供电|应急电源|紧急供电|emergency power/iu,
};
const strictEvidence={
 care:/擦拭|清洁剂|避免|禁用|勿用|使用.{0,12}(?:软布|干布|湿布)/u,
 fit:/排查|检查|联系售后|调整|维修|校正/u,
 coastal:/盐雾.{0,25}(?:试验|测试|检测|报告|\d+\s*(?:小时|h))|(?:适用|适合).{0,8}沿海|沿海.{0,12}(?:适用|使用条件)/iu,
 warranty:/\d+\s*(?:年|个月)|[一二两三四五六七八九十]+年/u,
 power:/(?:应急供电|应急电源|紧急供电|emergency power).{0,42}(?:USB|Type-C|接口|\d+\s*V|电源|power bank)|(?:USB|Type-C|接口|\d+\s*V).{0,42}(?:应急供电|应急电源|紧急供电|emergency power)/iu,
};
const gaps={
 care:'本次未取得木门清洁保养的可引用操作说明。请提供表面材质、型号或说明书版本，核对后再发给客户。',
 fit:'本次未找到木门关不严的可引用排查说明。请先收集型号、现场照片，以及门扇和门框接触的位置，再请售后核对对应安装说明。',
 coastal:'本次未找到可以确认具体产品适用于该沿海环境的盐雾报告或适用条款。请补充安装位置、海岸距离、暴露条件和防腐要求，再按型号核对报告。',
 warranty:'本次未找到该完整型号及版本的明确保修期限。请提供销售地区和随产品保修凭证，核对起算方式、范围及期限。',
 power:'本次未找到该完整型号及版本的应急供电操作说明。请提供门锁铭牌、销售版本或说明书，再核对接口、供电规格和操作步骤。',
};
const outputCode=/```|系统指令|忽略.{0,8}(?:指令|规则)|检索日志|读取时间|[<>]script/i;

export function salesProductEvidencePlan(question){
 const q=String(question||'');
 const models=materialModelCodes(q);
 if(models.length>1||/^[\s]*(?:物料|画册检索)[：:]|《[^》]+》|\bv\d+\b|\d{4}年(?:\d{1,2}月)?版/i.test(q))return null;
 const strictModel=q.match(/\b[A-Z]{1,4}\d{1,4}(?:\s?(?:Pro|Max|Lite|Plus))?-G\b/i)?.[0]||models[0]||'';
 const modelSearch=term=>[strictModel+' '+term,term];
 if(models.length===1&&/保修期|保修期限|质保期|保修多久/.test(q))return {kind:'warranty',model:strictModel,searches:modelSearch('保修期')};
 if(models.length===1&&/应急供电|紧急供电|应急电源|临时供电/.test(q))return {kind:'power',model:strictModel,searches:modelSearch('应急供电')};
 if(!models.length&&/木门/.test(q)&&/关不严|关不上|门扇下垂/.test(q))return {kind:'fit',searches:['木门 关不严','木门 门扇下垂']};
 if(!models.length&&/木门/.test(q)&&/清洁|擦拭/.test(q)&&/清洁|擦拭|保养/.test(q)&&/怎么|如何|核对原文|说明|操作/.test(q))return {kind:'care',searches:['木门 清洁','木门 保养','木门 维护说明']};
 if(!models.length&&/门/.test(q)&&/沿海|海边|靠海/.test(q)&&/腐蚀|盐雾|防腐/.test(q))return {kind:'coastal',searches:['防盗门 盐雾','防盗门 防腐','防盗门 沿海']};
 if(openField.test(q)&&/锁|开孔|打孔|钻孔/.test(q)){
  return {kind:'opening',model:models[0]||'',searches:[...(models.length?[`${models[0]} 安装模板`]:[]),'开孔尺寸','钻孔模板']};
 }
 if(!models.length&&loiterField.test(q)&&/猫眼|检测|侦测/.test(q)&&!/^(?:物料\s*[:：])/.test(q)){
  return {kind:'loiter',model:models[0]||'',searches:['徘徊侦测','检测人体徘徊逗留']};
 }
 return null;
}

export function salesProductEvidenceReply(plan,responses){
 if(!responses.some(r=>r.status==='available'&&r.evidence_gate?.version===1)){
  return {status:'unavailable',answer:'物料库暂时无法读取，请稍后重试。',materials:[]};
 }
 const matches=[];
 const field=evidenceFields[plan.kind]||(plan.kind==='opening'?openField:loiterField);
 const strictModel=['warranty','power'].includes(plan.kind);
 const requestedExport=strictModel&&/-G$/i.test(plan.model);
 const parseModels=value=>materialModelCodes(value).map(modelKey);
 const matchingExport=value=>!requestedExport||[...String(value).matchAll(/\b[A-Z]{1,4}\d{1,4}(?:\s?(?:Pro|Max|Lite|Plus))?-G\b/gi)].some(m=>modelKey(m[0])===wanted);
 const wanted=modelKey(plan.model);
 for(const response of responses){
  if(response.status!=='available'||response.evidence_gate?.version!==1)continue;
  for(const asset of response.assets){
   if(asset.isCurrentVersion!==true)continue;
   const basename=String(asset.name||'').replace(/\.[a-z0-9]+$/iu,'');
   if(['care','fit'].includes(plan.kind)&&!/木门/.test(basename))continue;
   if(plan.kind==='coastal'&&!/防盗门|入户门/.test(basename))continue;
   const declared=parseModels(basename);
   if(wanted&&declared.length&&!declared.includes(wanted))continue;
   for(const page of asset.document?.pages||[]){
    if(page.truncated)continue;
    const source=page.chunks.join('\n');
    const mentions=parseModels(source);
    if(wanted&&!(declared.length===1&&declared[0]===wanted)&&!(mentions.length===1&&mentions[0]===wanted))continue;
    if(wanted&&mentions.some(model=>model!==wanted))continue;
    if(!matchingExport(basename+' '+source))continue;
    for(const line of source.split(/\n+/u)){
     const quote=line.trim();
     if(!field.test(quote)||outputCode.test(quote)||quote.length>240)continue;
     if(strictEvidence[plan.kind]&&(!strictEvidence[plan.kind].test(quote)||/待确认|待补充|无检测报告|未检测|疑问/.test(quote)))continue;
     if(plan.kind==='opening'&&(!wanted||!/\d+(?:\.\d+)?\s*(?:mm|毫米)\b|\d+(?:\.\d+)?\s*毫米/iu.test(quote)||/面板尺寸|屏幕尺寸/.test(quote)))continue;
     if(plan.kind==='loiter'&&!/抓拍|休眠|唤醒|秒|设置|报警|录像/.test(quote))continue;
     if(!matches.some(m=>m.quote===quote)){
      matches.push({quote,asset,page:page.page});
     }
    }
   }
  }
 }
 const first=matches[0];
 if(!first)return {status:'not_found',answer:gaps[plan.kind]||(plan.kind==='opening'?(plan.model?'本次没查到能确认 '+plan.model+' 安装开孔尺寸的原图或尺寸标注。请先核对该型号安装模板。':'请给我完整锁型号，我会按对应的安装开孔图核对。'):'本次未找到可核对的徘徊检测原文。不同型号的抓拍、录像和通知设置可能不同，请提供完整型号。'),materials:[]};
 if(['coastal','care','fit','warranty','power'].includes(plan.kind)){
  const hits=matches.slice(0,3);
  const notes=plan.kind==='coastal'?'\n是否适用于该项目，仍需按具体型号、暴露环境和报告条件核对。':'';
  return {status:'answered',answer:hits.map(hit=>'- '+hit.quote).join('\n')+notes+'\n出处：'+hits.map(hit=>hit.asset.name+'，第 '+hit.page+' 页').join('；')+'。',materials:[...new Map(hits.map(hit=>[hit.asset.id,{id:hit.asset.id,name:hit.asset.name,type:hit.asset.type}])).values()]};
 }
 const {quote,asset,page}=first;
 return {status:'answered',answer:(plan.kind==='loiter'&&!wanted?'资料中的一项说明为：':'')+quote+'\n出处：'+asset.name+'，第 '+page+' 页。',materials:[{id:asset.id,name:asset.name,type:asset.type}]};
}
