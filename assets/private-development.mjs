let dispose=()=>{};
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export async function mountDevelopment(client,actor,grace=false,compose=null){
 dispose();
 let alive=true,seq=0,timer,rows=[],code=null,stage='',page=0,drawer,entry,observer,subscription;
 const app=document.querySelector('#app');
 const clear=()=>{seq++;clearInterval(timer);rows=[];code=null;drawer?.shadowRoot?.querySelector("dialog")?.close();drawer?.remove();drawer=null};
 dispose=()=>{alive=false;clear();entry?.remove();subscription?.unsubscribe();observer?.disconnect()};
 const disposeLocal=dispose;
 subscription=client.auth.onAuthStateChange((event,session)=>{
   if(event==='SIGNED_OUT'||(session?.user&&session.user.id!==actor))disposeLocal()
 }).data.subscription;
 observer=new MutationObserver(()=>{if(app.classList.contains('hidden'))disposeLocal()});
 observer.observe(app,{attributes:true,attributeFilter:['class']});
 const read=async company_code=>{
   const {data,error}=await client.rpc('private_development',{company_code});
   if(error)throw Error('load');
   if(!data?.allowed){disposeLocal();throw Error('access')}
   return data
 };
 try{await read('')}catch{
   if(!alive)return;
   await new Promise(resolve=>setTimeout(resolve,2500));
   if(!alive)return;
   try{await read('')}catch{disposeLocal();return}
 }
 if(!alive||app.classList.contains('hidden')){disposeLocal();return}
 entry=document.createElement('button');entry.type='button';entry.id='dev-open';
 entry.textContent='客户开发';entry.title='客户开发 · 私有看板';
 entry.style.cssText='display:block;background:#15594c;color:white;border:1px solid #408675;border-radius:12px;padding:10px 4px;flex:none;width:100%;font:600 13px/1.45 system-ui;cursor:pointer;white-space:normal;word-break:normal';
 document.querySelector(grace?'.grace-settings':'.nav-groups')?.prepend(entry);
 entry.onclick=()=>{
 if(drawer)return;
 const host=document.createElement('div');document.body.append(host);drawer=host;
 const root=host.attachShadow({mode:'open'});
 root.innerHTML=`<style>
 *{box-sizing:border-box}dialog{color:#193b35;background:#f5f8f6;border:0;border-radius:20px;width:min(1090px,96vw);max-width:none;height:min(900px,94dvh);max-height:none;padding:0;box-shadow:0 30px 100px #0e302e40;font:14px/1.6 system-ui;overflow:auto;overflow-wrap:anywhere}
 dialog::backdrop{background:#10282490}header,.bar,.line{display:flex;align-items:center;gap:10px;flex-wrap:wrap}header{position:sticky;top:0;background:#123e36;color:white;padding:18px 24px;z-index:1}
 h2,h3,p{margin:0}h2{font-size:20px;letter-spacing:1px}h3{font-size:16px;margin:16px 0 6px}header small{color:#c2e6d6}main{padding:20px 24px}
 button,select,input{font:inherit;border:1px solid #c9d9d4;border-radius:10px;padding:8px 12px;cursor:pointer;color:#15463c;background:white;max-width:100%;min-width:0}
 summary{cursor:pointer;color:#15594c;padding:8px 0}button:hover:not(:disabled){background:#e0eee7;border-color:#468777}button:disabled{opacity:.55;cursor:default}
 :focus-visible{outline:3px solid #d19031;outline-offset:2px}input{cursor:text;flex:1;min-width:155px}
 .push{margin-left:auto}.grid{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:8px;margin:16px 0}
 .grid button{text-align:left;padding:12px 9px;font-size:12px}.grid b{display:block;font-size:24px;font-variant-numeric:tabular-nums}
 .grid button[aria-pressed=true]{background:#166450;color:white;border-color:#166450}
 .card,.item{border:1px solid #dce7e2;background:white;padding:16px;border-radius:14px;margin:8px 0;text-align:left;width:100%}
 .item{display:grid;grid-template-columns:2fr 1fr 1fr 1fr;gap:12px;align-items:center;margin:6px 0}
 small,.note{color:#526d65;font-size:12px}.item small{display:block}#status{font-size:13px;color:#42665c;margin:12px 0}
 .tag{background:#e4f2e9;padding:3px 8px;border-radius:7px;color:#165446;font-size:12px}
 .text{white-space:pre-wrap}.bar{margin:10px 0}.item b{font-size:15px}
 @media(max-width:850px){.grid{grid-template-columns:repeat(4,1fr)}.item{grid-template-columns:1fr 1fr}}
 @media(max-width:550px){main,header{padding:12px}header{gap:6px}header button{padding:7px 10px}.grid{grid-template-columns:repeat(2,1fr);gap:6px}.grid b{font-size:20px}.grid button{padding:8px}.item{padding:12px;gap:6px}.bar{gap:6px}.bar input{flex-basis:100%}h2{font-size:17px}}
 </style><dialog aria-label="客户开发"><header><div><h2>客户开发</h2><small>非洲经销商 · 仅本人可见</small></div><button class="push" id="reload">刷新</button><button id="close">关闭</button></header><main>
 <section id="filters"><div class="bar"><input id="search" type="search" aria-label="查找公司" placeholder="公司、编号、姓名或职务"><select id="country" aria-label="国家"><option value="">全部国家</option></select><button id="reset">重置</button></div><div id="metrics" class="grid"></div><p class="note">具名联系人按公司和姓名去重。管理岗位不代表签约权限。署名渠道不代表个人独用或已送达。</p></section>
 <button hidden id="back">← 返回公司列表</button><div role="status" id="status"></div><div id="results"></div><div class="line" id="pager"></div></main></dialog>`;
 const $=id=>root.getElementById(id),dialog=root.querySelector('dialog');
 const when=v=>v?new Date(v).toLocaleString():'待安排';
 const states=x=>x.email_blocked?'暂停联系':x.replied?'已回信':x.incoming?'来信待核':x.linked?'已建联':x.sent?'已发出':x.email_draft?'邮件草稿':'暂无沟通记录';
 const stageDefs=[['公司','',()=>true],['WhatsApp','phones',x=>x.phones],['有调研','research',x=>x.research],['已发出','sent',x=>x.sent],['已建联公司','linked',x=>x.linked],['回复记录','replied',x=>x.replied],['收到消息','incoming',x=>x.incoming],['公海候选','pool',x=>x.pool.includes('公海')],['有邮箱候选','mail',x=>!!x.email_candidates],['有邮件草稿','draft',x=>!!x.email_draft],['已发邮件','mailed',x=>x.email_sent_count>0],['邮件回信','reply',x=>x.email_reply_count>0],['收到邮件','inbox',x=>x.email_received_count>0]];
 const personFilters=[['具名联系人','named',()=>true],['身份有据','verified',p=>p.identity_verified],['管理岗位候选','candidate',p=>p.decision_candidate&&!p.decision_verified],['已核关键岗位','leader',p=>p.decision_verified],['署名 WhatsApp','direct',p=>p.wa_verified],['署名工作邮箱','email',p=>p.email_verified],['已建联人数','engaged',p=>p.linked],['身份待核','unverified',p=>!p.identity_verified]];
 const badges=p=>[p.identity_verified?'身份有据':'身份待核',p.decision_verified?'已核关键岗位':p.decision_candidate?'关键岗位待核':'',p.wa_verified?'署名 WhatsApp':'',p.email_verified?'署名邮箱':'',p.linked?'已建联':''].filter(Boolean).join(' · ');
 function render(){
 const query=$('search').value.trim().toLowerCase(),country=$('country').value;
 const all=rows.filter(x=>!country||x.country===country).map(x=>{
   const org=[x.name,x.code,x.category].join(' ').toLowerCase().includes(query);
   const people=(x.people||[]).filter(p=>org||[p.name,p.role].join(' ').toLowerCase().includes(query));
   return org||people.length?{...x,people}:null;
 }).filter(Boolean);
 const person=personFilters.find(f=>f[1]===stage);
 const items=all.flatMap(x=>x.people.map(p=>({x,p})));
 const metric=([label,key],count)=>`<button data-key="${key}" aria-pressed="${key===stage}">${label}<b>${count}</b></button>`;
 $('metrics').innerHTML=personFilters.map(f=>metric(f,items.filter(({p})=>f[2](p)).length)).join('')+stageDefs.map(f=>metric(f,all.reduce((v,x)=>v+Number(f[2](x)),0))).join('');
 const filtered=person?items.filter(({p})=>person[2](p)):all.filter(stageDefs.find(x=>x[1]===stage)[2]),pages=Math.max(1,Math.ceil(filtered.length/12));page=Math.min(page,pages-1);
 $('status').textContent=`筛选结果 ${filtered.length} ${person?'人':'家'} · 更新于 ${updated} · 每分钟刷新`;
 if(person)$('results').innerHTML=filtered.slice(page*12,page*12+12).map(({x,p})=>`<button class="item" data-code="${esc(x.code)}"><span><b>${esc(p.name)}</b><small>${esc(p.role)}</small></span><span>${esc(x.name)}<small>${esc(x.country)} · ${esc(x.code)}</small></span><span>${badges(p)}</span><span class="tag">查看核验依据 ›</span></button>`).join('')||'<p class="card">暂无符合条件的联系人</p>';
 else  $('results').innerHTML=filtered.slice(page*12,page*12+12).map(x=>`<button class="item" data-code="${esc(x.code)}"><span><b>${esc(x.name)}</b><small>${esc(x.country)} · ${esc(x.category)} · ${esc(x.code)}</small></span><span>${x.phones} 个号码<small>${x.named} 条具名线索</small></span><span>${esc(x.pool)}<small>${x.email_candidates||0} 个邮箱候选</small></span><span><span class="tag">${states(x)} ›</span><small>${esc(x.next_action)}${x.next_at?' · '+esc(when(x.next_at)):''}</small></span></button>`).join('')||'<p class="card">没有符合条件的公司。请更换条件或重置。</p>';
 $('pager').innerHTML=`<button data-page="-1" ${page===0?'disabled':''}>上一页</button> ${page+1} / ${pages} <button data-page="1" ${page+1===pages?'disabled':''}>下一页</button>`
 }
 const waStatus=c=>'<p>开通状态 · '+esc(c.registration_label||'当前未复验')+'</p><p>本人使用 · '+esc(c.ownership_label||'尚无本人使用证据')+'</p>';
 function details(x){
 $('status').textContent='更新于 '+updated+' · 每分钟刷新';
 $('results').innerHTML=`<article class="card"><h2>${esc(x.name)}</h2><p>${esc(x.country)} · ${esc(x.category)} · ${esc(x.pool)}</p>
 <p>规模线索 · ${esc(x.company_size||'待核')}　主营 · ${esc(x.main_business||x.category)}</p>
 <h3>具名联系人 · ${(x.people||[]).length}</h3>
 ${(x.people||[]).map(p=>`<div class="card"><b>${esc(p.name)} · ${esc(p.role)}</b><p>${badges(p)}</p><p>${esc(p.evidence)}</p><small>来源 · ${esc(p.source)}</small></div>`).join('')||'<p>尚无具名记录</p>'}
 <h3>公司背调 · 本地调研</h3><p>${esc(x.summary)}</p><small>${x.sources.map(esc).join(' · ')}</small>
 <button id="reveal">查看完整号码和邮箱</button><section id="full" aria-live="polite" style="overflow-wrap:anywhere"></section><h3>联系方式 · ${x.contacts.length}</h3>${x.contacts.map(c=>`<div class="card"><b>${esc(c.name||'团队或待核')} · WhatsApp 尾号 ${esc(c.tail)}</b> <span class="tag">${c.preferred?'首选':'备用冻结'}</span><p>${esc(c.role)}</p>${waStatus(c)}<small>${esc(c.source)}</small>${c.planned_body?`<details><summary>查看待审预案 · 不自动发送</summary><p>${esc(c.planned_channel)} · ${esc(when(c.planned_at))}</p><p class="text">${esc(c.planned_body)}</p><p class="text">${esc(c.planned_body_zh)}</p></details>`:''}</div>`).join('')}
 <h3>下一步 · ${esc(x.next_action||'待核对')}</h3><p>${esc(when(x.next_at))} · 建议时间，不自动执行</p>
 <h3>CRM 邮件</h3><p>草稿 ${x.email_draft?'有':'无'} · 已发 ${x.email_sent_count||0} · 收到 ${x.email_received_count||0} · 引用回信 ${x.email_reply_count||0}</p>
 <p>记录打开 ${x.open_count||0} 次 · 点击 ${x.click_count||0} 次 · 最近发信追踪${x.tracking_enabled==null?'暂无记录':x.tracking_enabled?'已开启':'未匹配'}</p>
 <p class="note">打开和点击可能来自系统扫描。仅按同一邮箱和原邮件引用识别回信，内容需人工核实。</p>
 ${x.email_candidates?'<p class="note">邮箱同步 '+esc(x.mail_sync_enabled?when(x.mail_sync_at):'已暂停')+' · 同域邮箱待核，不代表本人或可投递</p>':'<p>暂无可关联邮箱，请先核对来源。</p>'}
 ${(x.email_options||[]).map(o=>`<div class="card"><b>${esc(o.masked)}</b><p class="note">${esc(o.source)}</p>${compose&&!x.email_blocked&&x.mail_sync_enabled&&!x.pool.includes('冲突')&&x.code!=='CM0065'?`<button data-draft="${esc(o.ref)}">核对并写信</button>`:'<small>请在 CRM 核查邮箱权限及禁联状态</small>'}</div>`).join('')}
 <h3>沟通记录 · ${states(x)}</h3><p class="note">仅显示本人通道精确匹配的往来，未关联正式询盘。</p>
 ${x.history.map(m=>`<div class="card"><small>${esc(m.channel)} · ${m.direction==='inbound'?'收到':'发出'} · ${esc(m.tail)} · ${esc(new Date(m.at).toLocaleString())}</small><b>${esc(m.subject)}</b><p class="text">${esc(m.body)}</p></div>`).join('')||'<p>暂无可读记录</p>'}${x.truncated?'<small>仅显示最近 20 条，每条最多 2000 字。</small>':''}</article>`
 }
 let updated='',last='';
 async function load(auto=false){
 conceal();const id=++seq;const key=code;
 $('reload').disabled=true;
 if(!auto){$('status').textContent='正在核对访问权限和数据…';$('results').replaceChildren();$('pager').replaceChildren()}
 $('filters').hidden=!!code;$('back').hidden=!code;
 try{
 const data=await read(key);if(id!==seq||!alive)return;
 updated=new Date().toLocaleTimeString();
 if(key){if(!data.detail)throw Error();details(data.detail)}
 else{rows=data.companies;const was=$('country').value;$('country').innerHTML='<option value="">全部国家</option>'+[...new Set(rows.map(x=>x.country))].sort().map(c=>'<option>'+esc(c)+'</option>').join('');$('country').value=was;render()}
 }catch{if(id===seq){$('status').textContent='暂时无法读取，请点击刷新重试。';$('results').replaceChildren();$('pager').replaceChildren();rows=[];$('metrics').replaceChildren()}}
 finally{if(id===seq)$('reload').disabled=false}
 }
 $('reload').onclick=()=>load();$('close').onclick=()=>dialog.close();
 dialog.onclose=()=>{if(host===drawer){clear();entry.focus()}};
 $('search').oninput=$('country').onchange=()=>{page=0;render()};
 $('reset').onclick=()=>{stage='';page=0;$('search').value='';$('country').value='';render()};
 $('back').onclick=()=>{code=null;seq++;$('reload').disabled=false;$('filters').hidden=false;$('back').hidden=true;render();root.querySelector('[data-code="'+CSS.escape(last)+'"]')?.focus()};
 root.addEventListener('click',e=>{
 const b=e.target.closest('button');if(!b)return;
 if(b.id==='reveal'&&code&&e.isTrusted&&!document.hidden){
   const box=$('full'), k=code;
   if(box.dataset.open){conceal();return}
   b.disabled=true;box.textContent='正在核对权限…';
   void (async()=>{
    try{
     const {data,error}=await client.rpc('private_development_reveal',{company_code:k});
     if(error||data?.code!==k||!Array.isArray(data.channels))throw Error();
     if(!box.isConnected||document.hidden||box!==$('full')||code!==k||box.textContent==='')return;
     box.dataset.open='1';b.textContent='收起联系方式';
     box.innerHTML='<p>最多显示 60 秒，切换页面即收起。署名仅表示来源明确，未试发。</p>'+data.channels.map(c=>'<div class="card"><b>'+esc(c.kind==='email'?'邮箱':'WhatsApp')+' · '+esc(c.value)+'</b><p>'+esc(c.name||'公司渠道')+' · '+(c.kind==='whatsapp'?'WhatsApp':c.verified?'有署名':'归属待核')+'</p>'+(c.kind==='whatsapp'?waStatus(c):'')+'<small>'+esc(c.source)+'</small></div>').join('')+(data.channels.some(c=>c.kind==='email')?'':'<p>暂无可显示的业务邮箱</p>');
     hideTimer=setTimeout(conceal,60000);
    }catch{if(box.isConnected&&!document.hidden)box.textContent='未能查看，请核对权限或稍后重试。'}
    finally{b.disabled=false}
   })();return
 }
 if(b.dataset.draft&&code&&compose){
   const k=code,ref=b.dataset.draft;
   dialog.addEventListener('close',()=>{if(alive)void compose(k,ref)},{once:true});
   dialog.close();return
 }
 if(b.dataset.key!==undefined){stage=b.dataset.key;page=0;render();root.querySelector('[data-key="'+stage+'"]').focus()}
 if(b.dataset.page){page+=Number(b.dataset.page);render();dialog.scrollTop=0}
 if(b.dataset.code){last=code=b.dataset.code;load();dialog.scrollTop=0;$('back').focus()}
 });
 let hideTimer;
 function conceal(){
   clearTimeout(hideTimer);const box=$('full');
   if(box){box.replaceChildren();delete box.dataset.open;$('reveal').textContent='查看完整号码和邮箱'}
 }
 const resume=()=>{conceal();if(document.visibilityState==='visible'&&host===drawer&&!$('reload').disabled)load(true)};
 document.addEventListener('visibilitychange',resume);

 window.addEventListener('pagehide',conceal);dialog.addEventListener('close',()=>{conceal();window.removeEventListener('pagehide',conceal);document.removeEventListener('visibilitychange',resume)},{once:true});
 dialog.showModal();load();timer=setInterval(()=>{if(!document.hidden&&!$('reload').disabled)load(true)},60000)
 };
}
