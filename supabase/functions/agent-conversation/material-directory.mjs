import {exportModelCodes, modelCodes, normalizeProductInput} from './product-input.mjs';

const ID_PATTERN = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const CATALOGUE_NAME = /画册|图册|样册|catalog(?:ue)?|brochure/i;
const PRODUCT_IMAGE_NAME = /产品(?:图|照片|图片)|产品外观|外观图|产品实拍/;
const HARDWARE_INSTALLATION = /安装|装配|installation|installing|mounting/i;
const INSTALLATION_PREP = /安装前.{0,6}(?:准备|检查|确认)|(?:pre[ -]?installation|before installation).{0,12}(?:prepar|check)|pre[ -]?installation/i;
const OPERATION_TUTORIAL = /菜单|设置|配网|绑定|调试|改密|录入|操作演示|\b(?:settings?|setup|menu|pairing|configuration)\b/i;
const PHYSICAL_STEP = /(?:面板|锁体|锁芯|锁舌|导向片|螺丝|门板|开孔).{0,8}(?:安装|装配)|(?:安装|装配).{0,8}(?:面板|锁体|锁芯|锁舌|导向片|螺丝|门板)|(?:panel|lock body|cylinder|latch).{0,12}(?:installation|mounting)/i;
const ENGLISH = /英文|英语|english|(?:^|[ /_.-])en(?:[ /_.-]|$)/i;
const OTHER_LANGUAGE = /孟加拉(?:语|文)?|中文|汉语|西班牙语|法语|德语|俄语|阿拉伯语|泰语|越南语|印尼语|葡萄牙语|意大利语|日语|韩语|土耳其语|\b(?:Bengali|Bangla|Chinese|Spanish|French|German|Russian|Arabic|Thai|Vietnamese|Indonesian|Portuguese|Italian|Japanese|Korean|Turkish)\b/i;
const PREVIEW = /预览|样稿|草稿|试稿|初稿|preview|draft|mockup|proof/i;
const FORMAL_FOLDOUT = /印刷|定稿|正式|发布版|print|final|approved/i;
const imageModelKey = value=>String(value||'').toUpperCase().replace(/-G$/i,'').replace(/[\s_-]/g,'');
const REQUESTED_VIEW = [
  ['正面',/正面|\bfront\b/i], ['背面',/背面|\b(?:back|rear)\b/i],
  ['侧面',/侧面|\bside\b/i], ['白底',/白底|纯白背景|white.background/i],
];
const IMAGE_VIEW = /(?:正面|背面|侧面|白底|俯视|实拍|外观)(?:图|照)?|(?:^|[ _.-])(?:front|rear|side|render|packshot|studio)(?:[ _.-]|$)/i;

