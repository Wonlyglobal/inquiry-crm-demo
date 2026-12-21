export const MB=1024**2, MAX_FILES_BYTES=4096*MB;
const DIRECT=50*MB, TRY_ZIP=100*MB;
const formats=/\.(pdf|docx?|xlsx?|pptx?|txt|csv|jpe?g|png|webp|zip|gz|mp4|mov|webm|dwg|dxf|step|stp|rar|7z)$/i;
const bytes=items=>items.reduce((n,f)=>n+Number(f.sizeBytes??f.size),0);
const filename=item=>String(item.name||'').split('/').pop().trim();
const size=n=>(n/MB).toFixed(1)+' MB';
export function modeFor(total,scheduled,force){
 if(!total)return 'empty';
 if(scheduled||force||total>TRY_ZIP)return 'link';
 return total>DIRECT?'compress':'direct';
}
export async function compressLocal(files){
 if(typeof CompressionStream!=='function')return files;
 const output=[];
 for(const file of files){
  if(file.size>TRY_ZIP||/\.(zip|gz|rar|7z|jpe?g|png|webp|mp4|mov|webm)$/i.test(file.name)){
   output.push(file);continue;
  }
  const blob=await new Response(file.stream().pipeThrough(new CompressionStream('gzip'))).blob();
  output.push(blob.size<file.size?new File([blob],file.name+'.gz',{type:'application/gzip'}):file);
 }
 return output;
}
export async function planFiles(files,materials,scheduled,force,days,compress=compressLocal){
 const count=files.length+materials.length,total=bytes(files)+bytes(materials);
 if(count>100||total>MAX_FILES_BYTES)throw Error('每封最多 100 个文件，合计不超过 4 GB');
 if(![7,30,90].includes(days))throw Error('请重新选择有效期');
 for(const item of [...files,...materials]){
  const name=filename(item);
  if(!Number.isSafeInteger(bytes([item]))||bytes([item])<1)throw Error('文件为空或大小未知，请重新选择');
  if(!formats.test(name)||name.length>180||/[\\<>\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(name))throw Error('文件格式或名称不支持：'+name);
 }
 let mode=modeFor(total,scheduled,force),compressed=false;
 if(mode==='compress'){
  mode='link';
  if(files.length&&bytes(materials)<DIRECT){
   try{
    const smaller=await compress(files);
    if(bytes(smaller)+bytes(materials)<=DIRECT&&smaller.every(f=>f.name.length<=180)){
     mode='direct';files=smaller;compressed=true;
    }
   }catch{/* Preserve originals and show the fallback before confirmation. */}
  }
 }
 const linked=mode==='link';
 const label=linked?count+' 个原文件 · 有效期 '+days+' 天 · 持有链接的人均可下载':
  count?(compressed?'压缩后直发（.gz）':'普通附件直发')+' · '+size(bytes(files)+bytes(materials)):'';
 return {linked,files,materials,count,days,label};
}

// The authenticated session can insert only the exact reserved object. No overwrite or read.
const storage='https://plhverjihjilnuhlhlxi.supabase.co/storage/v1/upload/resumable';
export async function uploadFile(client,file,path,progress,request=fetch){
 async function call(url,method,headers={},body){
  const {data,error}=await client.auth.getSession();
  if(error||!data?.session?.access_token)throw Error('请重新登录');
  return request(url,{method,redirect:'error',headers:{Authorization:'Bearer '+data.session.access_token,
   'Tus-Resumable':'1.0.0',...headers},body,signal:AbortSignal.timeout(120000)});
 }
 const metadata=Object.entries({bucketName:'mail-files',objectName:path,contentType:'application/octet-stream',cacheControl:'0'})
  .map(([k,v])=>k+' '+btoa(v)).join(',');
 const created=await call(storage,'POST',{'Upload-Length':String(file.size),'Upload-Metadata':metadata});
 if(!created.ok||!created.headers.get('Location'))throw Error(created.status===413?'文件超出存储服务的单文件上限，请联系管理员或改用已有的画册下载链接':'上传未开始，请核对存储限额和账号权限');
 const url=new URL(created.headers.get('Location'),storage);
 if(![new URL(storage).origin,'https://plhverjihjilnuhlhlxi.storage.supabase.co'].includes(url.origin)||!url.pathname.startsWith(new URL(storage).pathname+'/'))throw Error('上传地址异常');
 let offset=0,retries=0;
 while(offset<file.size){
  const end=Math.min(offset+6*MB,file.size);
  try{
   const sent=await call(url.href,'PATCH',{'Upload-Offset':String(offset),'Content-Type':'application/offset+octet-stream'},file.slice(offset,end));
   if(!sent.ok||sent.headers.get('Upload-Offset')!==String(end))throw Error();
   offset=end;retries=0;
  }catch{
   if(++retries>2)throw Error('上传中断，请检查网络后重试');
   const check=await call(url.href,'HEAD');
   const next=check.headers.get('Upload-Offset');
   if(!check.ok||![String(offset),String(end)].includes(next))throw Error('上传进度不一致，请重试');
   offset=Number(next);
  }
  progress(offset);
 }
}
export async function stageFiles(client,plan,status,unchanged){
 if(!plan.linked)return null;
 const all=[...plan.files,...plan.materials];
 const items=all.map((f,i)=>({name:filename(f),size:bytes([f]),material:i<plan.files.length?null:f.id}));
 const {data,error}=await client.rpc('start_mail_files',{items,valid_days:plan.days});
 if(error||!data?.bundle||data.files?.length!==items.length)throw Error('请检查文件、账号权限和存储额度后重试');
 let completed=0;
 const report=n=>status('正在准备附件 · '+Math.floor((completed+n)*100/bytes(all))+'%');
 for(const [i,row] of data.files.entries()){
  if(!unchanged())throw Error('写信内容已变化，请重新确认');
  if(i<plan.files.length)await uploadFile(client,plan.files[i],data.bundle+'/'+row.id,n=>{
   if(!unchanged())throw Error('写信内容已变化，请重新确认');
   report(n);
  });
  else{
   status('正在转存物料 '+(i+1)+' / '+items.length+' · '+items[i].name);
   const result=await client.functions.invoke('material-library',{body:{action:'stage-mail-file',file_id:row.id}});
   if(result.error||!result.data?.ready)throw Error('物料转存失败，请重新选择，或从电脑上传原文件');
  }
  completed+=items[i].size;
  report(0);
 }
 return data.bundle;
}

export async function showMailFiles(host,client,ref,confirm){
 const panel=document.createElement('details');
 panel.className='mail-file-log';
 const title=document.createElement('summary');
 title.textContent='限时附件 · 下载与撤回';
 panel.append(title);
 host.prepend(panel);
 let result;
 try{result=await client.rpc('my_mail_files',{ref_id:ref})}catch{result={error:true}}
 const {data,error}=result;
 if(!panel.isConnected)return;
 if(error||!data?.length){title.textContent=error?'限时附件记录读取失败，请刷新重试':'暂无限时附件';return}
 title.textContent+='（最近 '+data.length+' 封）';
 const date=d=>new Date(d).toLocaleString('zh-CN');
 for(const row of data){
  const item=document.createElement('article');
  const header=document.createElement('strong');
  header.textContent=row.subject+' · '+row.recipient;
  const note=document.createElement('p');
  const revoked=!!row.revoked_at,expired=Date.parse(row.expires_at)<=Date.now();
  note.setAttribute('role','status');
  note.textContent=revoked?'已撤回':expired?'已过期':'有效至 '+date(row.expires_at);
  item.append(header,note);
  for(const f of row.files){
   const line=document.createElement('p');
   line.textContent=f.name+' · '+(row.engagement?'下载请求 '+f.requests+' 次'+(f.last?' · 最近 '+date(f.last):''):'已关闭追踪');
   item.append(line);
  }
  if(!revoked&&!expired){
   const button=document.createElement('button');
   button.type='button';button.className='ghost';button.textContent='撤回本封链接';
   button.onclick=async()=>{
    if(!await confirm('撤回后，本封邮件的所有附件链接将停止签发下载地址。已签发的地址最多仍可使用 60 秒，已下载的文件无法收回。',{title:'撤回附件链接',confirmText:'确认撤回'}))return;
    button.disabled=true;button.textContent='撤回中…';
    try{
     const result=await client.rpc('revoke_mail_files',{bid:row.id});
     if(result.error)throw Error();
     note.textContent='已撤回';button.remove();if(card)card.textContent='附件链接已撤回';
    }catch{note.textContent='撤回未确认，请刷新核对';button.disabled=false;button.textContent='重试撤回'}
   };
   item.append(button);
  }
  panel.append(item);
  const card=row.engagement&&host.querySelector('[data-file-track="'+row.engagement+'"]');
  if(card)card.textContent='附件下载请求 '+row.files.reduce((n,f)=>n+Number(f.requests),0)+' 次 · '+note.textContent;
 }
}
