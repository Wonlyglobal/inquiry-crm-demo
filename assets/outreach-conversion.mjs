export const dimensions={staff:'业务员',country:'国家 / 地区',product:'产品',language:'语言',source:'获客来源',channel:'发送方式',mailbox:'发件邮箱类型',template:'模板编号'};
export const escapeText=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const beijing=v=>v?new Date(Date.parse(v)+28800000).toISOString().slice(0,16).replace('T',' '):'—';
const pct=(n,d)=>d?(100*n/d).toFixed(1)+'%':'—';
const amount=r=>Object.entries(r.revenue||{}).sort().map(([unit,value])=>unit+' '+Number(value).toLocaleString('zh-CN',{maximumFractionDigits:2})).join(' · ')||'—';
const notes=[
 '按北京时间选取已同步开发信，后续结果统计至查询时。各指标独立统计，同项目的进展不能证明由邮件促成。',
 '按单一收件地址去重，多个邮箱可能属于同一客户。首次触达指该业务员在可查同步记录中首次向该地址发信。分组人数不能直接相加。',
 '直接回复须同邮箱、同一封邮件的回复标识、原收件地址一致且正文非空。剔除可识别的自动回复和退信，内容和意向仍需人工核对。分母为可核对的邮件。',
 '打开、点击的分母分别为可追踪邮件、有追踪链接的邮件。图片缓存、自动扫描和抄送可能产生互动。直接从阿里发信一般仅能同步往来。',
 '优先核对邮件或追踪记录绑定的商机，其次核对发信时该业务员已登记的指定或唯一同邮箱线索。关联冲突、已归档、转给其他人的项目不计进展。',
 '同项目归入所选范围内最早关联邮件的分组，仅计一次。转商机、已发报价、实际寄样、成交须在发信后。成交率按关联项目计算。',
 '送达率未知。只核对同一邮箱明确引用原信的退信，按失败回执中的收件地址、失败动作和 5 类状态码核实。其余候选需复查。没有退信也无法证明送达。',
 '语言与产品根据邮件关键词等估算。国家优先采用关联项目，来源优先采用线索。模板仅统计已记录编号，使用匿名代号。'
];
export function matrix(data){
 const money=data.role!=='marketing';
 const head=[dimensions[data.dimension],'发信','收件地址','首次触达','直接回复','回复率','回复地址','关联项目','转商机','已报价','已寄样','成交','成交率',...(money?['成交金额']:[]),
  '打开率','点击率','可追踪','打开过','有链接','点击过','可核对回复','有邮件标识','已核实退信','地址问题','策略拒收','其他失败','待核退信','送达率','关联线索','直接关联封数','经线索关联封数','未关联项目封数','多人或地址不明','内容识别'];
 const row=r=>[r.label,r.sent,r.contacts,r.first_contacts,r.matchable?r.replies:'—',pct(r.replies,r.matchable),r.matchable?r.responders:'—',r.projects,r.converted,r.quoted,r.sampled,r.won,pct(r.won,r.projects),...(money?[amount(r)]:[]),
  pct(r.opened,r.tracked),pct(r.clicked,r.linked),r.tracked,r.tracked?r.opened:'—',r.linked,r.linked?r.clicked:'—',r.matchable,r.identifiable,r.failed,r.bad_address,r.rejected,r.failed-r.bad_address-r.rejected,r.bounces-r.failed,'未知',r.leads,r.explicit_links,r.lead_links,r.unlinked,r.multi,r.inferred];
 return [head,row({...data.totals,label:'合计'}),...data.rows.map(row)];
}
export function conversionBook(lib,data,filters){
 const u=lib.utils,book=u.book_new(),rows=matrix(data);
 const sheet=u.aoa_to_sheet(rows);
 sheet['!cols']=rows[0].map((h,i)=>({wch:i===0||h==='成交金额'?34:20}));
 u.book_append_sheet(book,sheet,'开发信转化');
 const explain=u.aoa_to_sheet([['发送区间',filters.start_day+' 至 '+filters.end_day],['人员范围',filters.historical?'期间实际发信人':'当前在岗'],['业务员',data.person_name||(filters.person?'所选人员':'全部授权人员')],['结果截至',beijing(data.at)+' 北京时间'],['导出人',data.actor],['审计编号',data.ref],...notes.map((x,i)=>['口径 '+(i+1),x])]);
 explain['!cols']=[{wch:20},{wch:155}];
 u.book_append_sheet(book,explain,'统计口径');
 return book;
}
const esc=escapeText;
function display(data){
 const r=data.totals;
 if(!r.sent)return '<p>没有可导出的开发信记录。请检查日期和邮箱同步情况。</p>';
 const [head,...rows]=matrix(data);
 const kpis=[['收件地址',r.contacts,'首次触达 '+r.first_contacts+' 个'],['直接回复',r.matchable?r.replies+' 封':'—','可核对 '+r.matchable+' 封 · '+pct(r.replies,r.matchable)],['关联项目',r.projects,'发信后转商机 '+r.converted+' 个'],['后续成交',r.won,'成交率 '+pct(r.won,r.projects)]];
 return `<div class="sc-kpis">${kpis.map(([k,v,n])=>`<div>${k}<strong>${esc(v)}</strong><small>${esc(n)}</small></div>`).join('')}</div>
 <div class="sc-progress">${[['报价',r.quoted],['寄样',r.sampled],['成交',r.won]].map(([k,n])=>`<div><span>${k}　${esc(n)} / ${esc(r.projects)} 个项目</span><progress aria-label="${k}项目占比" max="${esc(r.projects||1)}" value="${esc(n)}"></progress></div>`).join('')}</div>
 <p>直接关联 ${esc(r.explicit_links)} 封，经线索关联 ${esc(r.lead_links)} 封，未关联项目 ${esc(r.unlinked)} 封。${data.role!=='marketing'?'已记录成交金额　'+esc(amount(r)):''}</p>
 <div class="ob-scroll" tabindex="0" role="region" aria-label="转化明细，可横向滚动"><table><thead><tr>${head.map(h=>'<th scope="col">'+h+'</th>').join('')}</tr></thead>
 <tbody>${rows.map(([label,...v])=>`<tr><th scope="row">${esc(label)}</th>${v.map(x=>'<td>'+esc(x)+'</td>').join('')}</tr>`).join('')}</tbody></table></div>
 <div class="sc-delivery"><b>送达率未知</b>　有邮件标识 ${esc(r.identifiable)} / ${esc(r.sent)} 封，核实退信 ${esc(r.failed)} 封，待核实 ${r.bounces-r.failed} 封。没有退信不能证明送达。</div>
 <details><summary>查看关联依据与统计口径</summary>${notes.map(n=>'<p>'+n+'</p>').join('')}</details>`;
}
export function mountConversion(root,client,loadXlsx,filters,role,sent){
 root.innerHTML=`<div class="ob-between"><h2>开发信转化</h2><div class="sc-actions"><select aria-label="转化分组">${Object.entries(dimensions).map(([k,v])=>`<option value="${k}">按${v}</option>`).join('')}</select><button type="button" data-export>导出转化 Excel</button></div></div>
 <p>${notes[0]}</p><div data-report></div><small role="status"></small><button type="button" data-retry hidden>重试</button>`;
 const find=s=>root.querySelector(s),select=find('select'),download=find('[data-export]'),retry=find('[data-retry]'),report=find('[data-report]'),status=find('small[role]');
 async function query(operation){
  const dimension=select.value;
  if(select.disabled)return;
  select.disabled=download.disabled=retry.disabled=true;retry.hidden=true;
  if(operation==='read')report.replaceChildren();
  status.textContent=operation==='read'?'正在核对回复和项目进展…':'正在核对导出权限…';
  try{
   const {data,error}=await client.rpc('outreach_conversion',{...filters,dimension,operation});
   if(!root.isConnected)return;
   if(error||data?.role!==role||data?.dimension!==dimension||!Array.isArray(data.rows))throw Error();
   if(data.totals.sent!==sent){report.replaceChildren();status.textContent='数据已变化，请在顶部重新查询。';return}
   report.innerHTML=display(data);download.disabled=!sent;
   if(operation==='xlsx'){
    const lib=await loadXlsx();
    if(!root.isConnected)return;
    lib.writeFile(conversionBook(lib,data,filters),'开发信转化_'+dimensions[dimension].replace(' / ','_')+'_'+filters.start_day+'_'+filters.end_day+'.xlsx');
   }
   status.textContent=(operation==='xlsx'?'已导出 · ':'')+'结果截至 '+beijing(data.at)+' 北京时间';
  }catch{
   status.textContent=operation==='read'?'转化查询失败，请检查权限或重试。':'导出失败，请核对权限后重新导出。';
   retry.hidden=operation!=='read';download.disabled=!report.children.length||!sent;
  }finally{select.disabled=retry.disabled=false}
 }
 select.onchange=retry.onclick=()=>query('read');
 download.onclick=()=>query('xlsx');
 query('read');
}
export async function showLetterResult(slot,client,args){
 slot.textContent='正在核对这封信的后续回复…';
 try{
  const {data,error}=await client.rpc('outreach_letter_result',args);
  if(error||!data)throw Error();
  slot.textContent=(data.matchable?(data.reply?'已找到直接回复，需核对内容。':'暂未发现符合条件的直接回复。'):'多人或缺少标识，无法核对直接回复。')+(data.failure?'已匹配失败回执。':data.bounce?'发现退信候选，请核实。':'')+' 改写建议仅供复盘。';
 }catch{slot.textContent='后续回复暂时无法核对，请重新打开原文。'}
}
