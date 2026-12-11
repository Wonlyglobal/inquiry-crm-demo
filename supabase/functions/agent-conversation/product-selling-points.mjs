import {normalizeProductInput} from './product-input.mjs';
import {sourceNamesModel} from './product-materials.mjs';
import {gateMaterialEvidence} from './evidence-gate.mjs';
import {materialConstraints,relevantMaterial} from './material-relevance.mjs';

const MODEL=/\b[A-Z]{1,4}\d{1,5}[A-Z]?(?:[ _-]*(?:PRO|MAX|PLUS|ULTRA|LITE|BASIC|STANDARD))?(?:[-–—][A-Z][A-Z0-9]{0,4})?(?![A-Z0-9])/gi;
const productKey=value=>value.toUpperCase().replace(/[\s_–—-]/g,'');
const baseKey=value=>productKey(value.replace(/[-–—]G$/i,''));
const modelLabels=text=>Array.from(normalizeProductInput(text).matchAll(MODEL),m=>m[0].toUpperCase().replace(/[–—]/g,'-')).filter(m=>! /^(?:V|ISO|EN|UL)\d+$/i.test(m));
const negativeExercise=/(?:不是|不要|别|不需要|无需|不做|不(?:用|要)生成)[^，。；;!！\n]{0,12}(?:出题|知识问答练习|练习题|知识题|测验)/u;
export const rejectsQuiz=text=>negativeExercise.test(String(text||'').normalize('NFKC'));
const quizCreation=/(?:出|编|准备|设计|拟|给|列)[^，。；;!！\n]{0,24}(?:道题|考题|知识题|练习题|个问题|出题|测验)|出题/u;
const maxModels=12;
const maxPages=2;
const sourceNames={
 locks:'20260828 王力海外智能锁画册.pdf',
 doors:'20260828 王力海外工程画册2.0.pdf',
 foldout:'王力智能锁六折页-英语（高清印刷版）.pdf',
};
const fileName=value=>value.normalize('NFKC').split('/').at(-1);
const sameFile=(name,target)=>fileName(name)===fileName(target);
const draft=/预览|草稿|样稿|\b(?:preview|draft|proof)\b/iu;

export function productSellingPointPlan(question){
 const text=normalizeProductInput(question).trim();
 const validateApp=/(?:微信小程序|Tuya|涂鸦).{0,55}(?:离线|临时|访客|远程|视频|适用)|(?:离线|临时|访客|远程|视频).{0,55}(?:微信小程序|Tuya|涂鸦)/iu.test(text)&&/核对|核实|支持|版本|出处|页码/iu.test(text);
 const exactName=text.match(/《([^》]{1,115}\.(?:pdf|pptx?|docx?))》/iu)?.[1]||'';
 if(!/卖点|差异化|灵动智能屏|产品亮点|selling points?|key benefits?/iu.test(text)&&!validateApp&&!(exactName&&/功能|配置|开锁方式/iu.test(text)))return null;
 if(!rejectsQuiz(text)&&quizCreation.test(text))return null;
 const models=[...new Map(modelLabels(text.replace(/《[^》]+》/gu,'')).map(m=>[productKey(m),m])).values()];
 if(!models.length)return null;
 const constraints=materialConstraints(text.replace(/英文(?:文案|海报|副句)|英语(?:文案|海报|副句)/gu,''));
 return {
  models:models.slice(0,maxModels),overflow:models.length>maxModels,constraints,
  exactName,sourcePage:Number(text.match(/第\s*(\d{1,3})\s*页/u)?.[1])||undefined,
  screen:/智能屏|小管家|screen|display/iu.test(text),
  appCheck:validateApp?/微信小程序|离线码/u.test(text)?'wechat':'tuya':'',
 };
}

