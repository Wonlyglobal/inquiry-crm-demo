import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {materialDirectoryRequest as plan,materialDirectoryReply as reply} from '../supabase/functions/agent-conversation/material-directory.mjs';

const asset=(name,n,type='文档',props={})=>({
 id:'46100402-0000-4000-8000-'+String(n).padStart(12,'0'),
 name,type,isCurrentVersion:true,...props
});
const available=(assets,has_more=false)=>({status:'available',assets,has_more});

test('generic file questions are searched without taking over specific or content questions',()=>{
 for (const q of ['有没有画册','我们还有没有画册？','请问，公司有产品图册吗？','帮我找一下画册']){
  assert.equal(plan(q)?.kind,'catalogue',q);
 }
 for (const q of ['我们有门窗画册吗','画册第3页','王力门业营业执照上的地址','法国营业执照','不要发我画册','S922和S936产品图']){
  assert.equal(plan(q),null,q);
 }
 assert.equal(plan('公司文件：王力门业的营业职照')?.company,'王力门业');
 assert.equal(plan('有没有什么产品图')?.kind,'product_image');
 assert.equal(plan('发我 S922 Pro 的外观图')?.model,'S922 PRO');
});

test('catalogue answers list bounded current catalogue cards and ignore documents that merely mention catalogues',()=>{
 const p=plan('有没有画册');
 const good=asset('归档/门窗工程画册.pdf',1,'文档',{proof:'should not leave server'});
 const other=asset('English Catalogue.pdf',2);
 const r=reply([available([good,asset('宣传视频.mp4',3,'视频'),asset('旧画册.pdf',4,'文档',{isCurrentVersion:false}),asset('经营会议.pdf',5)]),available([other,good],true)],p);
 assert.deepEqual(r.materials,[{id:good.id,name:'门窗工程画册.pdf',type:'文档'},other].map(({id,name,type})=>({id,name,type})));
 assert.match(r.answer,/先列出这2份画册/);
 assert.match(r.answer,/English Catalogue\.pdf/);
 assert.equal(reply([available(Array.from({length:9},(_,i)=>asset(i+'画册.pdf',i)))],p).materials.length,6);
});

test('license and product images keep document scope and do not mix model editions',()=>{
 const license=plan('王力门业营业执照');
 const right=asset('王力门业营业执照.jpg',1,'图片');
 const other=asset('王力安防营业执照.jpg',2,'图片');
 const finance=asset('万里汇收款信息.doc',3);
 assert.deepEqual(reply([available([right,other,finance])],license).materials.map(x=>x.id),[right.id]);
 const product=plan('S922的产品图');
 const base=asset('正面图.jpg',4,'图片',{relativePath:'产品资料包/外观图/S922外观图/正面图.jpg'});
 const pro=asset('S922Pro-正面.jpg',5,'图片',{relativePath:'产品资料包/外观图/S922外观图/S922Pro-正面.jpg'});
 const logos=asset('王力LOGO.png',6,'图片');
 assert.deepEqual(reply([available([base,pro,logos])],product).materials.map(x=>x.id),[base.id]);
 assert.deepEqual(reply([available([base,pro,logos])],plan('S922 Pro产品图')).materials.map(x=>x.id),[pro.id]);
});

test('outages are distinguishable from an empty search; partial results remain useful',()=>{
 const p=plan('有没有画册');
 const error={status:'unavailable'};
 assert.equal(reply([error],p),null);
 assert.equal(reply([error,available([])],p),null);
 assert.match(reply([available([])],p).answer,/暂未找到/);
 assert.match(reply([error,available([asset('门窗画册.pdf',1)])],p).answer,/部分检索暂未完成/);
 const source=readFileSync(new URL('../supabase/functions/agent-conversation/index.ts',import.meta.url),'utf8');
 assert.ok(source.indexOf('const materialDirectory=')<source.indexOf('const sourceTask='));
 assert.match(source,/const directoryIntent=input\.action==='chat'&&input\.persona==='Grace'&&!input\.privateReportKey\?materialDirectoryRequest/);
 assert.match(source,/const materialDirectory=guest\?null:directoryIntent/);
});

