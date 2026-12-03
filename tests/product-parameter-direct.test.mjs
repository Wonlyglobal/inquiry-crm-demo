import test from 'node:test';import assert from 'node:assert/strict';
import {nativeProductAnswer,nativeProductTurn} from '../supabase/functions/agent-conversation/private-product-knowledge.mjs';
const fact=(value,eligible=true)=>({field:'功能说明',value,ref:'Synthetic catalogue 第3页',edition:'V9',sha256:'a'.repeat(64),analysis_eligible:eligible});
const answer=(q,facts)=>nativeProductAnswer({facts,receipts:[],gaps:[]},{model:'TEST80 PRO',edition:'V9',question:'TEST80 PRO；'+q}).answer;
test('known unlock methods and thickness answer before evidence with exact original values and units',()=>{const a=answer('有哪些开锁方式',[fact('Unlock with fingerprint and PIN')]);assert.ok(a.indexOf('开锁方式：Unlock with fingerprint and PIN')<a.indexOf('来源：'));assert.match(a,/第3页/);const b=answer('适合多厚的门',[fact('Door thickness 41–79 mm')]);assert.match(b,/门厚：Door thickness 41–79 mm/);assert.doesNotMatch(b,/40-80/)});
test('unverified, ambiguous dimensions and absent power do not become numerical answers',()=>{const a=answer('开锁方式和电池是什么',[fact('Fingerprint unlock',false)]);assert.match(a,/开锁方式：暂未取得可核实的同型号参数/);assert.doesNotMatch(a,/开锁方式：下方同型号原文含相关线索/);assert.match(a,/供电与电池：暂未取得可核实的同型号参数/);assert.match(answer('长宽高是多少',[fact('Dimensions\n100 200 30')]),/外形尺寸：暂未取得可核实的同型号参数/);assert.match(answer('尺寸是多少',[fact('Width: 101 mm; Height: 201 mm')]),/外形尺寸：Width: 101 mm/)});
test('colloquial size and unlock followups preserve model but cannot switch to another model silently',()=>{const h=['私有产品：TEST80 PRO V9；参数'];assert.equal(nativeProductTurn('那它多宽呢',h)?.model,'TEST80 PRO');assert.equal(nativeProductTurn('那怎么开锁呢',h)?.model,'TEST80 PRO');assert.equal(nativeProductTurn('换成TEST81 Pro V9参数',h)?.model,'TEST81 PRO')});

test('parameter answer excludes unrelated facts and audit dump while retaining report',()=>{const r=nativeProductAnswer({facts:[fact('Battery: synthetic 5 V'),fact('Unlock with fingerprint')],receipts:[],gaps:['synthetic gap']},{model:'TEST80 PRO',question:'TEST80 PRO；怎么供电'});assert.match(r.answer,/5 V/);assert.match(r.answer,/第3页/);assert.doesNotMatch(r.answer,/fingerprint|SHA-256|同源验证字段/);assert.ok(r.answer.length<350);assert.match(r.evidence_report,/fingerprint/);});

test('bounded unread candidates are distinguished from connection failure in concise gaps',()=>{
 const r=nativeProductAnswer({facts:[],receipts:[],retrieval_incomplete:true,gaps:['private_product_source_limit']},{model:'TEST80 PRO',question:'供电'});
 assert.match(r.answer,/超过5个/);assert.doesNotMatch(r.answer,/连接失败|本次资料读取未完成/);assert.ok(r.answer.length<250);
});

test('explicit export model stays in native parameter lookups, gaps, and follow-ups',()=>{
 const initial=nativeProductTurn('TEST80Max-G 的液压泵参数是什么？');
 assert.equal(initial.model,'TEST80Max-G');
 assert.match(nativeProductAnswer({facts:[],gaps:[]},initial).answer,/^TEST80Max-G/);
 assert.equal(nativeProductTurn('那供电呢',['私有产品：'+initial.question]).model,'TEST80Max-G');
 assert.equal(nativeProductTurn('TEST80 Max 的参数是什么？').model,'TEST80 MAX');
});
