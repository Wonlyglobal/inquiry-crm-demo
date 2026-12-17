import {companyExportXlsx} from './company-export-workbook.mjs?v=20261217-number25';
const exportErrorMessage=error=>/请求超时|statement timeout/i.test(error.message)
 ?'导出请求超时。请先刷新导出记录，确认是否已生成申请，再尝试提交。'
 :error.message;
const labels={customers:'客户公司',contacts:'联系人',opportunities:'商机',followups:'跟进记录',quotations:'报价',leads:'客户线索'};
const exportEventLabels={requested:'提交申请',auto_authorized:'按授权自动通过',direct_authorized:'直接导出授权',previewed:'核对快照',approve:'人工批准',reject:'驳回',revoke:'撤回',downloaded:'领取文件'};
const states={pending:'待李铧燕审批',approved:'已批准',rejected:'已驳回',revoked:'已撤回',consumed:'已领取'};
function exportExpired(request,now=Date.now()){
 const elapsed=value=>value!=null&&Date.parse(value)<=now;
 return elapsed(request.expires_at)||(request.status==='approved'&&elapsed(request.download_expires_at));
}
export function exportDateRange(period,now=new Date()){
 const parts=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);
 const dates=Object.fromEntries(parts.map(({type,value})=>[type,Number(value)]));
 const {year,month,day}=dates;
 const iso=(m,d)=>new Date(Date.UTC(year,m-1,d)).toISOString().slice(0,10);
 if(period==='month')return [iso(month,1),iso(month,day)];
 if(period==='previous')return [iso(month-1,1),iso(month,0)];
 if(period==='week')return [iso(month,day-6),iso(month,day)];
 return ['', ''];
}
export function exportDisplayTime(value){if(!value)return '时间待补充';const d=new Date(value);return Number.isFinite(+d)?new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}).format(d)+'（北京时间）':'时间待核对'}
export async function mountCompanyExportButton({client,anchor,openModal,escapeHtml:esc,saveFile}){
 if(!anchor)return;document.getElementById('company-export-open')?.remove();
 const call=async(action,args={})=>{const {data,error}=await client.rpc('company_export_workspace',{action,args});if(error)throw Error(error.message||'导出服务暂不可用');return data};
 let initial;try{initial=await call('list')}catch{return}
 if(!initial?.enabled)return;
 const button=document.createElement('button');button.id='company-export-open';button.type='button';button.className=anchor.classList.contains('hidden')?'ghost hidden':'ghost';button.textContent='全范围导出 / 审批';anchor.parentElement.insertBefore(button,anchor);
 let readyFile=null,downloadRequested=false;
 const saveWorkbook=(file,format)=>{
  if(!file?.records&&(typeof file?.csv!=='string'||!file.csv.trim()))throw Error('导出服务未返回数据，请联系管理员核对领取记录。');
  const bytes=companyExportXlsx(file.records?file:file.csv,format);
  if(!bytes.byteLength)throw Error('Excel 生成失败，请联系管理员核对领取记录。');
  const blob=new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
  if(readyFile)URL.revokeObjectURL(readyFile.url);
  downloadRequested=false;
  readyFile={filename:file.filename.replace(/\.csv$/i,'.xlsx'),url:URL.createObjectURL(blob)};
 };
 const showReady=()=>{
  const host=document.getElementById('company-export-message');
  if(!readyFile||!host)return;
  host.textContent=downloadRequested?'已请求浏览器下载。请在下载列表查看，未出现文件时可重新下载。 ':'Excel 已生成。 ';
  const link=document.createElement('a');
  link.href=readyFile.url;
  link.download=readyFile.filename;
  link.className='primary';
  link.textContent=downloadRequested?'重新下载 Excel':'下载 Excel';
  link.onclick=()=>{downloadRequested=true;host.firstChild.textContent='已请求浏览器下载。请在下载列表查看，未出现文件时可重新下载。 ';link.textContent='重新下载 Excel';};
  host.appendChild(link);
  if(!downloadRequested)link.click();
 };
 const counts=x=>Object.entries(x||{}).map(([k,n])=>`${labels[k]||k} ${n}`).join(' · ');
 async function show(){
  openModal('客户全范围导出','<p role="status">正在读取授权和导出记录…</p>');
  let data;try{data=await call('list')}catch(e){openModal('客户全范围导出',`<p role="alert">${esc(e.message)}</p><p id="company-export-message" role="status"></p>`);showReady();return}
  if(!data.enabled){openModal('客户全范围导出','<p>当前授权已撤销。</p>');return}
  const authorization=data.direct?'当前账号已获直接导出授权，无需审批；导出仍逐次留痕。':data.auto_approve?'本账号的新申请按项目负责人授权自动通过，10分钟内可领取一次，逐次记录用途和领取情况。':'指定李铧燕审批后10分钟内可领取一次。';
  const records=data.requests.map(r=>{
   const expired=exportExpired(r);
   const active=!r.authorization_changed&&!expired;
   return `
   <article class="import-history-card">
    <div class="import-history-file">
     <span class="import-history-icon" aria-hidden="true">XLSX</span>
     <div><div class="import-history-name">${esc(r.purpose||'客户导出')}</div>
      <div class="import-history-meta">${esc(r.id.slice(0,8))} · ${esc(exportDisplayTime(r.created_at))}</div>
     </div>
    </div>
    <div class="import-history-foot">
     <div class="import-history-counts"><span>${esc(expired&&['pending','approved'].includes(r.status)?'已过期，请重新申请':r.authorization_changed&&['pending','approved'].includes(r.status)?'授权已更新，请重新申请':r.auto_approved&&r.status==='approved'?'自动通过 · 可下载':r.direct_download&&r.status==='approved'?'可下载':states[r.status]||r.status)}</span></div>
     <div class="import-history-actions">${active&&r.can_approve&&r.status==='pending'?`<button class="ghost" data-preview="${esc(r.id)}">核对并审批</button>`:''}${active&&r.can_download&&r.status==='approved'?`<button type="button" class="primary" data-download="${esc(r.id)}">下载 Excel</button>`:''}${!expired&&['pending','approved'].includes(r.status)?'已过期，请重新申请':r.authorization_changed&&['pending','approved'].includes(r.status)?`<button class="ghost" data-revoke="${esc(r.id)}">撤回</button>`:''}</div>
    </div>
    <p data-claim-status role="status"></p>
    <p class="company-export-range">${esc(r.date_from||'全历史')} — ${esc(r.date_to||'至今')} · ${esc(counts(r.counts))}</p>
    <details><summary>查看处理记录</summary>${(r.events||[]).map(e=>`<p>${esc(exportDisplayTime(e.at))} · ${esc(e.actor||'系统')} · ${esc(exportEventLabels[e.action]||e.action)}<br>${esc(e.reason)}</p>`).join('')}</details>
   </article>`;
  }).join('');
  openModal('客户全范围导出',`
   <section id="company-export-workbench">
    <label>下载格式<select class="input" id="export-layout"><option value="customer">CRM客户导入模板（25 列）</option><option value="detail">国际工程管控表（含跟进与报价）</option></select></label>
    <p>客户导入和导出共用 25 列表头。A 列为商机编号，新增时留空。B 列公司名称，C 列合作方所在城市，D 列工程名称。需要城市时请勾选「客户公司」。P 列填写项目状态，O 列自动匹配类型。Q 列签约期限仅在 Excel 中使用，不回写。A、C 列及 R–V 列仅供核对，回导时忽略。来源渠道、渠道明细和需求摘要在最后三列。需要跟进、报价时请选择工程表。仅有跟进或报价时自动使用工程表。每次只能领取一种格式。</p>
    <div id="company-export-message" role="status"></div>
    ${data.requester?`
     <form id="company-export-request" class="import-history-card">
      <p class="company-export-authorization">${authorization}</p>
      ${data.reviewed_projects?'<label><input type="checkbox" name="reviewed"> 仅导出 12 月 15 日核对的 149 条工程商机及其跟进</label>':''}
      <fieldset><legend>导出类别</legend><button type="button" class="ghost" data-check-projects>数据核对 · 仅选商机（25 列）</button><div class="company-export-options">${Object.entries(labels).map(([key,name])=>`<label><input type="checkbox" name="kind" value="${key}" checked>${name}</label>`).join('')}</div></fieldset>
      <div class="company-export-periods">
       <span>日期范围（北京时间）</span>
       <div class="import-history-actions">
        <button type="button" class="ghost" data-export-period="month">本月截至今天</button>
        <button type="button" class="ghost" data-export-period="previous">上月</button>
        <button type="button" class="ghost" data-export-period="week">最近 7 天</button>
        <button type="button" class="ghost" data-export-period="clear">清空日期</button>
       </div>
      </div>
      <div class="company-export-dates">
       <label>开始日期<input class="input" type="date" name="from"></label>
       <label>结束日期<input class="input" type="date" name="to"></label>
      </div>
      <label>导出用途<select name="reason" class="input" required>
       <option value="">请选择用途</option>
       <option>客户跟进核对</option>
       <option>业务交接</option>
       <option>经营分析</option>
       <option>数据核对</option>
       <option value="other">其他</option>
      </select></label>
      <label data-export-other hidden>具体用途<textarea name="otherReason" class="input" maxlength="1000" disabled></textarea></label>
      <details><summary>导出范围与权限</summary><p>选择工程表时，Excel 含一张「国际工程管控表」，按项目或商机逐条展示，保留无商机的线索和客户。未知合同字段留空。</p><p>日期按北京时间。线索按录入日期，其余按创建日期。日期留空为全历史。不含测试、回收站、银行证件密钥专用字段、附件及原邮件。导出前请核对跟进文本中的敏感内容。</p></details>
      <button type="submit" class="primary">${data.direct?'直接导出':data.auto_approve?'申请导出（自动通过）':'申请导出'}</button><p role="status"></p>
     </form>`:''}
    <div class="company-export-history-head"><h3>导出记录</h3><button type="button" class="ghost" id="company-export-refresh">刷新记录</button></div>
    <div class="company-export-history">${records||'<p>暂无导出记录</p>'}</div>
   </section>`);
  document.getElementById('company-export-refresh').onclick=()=>show();
  const form=document.getElementById('company-export-request');
  if(form){
   const purpose=form.elements.namedItem('reason');
   const other=form.elements.namedItem('otherReason');
   purpose.onchange=()=>{
    const custom=purpose.value==='other';
    other.closest('label').hidden=!custom;
    other.disabled=!custom;
    other.required=custom;
    if(custom)other.focus();
   };
   form.querySelector('[data-check-projects]').onclick=()=>{
    for(const box of form.querySelectorAll('[name=kind]'))box.checked=box.value==='opportunities';
    document.getElementById('export-layout').value='customer';
    purpose.value='数据核对';
    purpose.onchange();
   };
   const reviewed=form.elements.namedItem('reviewed');
   if(reviewed)reviewed.onchange=()=>{
    const layout=document.getElementById('export-layout');
    if(layout){layout.disabled=reviewed.checked;if(reviewed.checked)layout.value='detail';}
    for(const el of form.querySelectorAll('fieldset,.company-export-periods,[name=from],[name=to]')){
     const block=el.closest('label')||el;
     block.style.display=reviewed.checked?'none':'';
     if('disabled' in el)el.disabled=reviewed.checked;
    }
   };
   const from=form.elements.namedItem('from');
   const to=form.elements.namedItem('to');
   const updateDateValidity=()=>to.setCustomValidity(from.value&&to.value&&from.value>to.value?'结束日期不能早于开始日期。':'');
   from.oninput=to.oninput=updateDateValidity;
   for(const preset of form.querySelectorAll('[data-export-period]'))preset.onclick=()=>{
    [from.value,to.value]=exportDateRange(preset.dataset.exportPeriod);
    updateDateValidity();
   };
  }
  if(form)form.onsubmit=async event=>{
   event.preventDefault();
   const button=form.querySelector('button[type=submit]');
   const status=form.querySelector('[role=status]');
   button.disabled=true;
   status.textContent='正在处理导出申请…';
   let created;
   try{
    const fields=new FormData(form);
    const purpose=fields.get('reason');
    const reason=purpose==='other'?fields.get('otherReason'):purpose;
    const layout=fields.get('reviewed')?'detail':document.getElementById('export-layout')?.value||'customer';
    created=await call('request',fields.get('reviewed')
      ?{categories:['opportunities','followups'],reviewed_projects:true,reason}
      :{categories:fields.getAll('kind'),from:fields.get('from'),to:fields.get('to'),reason});
    if(created.direct){
     status.textContent='申请已生成，正在生成 Excel，请稍候。';
     const file=await call('download',{id:created.id,format:'xlsx_snapshot'});
     saveWorkbook(file,layout);
     showReady();
    }
    await show();
   }catch(error){
    status.textContent=created?.direct
     ?`申请 ${created.id.slice(0,8)} 已生成。Excel 生成或下载出错：${error.message}。请刷新导出记录后查看该申请。`
     :exportErrorMessage(error);
    button.disabled=false;
   }
  };
  for(const b of document.querySelectorAll('[data-preview]'))b.onclick=()=>preview(b.dataset.preview);
  for(const b of document.querySelectorAll('[data-download]'))b.onclick=async event=>{
   event?.preventDefault();
   if(b.disabled)return;
   const request=data.requests.find(item=>item.id===b.dataset.download);
   if(request&&exportExpired(request)){await show();return;}
   const label=b.textContent;
   b.disabled=true;
   b.textContent='正在生成…';
   const status=b.closest?.('article')?.querySelector('[data-claim-status]');
   if(status)status.textContent='正在生成 Excel，请稍候。';
   try{
    const layout=document.getElementById('export-layout')?.value||'customer';
     const file=await call('download',{id:b.dataset.download,format:'xlsx_snapshot'});
    saveWorkbook(file,layout);
    await show();
    document.querySelector?.('#company-export-message a[download]')?.focus();
   }catch(error){
    (status||document.getElementById('company-export-message')).textContent='下载未完成：'+exportErrorMessage(error);
    b.textContent=label;
    b.disabled=false;
   }
  };
  for(const b of document.querySelectorAll('[data-revoke]'))b.onclick=()=>review(b.dataset.revoke,'revoke');
  showReady();
 }
 async function review(id,action,hash){
  openModal('处理导出申请',`<form id="company-export-review"><label>处理依据<textarea class="input" name="reason" maxlength="1000" required></textarea></label><p>操作：${esc({approve:'批准',reject:'驳回',revoke:'撤回'}[action])}。${action==='approve'?'批准后陈笑喻可以领取该快照。':''}</p><button class="primary" type="submit">确认</button><button type="button" class="ghost" id="company-export-back">返回</button><p role="status"></p></form>`);
  const f=document.getElementById('company-export-review');document.getElementById('company-export-back').onclick=show;
  f.onsubmit=async e=>{e.preventDefault();const b=f.querySelector('button');b.disabled=true;try{await call(action,{id,hash,reason:new FormData(f).get('reason')});await show()}catch(err){f.querySelector('[role=status]').textContent=err.message;b.disabled=false}};
 }
 async function preview(id){
  openModal('核对导出快照','<p role="status">正在读取待审批快照…</p>');
  try{const p=await call('preview',{id});openModal('核对导出快照',`<p class="hint">请核对用途及以下实际内容。发现不应外发的数据请驳回；此处不会发送客户邮件。</p>${Object.entries(p.snapshot).map(([k,rows])=>`<h3>${labels[k]}（${rows.length}条）</h3><pre style="max-height:260px;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere">${esc(JSON.stringify(rows,null,2))}</pre>`).join('')}<button class="primary" id="company-export-approve">已核对，批准</button><button class="ghost" id="company-export-reject">驳回</button><button class="ghost" id="company-export-back">返回</button>`);document.getElementById('company-export-approve').onclick=()=>review(id,'approve',p.hash);document.getElementById('company-export-reject').onclick=()=>review(id,'reject',p.hash);document.getElementById('company-export-back').onclick=show}catch(e){openModal('核对导出快照',`<p role="alert">${esc(e.message)}</p>`)}
 }
 button.onclick=()=>show();
}
