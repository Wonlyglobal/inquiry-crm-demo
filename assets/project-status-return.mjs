import {mountWorkbookPicker} from './workbook-picker.mjs';
import {cityHeaders,termHeaders,numberedHeaders,customerHeaders,previousHeaders,inputHeaders,originalHeaders} from './customer-template.mjs?v=20261217-leads27';
import {projectNode} from './project-nodes.mjs?v=20261216-nodes17';

const text = x => String(x ?? '').replace(/\r\n?/g,'\n').trim();
export async function digest(bytes) {
 const hash = await crypto.subtle.digest('SHA-256',bytes);
 return Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('');
}
export async function identity(row) {
 return digest(new TextEncoder().encode(JSON.stringify(row.slice(0,15).map(text))));
}
export async function readReturns(X,bytes) {
 const book=X.read(bytes,{type:'array',cellFormula:true,cellDates:false,sheetRows:501});
 if(book.SheetNames.length!==1)throw Error('请使用一张工作表的原始 17、22、23、24、25 或 27 列 Excel');
 const s=book.Sheets[book.SheetNames[0]];
 const rect=X.utils.decode_range(s['!fullref']||s['!ref']||'A1');
 const formats=[inputHeaders,originalHeaders,previousHeaders,cityHeaders,termHeaders,numberedHeaders,customerHeaders].filter(h=>h.length===rect.e.c+1);
 if(rect.e.r>498||!formats.length||rect.s.r||rect.s.c)throw Error('需要原表 17、22、23、24、25 或 27 列，最多 498 条商机');
 if(Object.values(s).some(c=>c?.f||c?.F||c?.t==='e'))throw Error('请先移除公式和错误值，保留原表数据');
 const [head,...rows]=X.utils.sheet_to_json(s,{header:1,range:0,defval:'',raw:true,blankrows:true});
 const headers=formats.find(keys=>keys.every((key,j)=>text(head?.[j])===key));
 if(!headers)throw Error('表头或列顺序不符，请使用原始 17、22、23、24、25 或 27 列文件');
 const items=[],lines=[];
 // Restore A:Q of the old file before hashing. Never include system data.
 const order=inputHeaders.map(key=>headers.indexOf(key));
 for(const [i,cells] of rows.entries()){
  const row=order.map(index=>cells[index]);
  if(!row.some(v=>text(v)))continue;
  const line=i+2,node=projectNode(row[16]),type=text(row[15]);
  if(!node&&text(row[16]))throw Error('第 '+line+' 行项目状态不在 15 个选项中');
  if(node&&type&&type!==node.type)throw Error('第 '+line+' 行类型不符，请清空「类型」列或改为'+node.type);
  lines.push({line,label:text(row[11])||text(row[0])||text(row[1])||'未命名商机',node:node?.status,type:node?.type});
  if(node)items.push({line,node:node.status,digest:await identity(row)});
 }
 return {lines,items,file_digest:await digest(bytes)};
}
export function mountReturns(root,{client,loadXlsx,afterSave}){
 root.innerHTML=`<div style="display:grid;grid-template-columns:minmax(0,1fr);gap:14px;padding:18px;border:1px solid #dce5df;border-radius:16px;background:white">
 <strong>仅补填项目状态</strong>
 <span>支持本次 498 条总表或按业务员拆分的原表。只填「项目状态」（新版 R 列，旧版按表头定位），类型自动匹配。请保留其他业务字段原值。兼容 17、22、23、24、25、27 列，编号、城市、签约期限和系统信息不回写。</span>
 <input type="file" accept=".xlsx">
 <p class="hint">仅处理本次 360 条清单中状态仍为空的商机。不会新建商机、变更阶段、有效性或负责人，也不会发通知。</p>
 <div role="status" aria-live="polite">选择文件后自动核对，确认前不会写入。</div>
 <div style="max-height:35vh;overflow:auto" data-results hidden></div>
 </div>`;
 const file=root.querySelector('input'),msg=root.querySelector('[role=status]'),box=root.querySelector('[data-results]'),btn=document.createElement('button');
 btn.className='primary';btn.type='button';
 mountWorkbookPicker(file,'17、22、23、24、25 或 27 列 Excel 原表','XLSX');
 let pending;
 const resetButton=()=>{btn.disabled=true;btn.textContent='确认补填项目状态';};
 resetButton();box.before(btn);
 async function request(payload){
  const {data,error}=await client.rpc('return_project_statuses',payload);
  if(error)throw Error(error.message);
  return data;
 }
 function show(lines,data,done){
  box.replaceChildren();box.hidden=false;
  const byLine=new Map(data.rows.map(r=>[r.line,r]));
  const table=document.createElement('table');
  table.style.cssText='width:100%;font-size:13px;text-align:left;min-width:480px';
  const add=(cells,header=false)=>{
   const r=table.insertRow();
   for(const v of cells){
    const c=document.createElement(header?'th':'td');c.textContent=v;
    c.style.cssText='padding:9px;border-bottom:1px solid #dfebe4;overflow-wrap:anywhere;white-space:normal';
    if(header)c.style.cssText+=';position:sticky;top:0;background:#e8f2ec';
    r.append(c);
   }
  };
  add(['原行','编号 / 项目','类型','项目状态','核对结果'],true);
  for(const l of lines){
   const r=byLine.get(l.line),ready=r?.reason==='待补填';
   add([l.line,(r?.no?'#'+String(r.no).padStart(6,'0')+' · ':'')+l.label,l.type||'—',l.node||'—',ready&&done?'已补填':r?.reason||'状态留空']);
  }
  box.append(table);
  msg.textContent='共 '+lines.length+' 条 · '+(done?'已补填 '+data.updated:'可补填 '+data.ready)+' 条 · 跳过 '+(lines.length-data.ready)+' 条';
 }
 file.onchange=async()=>{
  pending=null;resetButton();box.hidden=true;
  const f=file.files[0];if(!f)return;
  file.disabled=true;msg.textContent='正在读取 Excel…';
  try{
   if(!/\.xlsx$/i.test(f.name)||f.size>5242880)throw Error('请选择不超过 5 MB 的 XLSX 文件');
   const {lines,items,file_digest}=await readReturns(await loadXlsx(),await f.arrayBuffer());
   msg.textContent='正在核对原商机及负责人…';
   const data=items.length?await request({items,file_digest}):{rows:[],ready:0};
   show(lines,data,false);
   if(data.ready){
    pending={lines,payload:{items,file_digest,confirmed_plan:data.plan}};
    btn.textContent='确认补填 '+data.ready+' 条项目状态';btn.disabled=false;
   }
  else msg.textContent+='。没有可补填项，请查看下方核对结果。';
  }catch(e){file.value='';msg.textContent='未写入。'+e.message}
  finally{file.disabled=false}
 };
 btn.onclick=async()=>{
  if(!pending)return;
  const {lines,payload}=pending;pending=null;btn.disabled=true;btn.textContent='正在补填…';file.disabled=true;
  msg.textContent='正在复核并保存项目状态…';
  try{
   const data=await request(payload);show(lines,data,true);
   try{await afterSave()}catch{msg.textContent+='。请刷新客户列表查看。'}
  }catch(e){msg.textContent=e.message+'。请重新选表核对，已填状态不会被覆盖。'}
  finally{file.disabled=false;file.value='';resetButton()}
 };
}
