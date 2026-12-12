import test from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';
import {pipelineMessage,nextStep,safeProduct,safeCountry,safeQuantity,STAGES,mentionRecipient} from '../supabase/functions/_shared/pipeline-feishu-message.mjs';
import {pipelineHandler} from '../supabase/functions/_shared/pipeline-feishu-handler.mjs';
const item={id:'synthetic',lease_token:'lease',mode:'basic_demand',occurred_at:'2026-11-02T02:00:00Z',payload:{kind:'inquiry',inquiry_id:'11111111-1111-4111-8111-111111111111',inquiry_no:42,status:'contacted',from_status:'qualified',validity:'valid',owner_set:true,owner_name:'模拟业务员',actor_name:'模拟市场',raw_product:'fire_door',raw_country:'US',raw_quantity:'200 sets',changed_fields:['status']}};
const hook='https://open.feishu.cn/open-apis/bot/v2/hook/00000000-0000-0000-0000-000000000000';
function setup(overrides={}){const calls=[],posts=[],settings={MAIL_SYNC_WORKER_TOKEN:'synthetic-token',CRM_PIPELINE_FEISHU_ENABLED:'true',CRM_PIPELINE_FEISHU_WEBHOOK_URL:hook,...overrides.env};let creates=0;const waits=[];
const handler=pipelineHandler({env:k=>settings[k],createDb:()=>{creates++;return{rpc:async(name,args)=>{calls.push({name,args});return name==='claim_pipeline_feishu'?{data:overrides.items||[item],error:overrides.claimError}:{error:overrides.finishError}}}},fetcher:async(url,options)=>{posts.push({url,body:JSON.parse(options.body)});if(overrides.network)throw new Error('sensitive provider secret');return new Response(JSON.stringify({code:overrides.code??0,msg:'sensitive provider text'}),{status:overrides.status||200})},digest:async value=>{assert.equal(value,hook);return 'a'.repeat(64)},wait:async ms=>{waits.push(ms)}});return {handler,calls,posts,waits,creates:()=>creates}}
const request=(token='synthetic-token',method='POST')=>new Request('https://worker.invalid',{method,headers:{'x-mail-sync-token':token},...(method==='POST'?{body:JSON.stringify({text:'attacker arbitrary text',webhook:'https://evil.invalid'})}:{})});
test('closed basic-demand projection rejects freeform contacts, quote amounts, URLs and markup',()=>{
 for(const value of ['contact@example.com','Call +8613800138000','USD 10000','<at id="all">','https://evil.invalid','fire_door\nsecret']){assert.equal(safeProduct(value),'产品待核实');assert.equal(safeCountry(value),'国家/地区待核实');assert.equal(safeQuantity(value),'数量待核实')}
 assert.equal(safeProduct('steel door'),'钢质门');assert.equal(safeCountry('United States'),'美国');assert.equal(safeCountry('阿联酋'),'阿拉伯联合酋长国');assert.equal(safeQuantity('100-200 pcs'),'100-200 pcs');
});
test('message provides stages, safe demand, next owner, event time and fixed scoped CRM link',()=>{const text=pipelineMessage(item).content.text;for(const expected of ['有效询盘 → 已联系','防火门 / 美国 / 200 sets','下一步：模拟业务员','2026','https://crm.foreverdoodle.com/#inquiry/'])assert.ok(text.includes(expected));assert.ok(!pipelineMessage({...item,mode:'status_only'}).content.text.includes('基本需求'))});
test('all nine inquiry stages have a next actor and action',()=>{for(const status of Object.keys(STAGES))assert.match(nextStep({...item.payload,status}),/^模拟业务员：/);assert.match(nextStep({...item.payload,owner_set:false}),/^销售主管（待指定）：指定/);assert.match(nextStep({...item.payload,validity:'pending'}),/^市场部/);assert.match(nextStep({...item.payload,invalid_review_status:'pending',manager_name:'模拟主管'}),/^模拟主管：审核/)});
test('intake triage and non-inquiry messages never make up demand or owner',()=>{const p={kind:'intake',triage_label:'real',market_name:'模拟市场'};assert.match(pipelineMessage({...item,payload:p}).content.text,/已分拣：真实询盘/);assert.match(nextStep(p),/^模拟市场：核实基本需求/);assert.match(nextStep({...p,triage_label:'warmup'}),/归档结果/)});
test('untrusted display strings cannot inject mentions, identities or links',()=>{const text=pipelineMessage({...item,payload:{...item.payload,owner_name:'<at id=all>',actor_name:'https://evil.invalid',inquiry_id:'https://evil.invalid',raw_product:'secret@example.com',inquiry_no:'secret customer',demand_summary:'SECRET'}}).content.text;for(const bad of ['evil.invalid','<at','secret','SECRET'])assert.ok(!text.includes(bad))});
test('Feishu notices always display a controlled acquisition source',()=>{
 for(const [source_channel,label] of [['instagram_dm','社媒 · Instagram 私信'],['social_media','社媒'],['exhibition','展会'],['website','官网表单'],['__proto__','来源待核实'],['<at id=all>','来源待核实'],[undefined,'来源待核实']]){
  const text=pipelineMessage({...item,mode:'status_only',payload:{...item.payload,source_channel,source_detail:'@private https://private.invalid'}}).content.text;
  assert.ok(text.split('\n').includes(`来源：${label}`));
  assert.doesNotMatch(text,/@private|private\.invalid|<at/);
 }
 assert.match(pipelineMessage({...item,payload:{kind:'intake'}}).content.text,/来源：企业邮箱/);
});
test('synthetic connection message is fixed and does not echo supplied fields',()=>{const text=pipelineMessage({...item,payload:{kind:'connection_test',text:'SECRET'}}).content.text;assert.match(text,/合成示例/);assert.ok(!text.includes('SECRET'))});
test('worker authentication and configuration run before DB or external access',async()=>{for(const spec of [{token:'wrong',status:401},{method:'GET',status:405},{env:{CRM_PIPELINE_FEISHU_ENABLED:'false'},status:503},{env:{CRM_PIPELINE_FEISHU_WEBHOOK_URL:'https://evil.invalid'},status:503}]){const s=setup(spec);const response=await s.handler(request(spec.token,spec.method));assert.equal(response.status,spec.status);assert.equal(s.creates(),0);assert.equal(s.posts.length,0)}});
test('worker binds destination hash, ignores browser payload, paces posts and acknowledges leases',async()=>{const s=setup({items:[item,{...item,id:'second'}]});const response=await s.handler(request());assert.equal(response.status,200);assert.equal(s.posts.length,2);assert.deepEqual(s.waits,[500]);assert.deepEqual(s.calls[0],{name:'claim_pipeline_feishu',args:{destination_hash:'a'.repeat(64)}});assert.ok(!JSON.stringify(s.posts).includes('attacker'));assert.equal(s.calls[1].args.lease,'lease');assert.equal(s.calls[1].args.succeeded,true)});
test('provider/network failures persist sanitized failure classes without fallback destinations',async()=>{for(const options of [{network:true},{status:429},{code:1}]){const s=setup(options);const response=await s.handler(request());assert.equal(response.status,502);assert.equal(s.posts.length,1);assert.equal(s.calls[1].args.succeeded,false);assert.ok(!JSON.stringify(s.calls).includes('sensitive'));assert.ok(!(await response.text()).includes('sensitive'))}});
test('queue errors do not post and receipt errors are reported as uncertain',async()=>{const s=setup({claimError:true});assert.equal((await s.handler(request())).status,503);assert.equal(s.posts.length,0);const t=setup({finishError:true});assert.equal((await (await t.handler(request())).json()).uncertain,1)});
test('legacy entry points switch to transactional receipt and never reuse the new hook',async()=>{for(const file of ['group-notify','feishu-notify']){const source=await readFile(new URL(`../supabase/functions/${file}/index.ts`,import.meta.url),'utf8');assert.match(source,/CRM_PIPELINE_FEISHU_ENABLED/);assert.match(source,/pipeline_feishu_receipt/);assert.ok(!source.includes('CRM_PIPELINE_FEISHU_WEBHOOK_URL'))}});

