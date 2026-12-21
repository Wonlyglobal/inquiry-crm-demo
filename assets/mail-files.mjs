export const MB=1024**2, MAX_FILES_BYTES=4096*MB;
const DIRECT=50*MB, TRY_ZIP=100*MB;
const formats=/\.(pdf|docx?|xlsx?|pptx?|txt|csv|jpe?g|png|webp|zip|gz|mp4|mov|webm|dwg|dxf|step|stp|rar|7z)$/i;
const bytes=items=>items.reduce((n,f)=>n+Number(f.sizeBytes??f.size),0);
const filename=item=>String(item.name||'').split('/').pop().trim();
export const mailFormat=item=>formats.test(filename(item))&&filename(item).length<=180;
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
 if(materials.length&&days>30)throw Error('物料库链接最长 30 天');
 let mode=modeFor(total,scheduled,force||materials.length>0),compressed=false;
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
 if(bytes(files)>DIRECT)throw Error('本地文件超过 50 MB，请先上传到物料库，再从「我上传的」选择');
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
   status('正在核验物料分享权限 '+(i+1)+' / '+items.length+' · '+items[i].name);
   const result=await client.functions.invoke('material-library',{body:{action:'stage-mail-file',file_id:row.id}});
   if(result.error||!result.data?.ready)throw Error('物料已变化或无分享权限，请核对物料库账号后重新选择');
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

