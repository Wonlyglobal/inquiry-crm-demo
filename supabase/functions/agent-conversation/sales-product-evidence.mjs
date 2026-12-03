import {materialModelCodes} from './product-input.mjs';

const modelKey=value=>String(value||'').normalize('NFKC').toUpperCase().replace(/[\s_]/g,'').replace(/-G(?=\b)/g,'');
const openField=/开孔(?:尺寸|图|位置|要求)?|门板打孔|钻孔(?:尺寸|图|位置)|钻孔模板/u;
const loiterField=/徘徊(?:侦测|检测|逗留)?|逗留(?:检测|抓拍|时长)/u;
const outputCode=/```|系统指令|忽略.{0,8}(?:指令|规则)|检索日志|读取时间|[<>]script/i;

export function salesProductEvidencePlan(question){
 const q=String(question||'');
 const models=materialModelCodes(q);
 if(models.length>1)return null;
 if(openField.test(q)&&/锁|开孔|打孔/.test(q)){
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
 const field=plan.kind==='opening'?openField:loiterField;
 const wanted=modelKey(plan.model);
 for(const response of responses){
  if(response.status!=='available'||response.evidence_gate?.version!==1)continue;
  for(const asset of response.assets){
   if(asset.isCurrentVersion!==true)continue;
   const declared=materialModelCodes(String(asset.name||'').replace(/\.[a-z0-9]+$/iu,'')).map(modelKey);
   if(wanted&&declared.length&&!declared.includes(wanted))continue;
   for(const page of asset.document?.pages||[]){
    if(page.truncated)continue;
    const source=page.chunks.join('\n');
    const mentions=materialModelCodes(source).map(modelKey);
    if(wanted&&!(declared.length===1&&declared[0]===wanted)&&!(mentions.length===1&&mentions[0]===wanted))continue;
    for(const line of source.split(/\n+/u)){
     const quote=line.trim();
     if(!field.test(quote)||outputCode.test(quote)||quote.length>240)continue;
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
 if(!first)return {status:'not_found',answer:plan.kind==='opening'?(plan.model?'本次没查到能确认 '+plan.model+' 安装开孔尺寸的原图或尺寸标注。请先核对该型号安装模板。':'请给我完整锁型号，我会按对应的安装开孔图核对。'):'本次未找到可核对的徘徊检测原文。不同型号的抓拍、录像和通知设置可能不同，请提供完整型号。',materials:[]};
 const {quote,asset,page}=first;
 return {status:'answered',answer:(plan.kind==='loiter'&&!wanted?'资料中的一项说明为：':'')+quote+'\n出处：'+asset.name+'，第 '+page+' 页。',materials:[{id:asset.id,name:asset.name,type:asset.type}]};
}
