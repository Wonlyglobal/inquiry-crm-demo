import test from 'node:test';
import assert from 'node:assert/strict';
import {calendarDays,calendarToday} from '../assets/unified-followup-calendar.mjs';

test('month grid keeps a holiday, multi-day exhibition and completed task on the same Beijing date',()=>{
 const day=calendarToday(Date.parse('2026-12-24T16:00:00Z'));
 assert.equal(day,'2026-12-25');
 const events=[
  {kind:'exhibition',start:'2026-12-24',end:'2026-12-26'},
  {kind:'holiday',start:day},
  {kind:'followup',start:day,completed:true},
 ];
 const days=calendarDays('2026-12',events);
 assert.equal(days.length%7,0);
 assert.equal(days.filter(d=>d.inMonth).length,31);
 assert.deepEqual(days.find(d=>d.day===day).events,events);
 assert.equal(days.find(d=>d.day==='2026-12-27').events.length,0);
 assert.equal(calendarDays('2028-02',[]).filter(d=>d.inMonth).length,29);
});
