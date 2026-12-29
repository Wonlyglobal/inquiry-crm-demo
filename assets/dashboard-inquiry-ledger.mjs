import {followupSummaryZh} from './followup-summary-zh.mjs?v=20261201-recorded5';
const make=(tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e};
export function receiptIndex(receipts=[]){const result=new Map();for(const row of receipts){const time=row.received_at&&Date.parse(row.received_at);if(!Number.isFinite(time))continue;const previous=result.get(row.inquiry_id);if(!previous||time<Date.parse(previous))result.set(row.inquiry_id,row.received_at)}return result}
export function ledgerItems(model){return (model.insights?.find(g=>g.origin==='官方询盘')?.records||[]).slice().sort((a,b)=>(Date.parse(b.receipt)||0)-(Date.parse(a.receipt)||0)||Number(b.no||0)-Number(a.no||0))}
const stamp=v=>v&&Number.isFinite(Date.parse(v))?Date.parse(v):null;
export function ledgerFollowup(item,{followups=[],followupError=false,mailStates=new Map(),now=Date.now()}={}){
 const history=followups.filter(f=>f.inquiry_id===item.id).slice().sort((a,b)=>(stamp(b.created_at)??-Infinity)-(stamp(a.created_at)??-Infinity)||String(b.id||'').localeCompare(String(a.id||'')));
 const pending=history.filter(f=>!f.completed_at&&stamp(f.next_follow_up_at)!==null).sort((a,b)=>stamp(a.next_follow_up_at)-stamp(b.next_follow_up_at));
 const next=['成交','丢单'].includes(item.status)?null:pending[0]?.next_follow_up_at||item.time||null;
 const mail=mailStates.get(item.id);
 return {history,latest:history[0]||null,followupError,mail,next,closed:['成交','丢单'].includes(item.status),overdue:stamp(next)!==null&&stamp(next)<now};
}
export function compactFollowup(item,context={}){
 const note=followupText(item,context);
 if(item.validity!=='pending')return note;
 return note==='尚未分配'?'已分拣 · 待确认有效性':'待确认有效性 · '+note;
}
function followupText(item,context){
 if(context.showCustomerDetails===false){
  if(context.followupError)return '跟进记录读取失败';
  const notes=(context.followups||[]).filter(f=>f.inquiry_id===item.id);
  if(notes.some(f=>followupSummaryZh(f).source.kind==='manual'))return '已记录手动跟进';
  if(notes.some(f=>followupSummaryZh(f).source.kind==='email'))return '有系统同步记录';
  return item.owner?'暂无手动跟进记录':'尚未分配';
 }
 const state=ledgerFollowup(item,context);
 if(state.followupError)return '跟进记录读取失败';
 if(state.mail?.lastReply&&['incoming','replied'].includes(state.mail.code))return state.mail.code==='incoming'?'已核实对客回复，客户再次来信待跟进':'已核实对客邮件回复';
 const manual=state.history.map(f=>followupSummaryZh(f)).find(s=>s.source.kind==='manual');
 if(manual)return '手动备注：'+(manual.text.length>90?manual.text.slice(0,90)+'…':manual.text);
 const synced=state.history.map(f=>followupSummaryZh(f)).filter(s=>s.source.kind==='email');
 if(synced.some(s=>s.text.includes('提及正在准备或计划提供报价')))return '系统邮件：准备报价，尚未确认已报价';
 const outbound=state.mail?.lastReply;
 // Customer requests and copied incoming emails are never evidence of a sales action.
 if(outbound&&state.mail.code==='replied')return '系统邮件：已回复；暂无手动备注';
 if(state.mail?.code==='incoming')return '系统邮件：已同步来信，回复记录待补齐';
 if(state.mail?.code==='sent_unverified')return '系统邮件：有发件，回复待核对';
 return item.owner?'暂无手动跟进备注':'尚未分配';
}
export function compactDemand(item){
 const summary=String(item.demand?.summary||'');
 const product=(item.demand?.products||[]).filter(p=>!p.includes('待')).join('、')||'未明确';
 const spanish=followupSummaryZh({source:'email_sync',content:item.original||''}).text;
 const quantity=summary.match(/(?:分项数量|数量)[：:]([^；。\n]+)/)?.[1]?.trim()||spanish.match(/需求数量[：:]([^；。\n]+)/)?.[1]?.trim();
 return {product,quantity:String(item.quantity||'').trim()||quantity||'未明确'};
}
export function renderInquiryLedger(host,{model,names,onInquiry=()=>{},followups=[],followupError=false,mailStates=new Map(),showCustomerDetails=true}){
 if(!host)return;host.replaceChildren();const rows=ledgerItems(model),head=make('div');head.className='action-chart-toolbar';head.append(make('h2','询盘跟进表'),make('strong',rows.length+'条'));host.append(head);
 const content=make('div'),pager=make('div');content.className='action-chart-table compact-inquiry-ledger';pager.className='action-chart-toolbar';host.append(content,pager);let page=0;const size=10;
 function draw(){content.replaceChildren();pager.replaceChildren();if(!rows.length){content.append(make('p','当前筛选无官方询盘'));return}const table=make('table'),thead=make('thead'),tr=make('tr');for(const text of ['跟进人','跟进情况','产品','数量'])tr.append(make('th',text));thead.append(tr);const tbody=make('tbody');for(const item of rows.slice(page*size,page*size+size)){const row=make('tr'),demand=compactDemand(item);for(const text of [names.get(item.owner)||'尚未分配',compactFollowup(item,{followups,followupError,mailStates,showCustomerDetails}),demand.product,demand.quantity])row.append(make('td',text));tbody.append(row)}table.append(thead,tbody);content.append(table);const prev=make('button','上一页'),next=make('button','下一页');prev.type=next.type='button';prev.className=next.className='table-action';prev.disabled=page===0;next.disabled=(page+1)*size>=rows.length;prev.onclick=()=>{page--;draw()};next.onclick=()=>{page++;draw()};pager.append(make('span','共'+rows.length+'条 · 第'+(page+1)+'/'+Math.ceil(rows.length/size)+'页'),prev,next)}draw();
}
