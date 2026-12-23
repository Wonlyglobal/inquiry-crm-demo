import test from 'node:test';
import assert from 'node:assert/strict';
import {suppliedPoster,briefPlan,briefFacts,composeBrief,localCopy,simpleCopy} from '../supabase/functions/agent-conversation/grace-brief.mjs';

test('compose a reply in the requested language, never assert local approval',()=>{
 const plan=briefPlan('沙特的工程商关心钢质门的竞争力，请写一封英文邮件');
 const r=composeBrief(plan);
 assert.match(r.answer,/Subject:.*Saudi Arabia.*sun.*door schedule.*Best regards/s);
 assert.doesNotMatch(r.answer,/SASO|certified|guarantee|[一-龥]/);
 assert.deepEqual(r.refs,[]);
 const zh=composeBrief(briefPlan('改成中文',r.state));
 assert.match(zh.answer,/沙特.*门表/s);
 assert.doesNotMatch(zh.answer,/Best regards/);
 assert.equal(briefPlan('改成英文',r.state+'/untrusted'),null);
 assert.equal(briefPlan('整理销售邮件',r.state),null);
});
test('work product has grouped evidence and a source, no cross-page assembly',()=>{
 const plan=briefPlan('@同事 把公司和产品优势整理成一页纸，先列后分类');
 const facts=briefFacts([{text:'Five production bases',ref:'A'},{text:'security doors, smart locks, wooden doors',ref:'B'},{text:'TT100 made to measure',ref:'C'},{text:'ZZ200 door viewer',ref:'D'}]);
 const r=composeBrief(plan,facts);
 assert.match(r.answer,/先列要点.*公司优势.*五大生产基地.*产品优势.*智能锁/s);
 assert.doesNotMatch(r.answer,/竞品|TT100|同事/);
 assert.deepEqual(r.refs,['A','B']);
 assert.equal(briefFacts([{text:'竞品 five production bases',ref:'X'}]).bases,undefined);
 assert.doesNotMatch(composeBrief(plan,{}).answer,/五大生产基地/);
});
test('poster keeps the reader benefit and CTA over three consecutive edits',()=>{
 const p=briefPlan('优化这份英文经销商招募海报，审稿后改写：Try our smart locks. Product training available. Scan QR code.');
 const first=composeBrief(p);
 assert.match(first.answer,/showroom.*training.*Scan.*Editorial/s);
 assert.doesNotMatch(first.state,/smart locks|Product training|QR code/);
 const next=composeBrief(briefPlan('只给英文修改稿',first.state));
 assert.doesNotMatch(next.answer,/Editorial/);
 const last=composeBrief(briefPlan('再短一点',next.state));
 assert.ok(last.answer.length<next.answer.length);
 assert.match(composeBrief(briefPlan('翻译成中文',last.state)).answer,/展厅.*演示.*扫码/s);
});
test('ordinary copy and explicit data requests have separate boundaries',()=>{
 for(const q of ['帮我找钢质门英文手册','王力对比竞品有哪些优势','S100 有哪些卖点','根据附件写出王力产品的优势','最新英文稿翻译成中文','王力的钢质门是否有认证','帮我找介绍王力优势的海报'])assert.equal(briefPlan(q),null,q);
 for(const q of ['翻译：公司内部文件','翻译：请看上一轮','翻译：报价1000元','翻译成英文：客户名单','翻译：a@b.test'])assert.equal(simpleCopy(q),null,q);
 assert.equal(simpleCopy('翻译：See you tomorrow.').operation,'translate');
 assert.equal(localCopy('请确认门洞尺寸，帮我翻译成英文'),'Please confirm the door opening dimensions.');
 assert.equal(localCopy('翻译成中文：Please confirm the door opening dimensions.'),'请确认门洞尺寸。');
 assert.match(localCopy('帮我翻译'),/原文/);
 assert.equal(localCopy('帮我翻译',true),'');
});

test('a poster with hands-on pairing keeps supplied dealer terms during a split edit',()=>{
 const first=briefPlan('审查下面的英文招商海报，让客户记得住，直接交付英文。A dealer can sell security doors and smart locks together. Three suppliers, 4 plants.');
 assert.equal(first.task,'poster');
 const second=briefPlan('补充原文：Ask about dealer pricing and training. Local sales leads may be shared.',composeBrief(first).state);
 const full=composeBrief(second);
 assert.match(full.answer,/4 plants.*security door.*dealer pricing.*training.*leads when available/is);
 assert.doesNotMatch(full.answer,/guaranteed|www\.|Three suppliers|Editorial/);
 assert.doesNotMatch(full.state,/supplier|training\.|pricing/);
 assert.match(composeBrief(briefPlan('只给完整英文成稿',full.state)).answer,/dealer pricing/);
});
test('requests for business records do not qualify as supplied poster copy',()=>{
 assert.equal(suppliedPoster('查询客户资料，找出之前的智能锁海报并修改'),false);
 assert.equal(suppliedPoster('核实智能锁证书并优化招商海报'),false);
 assert.equal(suppliedPoster('检查英文海报里的客户吸引力。Try a smart lock.'),true);
});