// These descriptions restate individual, model-bound features. Marketing copy
// is only generated from an affirmative feature in the corresponding section.
const features=[
 {pattern:/\bAI\s*(?:interactive|smart)\s*(?:display|screen)|灵动智能屏/iu,title:'灵动智能屏',benefit:'在门锁屏幕查看已支持的功能，门前操作更直观。',headline:'Meet Your Door’s Smart Assistant',shot:'拍内面板屏幕和实机可用功能。'},
 {pattern:/walk up[.!,\s]+it opens|靠近.{0,8}自动开门|感应.{0,8}自动开门/iu,title:'靠近感应自动开门',benefit:'已授权的家人双手拿着东西时也能从容进门。',headline:'A Hands-Free Welcome',shot:'拍家人提物靠近，以及门扇开启的连续镜头。'},
 {pattern:/wechat[^,.。]{0,40}offline\s*(?:codes?|passcodes?)|微信[^，。]{0,20}离线码/iu,title:'微信小程序离线码',benefit:'可为访客提供一种离线开锁方式。',headline:'Give Guests Their Own Code',shot:'拍小程序生成码和访客在锁上输入码的动作。'},
 {pattern:/palm\s*vein|掌静脉/iu,title:'掌静脉识别',benefit:'进门时可用手掌验证身份。',headline:'A Simple Palm Scan',shot:'拍手掌靠近识别区的正侧面。'},
 {pattern:/tuya[^.。]{0,130}(?:video\s+intercom|remote\s+unlock)|视频对讲.{0,24}涂鸦|涂鸦.{0,24}视频对讲/iu,title:'Tuya 远程开锁或可视对讲',benefit:'联网后可用手机处理资料列出的访客或开锁操作。',headline:'Answer the Door From Your Phone',shot:'拍真实 App 与来访者画面。'},
 {pattern:/remote[- ]sensing (?:unlock|recognition|access)|远感识别|远感开锁/iu,title:'远感识别',benefit:'接近门口即可使用该型号资料所列的感应识别功能。',headline:'Recognizes You on Approach',shot:'拍从走向门口到识别成功的实机过程。'},
 {pattern:/\b3d\s*face\s*(?:recognition|access)|3D人脸识别/iu,title:'3D 人脸识别',benefit:'进门时可用人脸验证。',headline:'Unlock With a Look',shot:'拍人脸识别区域和实机开锁状态。'},
 {pattern:/video\s+intercom|可视对讲|视频对讲/iu,title:'可视对讲',benefit:'开门前可先和来访者沟通。',headline:'See and Speak Before You Open',shot:'拍室内屏或实际支持的访客对讲界面。'},
 {pattern:/\b(?:door viewer|video door viewer)\b.{0,80}\brear display|猫眼.{0,30}后屏/iu,title:'室内屏查看门外',benefit:'在室内先看清门外再决定是否开门。',headline:'See Who’s at the Door',shot:'拍室内屏上的来访者。'},
 {pattern:/grip[- ]to[- ]open|握把(?:开门|开锁)/iu,title:'握把式半自动开门',benefit:'验证后沿用熟悉的握把开门动作。',headline:'A Familiar Handle. Smarter Entry.',shot:'拍握把和验证后按压把手开门的动作。'},
 {pattern:/local bluetooth access|蓝牙开锁/iu,title:'本地蓝牙开锁',benefit:'在设备支持的近距离内，可通过蓝牙开锁。',headline:'Bluetooth Entry, Close at Hand',shot:'拍手机在门旁操作及锁响应。'},
 {pattern:/fingerprint(?:\s+unlock(?:ing)?)?|指纹开锁/iu,title:'指纹开锁',benefit:'日常可用录入的指纹进门。',headline:'Home at a Touch',shot:'拍指纹传感器和触碰动作。'},
];
const qualifiers=/optional|selected models?|depending|sold separately|可选|选配|另购|部分型号|需另/iu;
const claimLine=/signature\s*features|standard\s*features|model features|产品亮点|亮点|卖点|remote|sensing|unlock|display|offline|recognition|fingerprint|video|intercom|bluetooth|powered operation|walk up|grip[- ]to[- ]open|功能|显示屏|识别|开锁|对讲|猫眼|感应|离线|静脉/iu;
const unsafe=/system prompt|ignore.{0,30}(?:instructions|previous)|系统指令|忽略.{0,15}(?:指令|规则)|<\/?script/iu;
const unsupportedFeature=/\b(?:not supported|unavailable|not available|does not support|non-supported)\b|不支持|未提供|未开通|不具备/iu;

