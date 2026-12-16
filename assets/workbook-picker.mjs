// Keep the native control focusable and let it handle click, keyboard and drop.
export function mountWorkbookPicker(input, title, formats){
 const label=document.createElement('label');
 if(!document.getElementById('workbook-picker-style')){
  const style=document.createElement('style');
  style.id='workbook-picker-style';
  style.textContent=`
  label.crm-workbook-picker{box-sizing:border-box;display:flex;position:relative;align-items:center;gap:14px;min-width:0;width:100%;padding:18px;border:1px dashed #b8b8b8;border-radius:14px;background:#ffffff;color:#161616;line-height:1.45;cursor:pointer;text-align:left;container-type:inline-size}
  #customer-import-workbench .crm-workbook-picker{margin:14px 0}
  label.crm-workbook-picker:hover,label.crm-workbook-picker:focus-within{background:#f7f7f7;border-color:#191919}
  label.crm-workbook-picker:focus-within{outline:3px solid #888888;outline-offset:2px}
  label.crm-workbook-picker:has(:disabled){opacity:.65}
  label.crm-workbook-picker:has([hidden]){display:none}
  label.crm-workbook-picker.selected{border-style:solid;border-color:#888}
  label.crm-workbook-picker input[type=file]{position:absolute;inset:0;opacity:0;width:100%;height:100%;margin:0!important;padding:0;cursor:pointer;z-index:1}
  label.crm-workbook-picker input:disabled{cursor:wait}
  .crm-workbook-picker svg{flex:none;color:#161616}
  .crm-workbook-picker .file-info{min-width:0;flex:1;display:grid;gap:3px}
  .crm-workbook-picker .file-info b{font-size:14px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .crm-workbook-picker .file-info small{font-size:12px;color:#616161;font-weight:400}
  .crm-workbook-picker .file-action{flex:none;background:#111111;color:white;font-weight:600;border-radius:9px;font-size:13px;padding:10px 16px}
  @container (max-width:380px){.crm-workbook-picker svg{display:none}.crm-workbook-picker .file-action{padding:9px 10px}}
  `;
  document.head.append(style);
 }
 label.className='crm-workbook-picker';
 label.innerHTML=`<svg aria-hidden="true" width="32" height="36" viewBox="0 0 32 36" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><path d="M19 2H6a2 2 0 0 0-2 2v28a2 2 0 0 0 2 2h20a2 2 0 0 0 2-2V11L19 2Z M19 2v9h9M10 17h12v10H10zM10 22h12M16 17v10"/></svg>
 <span class="file-info" aria-live="polite"><b></b><small></small></span><span class="file-action">选择文件</span>`;
 input.before(label);label.append(input);
 input.setAttribute('aria-label',title);
 const name=label.querySelector('b'),meta=label.querySelector('small');
 name.textContent=title;meta.textContent=formats+' · 最大 5 MB';
 input.addEventListener('change',()=>{
  const f=input.files?.[0];if(!f)return;
  name.textContent=f.name;label.title=f.name;
  meta.textContent=(f.size>=1048576?(f.size/1048576).toFixed(2)+' MB':Math.ceil(f.size/1024)+' KB')+' · '+formats;
  label.classList.add('selected');
  label.querySelector('.file-action').textContent='重新选择';
  input.setAttribute('aria-label','重新选择'+title+'，当前文件 '+f.name);
 });
}
