import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {upcomingVisits, visitGroups, visitPeriod} from '../assets/customer-visits.mjs';

test('visit periods use Beijing days, week starts Monday and future range includes 30 dates', () => {
  assert.deepEqual(visitPeriod('month', '2026-12-31T16:00:00Z'), {from_day: '2027-01-01', to_day: '2027-01-30'});
  assert.deepEqual(visitPeriod('week', '2026-12-06T15:59:59Z'), {from_day: '2026-11-30', to_day: '2026-12-06'});
  assert.deepEqual(visitPeriod('week', '2026-12-06T16:00:00Z'), {from_day: '2026-12-07', to_day: '2026-12-13'});
});

test('visit board breakdowns return the same drill-down records, including unknown source and same-name owners', () => {
  const rows = [
    {id: 'a', planned_at: '2026-12-12T08:00:00+08:00', status: 'scheduled', source: 'exhibition', country: '土耳其', owner_id: '1', owner_name: '陈某'},
    {id: 'b', actual_at: '2026-12-10T08:00:00+08:00', status: 'completed', source: 'exhibition', country: '土耳其', owner_id: '2', owner_name: '陈某'},
    {id: 'c', planned_at: '2026-12-12T08:00:00+08:00', status: 'cancelled', source: 'email'},
    {id: 'd', status: 'tentative', source: 'email'},
    {id: 'e', planned_at: '2026-12-13T08:00:00+08:00', status: 'tentative', country: '波兰'},
  ];
  const groups = visitGroups(rows, value => value === 'exhibition' ? '展会' : value);
  assert.deepEqual(groups.country.map(([name, group]) => [name, group.map(item => item.id)]), [
    ['土耳其', ['a', 'b']], ['波兰', ['e']],
  ]);
  assert.deepEqual(groups.source.map(([name, group]) => [name, group.map(item => item.id)]), [
    ['展会', ['a', 'b']], ['未填写', ['e']],
  ]);
  assert.equal(groups.owner.filter(([name]) => name === '陈某').length, 2);
  assert.deepEqual(upcomingVisits(rows, Date.parse('2026-12-12T00:00:00Z')).map(item => item.id), ['a', 'e']);
});

test('both CRM entries expose the visit tab and only allow scoped visit reads for read-only sessions', async () => {
  for (const entry of ['index.html', 'grace.html']) {
    const page = await readFile(new URL('../' + entry, import.meta.url), 'utf8');
    assert.match(page, /data-view="visits"/);
    assert.match(page, /views:\["customers","visits","inquiries","public-pool"\]/);
    assert.match(page, /mountCustomerVisits\(\$\("#customer-visits"\)/);
    assert.match(page, /"\/rest\/v1\/rpc\/customer_visit_workspace", "\/rest\/v1\/rpc\/customer_visit_details"/);
    assert.doesNotMatch(page, /\/rest\/v1\/rpc\/(save_customer_visit|sync_customer_visit_followup)/);
    assert.match(page, /"company-export-review","customer-visit-date-filter"\]\.includes\(event.target.id\)/);
  }
});
