// Run after the forward cursor commits. Never replay normal intake or sales side effects.
export async function recoverWebMail({db,client,connection,folder,uidValidity,last,deadline,parse,report=()=>{}}) {
  if (folder!=='INBOX' || connection.mailbox_kind!=='shared_inquiry' ||
      connection.email?.toLowerCase()!=='inquiry@wonlyglobal.com' ||
      !Number.isSafeInteger(last) || last<1 || !/^[1-9]\d*$/.test(uidValidity) ||
      String(client.mailbox.uidValidity)!==uidValidity || Date.now()+8000>=deadline) return;
  report('scan');
  const first=Math.max(1,last-127);
  const {data,error}=await db.from('email_messages').select('uid')
    .eq('mailbox_connection_id',connection.id).eq('folder',folder).gte('uid',first).lte('uid',last);
  if(error)throw error;
  const known=new Set(data.map(row=>Number(row.uid)));
  const missing=Array.from({length:last-first+1},(_,i)=>first+i).filter(uid=>!known.has(uid));
  report('missing'+missing.length);
  if(!missing.length)return;
  const candidates=[];
  let visible=0,providers=0;
  // Drain FETCH before issuing another IMAP command. UID gaps may be expunged mail.
  for await(const item of client.fetch(missing.join(','),{uid:true,envelope:true,size:true},{uid:true})){
    visible++;
    const from=item.envelope?.from;
    if(from?.[0]?.address?.toLowerCase()==='notify@web3forms.com')providers++;
    if(missing.includes(item.uid) && from?.length===1 &&
       from[0].address?.toLowerCase()==='notify@web3forms.com' && item.size>0 && item.size<=512000)
      candidates.push(item.uid);
  }
  report('visible'+visible+'providers'+providers+'eligible'+candidates.length);
  // Rotate to prevent a permanent conflict from starving other gaps.
  const offset=(Math.floor(Date.now()/60000)*4)%Math.max(candidates.length,1);
  for(const uid of candidates.slice(offset).concat(candidates.slice(0,offset)).slice(0,4)){
    if(Date.now()+6000>=deadline || String(client.mailbox.uidValidity)!==uidValidity)break;
    try{
      report('fetch');
      const msg=await client.fetchOne(String(uid),{uid:true,source:true,envelope:true},{uid:true});
      if(msg?.uid!==uid || !msg.source || String(client.mailbox.uidValidity)!==uidValidity)continue;
      report('parse');
      const row=await parse(msg);
      report(!row?'filtered':row.sender_email!=='notify@web3forms.com'?'sender':'body');
      if(!row || row.uid!==uid || row.sender_email!=='notify@web3forms.com' ||
         !/^form_version[ \t]*:[ \t]*p7_1[ \t]*\r?$/im.test(row.body_text))continue;
      report('rpc');
      const result=await db.rpc('recover_web_receipt',{item:row,epoch:uidValidity});
      if(result.error)throw result.error;
      report(result.data==='linked'?'linked':result.data==='duplicate'?'duplicate':'review');
      if(result.data!=='linked' && result.data!=='duplicate')console.error('Website mail gap requires review');
    }catch(error){
      report(/^[A-Z0-9]{5,9}$/.test(error?.code)?error.code:'error');
      console.error('Website receipt candidate failed; retry next cycle');
    }
  }
}
