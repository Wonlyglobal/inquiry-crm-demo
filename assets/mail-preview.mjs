import {outboundHtml,embeddedLogo} from './mail-preview-renderer.mjs?v=20261216-links1';

import {prepareInline,marker} from './mail-inline.mjs?v=20261221a';
export async function previewDocument({body,signature,scheduled,track,images=[]}){
 const value=body.trim();
 if(signature?.includes(marker))throw Error('请检查签名中的插图标记');
 const inline=prepareInline(value,images,true);
 const content=scheduled?value:value.slice(0,50000);
 const html=inline.render(await outboundHtml(track?inline.separate(content):content,signature,scheduled,track));
 // srcdoc has no access to the CRM document. Replace mail-only image sources locally.
 const safe=html.replace(/src="(?:cid:preview-logo|https:\/\/letter\.foreverdoodle\.com\/wonly-logo-gold\.png)"/g,'src="data:image/png;base64,'+embeddedLogo+'"');
 return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"><style>a[href="#"]{pointer-events:none}</style></head><body>${safe}</body></html>`;
}

function element(tag,cls,text){
 const el=document.createElement(tag);
 el.className=cls;
 if(text!=null)el.textContent=text;
 return el;
}
export async function openMailPreview({form,notes,senderName,materials,plan,images}){
 const field=id=>form.querySelector('#mail-compose-'+id);
 const value=id=>field(id).value.trim();
 const email=field('from').selectedOptions[0]?.textContent.trim();
 const scheduled=value('scheduled-at');
 const subject=value('subject');
 const attachments=[...(plan?.files||field('files').files),...materials];
 const dialog=element('dialog','mail-preview');
 dialog.setAttribute('aria-labelledby','mail-preview-title');
 dialog.innerHTML=`<div class="preview-toolbar">
  <h3 id="mail-preview-title">邮件预览</h3>
  <div role="group" aria-label="预览设备">
   <button type="button" data-device="desktop"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="3" width="20" height="14" rx="2"/><path d="M12 17v4m-5 0h10"/></svg>电脑</button>
   <button type="button" data-device="phone"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="2" width="14" height="20" rx="3"/><path d="M10 18h4"/></svg>手机</button>
  </div>
  <button type="button" data-back aria-label="关闭预览">×</button>
 </div>
 <div class="preview-viewport"><article class="recipient-mail"><div class="recipient-head"></div><iframe sandbox="allow-popups allow-popups-to-escape-sandbox" referrerpolicy="no-referrer" title="收件人邮件正文"></iframe></article></div>
 <div class="preview-bottom"><div role="status"></div><button type="button" class="primary" data-back>返回编辑</button></div>`;
 const q=s=>dialog.querySelector(s);
 const header=q('.recipient-head'),paper=q('article'),footer=q('[role=status]');
 header.append(element('h4','',(scheduled?subject:subject.slice(0,300))||'（无主题）'));
 for(const [title,content] of [['发件人',senderName?senderName+' <'+email+'>':email],['收件人',value('to')||'未填写'],['抄送',value('cc')]]){
  if(!content)continue;
  const row=element('div','recipient-row');
  row.append(element('span','',title),element('bdi','',content));
  header.append(row);
 }
 const frame=q('iframe');
 const doc=await previewDocument({images,body:value('body'),signature:notes.signature(),scheduled,track:form.querySelector('#mail-track').checked});
 if(!form.isConnected||form.closest('.hidden'))return;
 frame.srcdoc=doc;
 if(attachments.length){
  const list=element('div','recipient-files');
  list.append(element('strong','',plan?.label||attachments.length+' 个附件'));
  for(const file of attachments)list.append(element('span','',file.name));
  paper.append(list);
 }
 if(plan?.linked)footer.append(element('strong','','实际发送时将在正文上方附上下载链接，预览不会上传文件。'));
 if(!scheduled&&(subject.length>300||value('body').length>50000))footer.append(element('strong','','内容超出发送长度，预览仅显示可发送部分。'));
 footer.append(element('span','',(scheduled?'定时发送 · '+scheduled.replace('T',' ')+'。':'')+'按发信 HTML 预览，未发送。不同邮箱的排版可能略有差异。'));
 const devices=dialog.querySelectorAll('[data-device]');
 function resize(){
  const viewport=q('.preview-viewport');
  const width=dialog.dataset.view==='phone'?375:720;
  const available=viewport.clientWidth-parseFloat(getComputedStyle(viewport).paddingInlineStart)*2;
  const zoom=Math.min(1,Math.max(0.25,available/width));
  paper.style.zoom=String(zoom);
  frame.style.height=Math.max(400,Math.floor((viewport.clientHeight-48)/zoom)-header.offsetHeight-(q('.recipient-files')?.offsetHeight||0))+'px';
 }
 function select(view){
  dialog.dataset.view=view;
  frame.title=(view==='phone'?'手机':'电脑')+'邮件正文';
  devices.forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.device===view)));
  resize();
  q('.preview-viewport').scrollTop=0;
 }
 devices.forEach(button=>button.onclick=()=>select(button.dataset.device));
 dialog.querySelectorAll('[data-back]').forEach(button=>button.onclick=()=>dialog.close());
 dialog.addEventListener('keydown',e=>{if(e.key==='Escape')e.stopPropagation()});
 const observer=new ResizeObserver(resize);
 dialog.addEventListener('close',()=>{observer.disconnect();dialog.remove()},{once:true});
 document.body.append(dialog);
 dialog.showModal();
 observer.observe(q('.preview-viewport'));
 select(matchMedia('(max-width:600px)').matches?'phone':'desktop');
}
