import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {monthlyDashboardRange,shiftMonth,bindDashboardMonth,shanghaiMonth} from '../assets/dashboard-month-period.mjs';
const now=new Date('2026-12-01T00:00:00Z');
test('historical months use full Beijing calendar months and calendar comparison, including leap years',()=>{
 const r=monthlyDashboardRange('2026-11',now);assert.equal(r.start.toISOString(),'2026-10-31T16:00:00.000Z');assert.equal(r.end.toISOString(),'2026-11-30T15:59:59.999Z');assert.equal(r.previousStart.toISOString(),'2026-09-30T16:00:00.000Z');assert.equal(r.previousEnd.toISOString(),'2026-10-31T15:59:59.999Z');
 assert.equal(monthlyDashboardRange('2024-02',now).end.toISOString(),'2024-02-29T15:59:59.999Z');assert.equal(shiftMonth('2026-01',-1),'2025-12');
 assert.equal(monthlyDashboardRange('2026-12',now).end.toISOString(),'2026-12-01T15:59:59.999Z');assert.equal(shanghaiMonth(new Date('2026-11-30T17:00:00Z')),'2026-12');
 for(const v of ['2026-13','2027-01','1999-12','2026-1',''])assert.equal(monthlyDashboardRange(v,now),null);
});
test('month picker changes existing dashboard once, navigates years and never selects a future month',()=>{
 const control=()=>({addEventListener(e,fn){this[e]=fn}}),input=control(),previous=control(),next=control(),chosen=[];const c=bindDashboardMonth({input,previous,next,onChange:m=>chosen.push(m),now:()=>now});assert.equal(input.value,'2026-12');assert.equal(next.disabled,true);previous.click();assert.equal(input.value,'2026-11');assert.equal(next.disabled,false);next.click();assert.equal(input.value,'2026-12');next.click();assert.deepEqual(chosen,['2026-11','2026-12']);input.value='2026-13';input.change();assert.equal(input.value,'2026-12');c.reset();assert.equal(input.value,'2026-12');
});
test('both entrypoints offer historical month controls and use the same range for charts and monthly mail observation',()=>{
 for(const f of ['index.html','grace.html']){const s=fs.readFileSync(new URL('../'+f,import.meta.url),'utf8');assert.match(s,/aria-label="历史月度总结"/);assert.match(s,/monthlyDashboardRange\(\$\("#dashboard-summary-month"\).value\)/);assert.match(s,/if\(emailMonth\)emailMonth.value=month/);assert.match(s,/历史月度按现有记录重算/);assert.match(s,/generated \? "已有资料" : "可直接生成"/);assert.doesNotMatch(s,/textContent = ready \? "可用于销售准备" : `\$\{blockers.length\} 项阻断`/)}
});
