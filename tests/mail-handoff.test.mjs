import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../mail-sync/src/index.mjs',import.meta.url),'utf8');
const snippet=source.slice(source.indexOf('const staffAddress'),source.indexOf('async function createInquiryFromShared'));
const worker=db=>new Function('db','headerId','isProvider','normalizeSubject',snippet+';return {internalDelivery,matchInquiry,reconcileMessageCopies}')(db,x=>x,()=>false,s=>s);
const m={direction:'inbound',sender_email:'relay@wonly.net',recipient_emails:['team@wonly.net'],subject:'Fw: Building A',body_text:'quote',reference_ids:['<a>,<b>']};
test('staff relay cannot fall back to one shared sender or generate customer tasks',async()=>{
 const box={mailbox_kind:'personal'};
 const {matchInquiry,internalDelivery}=worker({rpc:async(name,args)=>{
  assert.equal(name,'resolve_mail_handoff');
  assert.deepEqual(args.p_refs,['a','b']);
  return {data:null};
 }});
 assert.equal((await matchInquiry(m,box)).id,null);
 assert.equal((await worker({rpc:async()=>({data:'original'})}).matchInquiry(m,box)).id,'original');
 assert.equal(internalDelivery({...m,cc_emails:['buyer@example.org']}),false);
 assert.match(source,/!match\.screened&&!internalDelivery\(row\)/);
});
test('contradictory thread evidence and disagreeing copies cannot pick the first result',async()=>{
 const db={from:table=>({select(){return this},in(){return this},not(){return this},limit(){return {data:[{inquiry_id:table}]}}})};
 assert.equal((await worker(db).matchInquiry({...m,sender_email:'customer@example.org'},{})).method,'thread_review');
 const row={message_id:'x',inquiry_id:'a'};
 const copies=worker({from:()=>({select(){return this},eq(){return this},not(){return {data:[row,{inquiry_id:'b',direction:'outbound'}]}}})});
 assert.equal(await copies.reconcileMessageCopies(row),row);
});
test('only a single converted quote resolves and only an unchanged generated summary follows edits',
 {skip:!process.env.PGLITE_MODULE},async t=>{
 const {PGlite}=await import(process.env.PGLITE_MODULE);
 const db=new PGlite();t.after(()=>db.close());
 const sql=readFileSync(new URL('../supabase/migrations/20261229143000_mail_forward_integrity.sql',import.meta.url),'utf8');
 await db.exec(`
 create schema private;
 create role anon; create role authenticated; create role crm_marketing_readonly; create role service_role;
 create table inquiries(id uuid primary key default gen_random_uuid(),title text,original_message text,source text,product_category text,quantity text,target_country text,demand_summary text,is_test_data boolean default false,data_environment text default 'production',archived_at timestamptz,merged_into_id uuid,excluded_from_dashboard boolean default false,validity text default 'pending');
 create table email_messages(inquiry_id uuid,association_method text,association_status text,sender_email text,recipient_emails text[],direction text,subject text);
 create table email_intake(message_id text,subject text,body_text text,received_at timestamptz,created_at timestamptz default now(),processing_status text default 'converted',triage_label text,inquiry_id uuid);
 create function private.email_conversation_subject(text) returns text language sql as $$select replace($1,'Fw: ','')$$;
 create function private.parse_email_needs(text,text) returns jsonb language sql as $$select '{"fields":{"demand_summary":"Product: sample"},"project_type":"Residential"}'::jsonb$$;
 `+sql.slice(0,sql.indexOf('-- Cover other writers'))+sql.slice(sql.indexOf('create function private.current_mail_need')));
 const one=async q=>(await db.query(q)).rows[0].v;
 await db.exec(`insert into inquiries(title,source,product_category,demand_summary) values ('Building A','email','sample','Product: sample');
 insert into email_intake(message_id,subject,body_text,inquiry_id) select 'a',title,repeat('word ',40),id from inquiries;`);
 await db.exec("insert into email_messages(inquiry_id,association_method,direction,sender_email) values(gen_random_uuid(),'unique_contact_email','inbound','relay@wonly.net')");
 assert.equal(await one("select inquiry_id v from email_messages"),null);
 const resolve=`select resolve_mail_handoff('Fw: Building A','note '||repeat('>word ',40),array['a'],now()) v`;
 assert.equal(await one(resolve),await one('select id v from inquiries'));
 assert.equal(await one("select has_function_privilege('authenticated','resolve_mail_handoff(text,text,text[],timestamptz)','execute') v"),false);
 assert.equal(await one(resolve.replace("repeat('>word ',40)","'unrelated'")),null);
 await db.exec(`insert into email_intake(message_id,subject,body_text,inquiry_id) values('b','Building A',repeat('word ',40),gen_random_uuid())`);
 assert.equal(await one(resolve),null);
 await db.exec("update inquiries set target_country='甲国';update inquiries set product_category='入户门'");
 const get='select demand_summary v from inquiries';
 assert.equal(await one(get),'产品：入户门；数量：待确认；国家或地区：甲国；项目类型：住宅。');
 await db.exec("update inquiries set demand_summary='Product: sample (staff note)',quantity='5'; update inquiries set quantity='8'");
 assert.equal(await one(get),'Product: sample (staff note)');
});
