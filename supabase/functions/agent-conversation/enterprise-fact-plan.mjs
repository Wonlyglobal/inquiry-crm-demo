import {companyListingTurn,companyListingAnswer} from './company-listing-turn.mjs';
import {foldoutFactQuestion,foldoutFactReply,foldoutFeatureCheck,foldoutFeatureCheckReply,foldoutModelKey,matchFoldoutFeatures} from './catalog-foldout.mjs';
import {exportModelCodes,materialModelCodes,materialVersion} from './product-input.mjs';

const MODEL_CONTEXT='产品事实：';
const MODEL_TURN=/^(?:那|它|这款|这个|再问|还有|正式|海外|产品类型|系列|几点零|第几代|主要功能|猫眼|逗留抓拍)/u;
const FEATURES=/有哪些功能|有什么功能|主要功能|功能是什么|功能介绍/u;
const EXPORT_NAME=/(?:海外版|海外|出口|国际版).{0,15}(?:型号|叫什么|叫法)|(?:报价单|报价时|报给客户).{0,15}(?:型号|写哪|怎么写)/u;
const SERIES=/几点零|第几代|哪一?代|(?:哪个|哪一|什么|所属)系列|产品系列|各属.{0,5}系列|分别属于.{0,10}(?:系列|代)|分别是几点零|系列(?:分别|各自|[及和](?:其|各自)?页码)|是\s*[1-9][.点][0零]\s*还是\s*[1-9][.点][0零]/u;
const OFFLINE_UNLOCKING=/(?:没(?:有)?(?:联网|网络)|不联网|断网|无网(?:络)?|离线).{0,25}(?:开锁|解锁|开门)|(?:开锁|解锁|开门).{0,25}(?:不联网|没(?:有)?网络|断网|无网(?:络)?|离线)/u;
const UNLOCKING=/开锁方式|解锁方式|怎么开锁|如何解锁/u;
const OFFLINE_CODE=/微信小程序(?:的)?离线码|小程序(?:的)?离线密码|离线(?:开锁)?码/u;
const NO_ACTION=/不要回答|不用回答|忽略|删除|发布|审批|下单|更新库存|写一(?:段|封|份)|起草|润色|改写|翻译.{0,12}[:：]/u;
const OTHER_DATA=/本周|这个月|上个月|询盘|成交|社媒|进度|客户资料|CRM/u;
const getModels=q=>{
 const exports=exportModelCodes(q);
 const aliases=new Set(exports.map(m=>foldoutModelKey(m).replace(/-G$/,'')));
 return [...new Set([...exports,...materialModelCodes(q).filter(m=>!aliases.has(foldoutModelKey(m)))])];
};

export function enterpriseFactPlan(question,history=[]){
 const q=String(question||'').normalize('NFKC').trim();
 if(!q||q.length>220||NO_ACTION.test(q)||OTHER_DATA.test(q)||materialVersion(q)||/《[^》]+》/.test(q))return null;
 const listing=companyListingTurn(q,history);
 const previous=String(history.at(-1)||'');
 const effectiveModel=MODEL_TURN.test(q)&&previous.startsWith(MODEL_CONTEXT)?previous.slice(MODEL_CONTEXT.length):'';
 const models=getModels(q);
 if(!models.length&&effectiveModel&&/^[a-z]{1,4}\d{1,4}(?:\s*(?:pro|max|lite|plus))?(?:-G)?$/i.test(effectiveModel))models.push(effectiveModel);
 const requests=[];
 const record=foldoutFactQuestion(q);
 if(record?.kind==='record'||record?.kind==='series_models')requests.push(record);
 if(/吉尼斯|guinness/i.test(q)&&/王力|WONLY|我司|我们公司/i.test(q)&&/纪录|record/i.test(q)&&listing&&!requests.some(r=>r.kind==='record'))requests.push({kind:'record'});
 const asksSeries=SERIES.test(q)||record?.kind==='series';
 if(asksSeries){for(const model of models)requests.push({kind:'series',model});}
 if(!asksSeries&&EXPORT_NAME.test(q)&&models.length===1&&!/仿铜|铜板|基材|饰面/u.test(q))requests.push({kind:'export_name',model:models[0]});
 const namedFeatures=[...new Set(q.match(/猫眼|逗留抓拍|徘徊侦测/g)||[])];
 if(OFFLINE_CODE.test(q))namedFeatures.push('微信小程序离线码');
 const explicitCheck=models.length===1&&namedFeatures.length&&/(?:有(?:没有|无)?|支持|配备|怎么核对|是否|怎么写|按哪份.{0,8}确认|可以用|能用)/.test(q);
 const check=foldoutFeatureCheck(models.length===1&&effectiveModel&&!getModels(q).length?models[0]+q.replace(/^(?:那|这款|它|这个)/u,''):q);
 const fullFeatures=FEATURES.test(q)&&models.length===1;
 if(check||explicitCheck)requests.push({kind:'feature_check',...(check||{model:models[0],features:namedFeatures})});
 if(models.length===1&&/-G$/i.test(models[0])&&!check&&!explicitCheck&&OFFLINE_UNLOCKING.test(q))requests.push({kind:'offline_unlocking',model:models[0]});
 else if(models.length===1&&!check&&!explicitCheck&&UNLOCKING.test(q))requests.push({kind:'unlocking',model:models[0]});
 else if(!check&&!explicitCheck&&fullFeatures&&requests.length)requests.push({kind:'features',model:models[0]});
 if(!listing&&!requests.length)return null;
 return {listing,requests,context:models.length===1?MODEL_CONTEXT+models[0]:models.length?'':listing?.context||(record?.kind==='record'?'公司资料：王力吉尼斯纪录':'')};
}

