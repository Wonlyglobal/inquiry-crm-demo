// Private enterprise research. Never send the brief or inquiry to a third party.
const text=v=>String(v??'').trim();
const channels=new Set(['social_media','website','email','whatsapp','exhibition']);
export function initRegistration(form,profile,readOnly){
 const mode=form.elements.namedItem('registration');
 const source=form.elements.namedItem('source');
 const detail=form.elements.namedItem('source_detail');
 const available=!readOnly&&['owner','marketing'].includes(profile.role);
 mode.closest('.field').hidden=!available;
 mode.disabled=!available;
 const sync=()=>{
  const eligible=available&&channels.has(source.value);
  mode.disabled=!eligible;
  if(!eligible)mode.value='personal';
  const social=source.value==='social_media'&&mode.value==='official';
  detail.required=social;
  form.querySelector('[data-registration-hint]').textContent=!eligible?'当前渠道按个人登记。':social?
   '请在渠道明细填写获客平台，如 Instagram。WhatsApp 号码填在联系方式。':
   '官方渠道收到的客户来询选「官方询盘」。自主开发选「个人登记」。';
 };
 mode.onchange=source.onchange=sync;
 mode.value='personal';
 form.onreset=()=>queueMicrotask(sync);
 sync();
}
export function mountReview(root,item,origin,allowed,client,refresh){
 root.hidden=true;root.onsubmit=null;
 const parent=root.closest('details');
 if(parent)parent.ontoggle=null;
 if(!allowed||!channels.has(item.source)||!['personal','official'].includes(origin))return;
 // Only offer review after checking the original operator event. The RPC
 // independently rechecks the actor, version, environment and lead boundary.
 if(parent){
  const load=async()=>{
   if(!parent.open)return;
   try{
    const {data,error}=await client.from('audit_logs').select('actor_id,after_data->>source,after_data->>source_file')
     .eq('entity_type','inquiry').eq('entity_id',item.id).eq('action','multichannel_customer_opportunity_created').maybeSingle();
    if(error||!data?.actor_id||data.source!==item.source||data.source_file)return;
    const {data:operator}=await client.from('profiles').select('role').eq('id',data.actor_id).maybeSingle();
    if(parent.ontoggle===load&&['owner','marketing'].includes(operator?.role))root.hidden=false;
   }catch{ /* missing creation evidence leaves classification unchanged */ }
  };
  parent.ontoggle=load;
 }else root.hidden=false;
 const reason=root.querySelector('input'),button=root.querySelector('button'),info=root.querySelector('small');
 const official=origin==='personal';
 reason.value='';button.disabled=false;
 button.textContent=official?'更正为官方询盘':'恢复为个人登记';
 info.textContent='仅可更正运营手工登记的记录，不更改来源、负责人和阶段。';
 root.onsubmit=async event=>{
  event.preventDefault();
  if(button.disabled)return;
  const explanation=reason.value.trim();
  if(explanation.length<8){info.textContent='请填写至少 8 字的归类依据。';reason.focus();return}
  button.disabled=true;info.textContent='正在核对原始登记凭证…';
  const handler=root.onsubmit;
  try{
   const {data,error}=await client.rpc('review_manual_origin',{target:item.id,expected:item.updated_at,official,explanation});
   if(root.onsubmit!==handler)return;
   if(error||data!==(official?'official':'personal'))throw Error(error?.message||'未确认更正，请重新核对');
   info.textContent='已更新，正在刷新详情…';await refresh();
  }catch(e){if(root.onsubmit===handler){info.textContent=e.message;button.disabled=false}}
 };
}
const sources=c=>[...new Set((c.research_evidence_sources||[]).map(s=>s.url||s.source_url).filter(Boolean))];
const candidate=c=>c.research_status==='company_match_required'||c.research_sales_brief?.public_research?.status==='company_match_required';
const current=c=>c.research_sales_brief?.public_research?.summary||c.research_sales_brief?.decision_summary||'';
function excerpt(body){
 const lines=body.split(/\n+|(?<=。)/).map(text).filter(Boolean);
 if(body.length<=680)return body;
 const essential=lines.filter(x=>/待核|未核|尚未|风险|无法确认|同名|候选|不能确认/.test(x));
 return [body.slice(0,470)+'…',...essential.filter(x=>!body.slice(0,470).includes(x))].join('\n').slice(0,760)+'（详见正文）';
}
export function syncBrief(update,previous){
 const b=update.research_sales_brief;
 const body=text(update.ai_summary);
 // The form pre-fills the inquiry's destination. It is not a new country of registration.
 if(previous?.research_sales_brief?.public_research)update.country=previous.country;
 const changed=previous&&['name','domain'].some(k=>text(previous[k])&&text(previous[k]).toLowerCase()!==text(update[k]).toLowerCase());
 if(changed&&b.public_research)throw Error('企业名称、域名或国家已变动，请先核实主体再保存背调。');
 if(!body){
  if(previous?.ai_summary?.trim())throw Error('请保留已有背调正文，不能用空白覆盖。');
  return;
 }
 const publicText=b.public_research?.summary;
 if(publicText&&body===publicText&&previous?.research_sales_brief?.sync_version?.id&&previous.ai_summary!==body){
  throw Error('自动结果与保存的正文不同，请核对后再保存。');
 }
 const preserved=previous&&body===text(previous?.ai_summary)&&current(previous)&&
   previous.research_status===update.research_status&&text(previous.main_business)===text(update.main_business)&&
   JSON.stringify(sources(previous))===JSON.stringify(sources(update))&&
   JSON.stringify(previous.risks_counterevidence||[])===JSON.stringify(update.risks_counterevidence||[])&&
   b.sync_version?.summary===current(previous);
 const risk=text(update.risks_counterevidence?.[0]?.risk);
 const summary=preserved?current(previous):body===publicText&&!b.sync_version&&!risk&&!candidate(update)?body:
  [candidate(update)?'候选企业 · 身份待核实':'企业背调 · 依据已保存资料',
   text(update.main_business)&&!body.includes(update.main_business)?'主营 · '+text(update.main_business).slice(0,130):'',
   excerpt(body),risk&&!body.includes(risk)?'待核实 · '+risk.slice(0,130):'',
   '登记来源 '+sources(update).length+' 条，详见证据列表'].filter(Boolean).join('\n');
 if(b.public_research&&publicText!==summary)b.public_research={...b.public_research,summary};
 b.decision_summary=summary;
 if(!preserved)b.sync_version={id:crypto.randomUUID(),at:update.researched_at,summary};
}
export function verifyBrief(saved,expected){
 if(!saved||saved.ai_summary!==expected.ai_summary||current(saved)!==current(expected)||
   saved.research_sales_brief?.sync_version?.id!==expected.research_sales_brief?.sync_version?.id||
   JSON.stringify(sources(saved))!==JSON.stringify(sources(expected)))
   throw Error('回读与保存内容不一致，请重新打开核对，勿重复提交。');
}
export function showBrief(company,root,client,actor){
 const brief=company.research_sales_brief||{},version=brief.sync_version;
 const summary=current(company);
 const valid=/^[a-f0-9-]{36}$/i.test(version?.id||'')&&version.summary===summary;
 const status=root.querySelector('[data-sync-status]');
 const upload=root.querySelector('[data-report-file]');
 const note=root.querySelector('[data-report-status]');
 const id=company.id;
 const token=Symbol();root._version=token;
 const active=()=>root._version===token;
 status.textContent=valid?'正文、总结与 '+sources(company).length+' 条来源同步于 '+new Date(version.at).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'})+' 北京时间':
  '尚未核对同版资料。核实正文和来源后保存，将同步更新中文总结。';
 upload.parentElement.hidden=true;upload.value='';upload.onchange=null;
 note.textContent='';
 if(!valid||!id||actor?.role!=='owner'||!actor.id||!client)return;
 const filename='research-'+version.id+'.pdf';
 const lookup=async()=>{
  const r=await client.from('customer_documents').select('id,file_name,storage_path,size_bytes').eq('company_id',id).eq('file_name',filename).maybeSingle();
  if(r.error)throw Error('无法核对客户资料库，请稍后重新打开。');
  return r.data;
 };
 const prefix=id+'/'+actor.id+'/';
 const path=prefix+filename;
 const show=doc=>{
  if(!active())return;
  note.textContent=doc?'同版 PDF 已归档 · '+Math.ceil(doc.size_bytes/1024)+' KB':'本版尚未附 PDF。请选用与保存内容一致的企业报告。';
  upload.parentElement.hidden=Boolean(doc);
 };
 lookup().then(show).catch(e=>{if(active())note.textContent=e.message});
 upload.onchange=async()=>{
  const file=upload.files[0];upload.value='';if(!file||!active())return;
  upload.parentElement.hidden=true;note.textContent='正在核对当前版本…';
  let stored=false;
  try{
   if(file.size>52428800||await file.slice(0,5).text()!=='%PDF-')throw Error('请选择不超过 50 MB 的 PDF 文件。');
   const known=await lookup();if(known)return show(known);
   const {data,error}=await client.from('companies').select('id,updated_at,research_sales_brief').eq('id',id).single();
   if(!active())return;
   if(error||data?.updated_at!==company.updated_at||data?.research_sales_brief?.sync_version?.id!==version.id)throw Error('企业资料已变化，请重新打开后核对。');
   const bucket=client.storage.from('customer-documents');
   const sent=await bucket.upload(path,file,{upsert:false,contentType:'application/pdf'});
   if(sent.error)throw Error('文件未确认上传，请核对资料库后再试。');
   stored=true;
   const insert=await client.from('customer_documents').insert({company_id:id,document_type:'other',file_name:filename,storage_path:path,content_type:'application/pdf',size_bytes:file.size,notes:'企业背调 · '+version.at,uploaded_by:actor.id}).select().single();
   if(insert.error){
    // Never delete a file following an ambiguous network response.
    if(insert.status>=400&&insert.status<500&&!(await lookup())){
     const removed=await bucket.remove([path]);
     if(!removed.error){stored=false;throw Error('文件登记失败，已撤回本次上传，请重试。')}
    }
    throw Error('文件已上传，登记未确认，请核对资料库。');
   }
   const audit=await client.from('audit_logs').insert({actor_id:actor.id,entity_type:'company',entity_id:id,action:'customer_document_uploaded',after_data:{document_id:insert.data.id,document_type:'other',file_name:filename,size_bytes:file.size},reason:'归档同版企业背调 PDF'});
   if(audit.error)throw Error('文件已保存，但审计未确认，请联系管理员。');
   const doc=await lookup();
   if(!doc||doc.id!==insert.data.id||doc.size_bytes!==file.size)throw Error('请重新打开核对 PDF 归档情况。');
   show(doc);
  }catch(e){if(active()){note.textContent=e.message;upload.parentElement.hidden=stored}}
 };
}
