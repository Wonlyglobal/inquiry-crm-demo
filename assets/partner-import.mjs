import {projectNode} from './project-nodes.mjs?v=20261216-nodes17';
// Only these columns participate in a supplement. Never use the row index as a CRM id.
const fields={
 no:['商机编号','商机号','询盘编号','商机ID','ID','inquiry_no'],
 title:['项目名称','工程项目名称','工程名称','商机标题','工程/项目名称(商机标题)'],
 company:['合作方','合作方名称','合作方公司名称','客户公司名称','公司名称','合作方全称']
};
const header=v=>String(v??'').normalize('NFKC').replace(/\s+/g,'').toUpperCase();
const additional={
 city:['合作方所在城市','合作方城市','城市'],contact:['联系人','联系人姓名'],
 phone:['电话','手机号','联系电话'],whatsapp:['WhatsApp'],email:['客户邮箱(选填)','客户邮箱','邮箱','电子邮箱'],
 quantity:['数量'],estimated_amount:['预计金额','金额'],currency:['币种','货币'],project_status:['项目状态'],signing_term:['签约期限'],
 product_category:['产品品类','产品','产品类别'],expected_close_date:['预计采购日期','预计日期','预计成交日期'],
 source:['来源渠道','来源','获客渠道'],source_detail:['渠道明细','来源明细'],demand_summary:['需求摘要','需求','需求简述']
};
export const fillLabels={company:'合作方',...Object.fromEntries(Object.entries(additional).map(([k,v])=>[k,v[0]])),email:'邮箱'};
const sourceLabels={whatsapp:'WhatsApp',wechat:'微信',phone:'电话',exhibition:'展会',website:'官网表单',email:'企业邮箱',
 social_media:'社媒',offline_visit:'线下拜访',dealer_referral:'经销商转介绍',customer_referral:'客户转介绍',
 internal_referral:'部门 / 团队转介绍',outbound:'销售自主开发',other:'其他'};
