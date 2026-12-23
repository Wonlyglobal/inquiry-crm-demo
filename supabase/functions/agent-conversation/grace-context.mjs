// Closed vocabulary for prior task objectives. No text, counts of
// inventory, client identifiers or model output can enter a later request.
const objectives=['','invite','arrange_demo','ask_requirements','confirm_fit','qualify','follow_up','review','compare','explain','localize','handle_objection','request_evidence','resolve_issue','summarize','propose_trial'];
export function objectiveIndex(v){
 return typeof v==='string'?Math.max(0,objectives.indexOf(v)):0;
}
export function objectiveCode(draft){
 const n=draft.sentences||0,g=draft.goal||0;
 if(!Number.isInteger(n)||n<0||n>9||!Number.isInteger(g)||g<0||g>=objectives.length)return 0;
 return (g*2+(draft.atMost?1:0))*10+n;
}
export function objectiveState(n){
 if(!Number.isInteger(n)||n<0||n>=20*objectives.length)return null;
 return {goal:Math.floor(n/20),sentences:n%10,atMost:Math.floor(n/10)%2===1};
}
export function inheritLimits(previous,draft,contract,q){
 draft.goal=previous?.goal||0;
 if(previous?.sentences&&!contract.sentences&&contract.sections?.length===1&&!contract.edit&&
    !/不限|取消.{0,5}(?:限制|句数)|扩写|重新开始|换个话题|自由发挥|改(?:成|为).{0,5}(段|行|条|版)|不再限制/.test(q)){
   contract.sentences=previous.sentences;
   contract.atMost=previous.atMost;
 }
 draft.sentences=contract.sentences||0;
 draft.atMost=!!contract.atMost;
}
export function objectiveLabel(n){return Number.isInteger(n)?objectives[n]||'':''}

// A deterministic check for two unambiguous cohorts. Keep units and
// chronological pairing, and calculate a difference from unrounded rates.
function quantity(v){
 if(/^\d{1,6}$/.test(v))return Number(v);
 const digits='零一二三四五六七八九',s=v.replace(/两/g,'二');
 if(s.length===1&&digits.includes(s))return digits.indexOf(s);
 const m=/^([一二三四五六七八九]?)十([一二三四五六七八九]?)$/.exec(s);
 if(m)return (m[1]?digits.indexOf(m[1]):1)*10+(m[2]?digits.indexOf(m[2]):0);
 return NaN;
}
export function cohortRates(text){
 if(typeof text!=='string'||text.length>320||!/(转化|留资|成交|回收|合格|到场|回复|完成|响应)率/.test(text)||
    /预计|预测|增长率|下降率|补录|剔除|去重|重复|其中有|原有|期初|跨期|累计|[^0-9]\d+\.\d|%|百分之|分别占|约\d|[减加乘除]|合计|折扣|不含|另有|英文|翻译|拟一|邮件|话术|审稿|对客|写一|建议|为什么|原因|策略|方案/.test(text))return null;
 text=text.replace(/^(?:两|二|2)个(?:时段|阶段|组别|批次|小组|渠道)/u,'');
 const amounts=[...text.matchAll(/(?<![\d零一二两三四五六七八九十百千万.])(\d{1,6}|[零一二两三四五六七八九十]{1,3})\s*(批|人|组|位|个|份|家|单|件|条|笔|次)/gu)];
 if(amounts.length!==4||new Set(amounts.map(a=>a[2])).size!==1)return null;
 const ordered=/分别|依次|各/.test(text.slice(0,amounts[0].index))&&/分别|依次/.test(text.slice(amounts[1].index,amounts[2].index));
 const individual=/(?:其中|有|完成|回复|成交|留资|到场|合格|转化|回收|响应)/;
 if(!ordered&&![0,2].every(i=>individual.test(text.slice(amounts[i].index,amounts[i+1].index))))return null;
 const ns=amounts.map(m=>quantity(m[1]));
 if(ns.some(n=>!Number.isSafeInteger(n)))return null;
 const [a,b,c,d]=ordered?[ns[0],ns[2],ns[1],ns[3]]:ns;
 if(!a||!c||b>a||d>c)return null;
 const fmt=x=>String(Number(x.toFixed(2)));
 const gap=d*a-b*c;
 const u=fmt(b*100/a),v=fmt(d*100/c),delta=fmt(Math.abs(gap)*100/(a*c));
 if(gap&&delta==='0')return null;
 const conclusion=gap===0?'两组比例相同。':(gap>0?'第二组':'第一组')+'更高，相差 '+delta+' 个百分点。';
 return conclusion+'按题中顺序，第一组 '+b+' ÷ '+a+' = '+u+'%，第二组 '+d+' ÷ '+c+' = '+v+'%。';
}
