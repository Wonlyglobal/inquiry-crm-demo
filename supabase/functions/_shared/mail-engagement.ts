export function allowedLink(raw:string){
  try {
    const u=new URL(raw);
    return u.protocol==="https:" && !u.username && !u.password && !u.port &&
      ["www.wonlyglobal.com","wonlyglobal.com"].includes(u.hostname);
  } catch {return false}
}

export async function decorateMail(body:string, base:string, hash:(s:string)=>Promise<string>){
  const pixel=crypto.randomUUID(), links:Record<string,string>={};
  const boundary=body.search(/\n\s*-{10,}\s*原始邮件/);
  const fresh=boundary<0?body:body.slice(0,boundary);
  const escape=(v:string)=>v.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll("\n","<br>");
  let cursor=0, result="";
  for(const match of fresh.matchAll(/https:\/\/[^\s<>"'，。；！？]+/gi)){
    const url=match[0].replace(/[.,;!?)]+$/,"");
    if(!allowedLink(url)||Object.keys(links).length>=20)continue;
    const key=crypto.randomUUID();
    links[await hash(key)]=url;
    const pos=match.index!;
    result+=escape(body.slice(cursor,pos));
    result+='<a href="'+base+key+'">'+url.replaceAll("&","&amp;")+'</a>';
    cursor=pos+url.length;
  }
  const content='<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.55;color:#17231f">'+result+escape(body.slice(cursor))+'</div><img width="1" height="1" alt="" src="'+base+pixel+'">';
  return {links,pixel_hash:await hash(pixel),content};
}
