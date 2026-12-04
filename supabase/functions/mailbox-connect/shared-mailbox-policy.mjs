// Explicit project-owner approved shared inquiry sources, not arbitrary mailboxes.
export const SHARED_INQUIRY_ADDRESSES=['inquiry@wonlyglobal.com','wonlyglobal@wonly.net'];
export function canConfigureSharedMailbox(email,canManageOthers){return canManageOthers===true&&SHARED_INQUIRY_ADDRESSES.includes(String(email||'').trim().toLowerCase());}