test('latest English foldout requires a formal edition and rejects newer foreign or preview copies',()=>{
 const p=plan('发我最新版的英文智能锁折页。');
 const base='市场/最新画册-英文/';
 const assets=[
  asset('示例智能锁折页_定稿.pdf',1,'文档',{relativePath:base+'示例智能锁折页_定稿.pdf',updatedAt:'2026-05-01'}),
  asset('示例最新智能锁折页_Print.pdf',2,'文档',{relativePath:base+'示例最新智能锁折页_Print.pdf',updatedAt:'2026-06-01'}),
  asset('示例智能锁折页-孟加拉语_Print.pdf',3,'文档',{relativePath:base+'示例智能锁折页-孟加拉语_Print.pdf',updatedAt:'2026-08-01'}),
  asset('示例智能锁折页preview.pdf',4,'文档',{relativePath:base+'示例智能锁折页preview.pdf',versionLabel:'印刷版',updatedAt:'2026-09-01'}),
  asset('示例智能锁折页_Print_副本.pdf',5,'文档',{relativePath:base+'示例智能锁折页_Print_副本.pdf',language:'法语',updatedAt:'2026-10-01'}),
  asset('示例智能锁折页.pdf',6,'文档',{relativePath:base+'示例智能锁折页.pdf',updatedAt:'2026-11-01'}),
 ];
 assert.deepEqual(reply([available(assets)],p).materials.map(file=>file.id),[assets[1].id]);
 assert.equal(reply([available(assets.slice(2))],p).materials.length,0);
});

test('installation question excludes settings and product images preserve export edition and old-name provenance',()=>{
 const install=plan('有没有智能锁安装视频？我想发给安装商。');
 const housing=asset('T123_面板安装_EN.mp4',1,'视频',{relativePath:'智能锁安装/T123_面板安装_EN.mp4'});
 const setup=asset('T123_系统设置.mp4',2,'视频',{relativePath:'智能锁安装/T123_系统设置.mp4'});
 const app=asset('T123_应用安装和配网.mp4',3,'视频',{relativePath:'智能锁安装/T123_应用安装和配网.mp4'});
 const prep=asset('T123_安装前准备工作_EN.mp4',8,'视频',{relativePath:'智能锁安装/T123_安装前准备工作_EN.mp4'});
 assert.deepEqual(reply([available([housing,setup,app,prep])],install).materials.map(file=>file.id),[housing.id]);
 const product=plan('有 T123Max-G 的产品图，可以下载吗？');
 assert.ok(product.queries.includes('T123Max-G'));
 assert.ok(product.queries.includes('T123Max'));
 const legacy=asset('T123MAX.png',4,'图片',{relativePath:'产品图（较新）/T123max/T123MAX.png'});
 const prize=asset('T123MAX-产品设计奖项.jpg',5,'图片',{relativePath:'产品图/T123MAX-产品设计奖项.jpg'});
 const official=asset('T123Max-G_Studio_HD_3600x4800.png',6,'图片',{relativePath:'待整理/T123Max-G_Studio_HD_3600x4800.png'});
 const first=reply([available([legacy,prize])],product);
 assert.deepEqual(first.materials.map(file=>file.id),[legacy.id]);
 assert.match(first.answer,/T123Max-G 的海外版外观仍需核对/);
 const second=reply([available([legacy,prize,official])],product);
 assert.deepEqual(second.materials.map(file=>file.id),[official.id]);
 assert.doesNotMatch(second.answer,/仍需核对/);
 const side=plan('发我 T123Max-G 的侧面图');
 assert.equal(reply([available([legacy,official])],side).materials.length,0);
 const sideImage=asset('T123Max-G-侧面.jpg',7,'图片');
 assert.deepEqual(reply([available([legacy,official,sideImage])],side).materials.map(file=>file.id),[sideImage.id]);
});

test('interface assets use current original files and exact model scope, returning both requested types',()=>{
 const p=plan('为了做安装图，帮我从物料库找 S60Max-G 的原始界面截图和操作视频，发我下载。');
 assert.equal(p.kind,'interface_media');
 assert.equal(p.model,'S60Max-G');
 assert.deepEqual(p.media,['screenshot','operation']);
 assert.ok(p.queries.includes('S60Max-G 界面截图'));
 const screenshot=asset('S60Max-G_菜单截图.png',31,'图片');
 const recording=asset('录屏_01.mov',32,'视频',{relativePath:'智能锁/S60Max-G/操作视频/录屏_01.mov'});
 const irrelevant=[
  asset('S60Max-G_面板安装.mp4',33,'视频',{relativePath:'S60Max-G/操作视频/面板安装.mp4'}),
  asset('S60Max_界面截图.png',34,'图片'),
  asset('S60Max-G_界面截图效果图.png',35,'图片'),
  asset('S60Max-G_界面截图.png',36,'图片',{isCurrentVersion:false}),
  asset('S60Pro_操作视频.mp4',37,'视频',{relativePath:'S60Max-G/操作视频/S60Pro_操作视频.mp4'}),
 ];
 const result=reply([available([recording,...irrelevant]),available([screenshot,recording])],p);
 assert.deepEqual(result.materials.map(file=>file.id),[screenshot.id,recording.id]);
 assert.match(result.answer,/界面截图[\s\S]*操作视频[\s\S]*录屏_01.mov/);
 assert.equal(plan('S60Max-G 的操作视频讲了什么？'),null);
 assert.equal(plan('不要发我 S60Max-G 的界面截图'),null);
});

