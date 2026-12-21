// Offline only. Reuse the isolated schema fixture used by the mail-files migration.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const {PGlite}=await import(process.argv[2]);
const db=new PGlite();
const run=s=>db.exec(s), val=async(q,...params)=>(await db.query('select '+q+' as v',params)).rows[0].v;
const actor=crypto.randomUUID(),other=crypto.randomUUID();
const sql=name=>readFileSync('supabase/migrations/'+name+'.sql','utf8');
try{
 const base=readFileSync('tests/mail-files-sql.mjs','utf8').split('await run(`')[1].split('`);')[0]
  .replaceAll('${actor}',actor).replaceAll('${other}',other);
 await run(base);
 await run(sql('20261221093000_mail_files'));
 await run(`
 create table public.mailbox_connections(id uuid primary key,user_id uuid,email text,mailbox_kind text,status text);
 create table private.sales_leads(id uuid,sales_id uuid);
 create table public.email_messages(id uuid,mailbox_connection_id uuid,inquiry_id uuid);
 create table public.inquiries(id uuid,owner_id uuid);
 create function private.sales_lead_actor() returns public.profiles language sql as $$select * from public.profiles where id=auth.uid()$$;
 insert into mailbox_connections values('${actor}','${actor}','test@example.org','personal','connected'),('${other}','${other}','other@example.org','personal','connected');
 alter table mail_outbox add column mailbox_connection_id uuid,add column body_text text;
 create or replace function schedule_mailbox_message_from_signed(uuid,uuid,text,text[],text,text,text,timestamptz,uuid,boolean,uuid,text) returns uuid
 language sql security definer as $$insert into public.mail_outbox(sender_user_id,status,delivery_mode,edge_scheduled,mailbox_connection_id,body_text)
 values(auth.uid(),'pending','scheduled',true,$1,$6) returning id$$;
 `);
 await run(sql('20261216173000_personal_mail_notes'));
 await run(sql('20261221173500_mail_picture_sets'));
 const reserve=(slot=null,n=1)=>val('mail_picture_access($1,$2,null,$3)',actor,slot,n);
 const put=async id=>{
  await run('reset role');
  await db.query("insert into storage.objects values('mail-files',$1,'{}')",['inline/'+id]);
  await run('set role authenticated');
 };
 const save=id=>val("personal_mail_note($1,'new','save',$2)",actor,JSON.stringify({body:'hola【正文插图】',picture_set:id}));
 const read=id=>val("mail_picture_access($1,'new',$2,null)",actor,id);
 const schedule=(id,bundle=null)=>val("schedule_mail_with_pictures($1,null,'demo@example.org',null,'Demo','hola【正文插图】',null,now()+interval '1 day',null,true,null,'',$2,$3)",actor,bundle,id);
 await run('set role authenticated');
 await assert.rejects(reserve('signature'));
 await assert.rejects(reserve(null,11));
 const d=await reserve('new'),s=await reserve(),bad=await reserve(null,2);
 await assert.rejects(save(d));
 await put(d);await put(s);await put(bad);
 await assert.rejects(read(d));
 await assert.rejects(save(s));
 await save(d);assert.equal(await read(d),d);
 await assert.rejects(val("mail_picture_access($1,'new',$2,null)",other,d));
 await assert.rejects(val('sending_picture_set($1)',s));
 await assert.rejects(val('retire_mail_pictures()'));
 await assert.rejects(val('(select count(*) from private.mail_picture_sets)'));
 await assert.rejects(db.query("insert into storage.objects values('mail-files',$1,'{}')",['inline/'+crypto.randomUUID()]));
 assert.equal(await val("(select count(*) from storage.objects where bucket_id='mail-files')"),0);
 await run(`set test.uid='${other}'`);await assert.rejects(read(d));await assert.rejects(schedule(s));
 await run(`set test.uid='${actor}'`);
 await assert.rejects(schedule(d));await assert.rejects(schedule(bad));
 const job=await schedule(s);await assert.rejects(schedule(s));
 const b=await val("start_mail_files($1,7)",JSON.stringify([{name:'brochure.pdf',size:42}]));
 await db.query("insert into storage.objects values('mail-files',$1,'{\"size\":42}')",[b.bundle+'/'+b.files[0].id]);
 const linked=await reserve();await put(linked);
 const linkedJob=await schedule(linked,b.bundle);
 await run('reset role');
 assert.equal(await val('(select count(*) from mail_outbox)'),2);
 assert.equal(await val('(select mail_bundle_id from mail_outbox where id=$1)',linkedJob),b.bundle);
 await run("update private.mail_picture_sets set bound_at=now()-interval '3 hours';set role service_role");
 assert.equal(await val('sending_picture_set($1)',job),null);
 assert.deepEqual((await db.query('select * from retire_mail_pictures()')).rows,[{retire_mail_pictures:bad}]);
 await run("reset role;update mail_outbox set status='sending';set role service_role");
 assert.equal(await val('sending_picture_set($1)',job),s);
 await run("reset role;update risk_user_controls set download_suspended=true");
 await db.query("insert into risk_user_controls values($1,true,false,false)",[actor]);
 assert.equal(await val('sending_picture_set($1)',job),null);
 await run("delete from risk_user_controls;set role authenticated");
 await val("personal_mail_note($1,'new','delete',null)",actor);
 await assert.rejects(read(d));
 await run(`reset role;update mail_outbox set status=case when id='${job}' then 'sent' else 'cancelled' end;set role service_role`);
 const retired=(await db.query('select * from retire_mail_pictures()')).rows.map(r=>r.retire_mail_pictures);
 assert.deepEqual(retired.sort(),[s,d,bad,linked].sort());
 await val('finish_mail_picture_cleanup($1)',retired);
 await run('reset role');
 assert.equal(await val('(select count(*) from private.mail_picture_sets)'),0);
 console.log('PASS isolated SQL: draft, account isolation, immutable jobs, attachment links, rollback, revocation, cleanup');
}catch(e){console.error(e.message,e.detail,e.position,e.where,e.stack?.slice(0,380));process.exitCode=1}
finally{await db.close()}