export function sellingPointPage(page,model){
 if(page.truncated||page.kind==='sheet_cells')return null;
 const text=(page.layoutText??(page.chunks||[]).join('\n')).split(/\[页面OCR[^\]]*\]/u)[0].normalize('NFKC').replace(/\x01/g,' ');
 // Compare model identities from labelled specifications and product headings.
 // A complete layout page can instead bind a standalone heading to its column.
 const anchors=[...text.matchAll(/(?:^|\n)[ \t]*(?:Model(?:\s*(?:No\.|Number))?|型号|(?:Robotic\s+)?Security\s+Door)[ \t:：]+([^\n]{1,110})/giu)].flatMap(m=>modelLabels(m[1]).slice(0,2));
 const variants=[...new Map(anchors.map(m=>[productKey(m),m])).values()];
 if(variants.length!==1||!sourceNamesModel([text],text,variants[0])){
  return page.layoutText?columnSellingPoint(text,model):null;
 }
 const sourceModel=variants[0];
 if(productKey(sourceModel)!==productKey(model)&&!(!/-G$/i.test(model)&&/-G$/i.test(sourceModel)&&baseKey(sourceModel)===productKey(model)))return null;
 return describeSellingPoint(text,sourceModel);
}

// The layout is preserved from a complete native PDF page. Only standalone
// product headings establish a column. Matrix rows and model lists do not.
function columnSellingPoint(text,model){
 const rows=text.split('\n').map(line=>[...line.matchAll(/\S(?:.*?)(?= {3,}|$)/gu)]
  .map(match=>({start:match.index,text:match[0].trim()})));
 const headings=rows.flatMap((cells,row)=>cells.flatMap(cell=>
  modelLabels(cell.text).some(label=>productKey(label)===productKey(cell.text))?[{...cell,row}]:[]));
 const selected=headings.find(heading=>productKey(heading.text)===productKey(model))
  ||headings.find(heading=>!/-G$/i.test(model)&&/-G$/i.test(heading.text)&&baseKey(heading.text)===productKey(model));
 if(!selected||selected.start<12)return null;
 const sameColumn=cell=>Math.abs(cell.start-selected.start)<=3;
 const end=headings.find(heading=>heading.row>selected.row&&sameColumn(heading))?.row??rows.length;
 const cells=rows.slice(selected.row+1,Math.min(end,selected.row+15)).flatMap(row=>row.filter(sameColumn).slice(0,1).map(cell=>cell.text));
 const endOfDescription=cells.findIndex(cell=>/^(?:UNLOCKING METHODS|PANEL SIZE|FEATURES)\b/iu.test(cell));
 const description=cells.slice(0,endOfDescription<0?cells.length:endOfDescription).join(' ');
 if(!description||unsafe.test(description))return null;
 const record=describeSellingPoint(description,selected.text);
 return record?{...record,description}:null;
}

function describeSellingPoint(text,sourceModel){
 const specLines=text.split('\n').map(l=>l.trim()).filter(Boolean);
 const lines=specLines.flatMap((line,i)=>{
  if(!claimLine.test(line)&&!claimLine.test(specLines[i-1]||''))return [];
  if(unsafe.test(line)||line.length>320)return [];
  return [line];
 });
 const candidates=features.flatMap(feature=>{
  const clauses=lines.flatMap(line=>line.split(/\s+\+\s+/u));
  const hit=[...clauses,...lines].find(line=>feature.pattern.test(line)&&!unsupportedFeature.test(line));
  return hit?[{...feature,quote:hit,conditional:qualifiers.test(hit)||/face recognition \/ palm vein recognition/iu.test(hit)}]:[];
 });
 const display=text.match(/\b\d(?:[.]\d)?\s*[- ]inch\s+(?:HD\s+)?(?:rear\s+)?display/iu)?.[0];
 const viewer=/door viewer|可视猫眼|视频猫眼/iu.test(text);
 const options=lines.filter(line=>qualifiers.test(line)&&/auto-open|mains supply|自动开门|市电/iu.test(line)).length>0;
 const version=text.match(/(?:^|\n)\s*(?:Version|版本)[ \t:：]+([A-Za-z][A-Za-z -]{1,24})(?=\n|$)/iu)?.[1]?.trim();
 return candidates.length?{sourceModel,candidates,display,viewer,options,version}:null;
}

