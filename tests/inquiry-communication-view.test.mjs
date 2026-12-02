import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
for(const file of ['index.html','grace.html'])test(file+' original and mail share one communication view without adding market mail access',()=>{
 const s=fs.readFileSync(new URL('../'+file,import.meta.url),'utf8'),a=s.indexOf('data-detail-section="summary"'),b=s.indexOf('data-detail-section="research"',a),view=s.slice(a,b);
 assert.match(view,/id="detail-source-material"/);assert.match(view,/id="detail-original-message"/);assert.match(view,/id="inquiry-mail-conversation"/);
 assert.equal((s.match(/id="inquiry-mail-conversation"/g)||[]).length,1);assert.match(s,/if\(name==="mail-conversation"\)name="summary"/);assert.match(s,/name === "summary"&&currentInquiry&&\["owner","sales_manager","sales"\]\.includes\(profile.role\)&&!crmReadOnly/);
});
