const mime='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
// Open the native dialog during the user's click, before claiming a single-use export.
export async function chooseWorkbookDestination(picker=globalThis.showSaveFilePicker){
 if(typeof picker!=='function')return null;
 return picker.call(globalThis,{suggestedName:'客户跟单导出.xlsx',types:[{description:'Excel 工作簿',accept:{[mime]:['.xlsx']}}]});
}
export async function savePreparedWorkbook(file,handle,{document:doc=globalThis.document}={}){
 if(handle){
  const stream=await handle.createWritable();
  try{await stream.write(file.blob);await stream.close()}catch(error){try{await stream.abort?.()}catch{}throw error}
  return 'saved';
 }
 // A download-only anchor, never location.assign/window.open or a visible navigation link.
 const link=doc.createElement('a');link.href=file.url;link.download=file.filename;link.rel='noopener';link.hidden=true;
 doc.body.appendChild(link);try{link.click()}finally{link.remove()}
 return 'started';
}
