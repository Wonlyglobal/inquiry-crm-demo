import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {anchorIds,linkedToAnchor,historyFolders,safeBody,textBodyPart,boundedRead,processHistoryChunk} from '../supabase/functions/inquiry-mail-history/history.mjs';
test('exact message headers anchor one inquiry, never subject/contact similarity or substring search hits',()=>{
 assert.deepEqual(anchorIds([{message_id:'<root>'}],[{message_id:'root'}],[{provider_message_id:'<delivered-forward>'}]),['root','delivered-forward']);
 assert.ok(linkedToAnchor({inReplyTo:'<root>'},['root']));assert.ok(linkedToAnchor({references:['earlier','<root>']},['root']));
 assert.equal(linkedToAnchor({messageId:'root-elsewhere',subject:'same',sender:'same'},['root']),false);
 const folders=historyFolders([{path:'INBOX'},{path:'Sent Items',specialUse:'\\Sent'},{path:'Outbox'},{path:'Drafts'}]);assert.deepEqual(folders,[{path:'INBOX',direction:'inbound'},{path:'Sent Items',direction:'outbound'}]);
});
test('capacity-limited body keeps an explicit incomplete marker and never returns attachments',()=>{
 const body=safeBody({text:'x'.repeat(70000),attachments:[{content:'private'}]},100);assert.equal(body.body_text.length,65536);assert.equal(body.body_status,'truncated');assert.equal('attachments' in body,false);
 assert.doesNotMatch(safeBody({html:'<script>bad</script><p>客户</p>'},100).body_text,/bad|script/);
});
function harness({scopeChanges=false,failConnect=false,noAnchor=false,duplicate=false}={}){
 const calls=[],writes=[],finishes=[];let inquiryReads=0;const job={id:'job',request_id:'request',connection_id:'box',lease_token:'lease',attempts:0,cursor:{},counts:{}};
 function query(table){const q={select(fields){calls.push(['select',table,fields]);return this},eq(){return this},order(){return this},limit(){return this},single(){return this},upsert(record,options){writes.push({record,options});return this},then(resolve,reject){let data;if(table==='inquiries'){inquiryReads++;data={id:'inquiry',owner_id:scopeChanges&&inquiryReads>1?'changed':'sales'}}else if(table==='mailbox_connections')data={id:'box',user_id:'sales',email:'s@example.invalid',mailbox_kind:'personal',status:'connected',sync_enabled:true,imap_host:'imap.qiye.aliyun.com',imap_port:993};else if(table==='email_messages')data=noAnchor?[]:[{message_id:'root'}];else if(table==='email_intake')data=[];else if(table==='inquiry_mail_history')data=duplicate?[]:[{id:'saved'}];return Promise.resolve({data}).then(resolve,reject)}};return q;}
 const admin={from:query,rpc(name,args){calls.push(['rpc',name]);return Promise.resolve({data:name==='claim_inquiry_mail_history'?{job,inquiry_id:'inquiry',owner_id:'sales',window_from:'2026-08-29T00:00:00Z',window_to:'2026-11-27T00:00:00Z'}:name==='read_inquiry_mail_history_forward_ids'?(noAnchor?[]:[{provider_message_id:'<delivered-forward>'}]):name==='read_mailbox_secret'?'synthetic-only':name==='append_inquiry_mail_history'?(writes.push({record:args.message_data}),duplicate?null:'saved'):(finishes.push(args),null)})}};
 class Imap{
  constructor(options){assert.equal(options.logger,false);assert.equal(options.secure,true)}async connect(){if(failConnect)throw Error('private diagnostic must not escape')}
  async list(){return[{path:'INBOX'},{path:'Sent',specialUse:'\\Sent'}]}
  async getMailboxLock(path,opts){calls.push(['lock',path,opts]);this.mailbox={uidValidity:100};return{release(){calls.push(['release'])}}}
  async search(search,options){calls.push(['search',search,options]);return[1,2]}
  async fetchOne(uid,query,options){calls.push(['fetchOne',uid,query,options]);if(query.source)return{source:Buffer.from('full-body')};return{uid,size:100,bodyStructure:{type:'text/plain',part:'1'},internalDate:new Date('2026-11-27T01:00:00Z'),headers:Buffer.from(uid===1?'matched':'not-matched'),envelope:{date:new Date('2026-11-01T01:00:00Z'),from:[{address:'buyer@example.invalid'}],to:[{address:'s@example.invalid'}],subject:'Inquiry',messageId:'<other>'}}}
  async download(uid,part,options){calls.push(['download',uid,part,options]);return{content:(async function*(){yield Buffer.from('客户原始正文')})()}}
  async logout(){calls.push(['logout'])}
 }
 const simpleParser=async source=>source.toString()==='full-body'?{text:'客户原始正文',attachments:[{content:'not-stored'}]}:source.toString()==='matched'?{inReplyTo:'<root>',messageId:'<message>'}:{messageId:'root-substring-only'};
 return{job,args:{admin,userClient:{from:query},actorId:'sales',requestId:'request',ImapFlow:Imap,simpleParser},calls,writes,finishes};
}
test('90-day backfill only persists exact matched source; read-only IMAP and no live-mail writes',async()=>{
 const h=harness();const result=await processHistoryChunk(h.args);assert.equal(result.progress.status,'queued');assert.equal(h.writes.length,1);assert.equal(h.writes[0].record.body_text,'客户原始正文');assert.equal(h.writes[0].record.inquiry_id,'inquiry');assert.equal(h.writes[0].record.event_at,'2026-11-01T01:00:00.000Z');assert.ok(h.calls.some(c=>c[0]==='rpc'&&c[1]==='append_inquiry_mail_history'));assert.ok(h.calls.some(c=>c[0]==='rpc'&&c[1]==='read_inquiry_mail_history_forward_ids'));assert.equal(h.calls.some(c=>c[0]==='select'&&c[1]==='integration_events'),false);assert.equal(h.writes[0].record.body_truncated,false);
 assert.ok(h.calls.some(x=>x[0]==='search'&&x[1].or[0].header['message-id']==='delivered-forward'));assert.deepEqual(h.calls.find(x=>x[0]==='lock')[2],{readOnly:true});assert.equal(h.calls.filter(x=>x[0]==='download').length,1);assert.equal(h.calls.some(x=>x[0]==='fetchOne'&&x[2].source),false);assert.equal(h.finishes[0].new_cursor.folderIndex,1);
 assert.equal(h.calls.some(x=>x[0]==='select'&&['follow_ups','notifications','mail_outbox'].includes(x[1])),false);assert.equal(JSON.stringify(result).includes('synthetic-only'),false);
});
test('scope changes cancel before body read/store; absent anchors and generic network failures stay explicit',async()=>{
 let h=harness({scopeChanges:true});assert.equal((await processHistoryChunk(h.args)).progress.status,'cancelled');assert.equal(h.writes.length,0);assert.equal(h.calls.some(x=>x[0]==='download'),false);
 h=harness({noAnchor:true});assert.equal((await processHistoryChunk(h.args)).progress.error_code,'no_thread_anchor');assert.equal(h.calls.some(x=>x[0]==='rpc'&&x[1]==='read_mailbox_secret'),false);
 h=harness({failConnect:true});const r=await processHistoryChunk(h.args);assert.equal(r.progress.error_code,'read_failed');assert.equal(JSON.stringify(r).includes('private diagnostic'),false);
 h=harness({duplicate:true});assert.equal((await processHistoryChunk(h.args)).progress.counts.stored,0);
});
test('worker cannot send SMTP, invoke AI, mutate live mail or change existing sync cursors',()=>{
 const core=fs.readFileSync(new URL('../supabase/functions/inquiry-mail-history/history.mjs',import.meta.url),'utf8');assert.doesNotMatch(core,/nodemailer|sendMail|functions\.invoke|communication_summaries|email_sync_cursors|from\(['"]email_messages['"]\)\.(?:insert|update|upsert)/);
 const handler=fs.readFileSync(new URL('../supabase/functions/inquiry-mail-history/index.ts',import.meta.url),'utf8');assert.match(handler,/auth\.getUser\(\)/);assert.match(handler,/withReadOnlyGuard/);assert.match(handler,/MAIL_SYNC_WORKER_TOKEN/);assert.match(handler,/input\.days!==90/);
});

test('body selection never downloads attachment parts, preferring plain text to HTML',()=>{const part=textBodyPart({type:'multipart/mixed',childNodes:[{type:'text/plain',part:'1',disposition:'attachment'},{type:'text/html',part:'2'},{type:'text/plain',part:'3'}]});assert.equal(part.part,'3');assert.equal(textBodyPart({type:'application/pdf',part:'1'}),null)});

test('a stalled IMAP operation is stopped before its lease, without leaking diagnostics',async()=>{
 let closed=0;await assert.rejects(()=>boundedRead(()=>new Promise(()=>{}),5,()=>closed++),/history_io_timeout/);assert.equal(closed,1);
 const h=harness();let closeCount=0;
 h.args.ImapFlow=class extends h.args.ImapFlow{async connect(){return new Promise(()=>{})}close(){closeCount++}};h.args.ioTimeoutMs=5;
 const result=await processHistoryChunk(h.args);assert.equal(result.progress.status,'queued');assert.equal(result.progress.error_code,'read_failed');assert.equal(h.writes.length,0);assert.ok(closeCount>=1);assert.equal(h.finishes.length,1);
});

test('only consecutive read failures exhaust retry budget, independent of successful chunk attempts',async()=>{
 const h=harness({failConnect:true});h.job.attempts=40;
 for(let n=1;n<=3;n++){const result=await processHistoryChunk(h.args);assert.equal(result.progress.status,n<3?'queued':'failed');assert.equal(h.finishes.at(-1).new_cursor.read_failures,n);h.job.cursor=h.finishes.at(-1).new_cursor;}
 const successful=harness();successful.job.cursor={read_failures:2};await processHistoryChunk(successful.args);assert.equal(successful.finishes.at(-1).new_cursor.read_failures,0);
});

test('transient startup failure uses a new socket and reuses it for empty folders',async()=>{
 const h=harness();let sockets=0,closed=0;
 h.args.ImapFlow=class extends h.args.ImapFlow{
  async connect(){if(++sockets===1)throw Object.assign(Error('sensitive detail'),{code:'ECONNRESET'})}
  close(){closed++}
  async search(){return []}
 };
 const r=await processHistoryChunk(h.args);
 assert.equal(r.progress.status,'completed');assert.equal(sockets,2);assert.equal(closed,2);
 assert.deepEqual(h.calls.filter(c=>c[0]==='lock').map(c=>c[1]),['INBOX','Sent']);
 assert.deepEqual(h.finishes[0].new_cursor.last_failure,{phase:'connect',code:'transport'});
 assert.equal(JSON.stringify(h.finishes).includes('sensitive detail'),false);
 assert.equal(h.writes.length,0);
});
test('credentials rejected: stop immediately and never expose arbitrary server text',async()=>{
 const h=harness();let attempts=0;
 h.args.ImapFlow=class extends h.args.ImapFlow{
  async connect(){attempts++;throw Object.assign(Error('private data'),{authenticationFailed:true})}
 };
 const r=await processHistoryChunk(h.args);
 assert.equal(attempts,1);assert.equal(r.progress.status,'failed');
 assert.equal(h.finishes[0].new_cursor.last_failure.code,'authentication');
 assert.doesNotMatch(JSON.stringify(h.finishes),/private data/);
});
test('missing sent folder stays partial, unsuccessful searches cannot count as empty',async()=>{
 let h=harness();
 h.args.ImapFlow=class extends h.args.ImapFlow{async list(){return [{path:'INBOX'}]}async search(){return []}};
 assert.equal((await processHistoryChunk(h.args)).progress.status,'partial');
 h=harness();
 h.args.ImapFlow=class extends h.args.ImapFlow{async search(){return false}};
 assert.equal((await processHistoryChunk(h.args)).progress.status,'queued');
 assert.equal(h.finishes[0].new_cursor.anchorIndex,0);
 assert.equal(h.finishes[0].new_cursor.last_failure.phase,'search');
});
test('fallback searches the same headers and dates, deduplicates UIDs and rejects substring hits',async()=>{
 for(const unsupported of [true,false]){
  const h=harness();
  h.args.ImapFlow=class extends h.args.ImapFlow{
   async search(q,opts){
    assert.equal(opts.uid,true);assert.equal(q.since.toISOString(),'2026-08-29T00:00:00.000Z');
    assert.equal(q.before.toISOString(),'2026-11-28T00:00:00.000Z');
    if(q.or){if(unsupported)throw Object.assign(Error(),{responseStatus:'BAD'});return []}
    assert.ok(['message-id','in-reply-to','references'].includes(Object.keys(q.header)[0]));
    return [1,2];
   }
  };
  const r=await processHistoryChunk(h.args);
  assert.equal(r.progress.counts.stored,1);assert.equal(r.progress.counts.skipped,1);
  assert.equal(h.calls.filter(c=>c[0]==='download').length,1);
 }
});
test('a failed Sent scan resumes without searching the Inbox again',async()=>{
 const h=harness();let folder,fail=true;
 h.args.ImapFlow=class extends h.args.ImapFlow{
  async getMailboxLock(path,opts){folder=path;return super.getMailboxLock(path,opts)}
  async search(){if(folder==='Sent'&&fail)throw Error('unavailable');return []}
 };
 assert.equal((await processHistoryChunk(h.args)).progress.status,'queued');
 h.job.cursor=h.finishes[0].new_cursor;h.job.counts=h.finishes[0].new_counts;fail=false;
 assert.equal(h.job.cursor.folderIndex,1);
 assert.equal((await processHistoryChunk(h.args)).progress.status,'completed');
 assert.deepEqual(h.calls.filter(c=>c[0]==='lock').map(c=>c[1]),['INBOX','Sent','Sent']);
});

test('IMAP false on compound search retries individual fields without requiring extra access',async()=>{
 const h=harness();
 h.args.ImapFlow=class extends h.args.ImapFlow{
  async search(q){return q.or?false:q.header.references?[1]:[]}
 };
 const r=await processHistoryChunk(h.args);
 assert.equal(r.progress.counts.stored,1);
});
test('only approved jobs can compare three headers in memory when server refuses header searches',async()=>{
 for(const allowed of [false,true]){
  const h=harness();let comparisons=0;
  h.job.cursor={allow_header_fallback:allowed};
  h.args.ImapFlow=class extends h.args.ImapFlow{
   async search(q){return q.header||q.or?false:[1,2,3]}
   async fetchAll(ids,fields,opts){
    assert.equal(opts.uid,true);
    if(fields.internalDate){
     assert.deepEqual(fields,{uid:true,internalDate:true});
     return [1,2,3].map(uid=>({uid,internalDate:new Date(uid===3?'2026-11-27T01:00Z':'2026-11-10T00:00Z')}));
    }
    comparisons++;
    assert.equal(ids,'1,2');
    assert.deepEqual(fields,{uid:true,headers:['Message-ID','In-Reply-To','References']});
    return [{uid:1,headers:Buffer.from('References: <a>\r\n <root>\r\n')},
     {uid:2,headers:Buffer.from('In-Reply-To: <root-extra>\r\nMessage-ID: <private-other>\r\n')}];
   }
  };
  await processHistoryChunk(h.args);
  assert.equal(comparisons,allowed?1:0);
  assert.deepEqual(h.calls.filter(x=>x[0]==='fetchOne').map(x=>x[1]),allowed?[1]:[]);
  assert.equal(h.writes.length,allowed?1:0);
  assert.doesNotMatch(JSON.stringify(h.finishes),/private-other|root-extra/);
 }
});
test('missing results in an approved page stay incomplete and cannot trigger a download',async()=>{
 const h=harness();h.job.cursor={allow_header_fallback:true};
 h.args.ImapFlow=class extends h.args.ImapFlow{
  async search(q){return q.header||q.or?false:[1]}
  async fetchAll(ids,fields){return fields.internalDate?[{uid:1,internalDate:new Date('2026-10-01')}]:[]}
 };
 const r=await processHistoryChunk(h.args);
 assert.equal(r.progress.error_code,'read_failed');
 assert.equal(h.finishes[0].new_cursor.last_failure.phase,'thread_headers');
 assert.equal(h.writes.length,0);
});