const bySource=new Map(Object.entries(sourceLabels).flatMap(([code,label])=>[[header(code),code],[header(label),code]]));
for(const [alias,code] of [['官网','website'],['老客户提供','customer_referral'],['经销商提供','dealer_referral']])bySource.set(header(alias),code);
const displayField=(key,v)=>key==='source'&&Object.hasOwn(sourceLabels,v)?sourceLabels[v]:v;
function isoDate(value){
 const parts=value.match(/^(\d{4})[-/年](\d{1,2})[-/月](\d{1,2})日?(?:[ T]\d\d:\d\d(?::\d\d)?)?$/);
 return parts?parts[1]+'-'+parts[2].padStart(2,'0')+'-'+parts[3].padStart(2,'0'):value;
}
export function fillDetail(values,separator=' · '){
 return Object.entries(fillLabels).filter(([key])=>Object.hasOwn(values??{},key)).map(([key,label])=>label+' '+displayField(key,values[key])).join(separator);
}
export function partnerHeader(matrix,allowBlank=false,multi=false){
 for(let i=0;i<Math.min(20,matrix.length);i++){
  const line=matrix[i].map(header), cols={};
  for(const [key,names] of Object.entries(multi?{...fields,...additional}:fields)){
   const matches=line.flatMap((h,n)=>names.map(header).includes(h)?[n]:[]);
   if(matches.length>1)cols[key]=-1;
   else if(matches.length)cols[key]=matches[0];
  }
  if((multi&&cols.title!==undefined)||cols.no!==undefined||(allowBlank&&cols.company!==undefined&&cols.title!==undefined))return {i,cols};
 }
 return null;
}
export function hasPartnerNumbers(matrix){
 const h=partnerHeader(matrix);
 return !!h&&(h.cols.no<0||matrix.slice(h.i+1).some(row=>String(row[h.cols.no]??'').trim()));
}
export function partnerRows(matrix,sheet='',formula=()=>false,multi=false,dateAt=()=>null){
 const h=partnerHeader(matrix,true,multi);
 if(multi&&(!h||!(h.cols.title>=0)||!Object.keys(h.cols).some(k=>Object.hasOwn(fillLabels,k))))throw Error('请保留项目名称和至少一列补录字段。');
 if(multi&&Object.values(h.cols).includes(-1))throw Error('补录表头重复，每个字段只保留一列。');
 if(!h||!(h.cols.title>=0&&(multi||h.cols.company>=0))||h.cols.no<0)throw Error('请保留唯一的项目名称和合作方（公司名称）列，编号可留空。');
 const headers=matrix[h.i].map(header);
 for(const label of ['记录类型','线索编号'])if(headers.filter(h=>h===label).length>1)throw Error(label+'列重复，请核对表头');
 const typeColumn=headers.indexOf('类型');
 if(multi&&headers.filter(v=>v==='类型').length>1)throw Error('类型列重复，请核对表头');
 const kind=headers.indexOf('记录类型'),lead=headers.indexOf('线索编号');
 const countries=matrix[h.i].flatMap((v,i)=>['国家','国家/地区','目标国家'].includes(header(v))?[i]:[]);
 if(countries.length>1)throw Error('国家列重复，请核对表头');
 if(countries.length)h.cols.country=countries[0];
 const rows=[];
 matrix.slice(h.i+1).forEach((cells,index)=>{
  const row_number=index+h.i+2;
  if(kind>=0&&header(cells[kind])&&header(cells[kind])!=='商机')return;
  if(multi&&[kind,lead].some(c=>c>=0&&formula(row_number-1,c)))throw Error('编号和记录类型请先另存为值');
  if(multi&&lead>=0&&header(cells[lead])&&header(cells[kind])!=='商机')return;
  const row={sheet,row_number,no:'',company:''};
  for(const [key,col] of Object.entries(h.cols)){
   if(formula(row_number-1,col))throw Error('第 '+row_number+' 行有公式，请把匹配和补录字段另存为值');
   row[key]=String(cells[col]??'').trim();
  }
  if(multi){
   if(typeColumn>=0&&formula(row_number-1,typeColumn))throw Error('第 '+row_number+' 行类型为公式，请另存为值');
   const type=String(cells[typeColumn]??'').trim();
   const node=projectNode(row.project_status);
   if(type&&!row.project_status)throw Error('第 '+row_number+' 行仅有类型，请补充项目状态或清空类型');
   if(type&&node&&type!==node.type)throw Error('第 '+row_number+' 行类型与项目状态不符，应为「'+node.type+'」');
   if(node)row.project_status=node.status;
   if(!row.signing_term)delete row.signing_term;
   if(row.source)row.source=bySource.get(header(row.source))??row.source;
   if(row.expected_close_date){
    const d=dateAt(row_number-1,h.cols.expected_close_date);
    row.expected_close_date=isoDate(d?[d.y,d.m,d.d].join('-'):row.expected_close_date);
   }
   const value=row.estimated_amount;
   if(/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(value))row.estimated_amount=value.replaceAll(',','');
   if(/^\d{1,3}(,\d{3})+$/.test(row.quantity))row.quantity=row.quantity.replaceAll(',','');
  }
  if(row.no||row.title||row.company)rows.push(row);
 });
 if(!rows.length||rows.length>2000)throw Error('请提供 1 至 2000 条商机');
 return rows;
}
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function compareFields(r){
 const row=r.row||{},blocked=['conflict','missing'].includes(r.bucket);
 return Object.entries(fillLabels).flatMap(([key,label])=>{
  const fill=!blocked&&r.bucket==='fill'&&Object.hasOwn(r.changes||{},key);
  if(!String(row[key]??'').trim()&&!fill&&!r.notes?.[key])return [];
  const known=Object.hasOwn(r.before||{},key);
  const before=known?displayField(key,r.before[key]??''):(blocked?'未核对':fill&&!['source','demand_summary'].includes(key)?'空白':'原值未展示');
  const incoming=displayField(key,row[key]??'');
  const result=fill?displayField(key,r.changes[key]):blocked?'整行不写入':'保留原值';
  return [{label,before:before===''?'空白':before,incoming:incoming===''?'空白':incoming,result,note:blocked?r.reason:fill?'拟补录':r.notes?.[key]||'跳过'}];
 });
}
// Recreate the operator's parsed input only. No server field values.
export function correctionSheet(rows){
 const headers=['商机编号','项目名称','国家/地区',...Object.values(fillLabels),'原工作表','原行号','核对说明'];
 const body=rows.filter(r=>['conflict','missing'].includes(r.bucket)||Object.keys(r.notes||{}).length)
  .map(({row:r,reason,notes})=>[r.no,r.title,r.country,...Object.keys(fillLabels).map(k=>displayField(k,r[k])),r.sheet,r.row_number,
   [reason,fillDetail(notes)].filter(Boolean).join(' · ')].map(x=>String(x??'')));
 return body.length?[headers,...body]:[];
}
function comparison(r){
 const rows=compareFields(r);
 if(!rows.length)return '';
 return '<details class="review-diff"><summary>逐字段核对 · '+rows.length+' 项</summary>'+rows.map(x=>
  '<div><strong>'+esc(x.label)+'</strong><span>系统原值　'+esc(x.before)+'</span><span>表格值　'+esc(x.incoming)+'</span><span>预计结果　'+esc(x.result)+'</span><small>'+esc(x.note)+'</small></div>').join('')+'</details>';
}
function fieldList(values,title){
 const lines=Object.entries(fillLabels).filter(([key])=>Object.hasOwn(values??{},key))
  .map(([key,label])=>'<li><b>'+esc(label)+'</b> '+esc(displayField(key,values[key]))+'</li>');
 return '<div><small>'+title+'</small>'+(lines.length?'<ul>'+lines.join('')+'</ul>':'—')+'</div>';
}
export function showPartnerResults(root,rows,{saved=false,download,initial='',correct }={}){
 let filter=initial, page=0;

 const labels={fill:saved?'已补录':'可补录',skip:'自动跳过',conflict:'有冲突',missing:'未匹配'};
 const render=()=>{
  const list=rows.map((r,i)=>({...r,index:i})).filter(r=>!filter||filter===r.bucket||(filter==='unfilled'&&r.status==='skip'));
  const fixes=correct&&!saved?correctionSheet(list):[];
  const pages=Math.max(1,Math.ceil(list.length/25));
  const filters=Object.entries(labels).map(([key,label])=>'<button type="button" data-kind="'+key+'" aria-pressed="'+(filter===key)+'">'+label+' <b>'+rows.filter(r=>r.bucket===key).length+'</b></button>').join('');
  const body=list.slice(page*25,page*25+25).map(r=>`
    <article class="${r.multi?'fill-detail':''}"><div><strong>${esc(r.row.title||'缺少项目名称')}</strong><small>${esc(r.row.sheet)} 第 ${esc(r.row_number)} 行 · ${esc(r.inquiry_no||r.row.no||'未匹配')}</small></div>
    ${r.multi?fieldList(r.changes,saved?'已补录':'空白 → 拟补录')+fieldList(r.notes,'保留 / 跳过'):`<div><small>补录前</small>${esc(r.previous??'—')||'空白'}</div><div><small>表格合作方</small>${esc(r.company)||'空白'}</div>`}
    <div><b data-tone="${esc(r.bucket)}">${esc(labels[r.bucket])}</b><small>${esc(r.reason)}</small>
    ${r.multi&&['conflict','missing'].includes(r.bucket)?'<small>整行跳过，未写入任何字段</small>':''}
    ${saved?'<button type="button" class="ghost" data-one="'+r.index+'">下载本条</button>':''}</div>${r.multi&&!saved?comparison(r):""}</article>`).join('');
  root.innerHTML=`<section class="partner-list"><div class="partner-counts">${filters}</div>
   ${fixes.length?'<div class="review-tools"><button class="ghost" type="button" data-correct>下载'+(filter==='conflict'?'冲突行':'待修正表')+' · '+(fixes.length-1)+' 行</button><small>按当前筛选，含冲突、未匹配及字段跳过行。只需冲突行时先选「有冲突」。修正后重新选择文件并预览。系统原值按权限显示，补录不会覆盖已有值。</small><span role="status"></span></div>':''}
   <div class="partner-nav"><button class="ghost" type="button" data-kind="">全部明细</button><span>${filter==='unfilled'?'所有未补录 · ':''}${list.length} 行</span></div>
   ${body||'<p>没有符合条件的记录</p>'}
   ${pages>1?'<div class="partner-nav"><button class="ghost" type="button" data-back '+(page?'':'disabled')+'>上一页</button>'+(page+1)+' / '+pages+'<button type="button" class="ghost" data-forward '+(page+1===pages?'disabled':'')+'>下一页</button></div>':''}</section>`;
  if(fixes.length)root.querySelector('[data-correct]').onclick=async e=>{
   const b=e.currentTarget,msg=b.parentElement.querySelector('[role=status]');
   b.disabled=true;msg.textContent='正在生成…';
   try{await correct(fixes,filter);msg.textContent='已生成修正表，请查看下载列表。'}
   catch{msg.textContent='生成失败，请重新下载。'}finally{b.disabled=false}
  };
  root.querySelectorAll('[data-kind]').forEach(b=>b.onclick=()=>{filter=filter===b.dataset.kind?'':b.dataset.kind;page=0;render()});
  root.querySelectorAll('[data-one]').forEach(b=>b.onclick=()=>download(Number(b.dataset.one)+1));
  if(pages>1){
   root.querySelector('[data-back]').onclick=()=>{page--;render();root.querySelector('.partner-nav').scrollIntoView({block:'center'})};
   root.querySelector('[data-forward]').onclick=()=>{page++;render();root.querySelector('.partner-nav').scrollIntoView({block:'center'})};
  }
 };
 render();
}
