import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=readFileSync('index.html','utf8');
const sent=Function('fmtDate',source.slice(source.indexOf('function sentRows('),source.indexOf('async function showEngagement('))+';return sentRows')(String);
test('sent activity matches exact mailbox and message, direct recipient replies only',()=>{
 const msg={direction:'outbound',mailbox_connection_id:'a',message_id:'123',recipient_emails:['r@test']};
 const reply={direction:'inbound',mailbox_connection_id:'a',message_id:'234',in_reply_to:'<123>',sender_email:'R@test',received_at:'2026-01-01'};
 const event={connection_id:'a',message_id:'<123>',opens:1,clicks:1,last_click:'2026-01-02'};
 const rows=sent([msg,{...msg,mailbox_connection_id:'b'},reply,reply,{...reply,message_id:'345',sender_email:'other'}],[event]);
 assert.equal(rows.length,2);
 assert.deepEqual(rows[0].metrics,[1,1,1,'2026-01-02']);
 assert.deepEqual(rows[1].metrics,['—',0,'—','—']);
 assert.deepEqual(sent([],[{opens:0,clicks:0}])[0].metrics,[0,'—',0,'—']);
});
