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

// Keep the requested product as the search term. Generic image words alone can
// fill the entire first page with unrelated products.
const IMAGE_END = /(?:产品(?:外观|实拍|渲染)?|外观(?:渲染)?|高清|白底|正面|侧面|背面|实拍|渲染|原)?(?:图片|照片|图)$/;
const IMAGE_MODIFIER = /(?:的|高清|高分辨率|白底|纯白背景|正面|侧面|背面|原版|[一两几多\d]张)+$/;
function imageLookup(text, subject, hasModel, requestFile) {
  if (/(?:不用|不要|别)(?:再)?(?:帮我|给我|发|找|查|下载|打开)|(?:翻译|改写|文案|生成|设计|画一|绘制|分析|对比|怎么|为什么|尺寸说明)|图(?:册|纸|标|解)/.test(text)) return null;
  const phrase = subject.replace(/(?:可以下载|库里有|发我下载|发给客户|做.{1,10}用|用[于来].{1,12})$/, '');
  const suffix = phrase.match(IMAGE_END)?.[0];
  if (!suffix || /(?:安装|结构|示意|接线|尺寸|爆炸|效果|海报|截)图$/.test(phrase)) return null;
  if (suffix==='图' && !phrase.endsWith('的图') && !(hasModel && requestFile)) return null;
  const topic = phrase.slice(0,-suffix.length).replace(IMAGE_MODIFIER,'').replace(/^[一两几多\d]张/,'');
  if (hasModel) return '';
  if (/^(?:什么|哪些|一些|相关|最新)?$/.test(topic)) return /产品|外观/.test(suffix) ? '' : null;
  if (!/^[\p{Script=Han}\w-]{2,32}$/u.test(topic) || !/\p{Script=Han}/u.test(topic)) return null;
  if (!requestFile && !/产品|外观|渲染|高清|白底/.test(suffix)) return null;
  return topic;
}
const RENDER_FOLDER = /^(?:产品)?(?:外观渲染图?|渲染图|(?:product[ _-]?)?renders?)$/i;
const imageRank = name => /细节|局部|分解|特写|detail|close[ -]?up/i.test(name) ? 2 : /整机|全貌|全景|全身|全图|正面|packshot/i.test(name) ? 0 : 1;

const INTERFACE_IMAGE = /(?:界面|屏幕|触控屏|菜单|设置页|操作页|显示屏).{0,6}(?:截图|截屏)|(?:截图|截屏).{0,6}(?:界面|屏幕|触控屏|菜单|设置页)|screen[ -]?shots?|screen captures?/i;
const OPERATION_VIDEO = /(?:操作|设置|配网|绑定|界面|菜单|使用).{0,8}(?:视频|录屏|演示)|(?:视频|录屏).{0,6}(?:操作|界面|菜单)|screen recordings?|(?:operation|settings|pairing|menu|user interface).{0,14}(?:demo|tutorial|video)/i;
const MEDIA_LABELS = {screenshot:'界面截图', operation:'操作视频'};

const interfaceModels=value=>{
  const text=String(value).replace(/_/g,' ');
  const exported=exportModelCodes(text);
  const exportBases=new Set(exported.map(code=>imageModelKey(code)));
  return [...exported,...modelCodes(text).filter(code=>!exportBases.has(imageModelKey(code)))];
};
function interfaceMediaKind(asset,name,request){
  const path=String(asset.relativePath||'');
  const identity=name+' '+path;
  if(PREVIEW.test(identity+' '+(asset.versionLabel||''))||/效果图|渲染图|合成图|宣传片|广告|剪辑成片|render|promo/i.test(name))return '';
  const explicitModels=interfaceModels(name.replace(/\.[a-z0-9]+$/i,''));
  const expected=request.model.replace(/[\s_]/g,'').toUpperCase();
  if(expected){
    const folderModels=path.split('/').slice(0,-1).reverse().map(interfaceModels).find(list=>list.length)||[];
    if(!(explicitModels.length?explicitModels:folderModels).some(model=>model.replace(/[\s_]/g,'').toUpperCase()===expected))return '';
  }
  if(request.media.includes('screenshot')&&asset.type==='图片'&&IMAGE_EXTENSION.test(name)&&INTERFACE_IMAGE.test(identity))return 'screenshot';
  if(request.media.includes('operation')&&asset.type==='视频'&&/\.(?:mp4|mov|m4v|webm)$/i.test(name)&&OPERATION_VIDEO.test(identity)&&!PHYSICAL_STEP.test(name))return 'operation';
  return '';
}

