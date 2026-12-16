// Only these columns participate in a supplement. Never use the row index as a CRM id.
const fields={
 no:['商机编号','商机号','询盘编号','商机ID','ID','inquiry_no'],
 title:['项目名称','工程项目名称','工程名称','商机标题','工程/项目名称(商机标题)'],
 company:['合作方','合作方名称','合作方公司名称','客户公司名称','公司名称','合作方全称']
};
const header=v=>String(v??'').normalize('NFKC').replace(/\s+/g,'').toUpperCase();
export function partnerHeader(matrix){
 for(let i=0;i<Math.min(20,matrix.length);i++){
  const line=matrix[i].map(header), cols={};
  for(const [key,names] of Object.entries(fields)){
   const matches=line.flatMap((h,n)=>names.map(header).includes(h)?[n]:[]);
   if(matches.length>1)cols[key]=-1;
   else if(matches.length)cols[key]=matches[0];
  }
  if(cols.no!==undefined)return {i,cols};
 }
 return null;
}
export function partnerRows(matrix,sheet='',formula=()=>false){
 const h=partnerHeader(matrix);
 if(!h||Object.keys(fields).some(k=>!(h.cols[k]>=0)))throw Error('请保留唯一的商机编号（或 ID）、项目名称、合作方三列。可使用 CRM 导出表或合作方核对表。');
 const rows=[];
 matrix.slice(h.i+1).forEach((cells,index)=>{
  const row_number=index+h.i+2;
  const row={sheet,row_number};
  for(const [key,col] of Object.entries(h.cols)){
   if(formula(row_number-1,col))throw Error('第 '+row_number+' 行有公式，请把编号、项目和合作方另存为值');
   row[key]=String(cells[col]??'').trim();
  }
  if(row.no||row.title||row.company)rows.push(row);
 });
 if(!rows.length||rows.length>2000)throw Error('请提供 1 至 2000 条商机');
 return rows;
}
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function showPartnerResults(root,rows,{saved=false,download,initial='' }={}){
 let filter=initial, page=0;
 const labels={fill:saved?'已补录':'可补录',skip:'自动跳过',conflict:'有冲突',missing:'未匹配'};
 const render=()=>{
  const list=rows.map((r,i)=>({...r,index:i})).filter(r=>!filter||filter===r.bucket||(filter==='unfilled'&&r.status==='skip'));
  const pages=Math.max(1,Math.ceil(list.length/25));
  const filters=Object.entries(labels).map(([key,label])=>'<button type="button" data-kind="'+key+'" aria-pressed="'+(filter===key)+'">'+label+' <b>'+rows.filter(r=>r.bucket===key).length+'</b></button>').join('');
  const body=list.slice(page*25,page*25+25).map(r=>`
    <article><div><strong>${esc(r.row.title||'缺少项目名称')}</strong><small>${esc(r.row.sheet)} 第 ${esc(r.row_number)} 行 · ${esc(r.row.no||'无编号')}</small></div>
    <div><small>补录前</small>${esc(r.previous??'—')||'空白'}</div><div><small>表格合作方</small>${esc(r.company)||'空白'}</div>
    <div><b data-tone="${esc(r.bucket)}">${esc(labels[r.bucket])}</b><small>${esc(r.reason)}</small>
    ${saved?'<button type="button" class="ghost" data-one="'+r.index+'">下载本条</button>':''}</div></article>`).join('');
  root.innerHTML=`<section class="partner-list"><div class="partner-counts">${filters}</div>
   <div class="partner-nav"><button class="ghost" type="button" data-kind="">全部明细</button><span>${filter==='unfilled'?'所有未补录 · ':''}${list.length} 行</span></div>
   ${body||'<p>没有符合条件的记录</p>'}
   ${pages>1?'<div class="partner-nav"><button class="ghost" type="button" data-back '+(page?'':'disabled')+'>上一页</button>'+(page+1)+' / '+pages+'<button type="button" class="ghost" data-forward '+(page+1===pages?'disabled':'')+'>下一页</button></div>':''}</section>`;
  root.querySelectorAll('[data-kind]').forEach(b=>b.onclick=()=>{filter=filter===b.dataset.kind?'':b.dataset.kind;page=0;render()});
  root.querySelectorAll('[data-one]').forEach(b=>b.onclick=()=>download(Number(b.dataset.one)+1));
  if(pages>1){
   root.querySelector('[data-back]').onclick=()=>{page--;render();root.querySelector('.partner-nav').scrollIntoView({block:'center'})};
   root.querySelector('[data-forward]').onclick=()=>{page++;render();root.querySelector('.partner-nav').scrollIntoView({block:'center'})};
  }
 };
 render();
}

// Local repair only. Never treat a spreadsheet row number as an opportunity ID.
export function partnerRepairRows(rows,formula=()=>false){
 if(partnerHeader(rows))return null;
 const titles=fields.title.map(header),companies=fields.company.map(header);
 const i=rows.slice(0,20).findIndex(row=>row.some(v=>titles.includes(header(v)))&&row.some(v=>companies.includes(header(v))));
 if(i<0)return null;
 const source=rows.map((row,n)=>[n===i?'商机编号':'',...row]);
 const data=partnerRows(source,'',(r,c)=>c>0&&formula(r,c-1));
 return [['商机编号','项目名称','合作方'],...data.map(r=>['',r.title,r.company])];
}
export function partnerRepairWorkbook(X,rows){
 const sheet=X.utils.aoa_to_sheet(rows);
 sheet['!cols']=[{wch:18},{wch:44},{wch:40}];
 sheet['!autofilter']={ref:sheet['!ref']};
 const book=X.utils.book_new();
 X.utils.book_append_sheet(book,sheet,'合作方补录');
 return X.write(book,{bookType:'xlsx',type:'array'});
}