// Interpret only the current subject and newly written text, never quoted correspondence.
const normalize=s=>String(s||'').toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').replace(/[‐‑–—]/g,'-');
const languageNames={Spanish:'西班牙语',English:'英语',French:'法语',Portuguese:'葡萄牙语',Chinese:'中文',Arabic:'阿拉伯语',Russian:'俄语'};
const languageTerms=[
 ['西班牙语',/\b(hola|estimad[oa]s?|espanol|gracias|puertas?|cerraduras?|adjuntamos|enviamos|nuestro|para|necesitamos|quisiera|podria|adjunto|acero|incendios|madera|saludos|informacion|oferta|catalogo)\b/g],
 ['葡萄牙语',/\b(portugues|obrigad[oa]|portas?|fechaduras?|madeira|prezad[oa]|incendio|seguranca|informacoes|orcamento)\b/g],
 ['法语',/\b(bonjour|merci|portes?|serrures?|bois|francais|veuillez|notre|pour|acier|cordialement)\b/g],
 ['英语',/\b(dear|hello|attached|the|this|please|doors?|locks?|find|information|steel|fire|smart|our|for|would|send)\b/g],
];
const topics=[
 ['防火门','防火门|防火钢门|fire door|fire rated|fire-rated|fireproof|cortafuego|corta fuego|contra incendio|puerta ignifuga|coupe-feu|противопожар|ابواب الحريق'],
 ['防盗门','防盗门|安全门|security door|anti-theft door|puerta de seguridad|puertas de seguridad|puerta blindada|puerta acorazada|porte blindee|باب امان'],
 ['木门','木门|实木门|wooden door|wood door|madera|porte en bois|madeira|деревянн|باب خشبي'],
 ['钢质门','钢质门|钢制门|钢门|钢板门|steel door|puerta de acero|puertas de acero|porte en acier|стальн|باب فولاذي'],
 ['铝合金门','铝合金门|铝门|aluminium door|aluminum door|aluminio|porte en aluminium'],
 ['入户门','入户门|进户门|entrance door|entry door|front door|puerta de entrada|puertas de entrada'],
 ['室内门','室内门|内门|interior door|internal door|puertas interiores|puerta interior|puertas de interior'],
 ['车库门','车库门|garage door|puerta de garaje|puertas de garaje'],
 ['推拉门','推拉门|sliding door|puerta corredera|puertas correderas|puerta corrediza'],
 ['智能锁','智能锁|指纹锁|电子锁|智能门锁|掌静脉|smart lock|smart door lock|digital lock|fingerprint lock|electronic lock|cerradura inteligente|cerraduras inteligentes|cerradura digital|cerraduras digitales|cerradura electronica|cerradura biometrica|fechadura digital|serrure connectee|умный замок|قفل ذكي'],
 ['机械锁','机械锁|mechanical lock|cerradura mecanica|cerraduras mecanicas'],
 ['锁芯','锁芯|lock cylinder|cilindro de cerradura|cilindros de cerradura'],
 ['锁体','锁体|mortise lock|lock body|cuerpo de cerradura'],
 ['踢脚线','踢脚线|skirting board|rodapie|zocalo'],
 ['门窗','门窗|windows and doors|puertas y ventanas'],
].map(([name,list])=>[name,list.split('|')]);
const kinds=[['画册',/画册|目录|样本|catalog|brochure|folleto|型录/],['视频',/视频|video|演示|\.mp4|\.mov/],['证书',/认证|证书|certific|test report/],['安装说明',/说明书|安装|manual|instala|installation/],['参数表',/规格|参数|data ?sheet|ficha tecnica|specificat/]];
function products(s){
 const specific=topics.filter(([,keys])=>keys.some(k=>s.includes(k)));
 if(!specific.some(([n])=>/锁/.test(n))&&/门锁|锁具|\blocks?\b|cerraduras?|fechaduras?|serrures?/.test(s))specific.push(['门锁',['锁','lock','cerradura','fechadura','serrure']]);
 if(!specific.some(([n])=>n.includes('门')||n.includes('锁'))&&/门|\bdoors?\b|\bpuertas?\b|\bportes?\b/.test(s))specific.push(['门类',['门','door','puerta','porte']]);
 return specific;
}
function codes(s){
 return [...new Set([...s.matchAll(/(?<![a-z0-9])([a-z]{1,4})[- ]?(\d{2,5})(?:-?([a-z]{1,2}))?(?![a-z0-9])/gi)]
  .filter(m=>!/^(iso|en|bs|ul|din|gb|astm|nfpa|usd|eur|qty|lot|po|rfq|no|tel|for|the|of|de|un|el|la)$/i.test(m[1]))
  .map(m=>(m[1]+m[2]+(m[3]||'')).toUpperCase()))].slice(0,5);
}
export function mailCriteria(subject,body,language){
 const raw=subject+'\n'+body.split(/(?:^|\n)(?:\s*>|\s*-{3,}\s*(?:原始邮件|original message|mensaje original)|On .{1,250} wrote:|El .{1,250} escribi[oó]:|From:|De:|发件人:|--\s*$)/im)[0].slice(0,12000);
 const s=normalize(raw);
 const best=languageTerms.map(([name,regex])=>[name,(s.match(regex)||[]).length]).sort((a,b)=>b[1]-a[1])[0];
 const lang=/西班牙语|西语|\bin spanish\b|\ben espanol\b/.test(s)?'西班牙语':/[\u0600-\u06ff]{3}/.test(s)?'阿拉伯语':/[а-я]{4}/i.test(s)?'俄语':/[\u4e00-\u9fff]{3}/.test(s)&&best[1]<3?'中文':best[1]&&!(best[0]==='英语'&&best[1]<3&&language!=='English')?best[0]:languageNames[language]||'';
 const models=codes(s),matched=products(s),kind=kinds.find(([,r])=>r.test(s))?.[0];
 const terms=models.length?models.flatMap(code=>[code,code.replace(/([a-z])(\d)/i,'$1-$2'),code.replace(/([a-z])(\d)/i,'$1 $2')]):matched.flatMap(([,keys])=>keys);
 return {language:lang,models,topics:matched.map(([name])=>name),kind,terms:[...new Set(terms)].slice(0,36)};
}
export function rankCatalog(items,criteria){
 const {language,models,topics:wanted,kind}=criteria;
 if(!wanted.length&&!models.length)return [];
 return items.flatMap(asset=>{
  if(asset.type==='设计源文件'||!formats.test(asset.name)||asset.sizeBytes>MAX_FILES_BYTES)return [];
  const file=normalize(asset.name),path=normalize([asset.name,asset.relativePath,...(asset.tags||[])].join(' '));
  const known=asset.language&&!['未知','无配音/字幕'].includes(asset.language);
  if(known&&asset.language!==language)return [];
  const lang=known?asset.language:[['西班牙语',/西语|西班牙|espanol|spanish|(?:^|[\W_])es(?:[\W_]|$)/],['英语',/英语|英文|english|(?:^|[\W_])en(?:[\W_]|$)/],['中文',/中文|chinese/],['法语',/法语|法文|french|francais/],['俄语',/俄语|俄文|russian/],['葡萄牙语',/葡语|葡萄牙语|portugues/],['阿拉伯语',/阿语|阿拉伯|arabic/]].find(([,r])=>r.test(path))?.[0];
  if(language&&lang!==language)return [];
  const ownCodes=codes(file),matches=(ownCodes.length?ownCodes:codes(path)).filter(code=>models.includes(code));
  if(models.length&&!matches.length)return [];
  const exact=products(file).map(([n])=>n),all=products(path).map(([n])=>n);
  const common=wanted.filter(t=>all.includes(t)||(t==='门类'&&all.some(n=>n.includes('门')&&!n.includes('锁')))||(t==='门锁'&&all.some(n=>n.includes('锁'))));
  if(!matches.length&&!common.length)return [];
  if(wanted.length&&exact.length&&!exact.some(n=>wanted.includes(n))&&!wanted.some(n=>n==='门类'||n==='门锁'))return [];
  const type=kinds.find(([,re])=>re.test(file+' '+asset.type))?.[0];
  const why=[lang,...matches,...common,type].filter(Boolean).join(' · ');
  const score=matches.length*60+common.length*20+(exact.some(t=>wanted.includes(t))?10:0)+(kind&&kind===type?25:0)+(known?5:0)+(/\.pdf$/i.test(file)?4:0);
  return [{...asset,why,score}];
 }).sort((a,b)=>b.score-a.score||Date.parse(b.updatedAt)-Date.parse(a.updatedAt)).slice(0,12);
}
