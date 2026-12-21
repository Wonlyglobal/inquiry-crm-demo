// Run after the forward cursor commits. Never replay normal intake or sales side effects.
export async function recoverWebMail({db,client,connection,folder,uidValidity,last,deadline,parse}) {
  if (folder!=='INBOX' || connection.mailbox_kind!=='shared_inquiry' ||
      connection.email?.toLowerCase()!=='inquiry@wonlyglobal.com' ||
      !Number.isSafeInteger(last) || last<1 || !/^[1-9]\d*$/.test(uidValidity) ||
      String(client.mailbox.uidValidity)!==uidValidity || Date.now()+8000>=deadline) return;
  const first=Math.max(1,last-127);
  const {data,error}=await db.from('email_messages').select('uid')
    .eq('mailbox_connection_id',connection.id).eq('folder',folder).gte('uid',first).lte('uid',last);
  if(error)throw error;
  const known=new Set(data.map(row=>Number(row.uid)));
  const missing=Array.from({length:last-first+1},(_,i)=>first+i).filter(uid=>!known.has(uid));
  if(!missing.length)return;
  const candidates=[];
  // Drain FETCH before issuing another IMAP command. UID gaps may be expunged mail.
  for await(const item of client.fetch(missing.join(','),{uid:true,envelope:true,size:true},{uid:true})){
    const from=item.envelope?.from;
    if(missing.includes(item.uid) && from?.length===1 &&
       from[0].address?.toLowerCase()==='notify@web3forms.com' && item.size>0 && item.size<=512000)
      candidates.push(item.uid);
  }
  // Rotate to prevent a permanent conflict from starving other gaps.
  const offset=(Math.floor(Date.now()/60000)*4)%Math.max(candidates.length,1);
  for(const uid of candidates.slice(offset).concat(candidates.slice(0,offset)).slice(0,4)){
    if(Date.now()+6000>=deadline || String(client.mailbox.uidValidity)!==uidValidity)break;
    const msg=await client.fetchOne(String(uid),{uid:true,source:true,envelope:true},{uid:true});
    if(msg?.uid!==uid || !msg.source || String(client.mailbox.uidValidity)!==uidValidity)continue;
    const row=await parse(msg);
    if(!row || row.uid!==uid || row.sender_email!=='notify@web3forms.com' ||
       !/^form_version[ \t]*:[ \t]*p7_1[ \t]*\r?$/im.test(row.body_text))continue;
    const result=await db.rpc('recover_web_receipt',{item:row,epoch:uidValidity});
    if(result.error)throw result.error;
    if(result.data!=='linked' && result.data!=='duplicate')console.error('Website mail gap requires review');
  }
}
