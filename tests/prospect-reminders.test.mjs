import test from 'node:test';import assert from 'node:assert/strict';import {reminderHref,reminderRows,mountProspectReminders} from '../assets/prospect-reminders.mjs';
test('prospects open personal lead and converted reminders open opportunity',()=>{assert.equal(reminderHref({id:'a'}),'/sales-leads.html?lead=a#lead-details');assert.equal(reminderHref({id:'a',inquiry_id:'b'}),'/#inquiry/b')});
test('reminder display escapes customer facts and retains due time',()=>{const html=reminderRows([{id:'a',company:'<script>x</script>',next_action:'<img>',next_due_at:'2026-11-19T08:00:00Z',overdue:true}]);assert.doesNotMatch(html,/<script>|<img>/);assert.match(html,/&lt;script&gt;/);assert.match(html,/逾期/);assert.match(html,/16:00:00/)});

test('converted reminders retain a path to complete the original action',()=>{const html=reminderRows([{id:'lead',inquiry_id:'inquiry',next_due_at:'2026-11-19T08:00:00Z'}]);assert.match(html,/更新跟进安排/);assert.match(html,/lead=lead/);assert.match(html,/#inquiry\/inquiry/)});

function fixture(){const nodes=new Map();return {innerHTML:'',querySelector(selector){if(!nodes.has(selector))nodes.set(selector,{value:'',onclick:null,onchange:null});return nodes.get(selector)}}}
const tick=()=>new Promise(resolve=>setImmediate(resolve));
test('phase and time controls reload with independent parameters and counts',async()=>{const host=fixture(),calls=[];const ui=mountProspectReminders(host,{rpc:async args=>{calls.push(args);return {items:[],total:args.target_phase==='opportunity'?2:1}}});await ui.refresh();assert.match(host.innerHTML,/共 1 条/);host.querySelector('[data-reminder-phase]').onchange({target:{value:'opportunity'}});await tick();assert.equal(calls.at(-1).target_phase,'opportunity');assert.match(host.innerHTML,/共 2 条/);host.querySelector('[data-reminder-range]').onchange({target:{value:'week'}});await tick();assert.equal(calls.at(-1).target_range,'week');assert.equal(calls.at(-1).page_offset,0)});
test('late replies cannot replace a newer filter or a cancelled view',async()=>{const host=fixture(),pending=[];const ui=mountProspectReminders(host,{rpc:()=>new Promise(resolve=>pending.push(resolve))});const first=ui.refresh(),second=ui.refresh();pending[1]({items:[],total:2});await second;pending[0]({items:[],total:1});await first;assert.match(host.innerHTML,/共 2 条/);const third=ui.refresh();ui.cancel();host.innerHTML='another view';pending[2]({items:[],total:3});await third;assert.equal(host.innerHTML,'another view')});
test('failed reads show retry instead of an empty successful schedule',async()=>{const host=fixture();let fail=true;const ui=mountProspectReminders(host,{rpc:async()=>{if(fail)throw Error('offline');return {items:[],total:0}}});await ui.refresh();assert.match(host.innerHTML,/读取失败/);assert.doesNotMatch(host.innerHTML,/共 0 条/);fail=false;host.querySelector('button').onclick();await tick();assert.match(host.innerHTML,/共 0 条/)});

test('daily reminder prioritizes overdue tasks across both phases and preserves full totals',async()=>{
 const {dailyFollowupSummary}=await import('../assets/prospect-reminders.mjs');
 const due={id:'due',next_due_at:'2026-12-08T09:00:00Z'};
 const overdue={id:'overdue',next_due_at:'2026-12-07T09:00:00Z',overdue:true};
 const result=dailyFollowupSummary([{total:12,items:[due]},{total:3,items:[overdue]}],1);
 assert.deepEqual(result,{total:15,items:[overdue]});
});
