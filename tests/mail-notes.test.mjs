import test from 'node:test';
import assert from 'node:assert/strict';
import {repeatedSignature,withSignature} from '../assets/mail-notes.mjs';
const address='person@example.org';
const signature=`Example Person
Sales | WONLY GROUP
WhatsApp: +86 123456789 · Email: person@example.org
www.wonlyglobal.com
Add: Example, China
Wonly Security Technology Holding CO.,LTD
If you'd prefer not to hear from us, just reply "unsubscribe" and we'll remove you immediately.`;
test('require consistent sender and two distinct outgoing messages',()=>{
 const rows=[1,2].map(message_id=>({message_id,body_text:'Hello\n'+signature}));
 assert.equal(repeatedSignature(rows,address),signature);
 assert.equal(repeatedSignature(rows,'other@example.org'),'');
 assert.equal(repeatedSignature([rows[0],rows[0]],address),'');
 assert.equal(repeatedSignature(rows.map(m=>({...m,body_text:m.body_text+'\nPrivate'})),address),'');
});
test('signature precedes quote without double signoff',()=>{
 const q='\n\n------------------ 原始邮件 ------------------\nHi';
 const body='Hello\n\nBest regards,\nSomeone\nWONLY International Sales Team\nwww.wonlyglobal.com'+q;
 const signed=withSignature(body,signature);
 assert.equal(signed,'Hello\n\n'+signature+q);
 assert.equal(withSignature(signed,signature),signed);
});
import {signatureContact} from '../assets/mail-notes.mjs';
test('same-name sales address is a contact only, not a change of sender',()=>{
 const sender='rep@wonlyglobal.com',alt='rep@sales.wonlyglobal.com';
 assert.equal(signatureContact('Email: '+alt,sender).contact,alt);
 assert.equal(signatureContact(sender,alt).contact,sender);
 assert.ok(signatureContact('other@sales.wonlyglobal.com',sender).error);
 assert.ok(signatureContact('rep@sales.wonlyglobal.com.example.org',sender).error);
});
