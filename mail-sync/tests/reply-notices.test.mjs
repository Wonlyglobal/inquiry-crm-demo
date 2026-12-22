import test from 'node:test';
import assert from 'node:assert/strict';
import {notifyReply} from '../src/reply-notices.mjs';

const row = {id:'one', direction:'inbound', message_id:'original@example.test',
  sender_email:'buyer@example.test', subject:'Re: order'};
const inquiry = {id:'lead', owner_id:'owner'};
function fake(prior=false) {
  const saved = new Map();
  const db = {from(table) {
    return {
      select(){return this}, eq(){return this},
      like(field,value){assert.equal(field,'body');assert.ok(value.startsWith('% · 邮件记录 '));if(prior) assert.ok(value.endsWith(row.id));return this},
      limit(){return {data:prior?[{id:'trigger'}]:[]}},
      data: table==='profiles'?[{id:'owner'},{id:'manager'}]:[],
      async upsert(items,opts) {
        assert.equal(table,'notifications');
        assert.deepEqual(opts,{onConflict:'id',ignoreDuplicates:true});
        for (const item of items) {
          assert.match(item.id,/^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
          if (!saved.has(item.id)) saved.set(item.id,item);
        }
        return {};
      }
    };
  }};
  return {db,saved};
}
test('website receipts and sent mail never enter the reply path',async()=>{
  for (let i=0;i<30;i++) await notifyReply({}, {...row,sender_email:'Notify@Web3Forms.com'}, inquiry);
  await notifyReply({}, {...row,direction:'outbound'}, inquiry);
});
test('concurrent retries and copied mail preserve recipients and read state',async()=>{
  const {db,saved}=fake();
  await Promise.all(Array.from({length:40},()=>notifyReply(db,row,inquiry)));
  assert.equal(saved.size,2);
  for(const n of saved.values()) n.read_at='read';
  await notifyReply(db,{...row,id:'copy'},inquiry);
  assert.equal(saved.size,2);
  assert.ok([...saved.values()].every(n=>n.read_at==='read'));
  await notifyReply(db,{...row,id:'two',message_id:'distinct@example.test'},inquiry);
  await notifyReply(db,row,{...inquiry,id:'different'});
  assert.equal(saved.size,6);
});
test('owner already notified by reminder trigger still leaves other managers',async()=>{
  const {db,saved}=fake(true);
  await notifyReply(db,row,inquiry);
  assert.deepEqual([...saved.values()].map(n=>n.recipient_id),['manager']);
});
test('missing RFC id uses stable stored row and keeps distinct deliveries',async()=>{
  const {db,saved}=fake();
  for(const id of ['a','b','a']) await notifyReply(db,{...row,id,message_id:null},inquiry);
  assert.equal(saved.size,4);
});