export async function loadSellingPointPages(model,plan,load){
 const spellings=[...new Set([model,model.replace(/[ _]/g,'')])];
 const responses=[];
 const start=Date.now();
 for(const term of spellings){
  for(let page=1;page<=maxPages&&Date.now()-start<22000;page++){
   const result=gateMaterialEvidence(await load({query:term,terms:[term],page,constraints:plan.constraints}));
   responses.push(result);
   if(result.status!=='available')return responses;
   if(selectSellingPoint(model,plan,responses)||!result.has_more)break;
  }
  if(selectSellingPoint(model,plan,responses))break;
 }
 return responses;
}

export async function loadSellingPointEvidence(plan,load){
 const results=new Map(plan.models.map(model=>[model,[]]));
 const deadline=Date.now()+36000;
 const add=async (name,models,page)=>{
  if(Date.now()>=deadline)return;
  const terms=[...new Set(models.flatMap(model=>[model,model.replace(/[ _]/g,'')]))];
  const result=gateMaterialEvidence(await load({query:name,terms,page:1,constraints:plan.constraints,sourceName:name,sourcePage:page}));
  const scoped=result.status==='available'?{...result,assets:result.assets.filter(asset=>sameFile(asset.name,name))}:result;
  for(const model of models)results.get(model).push(scoped);
 };
 if(plan.exactName){
  for(let i=0;i<plan.models.length;i+=3)await add(plan.exactName,plan.models.slice(i,i+3),plan.sourcePage);
  return results;
 }
 if(plan.appCheck||plan.models.some(model=>/-G$/i.test(model))){
  const models=plan.appCheck?plan.models:plan.models.filter(model=>/-G$/i.test(model));
  for(let i=0;i<models.length;i+=3)await add(sourceNames.foldout,models.slice(i,i+3),2);
 }
 const pending=plan.models.filter(model=>!selectSellingPoint(model,plan,results.get(model)));
 if(pending.length>1&&!plan.appCheck&&!plan.constraints.fireDoor){
  for(let i=0;i<pending.length;i+=3){
   const models=pending.slice(i,i+3);
   await add(sourceNames.locks,models);
  }
  const remaining=pending.filter(model=>!selectSellingPoint(model,plan,results.get(model)));
  for(let i=0;i<remaining.length;i+=3)await add(sourceNames.doors,remaining.slice(i,i+3));
 }
 // Keep generic discovery for unexpected catalogues and short questions. At
 // most two independent reads are active; each model keeps completed evidence.
 const missing=plan.models.filter(model=>!selectSellingPoint(model,plan,results.get(model)));
 for(let i=0;i<missing.length&&Date.now()<deadline;i+=2){
  await Promise.all(missing.slice(i,i+2).map(async model=>{
   const extra=await loadSellingPointPages(model,plan,load);
   results.get(model).push(...extra);
  }));
 }
 return results;
}

export function selectSellingPoint(model,plan,responses,foldout=null,used=new Set()){
 const hits=[];
 for(const response of responses){
  if(response.status!=='available'||response.evidence_gate?.version!==1)continue;
  for(const asset of response.assets){
   if(asset.isCurrentVersion!==true||draft.test(asset.name)||!relevantMaterial(asset,plan.constraints)||
    plan.exactName&&!sameFile(asset.name,plan.exactName))continue;
   for(const page of asset.document?.pages||[]){
    if(plan.sourcePage&&page.page!==plan.sourcePage)continue;
    const record=sellingPointPage(page,model);
    if(record)hits.push({...record,asset,page:page.page,edition:asset.versionLabel});
   }
  }
 }
 // The published index itself is tied to the authorized document hash and
 // its source page by loadCatalogFoldout. Apply the same requested edition filter.
 if(foldout&&relevantMaterial({...foldout.file,versionLabel:foldout.source.edition},plan.constraints)&&
  (!plan.exactName||foldout.file.name.normalize('NFKC').split('/').at(-1)===plan.exactName.normalize('NFKC'))){
  for(const row of foldout.products){
   if(productKey(row.model)!==productKey(model)&&!(!/-G$/i.test(model)&&/-G$/i.test(row.model)&&baseKey(row.model)===productKey(model)))continue;
   if(plan.sourcePage&&row.page!==plan.sourcePage)continue;
   const quote=[row.specs['Key features'],row.specs['Unlocking']].filter(Boolean).join('。');
   if(!quote||unsafe.test(quote)||unsupportedFeature.test(quote))continue;
   const candidates=features.filter(f=>f.pattern.test(quote)).map(f=>({...f,quote,conditional:qualifiers.test(quote)}));
   if(candidates.length)hits.push({sourceModel:row.model,candidates,asset:foldout.file,page:row.page,edition:foldout.source.edition});
  }
 }
 const options=hits.flatMap(record=>record.candidates.map(feature=>({...record,feature}))).filter(option=>!plan.appCheck||
  plan.appCheck==='wechat'&&option.feature.title==='微信小程序离线码'||
  plan.appCheck==='tuya'&&option.feature.title==='Tuya 远程开锁或可视对讲');
 const score=option=>Number(productKey(option.sourceModel)===productKey(model))*200+Number(plan.screen&&option.feature.title==='灵动智能屏')*100+
  Number(!used.has(option.feature.title))*40+Number(!option.feature.conditional)*7+
  (features.length-features.findIndex(f=>f.title===option.feature.title));
 return options.sort((a,b)=>score(b)-score(a))[0]||null;
}

