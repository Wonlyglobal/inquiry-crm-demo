// Run with node tests/web-envelope-duplicate-sql.mjs /path/to/pglite/dist/index.js
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {pathToFileURL} from 'node:url';
const {PGlite}=await import(pathToFileURL(process.argv[2]));
const db=new PGlite();
try {
 await db.exec(`
  create schema private;
  create role service_role;
  create role anon;
  create role authenticated;
  create table public.inquiries(source text, original_message text);
  create table public.website_intake_attempts(event_key text primary key, status text, inquiry_id uuid, request_payload jsonb);
  grant select,insert,update on all tables in schema public to service_role;
 `);
 await db.exec(await readFile(new URL('../supabase/migrations/20261222121000_web_raw_duplicate.sql',import.meta.url),'utf8'));
 await db.exec('set role service_role');
 const insert=(body,source='website')=>db.query('insert into inquiries values ($1,$2)',[source,body]);
 for(const delivery of ['crm','email']){
  const id=randomUUID();
  const raw='form_version : p7_1\nsubmission_id : '+id+'\njourney_session : '+randomUUID();
  await db.query("insert into website_intake_attempts values($1,'completed',gen_random_uuid(),$2)",[id,{form_version:'p7_1',submission_id:id,delivery}]);
  for(const body of [raw,raw.replaceAll('\n','\r\n'),raw.toUpperCase()]){
   await assert.rejects(insert(body),err=>err.code==='23505'&&err.constraint==='web_envelope_receipt');
  }
  await insert(raw,'email');
  await insert(raw.replace(id,randomUUID()));
  await insert('Submission ID: '+id);
  await insert(raw.replace('p7_1','other'));
  await insert(null);
  await db.query("update website_intake_attempts set status='pending' where event_key=$1",[id]);
  await insert(raw);
 }
 assert.equal((await db.query('select count(*)::int n from inquiries')).rows[0].n,12);
 console.log('PASS duplicate envelope guard and unrelated paths');
}finally{await db.close()}
