// The cursor is a UID. The second argument requests returned fields only.
export function fetchByUid(client,start){
  // UID n:* can include the last existing message even when n is beyond it.
  // Leave the cursor unchanged. Mail arriving after SELECT is read next cycle.
  const next=client.mailbox?.uidNext;
  if(Number.isSafeInteger(next) && next>0 && start===next)return [];
  return client.fetch(`${start}:*`,{
    uid:true, source:{start:0,maxLength:12_000_000}, envelope:true,
    headers:['message-id','in-reply-to','references']
  },{uid:true});
}

export async function checkReceipts(db){
  const {error}=await db.rpc('wonly_p9_receipt_alerts');
  if(error)throw error;
}
