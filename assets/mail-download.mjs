const key=location.hash.slice(1);
const host='https://plhverjihjilnuhlhlxi.supabase.co';
const button=document.querySelector('button'),status=document.querySelector('[role=status]');
function unavailable(){
 button.hidden=true;
 status.textContent='This link is invalid, expired or revoked. Ask the sender for a new link.';
}
if(!/^[a-f0-9]{64}$/.test(key))unavailable();
button.onclick=async()=>{
 if(button.disabled||button.hidden)return;
 button.disabled=true;
 status.textContent='Preparing your download…';
 try{
  const response=await fetch(host+'/functions/v1/mail-download',{method:'POST',body:key,credentials:'omit',redirect:'error',signal:AbortSignal.timeout(25000)});
  if(response.status===410)return unavailable();
  if(!response.ok)throw Error();
  const link=new URL((await response.json()).url);
  const library=link.origin==='https://file.foreverdoodle.com:8088'&&/^\/api\/shares\/[a-zA-Z0-9_-]{43}\/assets\/[a-f0-9-]{36}\/download$/.test(link.pathname);
  if(!library&&(link.origin!==host||!link.pathname.startsWith('/storage/v1/object/sign/mail-files/')))throw Error();
  status.textContent='Download requested. If it does not start, try again.';
  location.assign(link.href);
 }catch{status.textContent='Download unavailable. Check your connection and try again.'}
 finally{button.disabled=false}
};
