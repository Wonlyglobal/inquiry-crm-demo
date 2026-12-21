// Keep in sync with supabase/functions/_shared/mail-inline.mjs.
// Only the position marker enters text drafts. Incoming HTML, file paths,
// original filenames and user-provided content IDs are never used.
export const marker='【正文插图】';
export const maxImages=10, maxBytes=8*1024*1024;
const formats=[
 ['png','image/png','\x89PNG\r\n\x1a\n'],
 ['jpg','image/jpeg','\xff\xd8\xff'],
 ['gif','image/gif','GIF87a'],
 ['gif','image/gif','GIF89a']
];
export function checkSizes(count,bytes){
 if(count>maxImages||bytes>maxBytes)throw Error('正文最多 10 张图片，合计不超过 8 MB，请减少图片或压缩后重试');
}
export function imageFormat(base64){
 if(typeof base64!=='string'||!base64.length||base64.length>Math.ceil(maxBytes/3)*4||
    base64.length%4||!/^[A-Za-z0-9+/]+={0,2}$/.test(base64))throw Error('正文图片数据无效，请重新插入');
 const head=atob(base64.slice(0,24));
 const format=formats.find(([, ,prefix])=>head.startsWith(prefix));
 if(!format||head.length<10)throw Error('请选择 JPG、PNG 或 GIF 图片');
 const bytes=base64.length*3/4-(base64.endsWith('==')?2:base64.endsWith('=')?1:0);
 return {ext:format[0],type:format[1],bytes};
}
export function prepareInline(body,images=[],preview=false){
 if(!Array.isArray(images)||body.split(marker).length-1!==images.length)
  throw Error('正文图片缺失，请重新插入或移除占位');
 if(images.length&&body.length>50000)throw Error('含图片的正文不能超过 50000 个字符');
 let bytes=0;
 checkSizes(images.length,bytes);
 const sources=[];
 const attachments=images.map((content,i)=>{
  const format=imageFormat(content);
  bytes+=format.bytes;
  checkSizes(images.length,bytes);
  const cid=crypto.randomUUID()+'@wonlyglobal.com';
  sources.push(preview?'data:'+format.type+';base64,'+content:'cid:'+cid);
  return {filename:'image-'+(i+1)+'.'+format.ext,content,encoding:'base64',contentType:format.type,cid,contentDisposition:'inline'};
 });
 return {attachments,bytes,
  // Keep a neighboring tracked URL from consuming the marker.
  separate:text=>text.replaceAll(marker,' '+marker+' '),
  plain:text=>text.replaceAll(marker,'[图片]'),
  render(html){
   let n=0;
   const result=html.replaceAll(marker,()=>{
    const src=sources[n++];
    return '<img alt="图片 '+n+'" src="'+src+'" style="display:block;max-width:100%;height:auto;margin:10px 0">';
   });
   if(n!==sources.length)throw Error('正文图片位置有变化，请检查正文和签名');
   return result;
  }
 };
}
