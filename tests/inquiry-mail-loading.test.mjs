import test from 'node:test';import assert from 'node:assert/strict';
import {mountInquiryConversation} from '../assets/inquiry-mail-conversation.mjs';
class Node{constructor(){this.children=[];this.textContent='';this.attrs={}}setAttribute(k,v){this.attrs[k]=v}getAttribute(k){return this.attrs[k]}append(...items){this.children.push(...items)}replaceChildren(){this.children=[];this.textContent=''}}
function fixture(){const map=new Map();for(const key of ['refresh','more','status','messages'])map.set('[data-conversation-'+key+']',new Node());map.set('[data-mail-signals]',new Node());const buttons=['all','customer','outbound','internal'].map(key=>{const node=new Node();node.setAttribute('data-mail-filter',key);return node});return {host:{set innerHTML(value){},querySelector:key=>map.get(key),querySelectorAll:()=>buttons},map,buttons}}
const deferred=()=>{let resolve;const promise=new Promise(done=>resolve=done);return {resolve,promise}};
test('loading and failed reads never present a fabricated zero; retry restores real counts',async()=>{
 const before=globalThis.document;globalThis.document={createElement:()=>new Node()};
 try{const {host,map,buttons}=fixture(),live=deferred(),history=deferred();let round=0;
 const chain={select(){return this},eq(){return this},order(){return this},range(){return round?Promise.resolve({data:[]}):live.promise}};
 const client={from:()=>chain,rpc:()=>round?Promise.resolve({data:{items:[],has_more:false}}):history.promise};
 const controller=mountInquiryConversation(host,{client,role:'sales'});const loading=controller.open('inquiry');
 assert.equal(buttons[0].textContent,'全部 …');assert.equal(buttons[0].disabled,true);assert.equal(map.get('[data-conversation-messages]').textContent,'正在读取邮件…');
 live.resolve({error:{message:'offline'}});history.resolve({error:{message:'offline'}});await loading;
 assert.equal(buttons[0].textContent,'全部 —');assert.match(map.get('[data-conversation-messages]').textContent,/读取失败/);assert.doesNotMatch(map.get('[data-conversation-messages]').textContent,/暂无/);
 round=1;await map.get('[data-conversation-refresh]').onclick();assert.equal(buttons[0].textContent,'全部 0');assert.equal(buttons[0].disabled,false);assert.match(map.get('[data-conversation-status]').textContent,/已加载 0/);
 }finally{globalThis.document=before}
});
test('one failed source is disclosed rather than interpreted as no mail',async()=>{
 const before=globalThis.document;globalThis.document={createElement:()=>new Node()};
 try{const {host,map}=fixture();const chain={select(){return this},eq(){return this},order(){return this},range:async()=>({data:[]})};
 const controller=mountInquiryConversation(host,{role:'sales',client:{from:()=>chain,rpc:async()=>({error:{message:'history unavailable'}})}});await controller.open('inquiry');
 assert.equal(map.get('[data-conversation-messages]').textContent,'部分邮件未读取，请重试');assert.match(map.get('[data-conversation-status]').textContent,/部分邮件未加载/);
 }finally{globalThis.document=before}
});
