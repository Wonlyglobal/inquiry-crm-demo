// Exact project milestones only. Workflow status and free text are not evidence.
export const milestones=['立项/设计','总包中标','分包中标','已出量单未报价','已出量单已报价','已送样','已招标','已中标','未中标','已签合同','已受订','已收尾款','已发货','已收货','质保金全收'];
const aliases=new Map([['项目已立项或设计阶段',1],['项目已立项',1],['总包已中标',2],['分包已中标',3]]);
export function projectNode(value){
 const raw=String(value??'').trim();
 const number=aliases.get(raw)||milestones.indexOf(raw)+1;
 return number?{number,type:number<=3?'田里':number<=9?'锅里':'碗里',status:milestones[number-1]}:null;
}
// Recognize only the complete header emitted by the legacy 15-column writer.
export function legacyProjectHeader(demand){
 const marker=String(demand??'').match(/^【类型：(田里|锅里|碗里)；项目状态：([^】]+)】(?:\r?\n|$)/);
 const node=projectNode(marker?.[2]);
 return node&&node.type===marker[1]?{node,length:marker[0].length}:null;
}
export function projectFields(row){
 const demand=row.demand_summary??row.demand??'';
 const previous=legacyProjectHeader(demand);
 // Older imports sometimes used the title for an exact milestone.
 // An explicit, unrecognised project status must never inherit a stale title.
 const old=projectNode(row.title);
 const node=String(row.project_status??'').trim()?projectNode(row.project_status):previous?.node||old;
 return {node,title:row.project_name||(!old?row.title:''),demand:previous?demand.slice(previous.length):demand};
}

// Normalize only the mapped values. Never rewrite the source cells in raw.
export function normalizeProjectColumns(row){
 const previous=legacyProjectHeader(row.demand);
 if(previous&&!row.project_status&&!row.project_type){
  row.project_status=previous.node.status;
  row.demand=row.demand.slice(previous.length);
 }
 const node=projectNode(row.project_status);
 let error='';
 if(row.project_status&&!node)error='项目状态不在 15 个节点内，请按模板下拉选项填写';
 else if(row.project_type&&!node)error='请填写项目状态以确定类型，或将两列都留空';
 else if(row.project_type&&row.project_type!==node.type)error='类型与项目状态不符，'+node.status+' 应为「'+node.type+'」';
 if(node)row.project_status=node.status;
 else if(!row.project_status)delete row.project_status;
 delete row.project_type;
 return error;
}

export function bindProjectSelector(select,caption,record){
 const legacy=legacyProjectHeader(record.demand_summary)?.node||projectNode(record.title);
 select.replaceChildren(new Option(legacy?'沿用原表 · '+legacy.status:'待核实',''));
 let group;
 for(const status of milestones){
  const node=projectNode(status);
  if(group?.label!==node.type){
   group=document.createElement('optgroup');
   group.label=node.type;
   select.append(group);
  }
  group.append(new Option(node.number+'. '+status,status));
 }
 select.value=record.project_status||'';
 select.onchange=()=>{
  const node=projectNode(select.value)||legacy;
  caption.textContent=node?'类型 · '+node.type:'类型待核实';
 };
 select.onchange();
}