function interfaceMediaReply(responses,request){
  const available=responses.filter(source=>source.status==='available');
  const incomplete=available.length<responses.length||!responses.length||available.some(source=>source.has_more);
  const restricted=responses.some(source=>['http_401','http_403'].includes(source.code));
  const groups={screenshot:new Map(),operation:new Map()};
  for(const source of available){
    for(const asset of source.assets){
      const name=String(asset.name||'').split('/').at(-1);
      if(asset.isCurrentVersion!==true||!ID_PATTERN.test(asset.id))continue;
      const kind=interfaceMediaKind(asset,name,request);
      if(kind)groups[kind].set(asset.id,{id:asset.id,name,type:asset.type});
    }
  }
  const materials=[],lines=[];
  for(const kind of request.media){
    const label=MEDIA_LABELS[kind];
    const files=[...groups[kind].values()].slice(0,request.media.length===1?6:3);
    if(files.length){
      materials.push(...files);
      lines.push(label+'\n'+files.map(file=>'- '+file.name).join('\n'));
    }else{
      lines.push(incomplete?`未能确认是否有匹配的${label}。`:`在当前账号可访问的物料库中，暂未找到匹配的${label}。`);
    }
  }
  if(restricted)lines.push('物料库拒绝了部分读取请求，当前无法确认这些资料是否可访问。');
  else if(incomplete)lines.push('部分检索未完成，可稍后重试。');
  return {answer:lines.join('\n\n'),materials,context:{route:'materials',material_question:'物料：'+[request.model,...request.media.map(kind=>MEDIA_LABELS[kind])].filter(Boolean).join(' ')}};
}

