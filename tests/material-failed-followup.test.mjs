import test from 'node:test';import assert from 'node:assert/strict';
import {materialHistoryAfterFailure} from '../assets/agent-material-retry.mjs';
const prior=['物料：TEST-X的尺寸'];
test('failed short follow-up retains last successful source scope without learning failed output',()=>{
 for(const q of ['那它保修多久？','尺寸呢','那它的材质是什么？','隔声是多少','那留缝多少','缝隙是多少？'])assert.deepEqual(materialHistoryAfterFailure(q,TypeError('Failed to fetch'),prior),prior);
});
test('new products, topics, auth failure, abort and empty context never inherit old scope',()=>{
 for(const q of ['TEST-Y保修多久？','新需求','它的市场竞争力如何','换一个产品'])assert.deepEqual(materialHistoryAfterFailure(q,{},prior),[]);
 for(const e of [{status:401},{status:403},{name:'AbortError'}])assert.deepEqual(materialHistoryAfterFailure('尺寸呢',e,prior),[]);
 assert.deepEqual(materialHistoryAfterFailure('尺寸呢',{},[]),[]);
});

test('a throttled quiz answer can be retried with the same original question order',()=>{
 const quiz=['knowledge-quiz:v1|0|record,offline:S936-G,company-date'];
 for(const q of ['第一题答案','第二题呢？','接着答下一题','第一题答案是什么，第二题答案是什么']){
  assert.deepEqual(materialHistoryAfterFailure(q,{status:429},quiz),quiz);
 }
 for(const q of ['换一套题','客户说第二题答案是什么','木门保修多久']){
  assert.deepEqual(materialHistoryAfterFailure(q,{status:429},quiz),[]);
 }
 for(const error of [{status:401},{status:403},{name:'AbortError'}]){
  assert.deepEqual(materialHistoryAfterFailure('第一题答案',error,quiz),[]);
 }
});
