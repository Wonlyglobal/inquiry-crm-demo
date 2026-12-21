import {marker,maxImages,checkSizes,imageFormat,prepareInline} from './mail-inline.mjs?v=20261221a';

// Keep the plain-text form contract for templates, AI checks and draft saving.
// Each picture separates two native text fields. No pasted HTML is executed.
export function pictureEditor(body,schedule){
 const field=body.parentElement,choose=field.querySelector('[data-insert-picture]');
 const notice=field.querySelector('[role=status]'),box=field.querySelector('[data-picture-body]');
 const picker=document.createElement('input');
 picker.type='file';picker.accept='image/png,image/jpeg,image/gif';picker.multiple=true;
 let pieces=[],pictures=[],active=body,revision=0,loading=false;
 const value=Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value');
 const text=()=>pieces.map(el=>el.value).join(marker);
 const display=message=>{
  const missing=pictures.some(item=>!item);
  choose.disabled=loading;
  choose.textContent=loading?'读取中…':'插入图片';
  notice.textContent=message||(missing?'部分图片未恢复，请重新打开草稿或补图后再发送。':
   pictures.length&&schedule.value?'已插入 '+pictures.length+' 张 · 图片将随定时邮件一起发送。':
   pictures.length?'已插入 '+pictures.length+' 张 · 图片将嵌入邮件正文。':'');
 };
 function update(){
  revision++;
  if(pieces.length)value.set.call(body,text());
  body.dispatchEvent(new Event('input',{bubbles:true}));
  display();
 }
 function fit(el){
  el.style.height='auto';
  el.style.height=(el.scrollHeight+2)+'px';
 }
 function focusAt(el,start,end=start){
  el.focus();el.setSelectionRange(start,end);
  active=el;
 }
 function draw(parts,index=0,offset=0,focus=true){
  box.replaceChildren();
  body.hidden=!!pictures.length;
  body.required=!body.hidden;
  box.hidden=!body.hidden;
  active=body;pieces=[];
  field.querySelector('label').htmlFor=body.hidden?'mail-picture-first':body.id;
  if(!body.hidden){
   value.set.call(body,parts[0]);
   if(focus)focusAt(body,offset);
  }else{
   parts.forEach((part,i)=>{
    const el=document.createElement('textarea');
    if(!i)el.id='mail-picture-first';
    el.rows=1;el.className='input mail-directional';
    el.dir=body.dir;el.value=part;
    el.setAttribute('aria-label','邮件正文第 '+(i+1)+' 段');
    el.placeholder=i?'继续输入正文…':'输入正文…';
    el.onfocus=()=>{active=el};
    el.oninput=e=>{e.stopPropagation();fit(el);update()};
    pieces.push(el);box.append(el);
    if(i===pictures.length)return;
    const row=document.createElement('figure'),item=pictures[i];
    if(item){
     const img=new Image();
     img.src=item.src;img.alt='正文图片 '+(i+1);img.draggable=false;row.append(img);
    }else{
     const add=document.createElement('button');
     add.type='button';add.className='secondary';add.textContent='重新插入图片 '+(i+1);
     add.onclick=()=>openPicker(i);row.append(add);
    }
    const remove=document.createElement('button');
    remove.type='button';remove.className='secondary';remove.textContent='移除图片 '+(i+1);
    remove.onclick=()=>{
     const current=pieces.map(el=>el.value),pos=current[i].length;
     current.splice(i,2,current[i]+current[i+1]);pictures.splice(i,1);
     draw(current,i,pos);update();
    };
    row.append(remove);box.append(row);
   });
   pieces.forEach(fit);
   active=pieces[index];
   if(focus)focusAt(active,offset);
  }
  display();
 }
 // Programmatic writes from drafts, AI and templates go through this setter.
 // A new message must never inherit another message's image data.
 Object.defineProperty(body,'value',{
  configurable:true,get(){return value.get.call(body)},
  set(next){
   revision++;
   value.set.call(body,next);
   const parts=body.value.split(marker);
   if(parts.length>maxImages+1)parts.splice(0,parts.length,body.value);
   pictures=Array(parts.length-1).fill(null);
   draw(parts,0,0,false);
  }
 });
 const nativeFocus=body.focus.bind(body),nativeSelect=body.setSelectionRange.bind(body);
 body.focus=opts=>pieces.length?active.focus(opts):nativeFocus(opts);
 body.setSelectionRange=(start,end,...rest)=>{
  if(!pieces.length)return nativeSelect(start,end,...rest);
  for(const piece of pieces){
   if(start<=piece.value.length)return focusAt(piece,start,end);
   const delta=piece.value.length+marker.length;
   start-=delta;end-=delta;
  }
 };
 new MutationObserver(()=>pieces.forEach(el=>el.dir=body.dir)).observe(body,{attributes:true,attributeFilter:['dir']});
 let width=0;
 new ResizeObserver(([entry])=>{
  if(width!==entry.contentRect.width){width=entry.contentRect.width;pieces.forEach(fit)}
 }).observe(box);
 schedule.addEventListener('input',()=>display());
 body.addEventListener('input',()=>revision++);
 function openPicker(replace=-1){
  if(loading)return;
  const version=revision;
  picker.multiple=replace<0;picker.value='';
  picker.onchange=()=>{if(version===revision)void insert([...picker.files],replace)};
  picker.click();
 }
 choose.onclick=()=>openPicker();
 for(const target of [box,body]){
  target.addEventListener('paste',e=>{
   if(!e.clipboardData?.files.length)return;
   e.preventDefault();void insert([...e.clipboardData.files]);
  });
  target.addEventListener('dragover',e=>{if(e.dataTransfer.types.includes('Files'))e.preventDefault()});
  target.addEventListener('drop',e=>{
   if(!e.dataTransfer.files.length)return;
   e.preventDefault();
   if(e.target.tagName==='TEXTAREA')active=e.target;
   void insert([...e.dataTransfer.files]);
  });
 }
 async function insert(files,replace=-1){
  if(!files.length||loading)return;
  const version=++revision,at=active,start=at.selectionStart,end=at.selectionEnd;
  const quote=body.value.search(/\n\s*-{10,}\s*原始邮件\s*-{10,}/);
  const offset=pieces.slice(0,pieces.indexOf(at)).reduce((n,e)=>n+e.value.length+marker.length,0);
  if(replace<0&&quote>=0&&offset+start>quote){
   display('请把光标移到引用原文之前，再插入图片。');return;
  }
  loading=true;display('正在读取图片…');
  let error='';
  try{
   checkSizes(pictures.length+(replace<0?files.length:0),
    pictures.reduce((n,item)=>n+(item?.bytes||0),0)+files.reduce((n,file)=>n+file.size,0));
   const list=await Promise.all(files.map(async file=>{
    const base64=await new Promise((resolve,reject)=>{
     const reader=new FileReader();
     reader.onload=()=>resolve(reader.result.split(',')[1]);
     reader.onerror=()=>reject(Error('无法读取图片，请重试'));
     reader.readAsDataURL(file);
    });
    const {type,bytes}=imageFormat(base64);
    const img=new Image();
    img.src='data:'+type+';base64,'+base64;
    try{await img.decode()}catch{throw Error('图片无法打开，请换一张重试')}
    return {src:img.src,bytes,base64};
   }));
   if(revision!==version)throw Error('正文已变化，请重新插图');
   const parts=pieces.length?pieces.map(el=>el.value):[body.value];
   const i=pieces.length?pieces.indexOf(at):0;
   if(replace>=0){
    pictures[replace]=list[0];draw(parts,replace+1);
   }else{
    parts.splice(i,1,at.value.slice(0,start),...Array(list.length-1).fill(''),at.value.slice(end));
    pictures.splice(i,0,...list);draw(parts,i+list.length);
   }
   update();
  }catch(err){error=err.message}
  finally{loading=false;display(error)}
 }
 return {
  get version(){return revision},
  get count(){return pictures.length},
  get loading(){return loading},
  restore(images){
   if(!Array.isArray(images)||!images.length||images.length!==pictures.length)throw Error();
   prepareInline(body.value.trim(),images);
   const items=images.map(base64=>{
    const {type,bytes}=imageFormat(base64);
    return {src:'data:'+type+';base64,'+base64,bytes,base64};
   });
   revision++;
   pictures=items;
   draw(body.value.split(marker),0,0,false);
  },
  append(extra){
   const last=pieces.at(-1)||body;
   last.value+=extra;
   if(last!==body)fit(last);
   update();focusAt(last,last.value.length);
  },
  read(){
   try{
    if(loading)throw Error('请等待图片读取完成');
    if(pictures.some(item=>!item))throw Error('请补齐草稿图片，或移除不需要的图片');
    const images=pictures.map(item=>item.base64);
    const {bytes}=prepareInline(body.value.trim(),images);
    return {images,bytes};
   }catch(err){display(err.message);notice.scrollIntoView({block:'nearest'});throw err}
  }
 };
}