export function englishMaterial(asset, name, path) {
  if (OTHER_LANGUAGE.test(name) || OTHER_LANGUAGE.test(asset.language)) return false;
  if (ENGLISH.test(name+' '+asset.language)) return true;
  const folders = String(path).split('/');
  if (folders.at(-1)===name) folders.pop();
  const languageFolder = folders.reverse().find(folder=>ENGLISH.test(folder)||OTHER_LANGUAGE.test(folder));
  return !!languageFolder && ENGLISH.test(languageFolder) && !OTHER_LANGUAGE.test(languageFolder);
}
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
  const requestFile=/有没有|有无|是否有|视频有吗|库里有吗|原图|原件|下载|发我|发给|给我|给客户发|能发|找|打开|文件卡片/.test(text);
  if(requestFile&&/智能锁/.test(text)&&/折页/.test(text)&&!/第\s*\d+\s*页|怎么写|有哪些功能/.test(text)){
    return {kind:'lock_foldout',queries:['智能锁折页','WONLY智能锁折页','lock brochure'],english:/英文|英语|English/i.test(text),latest:/最新|新版/.test(text)};
  }
  if(requestFile&&/Logo|品牌标识/i.test(text)&&!/标准色|色号|留白|规范/.test(text)){
    return {kind:'brand_logo',queries:['WONLY Logo','WONLY','Logo'],gold:/金色|黑金/.test(text)};
  }
  if(requestFile&&/安装.{0,8}(?:视频|教程)|视频.{0,5}安装/.test(text)&&!/时间码|口播|字幕|几分几秒/.test(text)){
    return {kind:'install_video',queries:['智能锁安装','门锁安装','面板安装','锁体安装','安装视频'],lock:/智能锁|门锁/.test(text)};
  }
  const license = /^(?:(浙江王力门业有限公司|王力门业有限公司|王力门业|王力安防|王力)(?:的)?)?营业(?:执|职)照(?:原件|图片|文件)?$/.exec(subject);
  if (license) return {kind:'license', queries:['营业执照'], company:license[1] || ''};
  const models = modelCodes(text);
  const imageSubject = /^(?:什么|哪些)?(?:[a-z0-9_-]+(?:的)?)?(?:产品图|产品图片|产品照片|产品实拍图|产品外观图|外观图)$/i;
  const views = REQUESTED_VIEW.filter(([,pattern])=>pattern.test(text));
  const requestImage = requestFile || /库里有.{0,80}(?:图|照片)(?:吗|么|呢)?$/u.test(text);
  if (models.length <= 1 && (imageSubject.test(subject)||requestImage&&(/产品图|产品照片|实拍图|外观图/.test(text)||models.length===1&&views.length&&/图|照片/.test(text))) && (!/^[a-z]/i.test(subject) || models.length === 1)) {
    const exportModel = exportModelCodes(text)[0];
    const model = exportModel || models[0] || '';
    const compactModel = model.replace(/\s+/g,'');
    const aliases = model ? [model,compactModel,compactModel.replace(/-G$/i,''),models[0]] : ['产品图','外观图'];
    const specific = model&&views.length ? [compactModel.replace(/-G$/i,'')+' '+views.map(([label])=>label).join(' ')] : [];
    return {kind:'product_image', queries:[...new Set([...specific,...aliases].filter(Boolean))], model, ...(views.length?{views}: {})};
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
    &&(!request.english||englishMaterial(asset,name,path))
    &&(!(request.latest&&request.english)||(!PREVIEW.test(identity+' '+asset.versionLabel)&&FORMAL_FOLDOUT.test(identity+' '+asset.versionLabel)));
  if(request.kind==='brand_logo')return /\.(?:png|jpe?g|svg|ai|eps|pdf)$/i.test(name)
    &&/logo|标识|标志/i.test(name)&&/wonly|王力/i.test(identity)&&(!request.gold||/金|gold/i.test(identity));
  if(request.kind==='install_video'){
    return (asset.type==='视频'||/\.(?:mp4|mov|m4v|webm)$/i.test(name))
      &&HARDWARE_INSTALLATION.test(name)&&!INSTALLATION_PREP.test(name)
      &&(!OPERATION_TUTORIAL.test(name)||PHYSICAL_STEP.test(name))
      &&(!request.lock||/智能锁|门锁|smart.?lock/i.test(identity)||PHYSICAL_STEP.test(name)&&modelCodes(name).length>0);
  }
  const stem = name.replace(IMAGE_EXTENSION,'');
  const namedModels = modelCodes(stem);
  const modelFolder = path.split('/').slice(0,-1).reverse().find(folder=>modelCodes(folder).some(model=>imageModelKey(model)===imageModelKey(request.model)));
  const models = [...exportModelCodes(stem), ...namedModels];
  const compactStem = stem.replace(/[\s_-]/g,'').toUpperCase();
  const expected = imageModelKey(request.model);
  const packshot = expected && compactStem.startsWith(expected) && /^(?:G)?\d{0,2}$/.test(compactStem.slice(expected.length));
  const imageContext = PRODUCT_IMAGE_NAME.test(identity)||IMAGE_VIEW.test(stem)||packshot;
  const matchingModel = !expected || packshot || models.some(model=>imageModelKey(model)===expected) || (!models.length&&modelFolder);
  return asset.type==='图片' && IMAGE_EXTENSION.test(name) && !/获奖|奖项|奖证|证书|专利|竞品|海报|详情页|灯箱|画面|\bKV\b/i.test(name) &&
    imageContext && matchingModel && (!request.views||request.views.every(([,pattern])=>pattern.test(identity)));
}

export function materialDirectoryReply(responses, request) {
  const available = responses.filter(source=>source.status==='available');
  const incomplete = available.length !== responses.length;
  const files = new Map();
  for (const source of available) {
    for (const asset of source.assets) {
      const name = String(asset.name || '').split('/').at(-1);
      if (asset.isCurrentVersion !== true || !ID_PATTERN.test(asset.id) || !matches(asset,name,request)) continue;
      files.set(asset.id,{id:asset.id,name,type:asset.type,versionAt:Date.parse(asset.updatedAt||asset.createdAt)||0,exportImage:exportModelCodes(name+' '+asset.relativePath).some(model=>imageModelKey(model)===imageModelKey(request.model||''))});
    }
  }
  const ordered=[...files.values()];
  if(request.latest)ordered.sort((a,b)=>b.versionAt-a.versionAt);
  const exportRequested=request.kind==='product_image'&&/-G$/i.test(request.model);
  const hasExport=exportRequested&&ordered.some(file=>file.exportImage);
  const eligible=hasExport?ordered.filter(file=>file.exportImage):ordered;
  const limit=request.kind==='lock_foldout'&&request.latest&&request.english?1:6;
  const materials=eligible.slice(0,limit).map(({id,name,type})=>({id,name,type}));
  if (!materials.length && (incomplete || !available.length)) return null;
  const labels = {catalogue:'画册',license:'营业执照',product_image:'产品图',lock_foldout:request.english?'英文智能锁折页':'智能锁折页',brand_logo:request.gold?'WONLY 金色 Logo':'WONLY Logo',install_video:'安装视频'};
  const label = request.kind==='product_image'&&request.model ? request.model+' '+(request.views?.map(([view])=>view).join('')||'')+'产品图' : labels[request.kind];
  const more = available.some(source=>source.has_more) || (limit>1 && eligible.length > materials.length);
  const answer = materials.length
    ? `物料库${more || incomplete ? '先列出' : '找到'}这${materials.length}${request.kind==='product_image'?'张':'份'}${label}：\n` +
      materials.map(file=>`- ${file.name}`).join('\n') + (exportRequested&&!hasExport?`\n这些是按旧型号匹配到的原图，${request.model} 的海外版外观仍需核对。`:'') + (incomplete?'\n部分检索暂未完成。':'')
    : `这次在你有权访问的物料库检索中暂未找到匹配的${label}。`;
  return {answer,materials,context:{route:'materials',material_question:'物料：'+label}};
}
