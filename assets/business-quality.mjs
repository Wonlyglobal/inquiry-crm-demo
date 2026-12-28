// Same period and staff scope as sales_behavior_review. No new collection or personal rating writes.
const rules=[
 ['录入完整','missing','leads','公司、国家和联系方式齐全的新线索','补齐公司、国家和联系方式。'],
 ['线索联系','contacted','leads','有联系记录的新线索','核实线下联系，补记沟通结果。'],
 ['背调完整','filled','studied','背调中有企业类型和主营的公司','核对企业类型和主营业务来源。'],
 ['来信回复','answered','incoming','收到且期间内已回复的提醒','核对邮箱同步和其他渠道的回复。'],
 ['报价跟进','followed','quotes','报价后有后续联系的项目','确认报价反馈并安排下一次联系。']
];
export function quality(metrics={}){
 const axes=rules.map(([label,key,total,basis,action])=>{
  const d=metrics[total],n=key==='missing'?d-metrics[key]:metrics[key];
  const valid=Number.isSafeInteger(metrics[key])&&Number.isSafeInteger(d)&&d>0&&n>=0&&n<=d;
  return {label,basis,action,n,d,value:valid?n/d:null,counts:valid&&d>=3};
 });
 const usable=axes.filter(x=>x.counts);
 const weakest=usable.filter(x=>x.value<1).sort((a,b)=>a.value-b.value)[0];
 return {axes,used:usable.length,score:usable.length>=3?Math.round(100*usable.reduce((n,x)=>n+x.value,0)/usable.length):null,
  advice:weakest?weakest.action:usable.length<3?'先核对资料和邮箱同步情况。':'继续核对实际业务进展。'};
}
const safe=x=>String(x??'').replace(/[<>&"']/g,c=>'&#'+c.charCodeAt(0)+';');
export function qualityView(roster,people,person,choices){
 const rows=roster.filter(p=>!person||p.id===person);
 return '<div class="usage-wrap">'+choices+'</div><p>仅供业务复盘，独立于 CRM 使用分和 360 评价。展开查看每项的完成数和样本数。</p>'+
 '<details><summary>试算规则与数据范围</summary><p>每项至少 3 个样本才计入，至少 3 项才显示综合分。对计入项的完成率等权平均，乘 100 后四舍五入。缺失、分母为零或计数异常不计分。覆盖项可能不同，请逐项核对。</p><p>沿用所选北京时间区间和当前可见的正式销售人员。公司按背调对象去重，线索、来信提醒、报价项目分别按记录统计。区间末新收到的来信和新报价观察时间较短。负责人变化、未同步或线下沟通可能影响结果。</p></details>'+
 (rows.map(p=>{
  const q=quality(people[p.id]||{});
  return '<article class="review-card"><div class="review-tools"><strong>'+safe(p.name)+'</strong><b>'+(q.score===null?'样本不足':q.score+' 分')+'</b><span>计入 '+q.used+' / 5 项</span><button type="button" data-profile="'+safe(p.id)+'">个人画像</button></div><p>'+q.advice+'</p><details><summary>查看业务质量依据</summary>'+
   q.axes.map(a=>'<div class="review-line"><strong>'+a.label+'</strong><span>'+a.basis+'</span><span>'+(a.value==null?'无可用样本':a.n+' / '+a.d+' · '+(100*a.value).toFixed(1)+'%'+(a.counts?'':' · 仅展示'))+'</span></div>').join('')+'</details></article>';
 }).join('')||'<p>该时段没有可核对的业务员。</p>');
}
