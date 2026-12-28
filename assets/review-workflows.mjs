function node(parent,tag,text,cls){
 const element=document.createElement(tag);
 if(cls)element.className=cls;
 if(text!=null)element.textContent=text;
 parent.append(element);return element;
}
function action(parent,label,click){
 const b=node(parent,'button',label,'ghost');b.type='button';b.onclick=click;return b;
}
function list(parent,rows,draw){
 let page=0;
 const region=node(parent,'div'),nav=node(parent,'div',null,'review-tools');
 const update=()=>{
  region.replaceChildren();nav.replaceChildren();
  for(const item of rows.slice(page*12,page*12+12))draw(node(region,'div',null,'review-line'),item);
  if(rows.length<=12)return;
  const jump=delta=>{page+=delta;update();region.scrollIntoView({block:'nearest'});region.focus({preventScroll:true})};
  region.tabIndex=-1;
  action(nav,'上一页',()=>jump(-1)).disabled=page===0;
  node(nav,'span','第 '+(page+1)+' / '+Math.ceil(rows.length/12)+' 页');
  action(nav,'下一页',()=>jump(1)).disabled=(page+1)*12>=rows.length;
 };
 update();
}
const impactLabels={review:'可逐条核对',quote:'已有报价',activity:'已有进展或沟通',closed:'已结案',removed:'已移出',unknown:'凭证待核实'};
export function wireImpact(root,rpc){
 for(const b of root.querySelectorAll('[data-impact]')){
  const pane=node(b.closest('article'),'div',null,'review-impact');
  b.onclick=async()=>{
   if(b.disabled)return;
   b.disabled=true;pane.textContent='正在核对导入凭证、报价与跟进…';
   try{
    const data=await rpc('review_import_impact',{target_batch:b.dataset.impact});
    if(!pane.isConnected)return;
    if(!Array.isArray(data))throw Error();
    const review=data.filter(x=>x.state==='review'),protectedRows=data.filter(x=>x.state!=='review');
    pane.replaceChildren();
    node(pane,'strong','本批新增 '+data.length+' 条 · 可核对 '+review.length+' 条 · 单列保护 '+protectedRows.length+' 条');
    node(pane,'p','仅查看本次新增的商机。点选编号后仍需选原因、核对项目并单独确认。已跟进、已报价等项目不提供快捷回收。');
    for(const [label,rows] of [['单列保护',protectedRows],['可核对',review]]){
     if(!rows.length)continue;
     const d=node(pane,'details');node(d,'summary',label+' · '+rows.length+' 条');d.open=label==='可核对';
     list(d,rows,(line,x)=>{
      node(line,'b','#'+x.number);node(line,'span','第 '+x.row+' 行 · '+(impactLabels[x.state]||'待核实'));
      if(x.state==='review')action(line,'带入误录处理',()=>{
       const f=root.querySelector('#import-recycle-form');
       if(!f||!/^[1-9]\d*$/.test(x.number)){pane.textContent='请重新打开导入记录，核对权限和商机编号。';return}
       f.reset();f.closest('details').open=true;
       f.elements.number.value='#'+x.number;
       f.elements.number.dispatchEvent(new Event('input'));
       f.dataset.reviewBatch=b.dataset.impact;
       f.elements.why.dispatchEvent(new Event('change'));
       f.elements.why.focus();f.scrollIntoView({block:'center'});
      });
     });
    }
   }catch{pane.textContent='未能核对本批次，请确认本人导入权限后重试。'}
   finally{b.disabled=false;b.textContent='重新评估回收影响'}
  };
 }
}
export function handover(root,client,member,{confirm,open,current}){
 let saving=false;
 const active=()=>root.isConnected&&current();
 const load=async(note='')=>{
  if(!active()||saving)return;
  root.replaceChildren();
  const status=node(root,'p',note+'正在重新核对账号和待交接事项…');status.role='status';
  try{
   const [{data:d,error},sales]=await Promise.all([
    client.rpc('review_disabled_member',{target_member:member.id}),
    client.from('profiles').select('id,full_name,team').eq('active',true).eq('role','sales').eq('is_test_data',false).eq('data_environment','production').order('full_name')
   ]);
   if(!active())return;
   if(error||d?.member!==member.id||!Array.isArray(d.items))throw Error();
   status.textContent=note+'已核对 · '+member.full_name+' · 账号已禁用';
   const actions=node(root,'div',null,'review-tools');
   const refresh=action(actions,'重新核对',()=>load());
   const panel=node(root,'article',null,'review-card');
   node(panel,'b',d.banned===true?'认证已禁用':'认证禁用待核实');
   node(panel,'p',d.sessions===true?'仍有会话记录，请管理员立即核对撤销情况。':d.sessions===false?'未发现会话记录。':'会话状态待管理员核实。');
   node(panel,'small','会话记录不能证明所有令牌均已失效。请另行核对设备、共享密钥与外部链接。');
   for(const [name,n,help] of [
    ['未停用的邮箱连接',d.mailboxes,'核查连接状态'],['待回复提醒',d.pending,'核实后安排业务跟进'],
    ['定时邮件',d.scheduled,'待发或发送中，另行核对'],['未转商机的线索',d.leads,'另行核对线索归属'],
    ['关联客户',d.companies,'按在办商机的客户去重'],['在办商机',d.items.length,'逐条确认接手人']
   ]){
    const row=node(panel,'div',null,'review-line');node(row,'b',name);node(row,'strong',n??'未知');node(row,'small',help);
   }
   node(root,'p','仅变更所选商机的负责人，保留历史归属并触发原有分配通知。不会移交个人邮箱、邮件、线索或定时任务。');
   const candidates=sales.error?[]:(sales.data||[]).filter(x=>x.id!==member.id);
   if(!candidates.length)node(root,'p','暂无可用的接手人，请核对账号后重试。');
   const editor=node(root,'div');
   list(root,d.items,(line,item)=>{
    node(line,'strong','#'+item.number);node(line,'span',item.title||'未命名项目');
    if(!item.ready||!item.version){action(line,'查看待核实项目',()=>{if(active()&&!saving)open(item.id)});return}
    const choose=action(line,'选择接手人',()=>{
     if(saving||!active())return;
     editor.replaceChildren();
     const form=node(editor,'form',null,'review-card');
     node(form,'strong','#'+item.number+' · '+(item.title||'未命名项目'));
     const select=node(node(form,'label','接手人'),'select',null,'input');
     select.required=true;select.add(new Option('请选择在岗业务员',''));
     for(const x of candidates)select.add(new Option(x.full_name+' · '+(x.team||'未填团队'),x.id));
     const reason=node(node(form,'label','交接原因（4 至 300 字）'),'input',null,'input');
     reason.required=true;reason.minLength=4;reason.maxLength=300;
     const msg=node(form,'p','');msg.role='status';
     const controls=node(form,'div',null,'review-tools');
     const submit=node(controls,'button','核对交接','primary');submit.type='submit';
     const cancel=action(controls,'取消',()=>{if(!saving){editor.replaceChildren();choose.focus()}});
     select.focus();
     form.onsubmit=async e=>{
      e.preventDefault();
      if(!active()||saving)return;
      const successor=select.value,why=reason.value.trim();
      if(!successor||why.length<4||why.length>300){msg.textContent='请选择接手人并填写 4 至 300 字的原因。';return}
      saving=true;
      const lock=value=>{for(const b of [refresh,submit,cancel,select,reason])b.disabled=value};
      lock(true);
      let sent=false;
      try{
       if(!await confirm('确认将 #'+item.number+' 从 '+member.full_name+' 交给 '+select.selectedOptions[0].text+'？将保留分配历史和通知记录。')||!active())return;
       msg.textContent='正在交接并核对归属…';sent=true;
       const result=await client.rpc('confirm_member_handover',{target_member:member.id,project_id:item.id,expected_update:item.version,successor,why});
       if(result.error||result.data!==item.id)throw Error();
       saving=false;await load('已交接 #'+item.number+'。');
      }catch{
       msg.textContent=sent?'交接未确认，请重新核对归属后再操作。':'确认未完成，请重试。';
      }finally{saving=false;lock(false);if(sent)submit.disabled=true}
     };
    });
    choose.disabled=!candidates.length;
   });
  }catch{if(active()){status.textContent=note+'交接清单读取失败，请核对权限和成员状态。';action(root,'重试',()=>load())}}
 };
 return load();
}
