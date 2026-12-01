import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {renderMailboxRankings} from '../assets/sales-mailbox-rankings.mjs';
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const source=html.slice(html.indexOf('function renderLeaderboard('),html.indexOf('function renderSalesAmountRankingEarly('));
const render=new Function('esc',source+';return renderLeaderboard;')(v=>String(v));
test('empty and all-zero sales rankings render a compact explanation without a table or rank',()=>{
 for(const records of [[],[{name:'A',value:0,change:null}]]){const out=render('成交额','won_amount',records,String);assert.doesNotMatch(out,/<table|rank-pill/);assert.match(out,/不生成全零排名/)}
 const out=render('成交额','won_amount',[{name:'A',value:12,change:null}],String);assert.match(out,/<table/);assert.match(out,/12/);
});
test('empty mailbox rankings have no empty tables and personal metrics remain accessible in collapsed detail',()=>{
 const out=renderMailboxRankings([],'2026-11');assert.match(out,/<details/);assert.match(out,/连接与同步状态/);assert.equal((out.match(/<table/g)||[]).length,1);assert.doesNotMatch(out,/rank-pill/);
});
test('missing costs and targets are not labelled as real zeros or completion; duplicate amount board removed',()=>{
 assert.match(html,/costEntries.length\?money\(cost,"CNY"\):"成本未录入"/);
 assert.match(html,/target>0\?ratio.toFixed\(1\)\+"%":"未设目标"/);
 assert.doesNotMatch(html,/renderLeaderboard\("成交额榜"/);
 assert.match(html,/activeTargets.length\?`<table>/);
});
