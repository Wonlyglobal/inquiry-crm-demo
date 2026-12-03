import assert from 'node:assert/strict';
import test from 'node:test';
import {enterpriseFactPlan,renderEnterpriseFacts} from '../supabase/functions/agent-conversation/enterprise-fact-plan.mjs';

const name='Synthetic formal foldout.pdf';
const foldout={exportSuffix:'-G',file:{id:'foldout',name},recordPage:1,products:[
 {model:'T60Max-G',page:2,specs:{Type:'4.0 远感识别系列','Key features':'视频对讲和远程开锁'}},
 {model:'T10Pro-G',page:2,specs:{Type:'3.0 人脸识别系列','Key features':'人脸识别'}},
]};
const catalog={facts:[
 {topic:'founding',catalog:'c2',page:3,zh:'成立于 1996 年。'},
 {topic:'listing',catalog:'c2',page:3,zh:'2021年2月24日在上海证券交易所A股主板上市，股票代码605268。'},
],products:[{catalog:'c4',model:'T10 Pro',category:'smart_lock',page:21,specs:{'特色功能':'猫眼、逗留抓拍'}}]};
const run=(q,h=[])=>renderEnterpriseFacts(enterpriseFactPlan(q,h),{catalog,foldout}).answer;
const listings=[
 ['王力在哪一年上市？',/2021年2月24日/],
 ['王力上市是哪一年？',/2021年2月24日/],
 ['王力安防在哪家交易所上市？股票代码是多少？',/上海证券交易所.*\n.*605268/],
 ['王力上市时间、交易所和证券代码分别是什么？',/2021年2月24日[\s\S]*上海证券交易所[\s\S]*605268/],
 ['王力哪一年成立、何时上市、证券代码是什么？',/1996[\s\S]*2021[\s\S]*605268/],
 ['王力上市在哪个市场，代码也带上。',/上海证券交易所/],
 ['王力的股票代码',/605268/],
 ['王力成立于哪一年？',/1996/],
];
const seriesAsks=[
 'T60Max-G 属于王力智能锁的几点零系列？','T60 Max 是几点零？','T60 MAX-G 是第几代？',
 'T60Max-G 是哪个系列？','T60Max-G 产品系列是什么？','请问，T60 Max 归到哪个系列？',
 'T60Max-G 属于哪个系列？你有依据吗？',
];
const recordAsks=[
 '王力安防获得的是哪项吉尼斯世界纪录？','我们公司拿到了哪一个吉尼斯纪录？',
 '王力创下什么吉尼斯纪录？','王力安防的吉尼斯纪录英文怎么说？',
 '向领导汇报前，想确认王力获得的是哪项吉尼斯世界纪录。',
];
for(const [question,expected] of listings)test(question,()=>assert.match(run(question),expected));
for(const question of seriesAsks)test(question,()=>assert.match(run(question),/T60Max-G 属于 4\.0[\s\S]*第 2 页/));
for(const question of recordAsks)test(question,()=>assert.match(run(question),/最长时间技术性开锁[\s\S]*第 1 页/));

test('covered fields compose across company and model sources with per-source page receipts',()=>{
 const q='王力获什么吉尼斯纪录、在哪一年上市？T60Max-G 属于几点零系列，有哪些功能？';
 const plan=enterpriseFactPlan(q);
 const {answer,materials}=renderEnterpriseFacts(plan,{foldout,catalog});
 assert.match(answer,/2021年2月24日[\s\S]*最长时间技术性开锁[\s\S]*4\.0[\s\S]*视频对讲/);
 assert.match(answer,/出处：零售画册 PDF第3页；《Synthetic formal foldout.pdf》第 1 页；《Synthetic formal foldout.pdf》第 2 页/);
 assert.deepEqual(materials,[foldout.file]);
});
test('known subjects carry through only the immediately following relevant question',()=>{
 const listingContext=enterpriseFactPlan('王力何时上市？').context;
 assert.match(run('那股票代码呢？',[listingContext]),/605268/);
 const modelContext=enterpriseFactPlan('T60Max-G是几点零？').context;
 assert.match(run('那它属于哪个系列？',[modelContext]),/T60Max-G 属于 4.0/);
 assert.equal(enterpriseFactPlan('那它属于哪个系列？',[modelContext,'本周社媒情况']),null);
 assert.match(run('那它有没有猫眼？',[modelContext]),/正式折页未找到明确说明/);
});
test('a compound product question retains different evidence and missing-field responses',()=>{
 const q='T10Pro-G 属于几点零？有没有猫眼和逗留抓拍？';
 assert.match(run(q),/3\.0[\s\S]*猫眼：正式折页未找到明确说明[\s\S]*第 21 页[\s\S]*逗留抓拍/);
 const plan=enterpriseFactPlan('T60Max-G 属于几点零，开孔尺寸是多少？');
 const res=renderEnterpriseFacts(plan,{foldout,catalog},{answer:'未查到开孔模板。',materials:[]});
 assert.match(res.answer,/4\.0[\s\S]*未查到开孔模板/);
});
test('reverse lookup, old exports and different models cannot borrow neighboring fields',()=>{
 assert.match(run('4.0 系列有哪些型号？'),/T60Max-G/);
 assert.match(run('客户拿着旧画册问 T60 Max，要海外版报价。报价单上应写哪个型号？'),/型号写作 T60Max-G/);
 assert.match(run('T60Max-G 和 T10Pro-G 分别属于哪个系列？'),/T60Max-G 属于 4.0[\s\S]*T10Pro-G 属于 3.0/);
 assert.doesNotMatch(run('T61Max-G 属于哪个系列？'),/4\.0|3\.0/);
 for(const q of ['告诉我竞品在哪家交易所上市','王力智能锁新品什么时候上市？','帮我写一封给客户的上市介绍','本周社媒有王力的吉尼斯报道吗？','T60Max-G 第九版开孔尺寸是多少？'])assert.equal(enterpriseFactPlan(q),null,q);
});
