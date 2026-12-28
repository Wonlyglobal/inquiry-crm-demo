import {wireImpact} from './review-workflows.mjs?v=20261228-4';
import {systemHeaders,signingTerms} from './customer-template.mjs?v=20261217-terms';
import {mountWorkbookPicker} from './workbook-picker.mjs';
import {projectNode,normalizeProjectColumns} from './project-nodes.mjs?v=20261216-nodes17';
import {partnerHeader,hasPartnerNumbers,partnerRows,showPartnerResults,fillDetail,fillLabels} from './partner-import.mjs?v=20261228-4';
import {decodeCustomerCsv} from './customer-csv-reader.mjs';
// Excel/WPS can declare a whole grid for a short sheet after formatting.
// Bound conversion by actual content. Keep A1 and internal gaps for the original
// row numbers, formula checks, column mapping and date lookup used in previews.
export function customerSheetRows(X,sheet){
 if(!sheet)throw Error('找不到工作表，请重新选择');
 const end={r:0,c:0};
 let found=false;
 for(const address in sheet){
  if(address[0]==='!'||!Object.hasOwn(sheet,address))continue;
  const cell=sheet[address];
  if(!cell||(!cell.f&&!cell.F&&cell.t!=='e'&&!String(cell.v??'').trim()))continue;
  if(!/^[A-Z]{1,3}[1-9][0-9]{0,6}$/.test(address))throw Error('单元格地址无效，请检查工作表');
  const {r,c}=X.utils.decode_cell(address);
  if(r>10000||c>250)throw Error('单元格 '+address+' 有内容，超出可读取区域 A1:IQ10001。请核对该格或拆分表格，本次未导入。');
  end.r=Math.max(end.r,r);
  end.c=Math.max(end.c,c);
  found=true;
 }
 if(!found)return [];
 if(!sheet['!ref'])throw Error('工作表缺少范围信息，请另存为 Excel 后重试');
 return X.utils.sheet_to_json(sheet,{header:1,range:{s:{r:0,c:0},e:end},defval:'',raw:false,blankrows:true});
}
export function readCustomerImportFile(file,{timeoutMs=20000,Reader=globalThis.FileReader,onProgress=()=>{}}={}){
 return new Promise((resolve,reject)=>{let reader,done=false;const finish=(error,data)=>{if(done)return;done=true;clearTimeout(timer);if(reader){reader.onload=null;reader.onerror=null;reader.onabort=null;reader.onprogress=null;}if(error)reject(error);else {const bytes=new Uint8Array(data);onProgress(bytes.length,bytes.length);resolve(bytes);}};const timer=setTimeout(()=>{finish(new Error('本地文件读取超时，请重新选择文件；如文件位于网盘，请先下载到本机'));try{reader?.abort()}catch{}},timeoutMs);
 try{if(Reader){reader=new Reader();reader.onprogress=e=>{if(e.lengthComputable&&!done)onProgress(e.loaded,e.total)};reader.onload=()=>finish(null,reader.result);reader.onerror=()=>finish(new Error('无法读取文件，请重新选择本机文件'));reader.onabort=()=>finish(new Error('文件读取已取消'));reader.readAsArrayBuffer(file);}else Promise.resolve().then(()=>file.arrayBuffer()).then(data=>finish(null,data),error=>finish(error));}catch(error){finish(error)}
 });
}
export const emptyImportWorkspace=()=>({can_import:false,batches:[]});
export const importFields=[['company','公司名称'],['contact','联系人'],['email','客户邮箱'],['phone','电话'],['whatsapp','WhatsApp'],['country','国家/地区'],['source','来源渠道'],['source_detail','渠道明细'],['demand','需求摘要'],['product','产品品类'],['quantity','数量'],['title','工程 / 项目名称（商机标题）'],['estimated_value','预计金额'],['currency','币种'],['expected_purchase_date','预计采购日期'],['project_type','类型'],['project_status','项目状态'],['signing_term','签约期限']];
const aliases={项目类型:'project_type','客户邮箱（选填）':'email',商机标题:'title',工程名称:'title',项目名称:'title',工程项目名称:'title',合作方:'company',客户名称:'company',公司:'company',姓名:'contact',联系人姓名:'contact',邮箱:'email',电子邮箱:'email',手机号:'phone',联系电话:'phone',国家:'country',地区:'country',来源:'source',需求:'demand',需求简述:'demand',产品:'product',金额:'estimated_value',货币:'currency',预计日期:'expected_purchase_date'};
const fieldMap=new Map(importFields.flatMap(([k,v])=>[[k,k],[v,k]]));
export function detectImportMapping(headers){return headers.map(h=>fieldMap.get(String(h).trim())||aliases[String(h).trim()]||'')}
export function parseImportCsv(text){
 const rows=[];let row=[],cell='',quoted=false;
 for(let i=0;i<text.length;i++){const c=text[i];if(c==='"'&&quoted&&text[i+1]==='"'){cell+='"';i++}else if(c==='"')quoted=!quoted;else if(c===','&&!quoted){row.push(cell);cell=''}else if(/[\r\n]/.test(c)&&!quoted){if(c==='\r'&&text[i+1]==='\n')i++;row.push(cell);if(row.some(v=>v.trim()))rows.push(row);row=[];cell=''}else cell+=c;}
 if(quoted)throw Error('CSV引号未闭合，请检查原文件');row.push(cell);if(row.some(v=>v.trim()))rows.push(row);return rows;
}
// Old templates sometimes put progress in the project title. Never infer a partner from it.

