import { createHash } from 'node:crypto';
import { isProvider } from './p7.mjs';

// The notification PK arbitrates concurrent retries. Never overwrite read_at.
// Use the original RFC message identity across folder copies, with the stored
// message UUID as a fallback when there is no Message-ID.
function noticeId(recipient, inquiry, row) {
  const message = row.message_id?.trim();
  const key = ['customer_email_reply', recipient, inquiry,
    message ? 'rfc' : 'row', message || row.id];
  const bytes = createHash('sha256').update(JSON.stringify(key)).digest();
  bytes[6] = (bytes[6] & 15) | 128;
  bytes[8] = (bytes[8] & 63) | 128;
  const s = bytes.toString('hex');
  return [s.slice(0,8),s.slice(8,12),s.slice(12,16),s.slice(16,20),s.slice(20,32)].join('-');
}

export async function notifyReply(db, row, inquiry) {
  // The website intake path already sends its own new-inquiry notice.
  if (row.direction !== 'inbound' || isProvider(row)) return;
  const {data: managers, error} = await db.from('profiles').select('id')
    .eq('role','sales_manager').eq('active',true);
  if (error) throw error;
  const recipients = new Set((managers || []).map(m => m.id));
  if (inquiry.owner_id) {
    // The reminder trigger can already have notified the owner on message insert.
    const prior = await db.from('notifications').select('id')
      .eq('type','customer_email_reply').eq('inquiry_id',inquiry.id)
      .eq('recipient_id',inquiry.owner_id).like('body', '% · 邮件记录 ' + row.id).limit(1);
    if (prior.error) throw prior.error;
    if (prior.data?.length) recipients.delete(inquiry.owner_id);
    else recipients.add(inquiry.owner_id);
  }
  if (!recipients.size) return;
  const result = await db.from('notifications').upsert([...recipients].map(id => ({
    id: noticeId(id, inquiry.id, row), recipient_id: id, inquiry_id: inquiry.id,
    type:'customer_email_reply', title:'客户有新邮件回复',
    body: (row.sender_email || '') + ' · ' + (row.subject || inquiry.title)
  })), {onConflict:'id', ignoreDuplicates:true});
  if (result.error) throw result.error;
}
