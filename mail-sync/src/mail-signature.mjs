// Pure renderer shared by the editor, isolated preview and both delivery paths.
// Never interpret user-supplied HTML. Link only explicit web addresses and email.
const escape=value=>value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
function linkedLine(line){
 const tokens=/(?:https?:\/\/|www\.)[^\s<>"'，。；！？]+|[a-z0-9._+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi;
 let out='',cursor=0;
 for(const match of line.matchAll(tokens)){
  const label=match[0].replace(/[.,;!?)]+$/,'');
  const web=/^(https?:\/\/|www\.)/i.test(label);
  let href;
  if(web){
   try{
    const url=new URL(/^www\./i.test(label)?'https://'+label:label);
    if(!['https:','http:'].includes(url.protocol)||url.username||url.password||!url.hostname.includes('.'))continue;
    href=url.href;
   }catch{continue}
  }else href='mailto:'+label;
  out+=escape(line.slice(cursor,match.index))+'<a href="'+escape(href)+'" target="_blank" rel="noopener noreferrer" style="color:#165aac;text-decoration:underline">'+escape(label)+'</a>';
  cursor=match.index+label.length;
 }
 return out+escape(line.slice(cursor));
}
export function signatureHtml(signature,logo){
 const [name,...lines]=signature.split(/\r?\n/).map(linkedLine);
 return '<div style="font:14px/1.6 Arial,sans-serif;color:#444;overflow-wrap:anywhere"><img width="190" style="max-width:100%;height:auto;display:block;margin:0 0 8px" alt="WONLY" src="'+escape(logo)+'"><strong>'+name+'</strong>'+(lines.length?'<br>'+lines.join('<br>'):'')+'</div>';
}
function split(body){
 const i=body.search(/\n\s*-{10,}\s*原始邮件/);
 return i<0?[body,'']:[body.slice(0,i),body.slice(i)];
}
export function signedParts(body,signature){
 if(!signature)return {core:body,text:body,signature:'',quote:''};
 const [fresh,quote]=split(body);
 const trimmed=fresh.trimEnd();
 // Strip only an exact standalone footer. A name mentioned in prose is not a footer.
 const present=trimmed===signature||trimmed.endsWith('\n'+signature);
 const core=present?trimmed.slice(0,-signature.length).trimEnd():
  fresh.replace(/(?:Best regards,?\s*)?[^\n]*\nWONLY International Sales Team\nwww\.wonlyglobal\.com\s*$/i,'').trimEnd();
 return {core,signature,quote,text:present?body:core+'\n\n'+signature+quote};
}
export function scheduledParts(job){
 if(!job.signature_chars)return signedParts(job.body_text,'');
 // Use the signature frozen in this job, even if the user later edits their profile.
 const [fresh]=split(job.body_text);
 const chars=Array.from(fresh.trimEnd());
 const n=job.signature_chars;
 if(!Number.isInteger(n)||n<1||n>1800||n>chars.length||(n<chars.length&&chars[chars.length-n-1]!=='\n'))throw Error('定时邮件签名位置不一致');
 const signature=chars.slice(-n).join('');
 if(/[<>]/.test(signature)||signature.includes('原始邮件'))throw Error('定时邮件签名格式错误');
 return signedParts(job.body_text,signature);
}
export function plainHtml(value){
 return '<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.55;color:#17231f">'+escape(value).replaceAll('\n','<br>')+'</div>';
}
export function finishHtml(content,parts,cid){
 if(!parts.signature)return content;
 return content+'<div style="margin-top:20px">'+signatureHtml(parts.signature,'cid:'+cid)+'</div>'+(parts.quote?plainHtml(parts.quote):'');
}