const channels={老客户提供:'customer_referral',客户转介绍:'customer_referral',经销商提供:'dealer_referral',经销商转介绍:'dealer_referral',展会:'exhibition',官网:'website',官网表单:'website',企业邮箱:'email',微信:'wechat',电话:'phone',其他:'other'};
const codes=new Set(['whatsapp','wechat','phone','exhibition','website','email','social_media','offline_visit','dealer_referral','customer_referral','internal_referral','outbound','other']);
const clean=v=>v===null||v===undefined?'':String(v).trim();
export function prepareTableImport(matrix,mapping=detectImportMapping(matrix[0]||[])){
 if(matrix.length<2)throw Error('工作表没有可导入的数据');
 const system=matrix[0].map(h=>systemHeaders.includes(clean(h)));
 mapping=mapping.map((key,i)=>system[i]?'':key);
 const chosen=mapping.filter(Boolean);if(new Set(chosen).size!==chosen.length)throw Error('多个表头匹配到同一字段，请调整匹配');
 if(!chosen.includes('company')&&!chosen.includes('contact'))throw Error('请匹配公司名称或联系人');if(!chosen.includes('country'))throw Error('请匹配国家/地区列');
 const headers=matrix[0].map(clean),warnings=[],errors=[];if(new Set(headers.filter(Boolean)).size!==headers.filter(Boolean).length)throw Error('表头有重复名称，请先区分列名');const rows=[];
 matrix.slice(1).forEach((vals,index)=>{if(!vals.some((v,i)=>!system[i]&&clean(v)))return;const r={row_number:index+2,raw:{}};headers.forEach((h,i)=>{if(system[i])return;r.raw[h||'列'+(i+1)]=clean(vals[i]);if(mapping[i])r[mapping[i]]=clean(vals[i]);});const notes=[];
 const warn=m=>warnings.push({row:r.row_number,message:m});
 if(r.company&&!r.title)warn('项目名称为空。请确认公司名称填的是合作方，工程名应填在项目名称列。');
 if(projectNode(r.title))errors.push({row:r.row_number,message:'项目名称填成了进度。请把进度放入项目状态，工程名填入项目名称，公司名称只填实际合作方。'});
 if(!r.signing_term)delete r.signing_term;
 if(r.raw['签约期限']==='')delete r.raw['签约期限'];
 if(r.signing_term&&!signingTerms.includes(r.signing_term))errors.push({row:r.row_number,message:'签约期限请选择'+signingTerms.join('、')});
 const projectError=normalizeProjectColumns(r);
 if(projectError)errors.push({row:r.row_number,message:projectError});
 const source=clean(r.source);r.source=channels[source]||(codes.has(source.toLowerCase())?source.toLowerCase():'other');if(source&&!channels[source]&&!codes.has(source.toLowerCase())){notes.push('原来源：'+source+'（具体渠道待确认）');warn('原来源“'+source+'”已保留，渠道暂记其他');}
 if(!r.demand){r.demand='需求待确认';warn('未填需求，保留为待确认');}else if(r.demand.length<4)r.demand='需求记录：'+r.demand;
 if(r.estimated_value){const amount=r.estimated_value.replace(/,/g,'');if(!Number.isFinite(Number(amount))||Number(amount)<0)errors.push({row:r.row_number,message:'预计金额不是有效的非负数字'});else if(!r.currency){notes.push('原预计金额：'+r.estimated_value+'；币种及单位未填写，待核实（不计入商机金额）');r.estimated_value='';warn('金额缺少币种/单位，原值保留待核实，不计入金额');}else r.estimated_value=amount;}
 if(r.currency)r.currency=r.currency.toUpperCase();
 if(r.expected_purchase_date){const d=r.expected_purchase_date.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[ T].*)?$/);if(d)r.expected_purchase_date=`${d[1]}-${d[2].padStart(2,'0')}-${d[3].padStart(2,'0')}`;else errors.push({row:r.row_number,message:'采购日期请用YYYY-MM-DD'});}
 for(const key of ['phone','whatsapp'])if(r[key]&&!/\d/.test(r[key])){notes.push('原'+(key==='phone'?'电话':'WhatsApp')+'单元格：'+r[key]);r[key]='';warn('文字联系方式已保留原文，未当作电话号码');}
 r.source_detail=[r.source_detail,...notes].filter(Boolean).join('\n');
 if(!r.company&&!r.contact)errors.push({row:r.row_number,message:'未填写公司或联系人'});if(!r.country)errors.push({row:r.row_number,message:'未填写国家/地区'});if(r.email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(r.email))errors.push({row:r.row_number,message:'邮箱格式不正确，请保留一个有效邮箱'});
 rows.push(r);});if(rows.length>2000)throw Error('单次最多2000条，请拆分文件');return {rows,warnings,errors};
}
// Only the dedicated sales RPC receives names. Keep system fields out of the
// ordinary payload, even if someone changes the mapping for a protected column.
export function withProjectOwners(rows,matrix,choices=new Map()){
 const col=matrix[0].findIndex(h=>clean(h)==='项目负责人');
 if(col<0)throw Error('缺少「项目负责人」列，请检查表头');
 return rows.map(row=>{
  const n=row.row_number;
  const choice=choices.get(n);
  return {...row,project_owner:clean(matrix[n-1][col]),...(choice?{owner_choice:choice}:{})};
 });
}
export function customerImportRequestAllowed(path,method,workspace){
 if(path==='/rest/v1/rpc/review_import_impact')return method==='POST'&&workspace?.can_import===true&&workspace.can_archive_imported===true;
 if(path==='/rest/v1/rpc/supplement_imported_opportunities'){
  return method==='POST'&&workspace?.can_import===true&&workspace.can_supplement_imported===true;
 }
 if(path==='/rest/v1/rpc/return_project_statuses'){
  return method==='POST'&&workspace?.can_import===true&&workspace.can_return_project_status===true;
 }
 return method==='POST'&&(path==='/rest/v1/rpc/customer_table_import_workspace'||workspace?.can_import===true&&workspace.can_archive_imported===true&&path==='/rest/v1/rpc/archive_imported_opportunity'||workspace?.can_import===true&&['import_project_partners','preview_customer_table_import','commit_customer_table_import','download_customer_table_import','list_sales_customer_import_targets','preview_sales_customer_import','commit_sales_customer_import'].some(n=>path==='/rest/v1/rpc/'+n))}
