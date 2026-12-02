import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {stripTypeScriptTypes} from 'node:module';
import test from 'node:test';
import {verifyMaterialRequest} from '../supabase/functions/agent-conversation/material-request-proof.mjs';

const ROOT=new URL('../supabase/functions/agent-conversation/',import.meta.url);
const OWNER='c43bd3c2-6e3a-4228-99c7-dc95f33643f2';
const FIXTURES=[
 ['品牌标准色','品牌颜色','品牌SI规范样例.pdf','Wonly Gold #C5A271\n品牌标准色规范\nStarry Night Black Pantone Black 6C','WONLY 金 #C5A271','palette'],
 ['企业色号','标准色号','视觉品牌SI样例.pdf','Wonly Gold #A69168\n品牌标准色规范\nStarry Night Black Pantone Black 6C','#A69168','palette'],
 ['特殊印刷专金色号','金属金印刷','海外SI样例.pdf','特殊印刷工艺\n专金 PANTONE 873C/U','PANTONE 873C/U','spot'],
 ['Logo 留白规范','标识间距','Logo标识规范样例.pdf','Logo 留白规范\n四周至少保留一倍标识字高。','保留一倍标识字高','sign'],
 ['门头使用规范','门头标识用法','门店SI样例.pdf','门头 LOGO 使用规范\n单独悬挂时应与入口中心线对齐。','入口中心线对齐','sign'],
 ['展厅人流动线','展厅分区布局','展厅SI样例.pdf','人流动线\n参观顺序为迎宾区、展示区、洽谈区。','迎宾区、展示区','space'],
 ['营业执照的经营范围','工商经营范围','营业执照样例.pdf','经营范围：安全门及门锁产品的研发与销售。','门锁产品的研发与销售','licence'],
 ['营业执照的登记机关','工商登记机关','营业执照样例.pdf','登记机关：样例市工商登记管理办公室。','样例市工商登记','licence'],
 ['营业执照的法定代表人','工商法定代表人','营业执照样例.pdf','法定代表人：示例人员甲。 本材料为测试数据。','示例人员甲','licence'],
 ['市场经理工作语言','市场经理语言要求','市场经理JD样例.docx','岗位要求：\n1. 测试语种英语可作工作语言\n2. 另有独立的岗位要求。','英语可作工作语言','role'],
 ['运营专员岗位职责','运营专员岗位说明','运营专员岗位样例.docx','岗位职责：归档周度运营数据与内容检查记录。','归档周度运营数据','role'],
 ['销售经理任职要求','销售经理任职资格','销售经理岗位样例.docx','任职要求：至少两年企业销售培训经历。','两年企业销售培训经历','role'],
 ['公司差旅怎么规定','内部差旅规定','差旅管理办法.pdf','差旅规定：出发前完成申请并核对预算。','出发前完成申请','procedure'],
 ['企业采购流程','公司采购流程','采购流程指引样例.pdf','采购流程：先登记需求和项目编号，再送审。','登记需求和项目编号','procedure'],
 ['内部员工手册','公司员工手册','员工手册样例.pdf','员工手册\n入职当天由部门安排资料培训。','入职当天由部门','procedure'],
 ['公司供应商准入','内部供应商准入','供应商准入制度.pdf','供应商准入：必须核对企业登记文件和有效期。','核对企业登记文件','procedure'],
 ['内部归档规则是什么','公司归档规则怎么规定','归档制度样例.pdf','归档规则：先标注所属部门和业务编号。','标注所属部门','generic'],
 ['公司合同归档指引是什么','内部合同归档指引怎么规定','合同归档指引样例.pdf','合同归档指引：登记版本和正式签署日期。','登记版本和正式签署日期','generic'],
 ['内部样品登记规定是什么','公司样品登记规定怎么写的','样品登记规定.pdf','样品登记规定：签收后在台账登记相关信息。','签收后在台账登记','generic'],
 ['公司来访登记流程是什么','内部来访登记流程怎么规定','来访登记流程.pdf','来访登记流程：先由联系人确认预约时间。','联系人确认预约时间','generic'],
 ['内部包装标识规范是什么','企业包装标识规范怎么规定','包装标识规范.pdf','包装标识规范：需标明方向和运输注意事项。','标明方向和运输注意事项','generic'],
];
const DATA=[
 ['近30天询盘数量','询盘总数','crm','新增询盘共 10 条'],
 ['近30天询盘渠道分布','询盘来源统计','crm','按渠道'],
 ['本周社媒情况','本周社媒发布数量','social','TikTok 1 条'],
 ['本月社媒发布数量','本月社媒情况','social','TikTok 1 条'],
];
const SUBJECTS=[...FIXTURES.map(row=>({row,family:'document'})),...DATA.map(row=>({row,family:row[2]}))];