export function materialDirectoryRequest(question) {
  const text = normalizeProductInput(question).trim().replace(/[。！？!?，,]+$/g, '');
  const compact = text.replace(/[\s,，]+/g, '').replace(/^(?:物料|公司文件)[：:]/, '');
  const subject = compact.replace(/^(?:能|可以)(?:不能)?给我/, '').replace(LEADING, '').replace(TRAILING, '');
  if (/^(?:王力)?(?:有(?:没有)?|是否有)?(?:产品)?(?:画册|图册|样册)(?:pdf)?(?:能?给我|可以给我)?$/i.test(subject)) {
    return {kind:'catalogue', queries:['画册','图册','样册','catalog']};
  }
  const requestFile=/有没有|有无|是否有|视频有吗|库里有吗|原图|原件|下载|发我|发给|给我|给客户发|能发|找|打开|文件卡片/.test(text);
  const screenshot=INTERFACE_IMAGE.test(text)||/原始(?:截图|截屏)/.test(text);
  const operation=OPERATION_VIDEO.test(text);
  const asksForMedia=requestFile||/索取|能提供|请提供|可提供|原始|原版|有没有|有吗/.test(text);
  if((screenshot||operation)&&asksForMedia&&!/^(?:不要|不用|别)(?:发|找|下载|打开|给)/.test(text)){
    const modelList=interfaceModels(text);
    if(modelList.length<=1){
      const model=modelList[0]||'';
      const media=[...(screenshot?['screenshot']:[]),...(operation?['operation']:[])];
      const keywords=[...(screenshot?['界面截图','屏幕截图']:[]),...(operation?['操作视频','使用教程']:[])];
      const queries=model?[...new Set([model,...keywords.map(word=>model+' '+word)])]:keywords;
      return {kind:'interface_media',queries,model,media};
    }
  }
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
  const views = REQUESTED_VIEW.filter(([,pattern])=>pattern.test(text));
  const topic = imageLookup(text,subject,models.length===1,requestFile);
  if (models.length <= 1 && topic !== null) {
    const exportModel = exportModelCodes(text)[0];
    const model = exportModel || models[0] || '';
    const compactModel = model.replace(/\s+/g,'');
    const aliases = model ? [model,compactModel,compactModel.replace(/-G$/i,''),models[0]] : topic ? [topic] : ['产品图','外观图'];
    const specific = model&&views.length ? [compactModel.replace(/-G$/i,'')+' '+views.map(([label])=>label).join(' ')] : [];
    return {kind:'product_image', queries:[...new Set([...specific,...aliases].filter(Boolean))], model, ...(topic?{topic}:{}), ...(views.length?{views}: {})};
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
  if (asset.type!=='图片' || !IMAGE_EXTENSION.test(name) || PREVIEW.test(identity+' '+(asset.versionLabel||''))) return false;
  if (/获奖|奖项|奖证|证书|专利|竞品|海报|灯箱|画面|标识|logo|\bKV\b/i.test(identity) || /详情页/.test(name)) return false;
  if (request.topic && !normalizeProductInput(identity).replace(/\s/g,'').toLowerCase().includes(request.topic.toLowerCase())) return false;
  const folders = path.split('/').slice(0,-1).reverse();
  const folderModels = folders.map(modelCodes).find(list=>list.length) || [];
  const models = /^(?:IMG|DSC)[_-]?\d+$/i.test(stem) ? [] : [...exportModelCodes(stem), ...modelCodes(stem)];
  const expected = imageModelKey(request.model);
  const packshot = expected && (imageModelKey(stem)===expected || imageModelKey(stem.replace(/[ _-]\d{1,2}$/,''))===expected);
  const render = (expected || request.topic) && RENDER_FOLDER.test(folders[0]||'');
  const imageContext = PRODUCT_IMAGE_NAME.test(identity)||IMAGE_VIEW.test(stem)||packshot||render;
  const matchingModel = !expected || packshot || (models.length ? models : folderModels).some(model=>imageModelKey(model)===expected);
  return imageContext && matchingModel && (!request.views||request.views.every(([,pattern])=>pattern.test(identity)));
}

export function materialDirectoryReply(responses, request) {
  if(request.kind==='interface_media')return interfaceMediaReply(responses,request);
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
  if(request.kind==='product_image')ordered.sort((a,b)=>imageRank(a.name)-imageRank(b.name));
  if(request.latest)ordered.sort((a,b)=>b.versionAt-a.versionAt);
  const exportRequested=request.kind==='product_image'&&/-G$/i.test(request.model);
  const hasExport=exportRequested&&ordered.some(file=>file.exportImage);
  const eligible=hasExport?ordered.filter(file=>file.exportImage):ordered;
  const limit=request.kind==='lock_foldout'&&request.latest&&request.english?1:6;
  const materials=eligible.slice(0,limit).map(({id,name,type})=>({id,name,type}));
  if (!materials.length && (incomplete || !available.length)) return null;
  const labels = {catalogue:'画册',license:'营业执照',product_image:'产品图',lock_foldout:request.english?'英文智能锁折页':'智能锁折页',brand_logo:request.gold?'WONLY 金色 Logo':'WONLY Logo',install_video:'安装视频'};
  const label = request.kind==='product_image'&&(request.model||request.topic) ? (request.model||request.topic)+' '+(request.views?.map(([view])=>view).join('')||'')+'产品图' : labels[request.kind];
  const more = available.some(source=>source.has_more) || (limit>1 && eligible.length > materials.length);
  const answer = materials.length
    ? `物料库${more || incomplete ? '先列出' : '找到'}这${materials.length}${request.kind==='product_image'?'张':'份'}${label}：\n` +
      materials.map(file=>`- ${file.name}`).join('\n') + (exportRequested&&!hasExport?`\n这些是按旧型号匹配到的原图，${request.model} 的海外版外观仍需核对。`:'') + (incomplete?'\n部分检索暂未完成。':'')
    : `这次在你有权访问的物料库检索中暂未找到匹配的${label}。`;
  return {answer,materials,context:{route:'materials',material_question:'物料：'+label}};
}
