const OWN=/王力|WONLY|WANGLI|我司|本公司|我们公司/iu;
const FOREIGN=/竞品|客户的(?:公司|股票)|对手|别的公司|其他公司|另一家|比较|对比/iu;
const WHEN=/(?:什么时候|何时|哪年|哪一年|哪日|何年|哪天)(?:在[^？?，。]{1,18})?上市|上市(?:的)?(?:时间|日期|年份|是哪一年|是哪年|是哪天)|几几年上市|哪(?:一)?年.{0,8}成为上市公司/u;
const CODE=/股票代码|证券代码|上市代码|股票编号|股票.{0,5}(?:代码|编号)/u;
const EXCHANGE=/上市在哪|哪(?:家|个)交易所|什么交易所|哪个市场上市|交易所|上市地点|上市板块/u;
const FOUNDING=/成立(?:的)?(?:时间|日期|年份)|创立(?:的)?(?:时间|日期|年份)|(?:哪年|哪一年|何时|什么时候)(?:成立|创立)|成立于哪(?:一年|年)|(?:成立|创立)于\s*\d{4}\s*年.{0,12}(?:依据|出处|来源)/u;
const GENERIC_LISTING=/何时上市|何年上市|上市信息|上市情况|上市资料/u;
const FOLLOWUP=/^(?:那|它|这家公司|再告诉我|再查一下|再查|还有|股票代码|证券代码|上市时间|上市年份|交易所|后面帮我查一下它的)/u;

export function companyListingTurn(question,history=[]){
 const q=String(question||'').normalize('NFKC').trim();
 if(q.length>220||FOREIGN.test(q)||/翻译|撰写|起草|写一|介绍一下|(?:智能锁|门锁|门窗|产品|系列|新款|新品).{0,14}(?:什么时候|何时|哪年|哪一年).{0,4}上市/u.test(q))return null;
 const previous=String(history.at(-1)||'').replace(/^(?:画册检索|事实核对|公司资料)：/u,'');
 if(!OWN.test(q)&&(!FOLLOWUP.test(q)||!OWN.test(previous)||FOREIGN.test(previous)||!/上市|股票代码|成立|创立/u.test(previous)))return null;
 const asksListing=/上市|股票|证券代码|交易所|上市板块/u.test(q);
 const fields=[];
 if(FOUNDING.test(q))fields.push('founding');
 if(asksListing&&WHEN.test(q))fields.push('date');
 if(asksListing&&EXCHANGE.test(q)&&(!WHEN.test(q)||/哪(?:家|个)交易所|什么交易所|哪个市场|上市在哪|上市地点|上市板块|[、和及与，,]交易所/.test(q)))fields.push('exchange');
 if(CODE.test(q)||asksListing&&/(?:代码|编号)(?:是|也|呢|分别|和)/.test(q))fields.push('code');
 if(asksListing&&!fields.some(f=>f!=='founding')&&GENERIC_LISTING.test(q))fields.push('date','exchange','code');
 if(!fields.length)return null;
 const field=fields.length===1?fields[0]:fields.join('_and_');
 const labels={founding:'成立年份',date:'上市时间',exchange:'上市交易所',code:'股票代码'};
 return {field,fields,context:'公司资料：王力'+fields.map(f=>labels[f]).join('、')};
}

export function companyListingAnswer(turn,catalog){
 const fields=turn.fields||turn.field.split('_and_');
 const facts=(catalog?.facts||[]).filter(r=>r.catalog==='c2'&&Number.isInteger(r.page)&&r.page>0);
 const sources=new Set();
 const specs={
  founding:{topic:'founding',label:'成立年份',read:t=>t.match(/(?:成立|创立|始创)[于：:\s]*(\d{4})\s*年|\b[fF]ounded\s+(?:in\s+)?(\d{4})|\b(\d{4})\s*年.{0,8}(?:成立|创立)/u)?.slice(1).find(Boolean),format:v=>`王力创立于 ${v} 年。`},
  date:{topic:'listing',label:'上市时间',read:t=>t.match(/(\d{4}年\d{1,2}月\d{1,2}日|\d{4}年)(?=[^。]{0,45}上市)/u)?.[1],format:v=>`王力安防于 ${v} 上市。`},
  exchange:{topic:'listing',label:'上市交易所',read:t=>t.match(/(?:在|于)([^，。；]{2,30}交易所[^，。；]{0,12}?)上市/u)?.[1],format:v=>`王力安防在${v}上市。`},
  code:{topic:'listing',label:'股票代码',read:t=>t.match(/(?:股票|证券)代码\s*[：:]?\s*(\d{6})/u)?.[1],format:v=>`王力安防的股票代码是 ${v}。`},
 };
 const lines=fields.map(field=>{
  const spec=specs[field];
  if(!spec)return '';
  const matches=facts.filter(r=>r.topic===spec.topic).map(r=>({r,value:spec.read(String(r.zh||r.text||''))})).filter(x=>x.value);
  if(!matches.length)return `${spec.label}暂未找到可核对的资料。`;
  const authorities=new Set(matches.map(item=>item.value));
  // A year-only listing fact is compatible with the same full listing date.
  const values=[...authorities].sort((a,b)=>b.length-a.length);
  const agreement=values.every(v=>v===values[0]||(field==='date'&&values[0].startsWith(v)));
  for(const {r} of matches)sources.add('零售画册 PDF第'+r.page+'页');
  return agreement?spec.format(values[0]):`${spec.label}在资料中有不同记载，需核对原页。`;
 });
 return lines.filter(Boolean).join('\n')+(sources.size?'\n出处：'+[...sources].join('；')+'。':'');
}