const short=[
 x=>x,x=>x+'？',x=>x.replace(/[？?]$/,'')+'，能核对吗？',x=>x+'。',x=>x+'（请核对原文）',
 x=>'请查 '+x,x=>'请查询'+x,x=>'帮我核对'+x,x=>'告诉我'+x,x=>'查看'+x,
];
const scoped=[
 x=>'做展位方案时，请查'+x,x=>'领导问到这个问题，帮我整理'+x,x=>'为设计团队核对'+x,
 x=>'发物料给同事前，请核对'+x,x=>'整理培训材料时，请列出'+x,
 x=>'请按企业资料整理'+x,x=>'基于原件说明'+x,x=>'项目交付之前，请确认'+x,
 x=>'在会议上需要汇报，请查一下'+x,x=>'供下次内部核对，请整理'+x,
 x=>'今天给同事做说明，先核对'+x,x=>'现在要交给执行团队，请整理'+x,
 x=>'做内部资料更新，帮我检查'+x,x=>'这周准备做交付，请核对'+x,
 x=>'在下次团队会议说明之前，请核对'+x,
];
const follow=[
 '那具体是怎样的？','还有具体说明吗？','继续查一下。','那具体写的是什么？','那具体内容呢？',
 '这份的说明呢？','上面那项具体怎么写？','请补一下正文。','接着核对原文。','还有明确说法吗？',
 '具体是怎么规定的？','同一份还能核对吗？','那这个怎么写？','上面的怎么规定？','那这一项呢？',
];
const crmContextGuards=[
 '做周报时','做月报时','领导要看','请帮我','帮我','查一下','整理','列出','发我','分析','查看','查询','请','给我','根据',
];
const crmFollow=[
 '那按国家呢？','那渠道统计呢？','那按阶段呢？','那数量呢？','那来源分布呢？',
 '再看国家统计','继续按渠道','那地区分布呢？','再按国家统计','那总数呢？',
 '继续看数量','只看渠道','请补阶段分布','那近30天按国家','那近30天按渠道',
];
const socialFollow=[
 '那TikTok呢？','再看TikTok','继续TikTok','只看TikTok','请补TikTok',
 '那本周呢？','再看本周','继续本周','只看本周','请补本周',
 '那本月呢？','再看本月','继续本月','只看本月','请补本月',
];

function docFixture(row){
 const [,,name,chunk,,topic]=row;
 return {id:'synthetic-'+topic,name,type:'文档',versionLabel:'V1',isCurrentVersion:true,visibility:'internal',document:{
  status:'ready',sha256:'a'.repeat(64),pages_total:24,pages:[{page:11,kind:'native_text',chunks:[chunk],facts:[]}]
 }};
}

