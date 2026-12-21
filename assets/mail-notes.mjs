import {signedParts,signatureHtml} from './mail-signature.mjs?v=20261216-links1';
export function signatureContact(text,address){
 const contacts=(text.match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi)||[]).map(x=>x.toLowerCase());
 const sender=address.toLowerCase().trim();
 const identity=value=>value.replace(/@sales\.wonlyglobal\.com$/,'@wonlyglobal.com');
 if(contacts.some(x=>identity(x)!==identity(sender)))return {error:'请使用发件邮箱或同名的公司主邮箱、sales 邮箱'};
 return {contact:contacts.find(x=>x!==sender)||''};
}
const divider=/\n\s*-{10,}\s*原始邮件\s*-{10,}/;
export function repeatedSignature(rows,address){
 const seen=new Map();
 for(const m of rows){
  if(!m.message_id||!m.body_text)continue;
  const lines=m.body_text.split(divider)[0].split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
  const i=lines.findIndex(x=>x.toLowerCase().includes(address.toLowerCase())&&/whatsapp/i.test(x));
  if(i<2||!/^\p{L}[\p{L} .'-]{1,55}$/u.test(lines[i-2])||!/^.{1,60}WONLY GROUP$/i.test(lines[i-1]))continue;
  const part=lines.slice(i-2);
  if(part.length!==7||!/^whatsapp[:：+ 0-9().-]+[·|• ]*email[:： ]+/i.test(part[2])||
     !/^www\.wonlyglobal\.com$/i.test(part[3])||!/^Add: .{1,150}China$/i.test(part[4])||
     !/^Wonly Security Technology Holding Co[., ]*Ltd\.?$/i.test(part[5])||
     !/^If you'd prefer not to hear from us, just reply ["“]unsubscribe["”] and we'll remove you immediately\.?$/i.test(part[6]))continue;
  const text=part.join('\n');
  if((text.match(/@/g)||[]).length!==1||!part[2].toLowerCase().endsWith(address.toLowerCase())||/[<>]/.test(text))continue;
  if(seen.size&&!seen.has(text))return '';
  if(seen.has(text)&&seen.get(text)!==m.message_id)return text;
  seen.set(text,m.message_id);
 }
 return '';
}
export function withSignature(body,signature){
 return signedParts(body,signature).text;
}
export async function storeMailPictures(client,box,slot,images){
 const {data,error}=await client.functions.invoke('mail-inline-pictures',{body:{action:'store',box,slot,images}});
 if(error||!data?.id)throw Error('正文图片保存失败，请重试');
 return data.id;
}
export function mailNotes(client,$,tracking,getAI,setAI,resetAttachments=()=>{},pictures=null){
 const field=k=>$('#mail-compose-'+k), form=field('form'),from=field('from');
 const panel=document.createElement('section');
 panel.className='mail-signature';
 panel.setAttribute('aria-label','邮件签名');
 panel.innerHTML=`
 <div class="mail-signature-head">
  <strong><svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="m4 16 12-12a2.83 2.83 0 0 1 4 4L8 20l-5 1zM14 6l4 4m-6 10h9"/></svg>邮件签名</strong>
  <label>本封使用签名<input type="checkbox" class="crm-switch" checked></label>
 </div>
 <div data-source role="status"></div>
 <div data-preview dir="auto"></div>
 <details>
  <summary>导入或修改阿里签名</summary>
  <div class="mail-signature-editor">
   <p id="signature-tip">粘贴阿里邮箱签名文字，系统会添加 WONLY 标志，并将邮箱、www 或 https 开头的网址转为链接。</p>
   <div class="mail-signature-meta"><label for="signature-text">签名文字</label><span data-count></span></div>
   <textarea id="signature-text" dir="auto" maxlength="1800" class="input" rows="7" aria-label="签名文字" aria-describedby="signature-tip signature-feedback" placeholder="在这里粘贴签名文字"></textarea>
   <p id="signature-feedback" data-feedback role="status"></p>
   <div class="crm-control-actions">
    <button type="button" class="primary" data-save>保存并默认使用</button>
    <button type="button" class="secondary" data-clear>恢复自动识别</button>
   </div>
  </div>
 </details>`;
 field('body').parentElement.after(panel);
 const q=s=>panel.querySelector(s), status=document.createElement('div');
 const editor=q('textarea'),feedback=q('[data-feedback]');
 function editorFeedback(message='',invalid=false){
  editor.setAttribute('aria-invalid',String(invalid));
  feedback.textContent=message;
  q('[data-count]').textContent=editor.value.length+' / '+editor.maxLength;
 }
 editor.addEventListener('input',()=>editorFeedback());
 function setBusy(busy){
  panel.setAttribute('aria-busy',String(busy));
  for(const el of panel.querySelectorAll('button,textarea,input'))el.disabled=busy;
 }
 status.className='mail-draft-status';
 status.setAttribute('role','status');
 field('from').parentElement.after(status);
 let state,timer,queue=Promise.resolve();
 const snapshot=()=>({to:field('to').value,cc:field('cc').value,subject:field('subject').value,body:field('body').value.split(divider)[0],ai:getAI(),track:$('#mail-track').checked});
 async function rpc(s,key,operation='read',payload=null){
  const {data,error}=await client.rpc('personal_mail_note',{box_id:s.box,note_key:key,operation,payload});
  if(error)throw error;
  return data;
 }
 function paint(s,text,source){
  if(state!==s)return;
  const contact=signatureContact(text,s.address).contact;
  if(contact)source+=' · 签名联系邮箱 '+contact;
  s.signature=text;editor.value=text;editorFeedback();q('[data-source]').textContent=source;
  const view=q('[data-preview]');view.replaceChildren();
  if(text)view.innerHTML=signatureHtml(text,'./assets/wonly-gold.png');
 }
 function persist(remove=false){
  clearTimeout(timer);
  const s=state;
  if(!s||!s.key||field('quotation').value)return Promise.resolve(true);
  if(!remove&&pictures?.loading){
   status.textContent='正在读取正文图片，请稍后再试';
   if(s.dirty)timer=setTimeout(()=>persist(),800);
   return Promise.resolve(false);
  }
  if(!remove&&!s.dirty)return queue;
  const data=snapshot();
  let images=[];
  if(!remove&&pictures){
   try{
    images=pictures.read().images;
    if(images.length!==data.body.split('【正文插图】').length-1)
     throw Error('请把图片移到引用原文之前');
   }catch(err){status.textContent='草稿未保存 · '+err.message;return Promise.resolve(false)}
  }
  s.dirty=false;
  if(images.length)status.textContent='正在保存草稿和正文图片…';
  queue=queue.then(async()=>{
   try{
    // Reuse the immutable draft object when only text changed. A scheduled
    // message always gets its own copy, independent of later draft changes.
    if(images.length){
     const same=s.saved?.images.length===images.length&&images.every((img,i)=>s.saved.images[i]===img);
     data.picture_set=same?s.saved.id:await storeMailPictures(client,s.box,s.key,images);
    }
    await rpc(s,s.key,remove?'delete':'save',remove?null:data);
    s.saved=data.picture_set?{images,id:data.picture_set}:null;
    if(state===s&&!s.dirty)status.textContent=remove?'草稿已清除':
     (images.length?'已保存草稿和 '+images.length+' 张正文图片':'草稿已保存')+' · 普通附件和定时需重新选择';
    return true;
   }catch{if(state===s){s.dirty=true;status.textContent='草稿保存失败，请保留当前窗口并重试'}return false}
  });
  return queue;
 }
 function changed(e){
  if(!state||e?.target===from||(e?.target&&panel.contains(e.target))||field('quotation').value)return;
  state.dirty=true;clearTimeout(timer);timer=setTimeout(()=>persist(),800);
 }
 form.addEventListener('input',changed);
 async function start(key,restore=true){
  clearTimeout(timer);
  queue=queue.then(()=>true);
  const s=state={key,box:from.value,signature:'',address:from.selectedOptions[0].textContent.trim()};
  q('input').checked=true;
  setBusy(true);
  paint(s,'','正在读取…');status.textContent='';s.loading=true;
  const readSig=async()=>{
   try{
    const saved=await rpc(s,'signature');
    if(saved?.text)return paint(s,saved.text,'已导入 · '+s.address);
    const {data,error}=await client.from('email_messages').select('message_id,body_text').eq('mailbox_connection_id',s.box).eq('direction','outbound').eq('sender_email',s.address).order('sent_at',{ascending:false}).limit(12);
    if(error)throw error;
    const text=repeatedSignature(data,s.address);
    paint(s,text,text?'已从阿里发件识别，请核对':'未识别，请从阿里导入');
   }catch{paint(s,'','读取失败，请重新打开核对')}
  };
  await Promise.all([readSig(),(async()=>{
   if(!key||!restore)return;
   try{
    await queue;
    const d=await rpc(s,key);
    if(!d||s!==state||s.dirty)return;
    if(!field('to').readOnly)field('to').value=d.to;
    else if(field('to').value!==d.to)return;
    field('cc').value=d.cc;field('subject').value=d.subject;
    const original=field('body').value,i=original.search(divider);
    field('body').value=d.body+(i<0?'':original.slice(i));
    setAI(d.ai||null);tracking.reset(d.track!==false);
    if(d.picture_set&&pictures){
     status.textContent='正在恢复正文图片…';
     const version=pictures.version;
     try{
      const {data,error}=await client.functions.invoke('mail-inline-pictures',{body:{action:'read',box:s.box,slot:key,id:d.picture_set}});
      if(s!==state||s.dirty||pictures.version!==version)return;
      if(error)throw error;
      pictures.restore(data.images);
      s.saved={id:d.picture_set,images:data.images};
     }catch{
      if(state===s)status.textContent='正文图片未恢复，请重新打开草稿或补图。原草稿仍保留。';
      return;
     }
    }
    status.textContent=(s.saved?'已恢复草稿和 '+s.saved.images.length+' 张正文图片':'已恢复上次草稿')+' · 普通附件和定时需重新选择';
   }catch{if(state===s)status.textContent='暂时无法恢复草稿'}
  })()]);
  s.loading=false;
  if(state===s)setBusy(false);
 }
 from.addEventListener('change',()=>{
  if(!state)return;
  if(state.dirty){
   from.value=state.box;
   void persist().then(ok=>{status.textContent=ok?'已保存当前草稿，请再次选择发件邮箱':'未能保存草稿，请重试'});
   return;
  }
  const key=state.key;
  resetAttachments();
  if(key&&!key.startsWith('reply:')){
   if(!field('to').readOnly)field('to').value='';
   field('cc').value='';field('subject').value='';field('body').value='';setAI(null);
   field('scheduled-at').value='';tracking.reset();
  }
  void start(key,!key?.startsWith('reply:'));
 });
 async function saveSignature(clear){
  const s=state,text=q('textarea').value.trim();
  if(!s||s.loading||s.saving)return;
  const {error}=signatureContact(text,s.address);
  if(!clear&&error){editorFeedback(error+'。当前发件邮箱为 '+s.address,true);editor.focus();return}
  if(!clear&&(!text||text.length>1800||/[<>]/.test(text)||text.includes('原始邮件'))){editorFeedback('请粘贴纯文字签名',true);editor.focus();return}
  s.saving=true;
  editorFeedback(clear?'正在恢复自动识别…':'正在保存…');
  setBusy(true);
  try{
   if(await rpc(s,'signature',clear?'delete':'save',clear?null:{text})!==true)throw Error();
   const stored=await rpc(s,'signature');
   if(clear?stored!=null:stored?.text!==text)throw Error();
   if(state!==s)return;
   if(clear){q('details').open=false;await start(s.key,false);return}
   else {q('input').checked=true;paint(s,text,'已保存并默认使用 · '+s.address)}
   q('details').open=false;
  }catch{if(state===s)editorFeedback(clear?'未能确认恢复结果，请重试':'签名未能确认保存，请重试')}
  finally{s.saving=false;if(state===s)setBusy(false)}
 }
 q('[data-save]').onclick=()=>saveSignature(false);
 q('[data-clear]').onclick=()=>saveSignature(true);
 function checkSignature(){
  if(!state||state.loading||state.saving||from.value!==state.box)return '请等待发件邮箱和签名加载完成';
  if(q('input').checked&&q('textarea').value.trim()!==state.signature){
   q('details').open=true;q('textarea').focus();
   return '签名有未保存的修改，请先保存，或取消勾选本封使用签名';
  }
  return '';
 }
 return {start,changed,persist,checkSignature,signature:()=>q('input').checked?state?.signature||'':'',loading:()=>state?.loading};
}