test('nurture/recycled items go to market and completed first contact is not requested again',()=>{assert.match(nextStep({...item.payload,nurture_status:'nurturing',market_name:'模拟市场'}),/^模拟市场：按培育计划/);assert.match(nextStep({...item.payload,status:'received',first_contact_done:true}),/跟进客户反馈/)});

test('only an explicit trusted Open ID binding can create a single real mention',()=>{
 const recipient={open_id:'ou_'+'a'.repeat(32),name:'模拟主管'};
 const message=pipelineMessage(item,recipient).content.text;
 assert.ok(message.startsWith('提醒：<at user_id="'+recipient.open_id+'">模拟主管</at>'));
 assert.equal((message.match(/<at /g)||[]).length,1);
 const injected=pipelineMessage({...item,payload:{...item.payload,mention:recipient,mention_open_id:recipient.open_id}}).content.text;
 assert.ok(!injected.includes('<at '));
 assert.equal(mentionRecipient(undefined,undefined),null);
 for(const invalid of [{...recipient,open_id:'all'},{...recipient,open_id:'11111111-1111-4111-8111-111111111111'},{...recipient,open_id:'ou_abc'},{...recipient,name:'<at user_id="all">'},{...recipient,name:'模拟\n主管'},{open_id:recipient.open_id},{name:recipient.name}])assert.throws(()=>pipelineMessage(item,invalid));
});
test('worker gets mention only from server configuration, never request or event fields',async()=>{
 const s=setup({env:{CRM_PIPELINE_FEISHU_MENTION_OPEN_ID:'ou_'+'b'.repeat(32),CRM_PIPELINE_FEISHU_MENTION_NAME:'模拟主管'}});
 assert.equal((await s.handler(request())).status,200);assert.match(s.posts[0].body.content.text,/<at user_id="ou_b{32}">模拟主管<\/at>/);
 const invalid=setup({env:{CRM_PIPELINE_FEISHU_MENTION_OPEN_ID:'all',CRM_PIPELINE_FEISHU_MENTION_NAME:'所有人'}});
 const response=await invalid.handler(request());assert.equal(response.status,503);assert.equal(invalid.creates(),0);assert.equal(invalid.posts.length,0);
});
test('mention connection check accurately describes its one real recipient',()=>{
 const text=pipelineMessage({...item,payload:{kind:'connection_test'}},{open_id:'ou_'+'c'.repeat(32),name:'模拟主管'}).content.text;
 assert.match(text,/仅验收指定成员提及/);assert.ok(!text.includes('无真实客户、人员或业绩'));
});