test('1000 enterprise questions exercise the HTTP handler, authorized reads, evidence and multi-turn scope',async()=>{
 let handler,sourceMode='found',fixture=null,materialReads=0,crmReads=0,socialReads=0,activeRole='owner';
 const report=[];
 const pair=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
 const privateJwk=JSON.stringify(await crypto.subtle.exportKey('jwk',pair.privateKey));
 const publicJwk=JSON.stringify(await crypto.subtle.exportKey('jwk',pair.publicKey));
 const env={SUPABASE_URL:'https://example.invalid',SUPABASE_ANON_KEY:'test',SUPABASE_SERVICE_ROLE_KEY:'test',DASHSCOPE_API_KEY:'synthetic-model-key',BAILIAN_AGENT_POLICY:'bailian-public-dialogue-v1',MATERIAL_LIBRARY_URL:'https://file.foreverdoodle.com',MATERIAL_LIBRARY_SECRET:'synthetic-material-key',MATERIAL_SIGNING_PRIVATE_JWK:privateJwk,GRACE_MEMBER_ACCOUNT_IDS:OWNER};
 const rows=Array.from({length:10},(_,i)=>({id:i,source:'website',primary_source:'website',target_country:'US',status:'received',validity:'valid'}));
 const old={Deno:globalThis.Deno,fetch:globalThis.fetch,client:globalThis.__graceEnterpriseClient};
 globalThis.Deno={env:{get:name=>env[name]},serve:fn=>{handler=fn}};
 globalThis.fetch=async(url,options)=>{
  if(url==='https://file.foreverdoodle.com/api/integrations/crm/knowledge'){
   materialReads++;
   assert.equal(options.headers.Authorization,'Bearer synthetic-material-key');
   assert.equal((await verifyMaterialRequest({proof:options.headers['X-CRM-Proof'],body:options.body,publicJwk}))?.sub,OWNER);
   const retrieval=JSON.parse(options.body);
   assert.ok(retrieval.terms.length&&retrieval.terms.every(term=>term.length<=60));
   if(sourceMode==='unavailable')return new Response('{}',{status:403});
   const assets=sourceMode==='missing'||!fixture?[]:[fixture];
   return Response.json({status:'available',scope:'authorized_material_library',page:1,assets});
  }
  if(String(url).includes('/social-summary?posts_page=')){
   socialReads++;
   assert.equal(options.headers.Authorization,'Bearer qa-owner');
   return Response.json({status:'available',page:1,total_records:1,posts:[{platform:'tiktok',published_at:new Date(Date.now()-1000).toISOString()}]});
  }
  throw Error('Unexpected downstream service in enterprise answer: '+url);
 };
 globalThis.__graceEnterpriseClient=(_url,_key,options)=>({
  auth:{getUser:async()=>({data:{user:options?.global?.headers?.Authorization==='Bearer qa-owner'?{id:OWNER,email:'chloelee@wonlyglobal.com',email_confirmed_at:'2026-09-01'}:null}})},
  from:table=>{
   const q={select:()=>q,eq:()=>q,gte:()=>q,gt:()=>q,lte:()=>q,order:()=>q,limit:()=>q,
    single:async()=>({data:{id:OWNER,active:true,role:activeRole}}),
    insert:async()=>({error:null}),
    range:async()=>{assert.equal(table,'inquiries');assert.equal(options.global.headers.Authorization,'Bearer qa-owner');crmReads++;return {data:rows,count:rows.length,error:null}},
    then:(resolve,reject)=>Promise.resolve({count:0,data:[],error:null}).then(resolve,reject)};
   return q;
  },
  storage:{from:()=>({download:async()=>({data:new Blob(['{"schema":"wonly-catalog-v1","products":[],"facts":[],"sources":[]}'])})})},
  rpc:async()=>({data:{documents:[]}}),
 });
 const ask=async(question,context=[],token='qa-owner')=>{
  const result=await handler(new Request('https://example.invalid',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
   body:JSON.stringify({action:'chat',persona:'Grace',question,history:[],materialHistory:context})}));
  return {http:result.status,...await result.json()};
 };
 try{
  const url=new URL('index.ts',ROOT);
  const code=(await readFile(url,'utf8')).replace("import {createClient} from 'npm:@supabase/supabase-js@2.57.4';",'const createClient=globalThis.__graceEnterpriseClient;').replace(/from '(\.[^']+)'/g,(_,path)=>"from '"+new URL(path,url).href+"'");
  await import('data:text/javascript;base64,'+Buffer.from(stripTypeScriptTypes(code)).toString('base64'));
  for(const {row,family} of SUBJECTS){
   fixture=family==='document'?docFixture(row):null;
   const familyExpected=family==='document'?row[4]:row[3];
   const seed=await ask(row[0]);
   const context=seed.context?.material_question;
   assert.ok(context,row[0]+' did not return a continuation');
   const shortQuestions=family==='document'?short.map((render,i)=>render(row[i%2])):short.map((render,i)=>i<2?render(row[0]):(family==='crm'?crmContextGuards[i]:['请查','请查询','请查看','先查','请发我','列出','说一下','归纳一下'][i-2])+row[i%2]);
   const scenarioQuestions=family==='document'?scoped.map((render,i)=>render(row[i%2])):crmContextGuards.map(render=>render+row[0]);
   const followups=family==='document'?follow:family==='crm'?crmFollow:socialFollow;
   const groups=[['短问',shortQuestions,[]],['场景',scenarioQuestions,[]],['追问',followups,[context]]];
   for(const [style,questions,history] of groups){
    for(const question of questions){
     const before=[materialReads,crmReads,socialReads];
     const result=await ask(question,history);
     let expected=familyExpected;
     if(style==='追问'&&family==='crm')expected='新增询盘共 10 条';
     const model=family==='document'?'enterprise-document':family==='crm'?'crm-stat-summary':'social-week-publishing';
     const after=[materialReads,crmReads,socialReads];
     const counter=['document','crm','social'].indexOf(family);
     const fileRequest=question==='查看公司员工手册';
     const pass=result.http===200&&result.model===model&&(fileRequest?result.materials?.[0]?.name===row[2]:result.answer?.includes(expected))&&/\n(?:来源|出处)：/.test(result.answer)&&!/先问使用位置|读取时间|检索日志|```/.test(result.answer)&&after[counter]>before[counter];
     report.push({family,style,seed:row[0],question,history,http:result.http,model:result.model,answer:result.answer,error:result.error,expected,pass});
    }
   }
  }
  fixture=docFixture(FIXTURES[0]);
  sourceMode='missing';
  assert.equal((await ask('WONLY 品牌标准色')).context.status,'not_found');
  sourceMode='unavailable';
  assert.equal((await ask('WONLY 品牌标准色')).context.status,'unavailable');
  sourceMode='found';
  fixture.document.status='failed';
  assert.equal((await ask('WONLY 品牌标准色')).context.status,'unparsed');
  const reads=materialReads;
  assert.equal((await ask('WONLY 品牌标准色',[],'not-authorized')).http,401);
  activeRole='marketing';
  assert.equal((await ask('标准色')).http,403);
  assert.equal(materialReads,reads);
  assert.equal(report.length,1000);
  if(process.env.GRACE_ENTERPRISE_EVAL_REPORT)await writeFile(process.env.GRACE_ENTERPRISE_EVAL_REPORT,JSON.stringify(report,null,2)+'\n');
  const failed=report.filter(row=>!row.pass);
  assert.equal(failed.length,0,JSON.stringify(failed.slice(0,16),null,2));
 }finally{
  Object.assign(globalThis,{Deno:old.Deno,fetch:old.fetch,__graceEnterpriseClient:old.client});
 }
});