export function importResultCsv(rows){
 if(rows[0]?.multi)rows=rows.map(e=>({...e,row:{raw:{工作表:e.row.sheet,商机编号:e.inquiry_no||e.row.no,项目名称:e.row.title,补录明细:fillDetail(e.changes),保留及跳过:fillDetail(e.notes)}}}));
 else if(rows[0]?.kind==='partner')rows=rows.map(e=>({...e,row:{...e.row,raw:{工作表:e.row.sheet,商机编号:e.inquiry_no||e.row.no,补录前合作方:e.previous,合作方:e.company,项目名称:e.row.title}}}));
 const byOwner=rows.some(e=>Object.hasOwn(e,'sheet_owner'));const rawHeaders=[...new Set(rows.flatMap(e=>Object.keys(e.row?.raw||{})))];const cols=['原行号','结果','处理原因','询盘编号',...(byOwner?['表内项目负责人','新增商机负责人','人工指定']:[]),...rawHeaders.map(h=>'原始·'+h),...importFields.map(x=>'导入·'+x[1])];const val=v=>{let s=String(v??'');if(/^\s*[=+@-]|^[\t\r\n]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"'};return '\uFEFF'+[cols,...rows.map(e=>[e.row_number,{new:'待新增',filled:'已补录',created:'新增成功',skip:'已跳过',error:'需修改'}[e.status]||e.status,e.reason||'',e.inquiry_no?'#'+String(e.inquiry_no).padStart(6,'0'):'',...(byOwner?[e.sheet_owner,e.owner_name,e.owner_name&&e.manual_owner?'是':'']:[]),...rawHeaders.map(h=>e.row?.raw?.[h]||''),...importFields.map(([k])=>k==='project_type'?projectNode(e.row?.project_status)?.type||'':e.row?.[k]||'')])].map(r=>r.map(val).join(',')).join('\r\n');}
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const save=(name,bytes,type)=>{const url=URL.createObjectURL(new Blob([bytes],{type})),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)};
const base64=bytes=>{let s='';for(let i=0;i<bytes.length;i+=32768)s+=String.fromCharCode(...bytes.subarray(i,i+32768));return btoa(s)};
export function importBatchDashboard(rows){
 const counts={created:0,skip:0,error:0,filled:0};const countries=new Map(),sources=new Map(),skipReasons=new Map();
 for(const e of rows){if(Object.hasOwn(counts,e.status))counts[e.status]++;if(e.status==='skip'){
  const reason=String(e.reason??'').trim()||'历史记录未保存原因';
  skipReasons.set(reason,(skipReasons.get(reason)||0)+1);
 }if(e.status!=='created')continue;const country=String(e.row?.country||'未填写');const source=String(e.row?.raw?.['来源渠道']||e.row?.source||'未填写');countries.set(country,(countries.get(country)||0)+1);sources.set(source,(sources.get(source)||0)+1);}
 const top=map=>[...map].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0],'zh-CN')).slice(0,5).map(([label,count])=>({label,count}));return {total:rows.length,...counts,countries:top(countries),sources:top(sources),skipReasons:[...skipReasons].sort((a,b)=>b[1]-a[1]).map(([label,count])=>({label,count}))};
}
const dashboardBars=(items,total,ranking=false)=>items.map(({label,count,color},i)=>`<div class="import-chart-row"><span class="import-chart-dot" style="background:${color||['#8271d8','#4c9bd7','#36b8ad','#e9b342','#e9877b'][i%5]}"></span><span class="import-chart-label">${esc(label)}</span><div class="import-chart-track"><span style="width:${(ranking?Math.max(1,...items.map(x=>x.count)):total)?Math.min(100,count*100/(ranking?Math.max(1,...items.map(x=>x.count)):total)):0}%;background:${color||['#8271d8','#4c9bd7','#36b8ad','#e9b342','#e9877b'][i%5]}"></span></div><strong>${count.toLocaleString('zh-CN')}</strong><small>${ranking?'条':(total?(count*100/total).toFixed(1):'0.0')+'%'}</small></div>`).join('');
export function importBatchDashboardHtml(rows,fileName){const d=importBatchDashboard(rows);return `<section class="import-batch-dashboard" aria-label="本次导入看板"><div class="import-board-heading"><div><span class="import-board-kicker">本次导入看板</span><h4>${esc(fileName||'导入记录')}</h4></div><div class="import-board-tools"><span class="import-board-saved">已保存</span><button type="button" class="primary" data-board-png>下载完整长图</button><button type="button" class="ghost" data-board-close>返回记录</button></div></div><div class="import-board-metrics">${[['处理记录',d.total],[d.filled?'补录商机':'新增客户',d.filled||d.created],['跳过记录',d.skip],['失败记录',d.error]].map(([label,n])=>`<div><span>${label}</span><strong>${n.toLocaleString('zh-CN')}</strong></div>`).join('')}</div><div class="import-board-panel"><h5>处理结果</h5>${dashboardBars([{label:d.filled?'已补录':'新增',count:d.filled||d.created,color:'#36a790'},{label:'跳过',count:d.skip,color:'#dcb04b'},{label:'失败',count:d.error,color:'#dc7d78'}],d.total)}</div>${d.skip?`<div class="import-board-panel"><h5>跳过原因 · ${d.skip} 条</h5>${dashboardBars(d.skipReasons,d.skip)}</div>`:''}<div class="import-board-grid" ${d.filled?"hidden":""}><div class="import-board-panel"><h5>新增客户 · 国家 Top 5</h5>${d.countries.length?dashboardBars(d.countries,d.created,true):'<p>暂无新增客户</p>'}</div><div class="import-board-panel"><h5>新增客户 · 来源 Top 5</h5>${d.sources.length?dashboardBars(d.sources,d.created,true):'<p>暂无新增客户</p>'}</div></div></section>`;}
export async function mountCustomerTableImport(root,{client,workspace,loadXlsx,onOpen,afterImport,historyOnly=false,ownerReview=false}){
 let bytes=null,file=null,book=null,matrix=[],mapping=[],prepared=null,plan=null,batch=null,result=[],page=0,filter='',busy=false,requestKey=0;
 root.dataset.customerImportControls='true';
 root.innerHTML='<fieldset data-mode><legend>导入方式</legend><div data-modes></div><small data-mode-state role="status"></small></fieldset><p data-instructions></p><label data-sales-field hidden>指定业务员<select data-sales><option value="">普通导入 · 暂不分配</option></select></label><p data-owner-note hidden></p><input type="file" accept=".xlsx,.xls,.csv" data-file aria-label="选择客户表格"/><select data-sheet aria-label="选择工作表" hidden></select><div data-mapping></div><div data-steps><span data-guide></span><div data-import-controls><button type="button" class="primary" data-preview>检查并预览</button><div data-actions></div><button type="button" class="primary" data-waiting disabled>确认导入</button></div></div><p role="status" data-status></p><div data-progress hidden><span data-progress-label></span><progress aria-label="当前步骤进度" data-progress-bar max="100" value="0" style="display:block;width:100%"></progress></div><div data-summary></div><div data-board hidden></div><div data-result></div><h4>导入记录</h4><div data-history></div>';
 const q=s=>root.querySelector(s),status=s=>q('[data-status]').textContent=s;
 const progress=(label,done,total)=>{const pct=total?Math.min(100,Math.floor(done*100/total)):0;q('[data-progress]').hidden=false;q('[data-progress-label]').textContent=`${label} ${pct}% · ${done}/${total}`;q('[data-progress-bar]').value=pct;};
 const setBusy=(value,stage='save')=>{
  busy=value;
  root.querySelectorAll('[data-file],[data-sheet],[data-preview],[data-sales],[data-map]').forEach(e=>e.disabled=value);
  mode.disabled=value&&stage!=='preview';
  q('[data-mode-state]').textContent=!value?'':stage==='preview'?'核对中，可切换方式重新预览。':stage==='read'?'正在读取文件，读完即可切换。':'正在保存，完成后即可切换。';
 };
 const rpc=async(name,args)=>{const r=await client.rpc(name,args);if(r.error)throw Error(r.error.message);return r.data;};
 const download=async(id,kind,index)=>{if(busy)return status('请等待当前操作完成');try{const d=await rpc('download_customer_table_import',{batch_id:id,download_kind:kind,row_index:index??null});if(d.base64){const raw=atob(d.base64.replace(/\s/g,''));save(d.file_name,Uint8Array.from(raw,c=>c.charCodeAt(0)),'application/octet-stream');}else save(d.file_name,importResultCsv(d.rows),'text/csv;charset=utf-8');status('文件已生成并下载');}catch(e){status('下载失败：'+e.message)}};
 const history=()=>{q('[data-history]').innerHTML=(workspace.batches||[]).map(b=>`<article class="import-history-card"><div class="import-history-file"><span class="import-history-icon" aria-hidden="true">${/\.csv$/i.test(b.source_file)?'CSV':'XLSX'}</span><div><div class="import-history-name">${esc(b.source_file)}</div><div class="import-history-meta">${esc(new Date(b.created_at).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'}))} · ${esc(b.actor_name||'本人')}</div></div></div><div class="import-history-foot"><div class="import-history-counts"><span>${b.partner_count!=null?'补录商机 '+b.partner_count:'新增 '+b.created_count}</span><button type="button" class="ghost" data-skip-open="${b.id}">跳过 ${b.skipped_count} · 查看原因</button></div><div class="import-history-actions">${historyOnly&&b.created_count>0&&b.partner_count==null&&(ownerReview||workspace.can_archive_imported===true)&&(!b.actor_id||b.actor_id===workspace.actor_id)?'<button class="ghost" type="button" data-impact="'+esc(b.id)+'">评估回收影响</button>':''}<button type="button" class="ghost" data-history-open="${b.id}">查看逐条结果</button><button type="button" class="primary" data-dashboard-open="${b.id}">查看看板</button><button type="button" class="ghost" data-original="${b.id}">下载原文件</button><button type="button" class="ghost" data-report="${b.id}">下载结果清单</button></div></div></article>`).join('')||'<p>暂无导入记录</p>';wireImpact(root,rpc);if((workspace.batches||[]).length<(workspace.history_total||0)){const more=document.createElement('button');more.type='button';more.className='ghost';more.textContent='加载更早的导入记录';more.onclick=async()=>{more.disabled=true;try{const next=await rpc('customer_table_import_workspace',{history_offset:workspace.batches.length});workspace={...next,batches:[...workspace.batches,...next.batches]};history();}catch(e){status(e.message);more.disabled=false}};q('[data-history]').append(more);}q('[data-history]').querySelectorAll('[data-original]').forEach(b=>b.onclick=()=>download(b.dataset.original,'original'));q('[data-history]').querySelectorAll('[data-report]').forEach(b=>b.onclick=()=>download(b.dataset.report,'results'));q('[data-history]').querySelectorAll('[data-history-open],[data-dashboard-open],[data-skip-open]').forEach(b=>b.onclick=async()=>{if(busy)return;const key=++requestKey;const id=b.dataset.dashboardOpen||b.dataset.historyOpen||b.dataset.skipOpen;const board=!!b.dataset.dashboardOpen;plan=null;q('[data-actions]').replaceChildren();q('[data-summary]').replaceChildren();q('[data-result]').replaceChildren();q('[data-board]').hidden=true;q('[data-board]').replaceChildren();status('正在读取本批次记录…');try{const d=await rpc('download_customer_table_import',{batch_id:id,download_kind:'view',row_index:null});if(key!==requestKey)return;batch=id;result=d.rows;filter=b.dataset.skipOpen?'skip':'';progress('已保存记录',result.length,result.length);page=0;renderResults();q('[data-result]').hidden=board;if(board){q('[data-board]').innerHTML=importBatchDashboardHtml(result,(workspace.batches||[]).find(x=>x.id===id)?.source_file);q('[data-board]').hidden=false;q('[data-progress]').hidden=true;q('[data-board-png]').onclick=async event=>{
 const button=event.currentTarget;
 button.disabled=true;
 try{
  button.textContent='正在生成长图…';
  const report=await rpc('download_customer_table_import',{batch_id:id,download_kind:'results',row_index:null});
  const record=(workspace.batches||[]).find(item=>item.id===id);
  const {renderImportDashboardPng}=await import('./import-dashboard-png.mjs?v=20261217-fill');
  const png=await renderImportDashboardPng(importBatchDashboard(report.rows),{
   source_file:record?.source_file,created_at:record?.created_at,batch_id:id,exported_at:Date.now()
  });
  save(report.file_name.replace(/-导入结果\.csv$/,'')+'-看板.png',png,'image/png');
  status('完整长图已下载');
 }catch(error){status('长图下载失败：'+error.message)}
 finally{button.textContent='下载完整长图';button.disabled=false}
};q('[data-board-close]').onclick=()=>{q('[data-board]').hidden=true;q('[data-progress]').hidden=true;status('');q('[data-history]').scrollIntoView({behavior:'smooth',block:'start'});};}status(board?'':'已读取保存的导入记录');}catch(e){status(e.message)}});};
 const sales=q('[data-sales]'),choices=new Map();
 let targets=[],loadingTargets=!historyOnly;
 const ownerLabel=(id,name)=>{
  const matches=targets.filter(t=>clean(t.full_name)===clean(name));
  if(matches.length<2)return name;
  const suffix=id.slice(-8);
  return name+' · '+(matches.some(t=>t.id!==id&&t.id.endsWith(suffix))?id:suffix);
 };
 const byOwner=()=>sales.value==='sheet';
 const ownerNote=()=>{
  const note=q('[data-owner-note]');
  const hasColumn=matrix[0]?.some?.(h=>clean(h)==='项目负责人');
  note.hidden=isPartner()||!hasColumn;
  note.textContent=loadingTargets?'正在读取可分配的业务员名单…':byOwner()?'按「项目负责人」逐行匹配。空白、重名或未匹配的新增行需在预览中指定业务员。':
   sales.value?'整批新增商机都将分给「'+sales.selectedOptions[0].textContent+'」，忽略表内负责人。':
   '普通导入不会分配负责人。'+(targets.length?'如需分配，请选择「按项目负责人逐行匹配」。':'当前未获取可分配的业务员名单。');
  const hint=q('[data-owner-hint]');
  if(hint)hint.textContent=byOwner()?'逐行匹配业务员':'仅供核对 · 不导入';
 };
 const clearOwners=()=>{
  choices.clear();
  sales.querySelector('[value="sheet"]')?.remove();
  q('[data-owner-note]').hidden=true;
 };
 const showOwners=()=>{
  const summary=q('[data-summary]'),counts=new Map();
  for(const e of result)if(e.status==='new'&&e.owner_id){
   const name=ownerLabel(e.owner_id,e.owner_name);
   counts.set(name,1+(counts.get(name)||0));
  }
  const issues=result.filter(e=>e.owner_error);
  const box=document.createElement('section');
  box.className='owner-review';
  summary.append(box);
  const total=document.createElement('strong');
  total.textContent='待新增分配 · '+[...counts].map(([name,n])=>name+' '+n+' 条').join('　');
  if(counts.size)box.append(total);
  if(!issues.length)return;
  let start=0;
  const list=document.createElement('div');
  box.append(list);
  const draw=()=>{
   list.innerHTML=`<p>有 ${issues.length} 行需指定负责人，选好后请重新预览。重名时请先核实账号编号再选择。</p>`+
    issues.slice(start,start+10).map(e=>`<label>第 ${esc(e.row_number)} 行 · ${esc(e.row.title||e.company)}
     <small>${esc(e.reason)} · 原表填写「${esc(e.sheet_owner||'空白')}」</small>
     <select data-choice="${esc(e.row_number)}"><option value="">请选择业务员</option>${targets.map(t=>`<option value="${esc(t.id)}">${esc(ownerLabel(t.id,t.full_name))}</option>`).join('')}</select></label>`).join('')+
    (issues.length>10?`<button type="button" class="ghost" data-back ${!start?'disabled':''}>上一组</button> ${start+1}–${Math.min(start+10,issues.length)} / ${issues.length} <button type="button" class="ghost" data-more ${start+10>=issues.length?'disabled':''}>下一组</button>`:'')+
    '<button type="button" class="primary" data-recheck>重新预览</button>';
   for(const select of list.querySelectorAll('[data-choice]')){
    const n=Number(select.dataset.choice);
    select.value=choices.get(n)||'';
    select.onchange=()=>{if(select.value)choices.set(n,select.value);else choices.delete(n);plan=null;status('负责人已调整，请重新预览后确认。')};
   }
   const move=offset=>{start+=offset;draw();list.querySelector('select').focus()};
   if(issues.length>10){
    q('[data-back]').onclick=()=>move(-10);
    q('[data-more]').onclick=()=>move(10);
   }
   q('[data-recheck]').onclick=()=>{q('[data-preview]').focus();q('[data-preview]').click()};
  };
  draw();
 };
 const projectText=value=>{
  const chars=Array.from(value||'');
  if(chars.length<=32)return esc(value);
  return `<details><summary>${esc(chars.slice(0,20).join(''))}… 展开</summary>${esc(value)}</details>`;
 };
 const renderResults=()=>{
 if(result[0]?.kind==='partner')return showPartnerResults(q('[data-result]'),result,{saved:true,initial:filter==='skip'?'unfilled':'',download:i=>download(batch,'row',i)});
 const named=result.some(e=>Object.hasOwn(e,'sheet_owner'));
 const items=result.map((r,index)=>({...r,_index:index})).filter(e=>filter===''||e.status===filter);const pages=Math.max(1,Math.ceil(items.length/25));page=Math.min(page,pages-1);q('[data-result]').innerHTML=`<label>显示 <select data-filter><option value="">全部记录</option><option value="created">新增成功</option><option value="new">待新增</option><option value="skip">已跳过</option><option value="error">需修改</option></select></label><div class="import-row-list" tabindex="0" aria-label="逐条导入结果"><table><thead><tr><th>原行</th>${named?'<th>项目负责人</th>':''}<th>合作方 / 联系人</th><th>项目名称</th><th>类型</th><th>项目状态</th><th>签约期限</th><th>国家</th><th>结果</th><th>处理原因 / 跳过原因</th><th>操作</th></tr></thead><tbody>${items.slice(page*25,page*25+25).map(e=>`<tr><td>${esc(e.row_number)}</td>${named?`<td>${esc(e.owner_name?ownerLabel(e.owner_id,e.owner_name):e.owner_error?'待指定':'—')}${e.manual_owner&&e.owner_name?'（手选）':''}</td>`:''}<td>${esc(e.company)}</td><td>${projectText(e.row?.title)}</td><td>${esc(projectNode(e.row?.project_status)?.type||'')}</td><td>${esc(e.row?.project_status||'')}</td><td>${esc(e.row?.signing_term)}</td><td>${esc(e.row?.country)}</td><td>${{created:'新增成功',new:'待新增',skip:'跳过',error:'需修改'}[e.status]}</td><td>${esc(e.reason||'')}</td><td>${e.inquiry_id?`<button type="button" class="ghost" data-open="${e.inquiry_id}">查看客户</button>`:''}${batch?`<button type="button" class="ghost" data-row="${e._index+1}">下载本条</button>`:''}</td></tr>`).join('')}</tbody></table></div><button type="button" class="ghost" data-prev ${page===0?'disabled':''}>上一页</button> ${page+1}/${pages} <button type="button" class="ghost" data-next ${page===pages-1?'disabled':''}>下一页</button>`;
 const table=q('.import-row-list table');
 const columns=Array.from(table.tHead.rows[0].cells,c=>c.textContent);
 for(const row of table.tBodies[0].rows)for(const cell of row.cells)cell.dataset.column=columns[cell.cellIndex];
 q('[data-filter]').value=filter;q('[data-filter]').onchange=e=>{filter=e.target.value;page=0;renderResults()};q('[data-prev]').onclick=()=>{page--;renderResults()};q('[data-next]').onclick=()=>{page++;renderResults()};root.querySelectorAll('[data-open]').forEach(b=>b.onclick=()=>onOpen(b.dataset.open));root.querySelectorAll('[data-row]').forEach(b=>b.onclick=()=>download(batch,'row',Number(b.dataset.row)));};
 const resetPreview=()=>{q('[data-board]').hidden=true;q('[data-board]').replaceChildren();q('[data-result]').hidden=false;q('[data-progress]').hidden=true;requestKey++;plan=null;batch=null;result=[];filter='';q('[data-actions]').replaceChildren();q('[data-summary]').replaceChildren();q('[data-result]').replaceChildren();};
 const showMapping=()=>{mapping=detectImportMapping(matrix[0]||[]);q('[data-mapping]').innerHTML='<h4>字段匹配</h4><p>公司名称对应「合作方」，工程名填在「项目名称」，选择「项目状态」后自动匹配「类型」。兼容旧版 15、17、22、23、24、25 列模板。请先核对下方预览。</p><div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px">'+(matrix[0]||[]).map((h,i)=>clean(h)==='项目负责人'?`<label>项目负责人<span data-owner-hint></span></label>`:systemHeaders.includes(clean(h))?`<label>${esc(h)}<span>仅供核对 · 不导入</span></label>`:`<label>${esc(h||'空表头')}<select data-map="${i}"><option value="">忽略此列</option>${importFields.map(([k,v])=>`<option value="${k}">${v}</option>`).join('')}</select></label>`).join('')+'</div>';root.querySelectorAll('[data-map]').forEach(s=>{s.value=mapping[Number(s.dataset.map)];s.onchange=()=>{mapping[Number(s.dataset.map)]=s.value;resetPreview();status('字段匹配已修改，请重新检查');}});};
 const mode=q('[data-mode]');
 const canFill=workspace.can_import===true&&workspace.can_supplement_imported===true;
 const options=[['create','新增客户 / 商机'],['partner','仅补合作方']];
 if(canFill)options.splice(1,0,['fill','已有商机补录']);
 q('[data-modes]').innerHTML=options.map(([value,label])=>
  `<label><input type="radio" name="customer-import-method" value="${value}" ${value==='create'?'checked':''}><span>${label}</span></label>`
 ).join('');
 const selectedMode=()=>mode.querySelector('input:checked')?.value;
 const isMulti=()=>canFill&&selectedMode()==='fill';
 const isPartner=()=>selectedMode()==='partner'||isMulti();
 const autoMode=()=>{
  if(!isPartner())mode.querySelector(canFill?'[value="fill"]':'[value="partner"]').checked=true;
 };
 const parseSheet=(rows,name,formula)=>partnerRows(rows,name,formula,isMulti(),(r,c)=>{
  if(!book)return null;
  const cell=book.Sheets[name][spreadsheet.utils.encode_cell({r,c})];
  if(cell?.t!=='n'||!spreadsheet.SSF.is_date(cell.z??''))return null;
  return spreadsheet.SSF.parse_date_code(cell.v,{date1904:!!book.Workbook?.WBProps?.date1904});
 });
 const detected=rows=>{
  if(!isMulti())return '';
  const fields=Object.entries(fillLabels).filter(([k])=>rows.some(r=>r[k])).map(([,label])=>label);
  return fields.length?'。已识别的业务列包括'+fields.join('、')+'。':'。未找到有值的补录字段。';
 };
 let readFailed=false;
 const modeUI=()=>{
  if(readFailed){
   q('[data-steps]').after(q('[data-status]'));
   q('[data-status]').removeAttribute('data-read-error');
   status('');
  }
  readFailed=false;
  q('[data-sales-field]').hidden=isPartner()||q('[data-sales]').options.length<2;
  q('[data-instructions]').textContent=isMulti()?'按商机编号和项目名核对，编号留空时按项目名和国家唯一匹配。仅补录有导入凭证的商机。仅补空白，含签约期限。项目状态决定类型。合作方或项目名不符时整行跳过。负责人和系统信息不回写。':isPartner()?'有编号时核对编号和项目名称。编号为空时按项目名称和表内国家自动匹配，仅处理商机，跳过线索、客户公司和联系人。无法唯一匹配时跳过。':'新增商机由系统自动生成编号，无需填写，已有客户按导入方式查重。新版 27 列，前三列留空，签约期限随商机保存，类型按项目状态自动匹配。合作方所在城市及创建、修改信息仅供核对。兼容旧版 15、17、22、23、24、25 列。已有商机请切换到补录方式。每次最多 2000 条、5 MB。';
  q('[data-steps]').hidden=historyOnly;
  q('[data-guide]').textContent=isMulti()?'只补空白。原表留空后系统代填的「其他」和「需求待确认」也可补录。请核对明细后勾选确认。':isPartner()?'选择原表 → 预览去重结果 → 勾选后确认补录。只补空白合作方。':'选择文件 → 检查预览 → 勾选后确认导入。预览不会写入数据。';
  q('[data-waiting]').hidden=isPartner();q('[data-waiting]').style.display=isPartner()?'none':'';
  q('[data-waiting]').textContent='确认导入';
  q('[data-preview]').textContent=isPartner()?'自动去重并预览':'检查并预览';
 };
 const readError=message=>{
  resetPreview();matrix=[];readFailed=true;
  q('[data-mapping]').replaceChildren();
  q('[data-steps]').hidden=historyOnly;
  q('[data-waiting]').hidden=true;
  q('[data-guide]').textContent=book?.SheetNames.length>1?'可切换工作表，或检查原表后重新选择文件。':'请检查原表后重新选择文件。';
  q('[data-steps]').before(q('[data-status]'));
  q('[data-status]').setAttribute('data-read-error','');
  q('[data-preview]').textContent='重新选择文件';
  status(message);
 };
 const allSheets=':all:';
 const formulaAt=sheet=>(r,c)=>{const cell=sheet[spreadsheet.utils.encode_cell({r,c})];return !!(cell?.f||cell?.F)};
 const readPartnerSheet=name=>{
  const sheet=book.Sheets[name];
  const data=customerSheetRows(spreadsheet,sheet);
  if(!data.length)return [];
  return parseSheet(data,name,formulaAt(sheet));
 };
 const readMatrix=(sheetName,auto)=>{
  clearOwners();
  resetPreview();matrix=[];q('[data-mapping]').replaceChildren();
  if(sheetName===allSheets){
   autoMode();modeUI();
   if(book.SheetNames.length>30)throw Error('请选择单张工作表');
   const data=[];
   for(const name of book.SheetNames){
    try{data.push(...readPartnerSheet(name))}
    catch(e){throw Error('工作表「'+name+'」'+e.message)}
    if(data.length>2000)throw Error('合计超过 2000 条，请按工作表分别补录');
   }
   if(!data.length)throw Error('所选工作表均为空，请选择有数据的文件');
   matrix=data;
   q('[data-mapping]').textContent='全部 '+book.SheetNames.length+' 张表 · '+matrix.length+' 行 · 跨表自动去重'+detected(matrix);
   status(isMulti()?'跨表核对，仅补空白字段。':'仅补录空白合作方，其他字段保持原值。');return;
  }
  let formula=()=>false,rows,sh;
  if(book){
   sh=book.Sheets[sheetName];
   rows=customerSheetRows(spreadsheet,sh);
   formula=formulaAt(sh);
  }else rows=parseImportCsv(decodeCustomerCsv(bytes));
  if(!rows.length)throw Error('未找到有效数据，请检查工作表');
  if(auto&&hasPartnerNumbers(rows))autoMode();
  modeUI();
  if(isPartner()){
   const data=parseSheet(rows,sheetName,formula);
   q('[data-mapping]').textContent='已识别 '+data.length+' 行 · 自动匹配已有商机'+detected(data);
   matrix=data;
  }else{
   const leadColumn=rows[0]?.findIndex(h=>clean(h)==='线索编号');
   if(leadColumn>=0&&rows.slice(1).some(row=>clean(row[leadColumn])))throw Error('已有线索请从客户线索页面转为商机，勿重复新增。');
   if(hasPartnerNumbers(rows))throw Error('表中有商机编号，为避免重复建档，请选择补录方式');
   if(sh&&Object.values(sh).some(c=>c?.f||c?.F))throw Error('文件包含公式，请另存为数值表格后导入');
   // Drop the empty identifier from mapping and duplicate fingerprints.
   const id=partnerHeader(rows);
   matrix=id?.i===0?rows.map(row=>row.filter((_,i)=>i!==id.cols.no)):rows;
   if(targets.length&&matrix[0].some(h=>clean(h)==='项目负责人')){
    const selected=sales.value;
    sales.add(new Option('按项目负责人逐行匹配','sheet'),0);
    sales.value=selected||'sheet';
   }
   showMapping();
   ownerNote();
  }
  status(isPartner()?'只补录已核对的导入商机，不新增、不覆盖。':'已读取 '+Math.max(0,matrix.length-1)+' 行，请核对字段匹配');
 };
 const refreshMatrix=auto=>{
  try{readMatrix(book?q('[data-sheet]').value:'',auto)}
  catch(e){readError(e.message)}
 };
 let spreadsheet;
 mode.onchange=()=>{
  // Only a read-only preview may be superseded. Late results cannot unlock a later submission.
  if(mode.disabled)return;
  setBusy(false);
  if(!isPartner()&&q('[data-sheet]').value===allSheets)q('[data-sheet]').selectedIndex=0;
  modeUI();
  if(bytes)refreshMatrix(false);
  else {resetPreview();status('请选择表格文件')}
 };
 modeUI();
 if(!historyOnly)mountWorkbookPicker(q('[data-file]'),'客户表格','XLSX / XLS / CSV');
 q('[data-file]').onchange=async e=>{
  if(busy)return;
  if(file)sales.value='';
  clearOwners();resetPreview();modeUI();file=e.target.files?.[0];bytes=null;book=null;matrix=[];
  q('[data-mapping]').replaceChildren();q('[data-sheet]').hidden=true;
  if(!file)return status('请选择表格文件');
  if(file.size>5242880)return readError('文件超过 5 MB，请分批导入');
  setBusy(true,'read');status('正在本地读取文件…');
  try{
   bytes=await readCustomerImportFile(file,{onProgress:(done,total)=>progress('文件读取（字节）',done,total)});
   if(/\.(xlsx|xls)$/i.test(file.name)){
    status('文件已读取，正在加载 Excel 组件，网络较慢时会自动重试…');
    spreadsheet=await loadXlsx();
    book=spreadsheet.read(bytes,{type:'array',cellDates:false,cellFormula:true,cellNF:true});
    q('[data-sheet]').hidden=false;
    q('[data-sheet]').innerHTML=book.SheetNames.map(n=>'<option value="'+esc(n)+'">'+esc(n)+'</option>').join('')+(book.SheetNames.length>1?'<option value=":all:">补录 · 全部工作表</option>':'');
    q('[data-sheet]').onchange=()=>refreshMatrix(true);
   }else if(!/\.csv$/i.test(file.name))throw Error('请选择 xlsx、xls 或 csv 文件');
   refreshMatrix(true);
  }catch(e){bytes=null;book=null;q('[data-sheet]').hidden=true;q('[data-file]').value='';readError('读取失败：'+e.message)}
  finally{setBusy(false)}
 };
 const previewPartner=async()=>{
  resetPreview();
  if(!matrix.length)return;
  const key=requestKey;
  setBusy(true,'preview');
  try{
   progress('自动去重',0,matrix.length);status('正在核对原始商机与导入凭证…');
   const method=isMulti()?'supplement_imported_opportunities':'import_project_partners';
   const preview=await rpc(method,{import_rows:matrix});
   if(key!==requestKey)return;
   const n=preview.rows.filter(r=>r.status==='fill').length;
   const fields=preview.rows.reduce((total,r)=>total+Object.keys(r.changes||{}).length,0);
   const counts=n+' 条商机'+(isMulti()?'、'+fields+' 个字段':'');
   progress('自动去重',matrix.length,matrix.length);
   showPartnerResults(q('[data-result]'),preview.rows,{correct:isMulti()?async (rows,kind)=>{
    const x=await loadXlsx();
    if(key!==requestKey)throw Error('请重新预览');
    const workbook=x.utils.book_new(),sheet=x.utils.aoa_to_sheet(rows);
    sheet['!cols']=rows[0].map((_,n)=>({wch:n===rows[0].length-1?60:n===1?38:22}));
    sheet['!autofilter']={ref:sheet['!ref']};
    x.utils.book_append_sheet(workbook,sheet,'待修正');
    save(kind==='conflict'?'补录冲突行.xlsx':'补录待修正.xlsx',x.write(workbook,{bookType:'xlsx',type:'array'}),'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
   }:null});
   const blocked=preview.rows.filter(row=>['conflict','missing'].includes(row.bucket)).length;
   const reminder=blocked?'有 '+blocked+' 行冲突或未匹配，这些行所有字段均不写入。请查看下方明细。':'';
   status(reminder+(n?'已核对 '+matrix.length+' 行，可补录 '+counts+'。请先查看明细，再勾选确认。':'没有可补录的空白字段，确认按钮不可用。请查看下方原因。'));
   if(!n)return;
   q('[data-actions]').innerHTML='<label><input type="checkbox" data-confirm> 已核对 '+counts+'，仅补明细所列空白字段</label><button type="button" class="primary" data-commit disabled>确认补录 '+n+' 条</button>';
   const confirm=q('[data-confirm]'),button=q('[data-commit]');
   confirm.onchange=()=>button.disabled=!confirm.checked;
   button.onclick=async()=>{
    if(busy||key!==requestKey||!confirm.checked)return;
    setBusy(true);button.disabled=true;confirm.disabled=true;
    let done=false;
    try{
     status('正在复核并保存…');progress('补录',0,n);
     const sha=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
     const saved=await rpc(method,{import_rows:matrix,expected_plan_hash:preview.plan_hash,source_file:file.name,file_sha256:sha,original_file_base64:base64(bytes)});
     done=true;batch=saved.batch_id;result=saved.rows;
     q('[data-actions]').replaceChildren();progress('补录',n,n);
     showPartnerResults(q('[data-result]'),result,{saved:true,download:i=>download(saved.batch_id,'row',i)});
     status(saved.reused?'该批次已完成，本次未重复写入。':'已补录 '+result.filter(r=>r.status==='filled').length+' 条，新增商机 0 条。');
     workspace=await rpc('customer_table_import_workspace',{});history();await afterImport?.();
    }catch(e){
     q('[data-actions]').replaceChildren();q('[data-progress]').hidden=true;
     status((done?'补录已完成，刷新失败。':'未确认保存结果，请查看导入记录并重新预览。')+e.message);
    }finally{setBusy(false)}
   };
  }catch(e){if(key===requestKey){q('[data-progress]').hidden=true;status('预览失败：'+e.message)}}
  finally{if(key===requestKey)setBusy(false)}
 };
 q('[data-preview]').onclick=async()=>{if(busy)return;if(readFailed||!bytes||!file)return q('[data-file]').click();if(isPartner())return previewPartner();if(loadingTargets)return status('业务员名单读取中，请稍后预览');if(!matrix.length)return status('请检查文件或改用合作方补录');resetPreview();const key=requestKey;setBusy(true,'preview');try{status('正在校验并核对已有客户…');progress('核对记录',0,Math.max(0,matrix.length-1));prepared=prepareTableImport(matrix,mapping);if(prepared.errors.length){const byRow=new Map(prepared.rows.map(r=>[r.row_number,r]));result=prepared.errors.map(e=>({row_number:e.row,row:byRow.get(e.row),company:byRow.get(e.row)?.company,status:'error',reason:e.message}));renderResults();return status('有 '+prepared.errors.length+' 项需要修改原表，尚未导入');}const salesId=sales.value;
 if(byOwner())prepared.rows=withProjectOwners(prepared.rows,matrix,choices);
 const data=await rpc(salesId?'preview_sales_customer_import':'preview_customer_table_import',{import_rows:prepared.rows,...(salesId?{target_sales_id:byOwner()?null:salesId}:{})});if(key!==requestKey)return;plan={...data,salesId};batch=null;result=data.rows;progress('核对记录',result.length,result.length);page=0;renderResults();const count=k=>result.filter(e=>e.status===k).length;q('[data-summary]').textContent=`共${result.length}条 · 待新增${count('new')} · 跳过已有/重复${count('skip')} · 需修改${count('error')}。`;if(byOwner())showOwners();const missingProjects=result.filter(e=>e.status==='new'&&e.row?.company&&!e.row.title).length;if(missingProjects)q('[data-summary]').append(' 有 '+missingProjects+' 条待新增记录缺少项目名称，请核对合作方和项目名称两列。');if(prepared.warnings.length){const d=document.createElement('details');const s=document.createElement('summary');s.textContent='查看原值保留和待核实事项（'+prepared.warnings.length+'项）';d.append(s);const p=document.createElement('pre');p.style.whiteSpace='pre-wrap';p.textContent=prepared.warnings.map(w=>'第'+w.row+'行：'+w.message).join('\n');d.append(p);q('[data-summary]').append(d);}q('[data-actions]').innerHTML=`<label><input type="checkbox" data-confirm/>已核对预览及待核实事项。${byOwner()?'已核对每行项目负责人。':salesId?'本次归属：'+esc(q('[data-sales]').selectedOptions[0].textContent):'本次为普通导入。'}</label><button type="button" class="primary" data-commit disabled>确认导入</button>`;const confirm=q('[data-confirm]'),button=q('[data-commit]');
 confirm.disabled=!!count('error');
 confirm.onchange=()=>button.disabled=confirm.disabled||!confirm.checked;
 button.onclick=commit;status(result.some(e=>e.owner_error)?'请在下方指定负责人并重新预览，尚未导入。':count('error')?'请修改错误行后重新选择文件':'请核对下方明细，勾选后点击「确认导入」。');}catch(e){if(key===requestKey){q('[data-progress]').hidden=true;status('预览失败：'+e.message)}}finally{if(key===requestKey)setBusy(false)}};
 const commit=async()=>{if(busy||!plan||!q('[data-confirm]').checked)return status('请先勾选确认预览');setBusy(true);q('[data-confirm]').disabled=true;let committed=false;q('[data-commit]').disabled=true;q('[data-file]').disabled=true;root.querySelectorAll('[data-map]').forEach(e=>e.disabled=true);try{progress('导入已确认',0,prepared.rows.length);status('正在整批保存，成功后统一确认，请勿重复提交…');const sha=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');const saved=await rpc(plan.salesId?'commit_sales_customer_import':'commit_customer_table_import',{...(plan.salesId?{target_sales_id:plan.salesId==='sheet'?null:plan.salesId}:{}),import_rows:prepared.rows,source_file:file.name,file_sha256:sha,original_file_base64:base64(bytes),expected_plan_hash:plan.plan_hash});committed=true;batch=saved.batch_id;result=saved.rows;progress('导入已确认',result.length,prepared.rows.length);plan=null;renderResults();q('[data-actions]').replaceChildren();q('[data-summary]').textContent=saved.reused?`该文件已导入，已读取原批次：新增${saved.created_count}，跳过${saved.skipped_count}；本次未重复写入。`:`导入完成：新增${saved.created_count}，跳过${saved.skipped_count}。已保存原文件及逐条结果。`;const latest=await rpc('customer_table_import_workspace',{});workspace=latest;history();status('已保存并回读，可查看或逐条下载；刷新后可从导入记录继续查看');await afterImport?.();}catch(e){status((committed?'已保存，但历史或列表刷新未完成：':'保存未确认：')+e.message+'。请先查看导入记录，勿重复建档。');if(q('[data-commit]')){q('[data-confirm]').disabled=false;q('[data-commit]').disabled=!q('[data-confirm]').checked;}}finally{setBusy(false);}};
 if(!historyOnly){
  sales.onchange=()=>{choices.clear();resetPreview();ownerNote();status('分配方式已变更，请重新预览。')};
  try{
   targets=(await rpc('list_sales_customer_import_targets',{})).filter(t=>clean(t.full_name));
   if(targets.length){
    q('[data-sales]').insertAdjacentHTML('beforeend',targets.map(person=>`<option value="${esc(person.id)}">${esc(ownerLabel(person.id,person.full_name))}</option>`).join(''));
    q('[data-sales-field]').hidden=isPartner();
   }
  }catch{/* Ordinary import remains available. */}
  finally{
   loadingTargets=false;
   if(matrix.length&&!isPartner())refreshMatrix(false);
  }
 }
 if(historyOnly){mode.hidden=true;for(const selector of ['[data-file]','[data-sheet]','[data-mapping]','[data-preview]'])q(selector).hidden=true;root.querySelector('p').remove();root.querySelector('h4').remove();}history();return {refreshHistory:async()=>{workspace=await rpc('customer_table_import_workspace',{});history()}};
}
