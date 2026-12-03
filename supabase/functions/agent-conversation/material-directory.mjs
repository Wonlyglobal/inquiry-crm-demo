import {modelCodes, normalizeProductInput} from './product-input.mjs';

const ID_PATTERN = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const CATALOGUE_NAME = /画册|图册|样册|catalog(?:ue)?|brochure/i;
const PRODUCT_IMAGE_NAME = /产品(?:图|照片|图片)|产品外观|外观图|产品实拍/;
const IMAGE_EXTENSION = /\.(?:png|jpe?g|webp|heic|tiff?|avif)$/i;
const LEADING = /^(?:(?:请问|请|麻烦|帮我|给我|发我|发给我|我想要|我想看看|我想|我们|你们|公司|物料库里|有没有|还有没有|是否有|有|找一下|找|查一下|查|下载|打开|看看|看一下|看))+/;
const TRAILING = /(?:有没有|有哪些|在哪里|发给我|能发吗|吗|么|呢|可以吗|吧)$/;

export function materialDirectoryRequest(question) {
  const text = normalizeProductInput(question).trim().replace(/[。！？!?，,]+$/g, '');
  const compact = text.replace(/[\s,，]+/g, '').replace(/^(?:物料|公司文件)[：:]/, '');
  const subject = compact.replace(/^(?:能|可以)(?:不能)?给我/, '').replace(LEADING, '').replace(TRAILING, '');
  if (/^(?:王力)?(?:有(?:没有)?|是否有)?(?:产品)?(?:画册|图册|样册)(?:pdf)?(?:能?给我|可以给我)?$/i.test(subject)) {
    return {kind:'catalogue', queries:['画册','图册','样册','catalog']};
  }
  const requestFile=/有没有|有无|是否有|视频有吗|原图|原件|下载|发我|发给|给我|能发|找|打开|文件卡片/.test(text);
  if(requestFile&&/智能锁/.test(text)&&/折页/.test(text)&&!/第\s*\d+\s*页|怎么写|有哪些功能/.test(text)){
    return {kind:'lock_foldout',queries:['智能锁折页','WONLY智能锁折页','lock brochure'],english:/英文|英语|English/i.test(text),latest:/最新|新版/.test(text)};
  }
  if(requestFile&&/Logo|品牌标识/i.test(text)&&!/标准色|色号|留白|规范/.test(text)){
    return {kind:'brand_logo',queries:['WONLY Logo','WONLY','Logo'],gold:/金色|黑金/.test(text)};
  }
  if(requestFile&&/安装.{0,8}(?:视频|教程)|视频.{0,5}安装/.test(text)&&!/时间码|口播|字幕|几分几秒/.test(text)){
    return {kind:'install_video',queries:['智能锁安装','门锁安装','安装视频'],lock:/智能锁|门锁/.test(text)};
  }
  const license = /^(?:(浙江王力门业有限公司|王力门业有限公司|王力门业|王力安防|王力)(?:的)?)?营业(?:执|职)照(?:原件|图片|文件)?$/.exec(subject);
  if (license) return {kind:'license', queries:['营业执照'], company:license[1] || ''};
  const models = modelCodes(text);
  const imageSubject = /^(?:什么|哪些)?(?:[a-z0-9_-]+(?:的)?)?(?:产品图|产品图片|产品照片|产品实拍图|产品外观图|外观图)$/i;
  if (models.length <= 1 && (imageSubject.test(subject)||requestFile&&/产品图|产品照片|实拍图|外观图/.test(text)) && (!/^[a-z]/i.test(subject) || models.length === 1)) {
    return {kind:'product_image', queries:models.length ? models : ['产品图','外观图'], model:models[0] || ''};
  }
  return null;
}

function matches(asset, name, request) {
  if (request.kind === 'catalogue') {
    return asset.type==='文档' && /\.pdf$/i.test(name) && CATALOGUE_NAME.test(name);
  }
  if (request.kind === 'license') {
    const requestedName = request.company;
    return /营业执照/.test(name) && (/\.pdf$/i.test(name) || IMAGE_EXTENSION.test(name)) &&
      (!requestedName || name.includes(requestedName));
  }
  const path = String(asset.relativePath || '');
  const identity=name+' '+path;
  if(request.kind==='lock_foldout')return /\.pdf$/i.test(name)&&/智能锁.{0,8}折页|smart.?lock.{0,20}(?:foldout|leaflet|brochure)/i.test(name)
    &&(!request.english||/英文|英语|english|(?:^|[ /_.-])en(?:[ /_.-]|$)/i.test(identity+' '+asset.language));
  if(request.kind==='brand_logo')return /\.(?:png|jpe?g|svg|ai|eps|pdf)$/i.test(name)
    &&/logo|标识|标志/i.test(name)&&/wonly|王力/i.test(identity)&&(!request.gold||/金|gold/i.test(identity));
  if(request.kind==='install_video')return (asset.type==='视频'||/\.(?:mp4|mov|m4v|webm)$/i.test(name))
    &&/安装|installation/i.test(identity)&&(!request.lock||/智能锁|门锁|smart.?lock/i.test(identity));
  const namedModels = modelCodes(name);
  const models = namedModels.length ? namedModels : modelCodes(path);
  return asset.type==='图片' && IMAGE_EXTENSION.test(name) &&
    (PRODUCT_IMAGE_NAME.test(name) || /(?:^|\/)(?:外观图|产品图|产品实拍)(?:\/|$)/.test(path) ||
      (request.model && /外观图|产品图|产品实拍/.test(path))) &&
    (!request.model || models.some(model=>model.replace(/-G$/i,'')===request.model.replace(/-G$/i,'')));
}

export function materialDirectoryReply(responses, request) {
  const available = responses.filter(source=>source.status==='available');
  const incomplete = available.length !== responses.length;
  const files = new Map();
  for (const source of available) {
    for (const asset of source.assets) {
      const name = String(asset.name || '').split('/').at(-1);
      if (asset.isCurrentVersion !== true || !ID_PATTERN.test(asset.id) || !matches(asset,name,request)) continue;
      files.set(asset.id,{id:asset.id,name,type:asset.type,versionAt:Date.parse(asset.updatedAt||asset.createdAt)||0});
    }
  }
  const ordered=[...files.values()];
  if(request.latest)ordered.sort((a,b)=>b.versionAt-a.versionAt);
  const materials=ordered.slice(0,6).map(({id,name,type})=>({id,name,type}));
  if (!materials.length && (incomplete || !available.length)) return null;
  const labels = {catalogue:'画册',license:'营业执照',product_image:'产品图',lock_foldout:request.english?'英文智能锁折页':'智能锁折页',brand_logo:request.gold?'WONLY 金色 Logo':'WONLY Logo',install_video:'安装视频'};
  const label = labels[request.kind];
  const more = available.some(source=>source.has_more) || files.size > materials.length;
  const answer = materials.length
    ? `物料库${more || incomplete ? '先列出' : '找到'}这${materials.length}${request.kind==='product_image'?'张':'份'}${label}：\n` +
      materials.map(file=>`- ${file.name}`).join('\n') + (incomplete?'\n部分检索暂未完成。':'')
    : `这次在你有权访问的物料库检索中暂未找到匹配的${label}。`;
  return {answer,materials,context:{route:'materials',material_question:'物料：'+label}};
}
