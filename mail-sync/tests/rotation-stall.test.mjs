import test from 'node:test';
import assert from 'node:assert/strict';
import {chooseEdgeMailboxes} from '../src/edge-cycle.mjs';
import {fetchByUid} from '../src/p9.mjs';

test('a lease expiring after a worker exit cannot indefinitely starve its neighbours',()=>{
  const boxes=Array.from({length:13},(_,i)=>({id:String(i).padStart(2,'0'),mailbox_kind:'personal',sync_enabled:true,status:'connected'}));
  for(const slow of boxes){
    const seen=new Set();
    for(let minute=0;minute<13*8;minute++){
      const chosen=chooseEdgeMailboxes(boxes,{now:minute*60000});
      assert.equal(new Set(chosen).size,2);
      for(const row of chosen){
        if(row===slow){minute+=2;break;}
        seen.add(row);
      }
    }
    assert.equal(seen.size,12);
  }
});
test('empty UID range never re-downloads the last message and new mail remains eligible',()=>{
  let reads=0;
  const client={mailbox:{uidNext:11},fetch(range,fields,options){reads++;assert.equal(options.uid,true);return [range]}};
  assert.deepEqual([...fetchByUid(client,11)],[]);
  assert.equal(reads,0);
  client.mailbox.uidNext=12;
  assert.equal([...fetchByUid(client,11)].length,1);
  delete client.mailbox.uidNext;
  assert.equal([...fetchByUid(client,12)].length,1);
  assert.equal(reads,2);
});
