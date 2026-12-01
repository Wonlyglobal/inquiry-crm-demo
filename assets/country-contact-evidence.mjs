// Phone numbering clues are not the company's location. Never reclassify a country from this output.
const plans=[['852','中国香港'],['971','阿联酋'],['44','英国编号体系'],['62','印度尼西亚'],['34','西班牙'],['48','波兰'],['86','中国']];
export function contactCountryEvidence(raw){
 const clues=[];for(const match of String(raw||'').matchAll(/(?:tel(?:ephone)?\.?|phone|mobile|whats\s*app|电话|手机)\s*[:：]?\s*((?:\+|00)\d[\d ()-]{6,22})/gi)){
  const digits=match[1].replace(/^00/,'').replace(/\D/g,'');if(digits.length<8||digits.length>15)continue;const plan=plans.find(([prefix])=>digits.startsWith(prefix));if(!plan||clues.some(c=>c.prefix===plan[0]))continue;clues.push({prefix:plan[0],label:plan[1],evidence:'+'+plan[0]+' 电话/WhatsApp区号',source:'https://www.itu.int/ITU-T/inr/nnp/index.html'});
 }
 return {clues,summary:clues.length?'号码线索：'+clues.map(c=>c.label+'（+'+c.prefix+'）').join('、')+'；公司所在地仍需核实':'未检出可用国际区号，需核对原文地址或公司资料'};
}
export function countryProducts(items){
 const products=new Map();for(const item of items){const labels=[...new Set(item.demand?.products?.length?item.demand.products:['产品待归类'])];for(const label of labels){if(!products.has(label))products.set(label,[]);const rows=products.get(label);if(!rows.some(r=>r.id===item.id&&r.kind===item.kind))rows.push(item)}}return [...products].map(([label,items])=>({label,items,count:items.length})).sort((a,b)=>b.count-a.count||a.label.localeCompare(b.label,'zh-CN'));
}