test('interface media replies preserve a successful file and distinguish blocked, unavailable and empty queries',()=>{
 const p=plan('请提供原始界面截图和操作视频');
 const image=asset('菜单截图.png',40,'图片');
 const partial=reply([available([image]),{status:'unavailable',code:'http_403',assets:[]}],p);
 assert.deepEqual(partial.materials.map(file=>file.id),[image.id]);
 assert.match(partial.answer,/未能确认是否有匹配的操作视频[\s\S]*拒绝了部分读取/);
 assert.doesNotMatch(partial.answer,/研发|转交|已申请/);
 const failure=reply([{status:'unavailable',code:'connection_failed',assets:[]}],p);
 assert.deepEqual(failure.materials,[]);
 assert.match(failure.answer,/部分检索未完成/);
 assert.match(reply([available([])],p).answer,/暂未找到匹配的界面截图[\s\S]*暂未找到匹配的操作视频/);
});

test('product names narrow the search even when the user asks for a photo for a particular purpose',()=>{
 const named=plan('帮我找几张星河台灯的高清产品图');
 assert.deepEqual(named.queries,['星河台灯']);
 const other=asset('晨光台灯产品图.png',1,'图片');
 const image=asset('IMG_0100.jpg',2,'图片',{relativePath:'星河台灯/产品渲染图/IMG_0100.jpg'});
 const detail=asset('星河台灯旋钮细节产品图.jpg',3,'图片');
 const main=asset('星河台灯整机产品图.jpg',4,'图片');
 for(const p of [named,plan('星河台灯外观图'),plan('帮我找星河台灯的高清图，做展示用')]){
  assert.deepEqual(p.queries,['星河台灯']);
  const result=reply([available([other,detail,image,main,image])],p);
  assert.deepEqual(result.materials.map(item=>item.id),[main.id,image.id,detail.id]);
  assert.match(result.answer,/星河台灯/);
  assert.doesNotMatch(JSON.stringify(result),/产品渲染图/);
  assert.equal(reply([available([other])],p).materials.length,0);
 }
 assert.deepEqual(plan('有没有什么产品图').queries,['产品图','外观图']);
});

test('neutral render filenames require a matching model and the nearest folder cannot leak another model',()=>{
 const p=plan('XY-AB42 星河台灯 高清产品图');
 assert.deepEqual(p.queries,['XY-AB42']);
 const render=(name,n,folder='外观渲染',extra={})=>asset(name,n,'图片',{relativePath:'XY-AB42/'+folder+'/'+name,...extra});
 const images=[
  render('IMG_0100.jpg',1),render('分享图片_123.jpg',2),render('XY-AB43正面.jpg',3),
  render('XY-AB421.jpg',4),render('LOGO.png',5),render('正面.jpg',6,'XY-AB43/外观渲染'),
  render('整机.jpg',7,'草稿/外观渲染'),render('旧版.jpg',8,'外观渲染',{isCurrentVersion:false}),
  render('无关.jpg',9,'展会照片'),render('附件.pdf',10),render('白底.png',11),
  render('附件.png',12,'外观渲染',{id:'invalid'}),render('证书.png',13)
 ];
 assert.deepEqual(reply([available(images)],p).materials.map(item=>item.id),[images[0].id,images[1].id,images[10].id]);
 assert.deepEqual(reply([available(images)],plan('找一下 XY-AB42 的高清白底图')).materials.map(item=>item.id),[images[10].id]);
 assert.equal(reply([available(images)],plan('找 XY-AB42 的侧面照片')).materials.length,0);
 assert.equal(reply([{status:'unavailable',code:'http_403'}],p),null);
});

test('file lookup leaves editing tasks, drawing requests and product content alone',()=>{
 for (const q of ['XY-AB42','不要给我找星河台灯的产品图','帮我翻译星河台灯产品图','帮我生成星河台灯的高清产品图',
   '帮我找台灯的安装图','找 XY-AB42 的产品图册','帮我找 XY-AB42 产品图里的尺寸说明','这个台灯的产品图怎么设计？']){
  assert.equal(plan(q),null,q);
 }
});
