// The cursor is a UID. The second argument requests returned fields only.
export function fetchByUid(client,start){
  return client.fetch(`${start}:*`,{
    uid:true, source:{start:0,maxLength:12_000_000}, envelope:true,
    headers:['message-id','in-reply-to','references']
  },{uid:true});
}

export async function checkReceipts(db){
  const {error}=await db.rpc('wonly_p9_receipt_alerts');
  if(error)throw error;
}