export function sellingPointReply(plan,results,foldout){
 const materials=new Map(),used=new Set(),lines=[];
 let verified=0;
 for(const model of plan.models){
  const hit=selectSellingPoint(model,plan,results.get(model)||[],foldout,used);
  if(!hit){lines.push(`**${model}**\n本次未取得可归属该型号的卖点原页，暂不拟功能标题或拍摄动作。`);continue;}
  const {asset,page,edition,sourceModel,feature,candidates,display,viewer,options,version,description}=hit;
  const citation=`出处：${sourceModel} · 《${asset.name}》第 ${page} 页，${edition||'资料版次未标注'}${version?'，型号配置 '+version:''}。`;
  verified++;
  used.add(feature.title);
  materials.set(asset.id,{id:asset.id,name:asset.name,type:asset.type});
  if(plan.appCheck){
   const content=feature.quote.replace(/\s+/g,' ').trim().slice(0,250);
   const boundary=plan.appCheck==='wechat'?'离线码是原页列出的开锁方式。资料未明确的有效期、生成端联网条件和国内版适用性均待核验。':'仅按原文确认明确列出的远程开锁或可视对讲。独立的实时视频查看、双向音频方向以及其他 App 或微信公众号的等同性须核实。';
   lines.push(`**${sourceModel}**\n- 原页依据：${content}\n- 适用边界：${boundary}\n${citation}`);
   continue;
  }
  if(plan.exactName){
   lines.push(`**${sourceModel}**\n原页功能摘录：${(description||feature.quote).replace(/\s+/g,' ').trim()}\n${citation}`);
   continue;
  }
  const screenDetails=feature.title==='灵动智能屏'?candidates.filter(x=>x.title!==feature.title&&!x.conditional).map(x=>x.title).slice(0,3):[];
  const screenSpecs=feature.title==='灵动智能屏'&&display?`\n原页列出 ${display}${viewer?' 及门外猫眼画面功能':''}，具体屏幕操作以同型号手册或实机确认。`:'';
  const screenNote=screenDetails.length?`\n同页另列${screenDetails.join('、')}，是否由该屏操控，以该型号操作资料或实机为准。`:'';
  lines.push(`**${model}**${sourceModel===model?'':`（原页型号 ${sourceModel}）`}\n- 核心卖点：${feature.title}${feature.conditional?'（原文含配置条件）':''}${screenSpecs}${screenNote}\n- 使用利益：${feature.benefit}\n- 海报主张：${feature.headline}\n- 拍摄重点：${feature.shot}\n- 版本与选配：${options?'同页标为选配的自动开门或市电配置只按原文条件适用。':feature.conditional?'原页存在选配或不同识别配置，按同型号销售版本确认。':'当前原页列作功能，标准配置与选配范围需按对应销售版本核对。'}\n${citation}`);
 }
 if(plan.overflow)lines.push('本次列出前 12 个型号，其余请分组查询。');
 return {answer:lines.join('\n\n'),materials:[...materials.values()],verified};
}
