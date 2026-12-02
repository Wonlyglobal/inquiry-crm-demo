import {followupSource} from './followup-summary-zh.mjs?v=20261201-recorded5';
export function inactivityReminder(inquiry,followups=[],days=30,now=Date.now()){
 const limit=Number(days);if(!Number.isInteger(limit)||limit<1||limit>365)return null;
 const stamps=followups.filter(f=>followupSource(f).kind==='manual').map(f=>Date.parse(f.created_at)).filter(n=>Number.isFinite(n)&&n<=now);
 const last=stamps.length?Math.max(...stamps):Date.parse(inquiry.assigned_at||inquiry.created_at||'');
 if(!Number.isFinite(last)||last>now)return null;
 const elapsed=Math.floor((now-last)/86400000);return {days:elapsed,limit,due:elapsed>=limit,basis:stamps.length?'最近手动跟进':'分配或建档时间'};
}
