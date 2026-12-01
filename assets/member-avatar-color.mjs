// Stable per-account fallback; no storage writes or photo processing.
export function memberAvatarColor(member={}){const key=String(member?.id||member?.email||member?.full_name||'member').trim().toLowerCase();let hash=2166136261;for(const c of key){hash^=c.codePointAt(0);hash=Math.imul(hash,16777619)>>>0}return `hsl(${hash%360} ${45+(hash%16)}% 28%)`;}
