import test from 'node:test';
import assert from 'node:assert/strict';
import {publicPoolReleaseReview} from '../assets/public-pool-release-review.mjs';

test('long-idle review excludes fresh assignments and keeps protected cases explicit',()=>{
 const now=Date.parse('2026-12-08T15:00:00Z');
 const old={owner_id:'sales',status:'received',validity:'valid',created_at:'2026-10-01T00:00:00Z'};
 const rows=[
  {...old,id:'candidate'},
  {...old,id:'held',retained_until:'2026-12-08',next_follow_up_at:'2026-12-15T00:00:00Z'},
  {...old,id:'request',status:'negotiating'},
  {...old,id:'new-owner',assigned_at:'2026-12-01T00:00:00Z'},
  {...old,id:'recent-touch'},
  {...old,id:'won',status:'won'},
 ];
 const followups=[{inquiry_id:'recent-touch',created_at:'2026-12-07T00:00:00Z'},{inquiry_id:'new-owner',created_at:'2026-10-02T00:00:00Z'}];
 const requests=[{inquiry_id:'request',request_type:'release',status:'pending'}];
 const result=publicPoolReleaseReview(rows,followups,requests,{now});
 assert.deepEqual(result.map(row=>row.id),['candidate','held','request']);
 assert.deepEqual(result[0].protections,[]);
 assert.deepEqual(result[1].protections,['已批准保留至 2026-12-08','已有后续跟进计划']);
 assert.deepEqual(result[2].protections,['已报价或进入后续商机阶段','已有释放申请待审核']);
});