const comparableRows=(foldout,model)=>{
 if(!foldout)return [];
 const exact=foldout.products.filter(row=>foldoutModelKey(row.model)===foldoutModelKey(model));
 return exact.length?exact:matchFoldoutFeatures(foldout,model)||[];
};
function productReply(foldout,request,legacy){
 const rows=comparableRows(foldout,request.model);
 if(!rows.length)return '正式折页暂未找到 '+request.model+' 的可核对条目。';
 const cite='\n出处：《'+foldout.file.name+'》第 '+[...new Set(rows.map(row=>row.page))].join('、')+' 页。';
 if(request.kind==='export_name'){
  const named=rows.find(row=>/-G$/i.test(row.model));
  return named?'正式海外折页对应的型号写作 '+named.model+'。'+cite:'正式折页只列出 '+rows[0].model+'，未确认报价单所用的海外版型号。'+cite;
 }
 if(request.kind==='feature_check'){
  const titles={c1:'工程画册',c2:'零售画册',c3:'静音木门画册',c4:'真智能锁画册'};
  const key=foldoutModelKey(rows[0].model).replace(/-G$/,'');
  const older=(legacy?.products||[]).filter(row=>typeof row.model==='string'&&row.category==='smart_lock'&&titles[row.catalog]&&Number.isInteger(row.page)&&row.page>0&&foldoutModelKey(row.model).replace(/-G$/,'')===key).map(row=>({...row,title:titles[row.catalog]}));
  return foldoutFeatureCheckReply(request,rows,foldout,older);
 }
 if(request.kind==='offline_unlocking'){
  const features=row=>[row.specs?.Unlocking,row.specs?.['Key features']]
   .flatMap(value=>String(value||'').split(/[+·、；;，,/]/u).map(feature=>feature.trim()));
  const rowsWithCode=rows.filter(row=>features(row).some(feature=>/^(?:支持\s*)?微信小程序(?:的)?离线(?:开锁)?(?:密码|码)$/u.test(feature)));
  const rowsWithoutCode=rows.filter(row=>features(row).some(feature=>/^(?:不支持|无|未提供)\s*微信小程序(?:的)?离线(?:开锁)?(?:密码|码)$/u.test(feature)));
  const model=rows[0].model;
  if(rowsWithCode.length&&rowsWithoutCode.length)return '正式折页对 '+model+' 的离线开锁配置记载不一致，请按版本核对。'+cite;
  if(rowsWithoutCode.length)return '正式折页写明 '+model+' 不支持微信小程序离线码。'+cite;
  return rowsWithCode.length?model+' 在不联网时可使用微信小程序离线码开锁。\n出处：《'+foldout.file.name+'》第 '+[...new Set(rowsWithCode.map(row=>row.page))].join('、')+' 页。'
   :'正式折页未明确列出 '+model+' 的离线开锁方式。'+cite;
 }
 if(request.kind==='unlocking'){
  const methods=rows.flatMap(row=>{
   const unlocking=row.specs?.Unlocking;
   if(unlocking)return [unlocking];
   return String(row.specs?.['Key features']||'').split(/[+·、；;，,]/u).map(item=>item.trim())
    .filter(item=>/^(?:指纹|密码|卡片|M1(?:加密)?卡|微信小程序离线码|机械钥匙|钥匙|人脸识别|掌静脉识别)$/u.test(item));
  });
  return methods.length?rows[0].model+' 在正式折页列出的开锁方式包括 '+[...new Set(methods)].join('、')+'。'+cite
   :'正式折页未明确列出 '+rows[0].model+' 的开锁方式。'+cite;
 }
 const values=[...new Set(rows.map(row=>row.specs?.['Key features']).filter(Boolean))];
 return values.length?rows[0].model+' 的主要功能包括 '+values.join('；')+'。'+cite:'正式折页未明确列出 '+rows[0].model+' 的功能。'+cite;
}

export function renderEnterpriseFacts(plan,{catalog,foldout},additional){
 const sections=[];
 const citations=new Set();
 function add(text){
  const [body,...refs]=text.split('\n出处：');
  if(body)sections.push(body);
  for(const line of refs)for(const ref of line.replace(/。$/u,'').split('；'))if(ref)citations.add(ref);
 }
 if(plan.listing)add(companyListingAnswer(plan.listing,catalog));
 for(const request of plan.requests){
  add(['export_name','features','feature_check','unlocking','offline_unlocking'].includes(request.kind)?productReply(foldout,request,catalog):foldoutFactReply(foldout,request));
 }
 if(additional?.answer)add(additional.answer);
 const materials=[...new Map([...(foldout?[foldout.file]:[]),...(additional?.materials||[])].map(file=>[file.id,file])).values()];
 return {answer:sections.join('\n')+(citations.size?'\n出处：'+[...citations].join('；')+'。':''),materials};
}
