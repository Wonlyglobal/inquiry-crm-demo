// Exact project milestones only. Workflow status and free text are not evidence.
export const milestones=['立项/设计','总包中标','分包中标','已出量单未报价','已出量单已报价','已送样','已招标','已中标','未中标','已签合同','已受订','已收尾款','已发货','已收货','质保金全收'];
const aliases=new Map([['项目已立项或设计阶段',1],['项目已立项',1],['总包已中标',2],['分包已中标',3]]);
export function projectNode(value){
 const raw=String(value??'').trim();
 const number=aliases.get(raw)||milestones.indexOf(raw)+1;
 return number?{number,type:number<=3?'田里':number<=9?'锅里':'碗里',status:milestones[number-1]}:null;
}
export function projectFields(row){
 const demand=String(row.demand_summary??'');
 const marked=demand.match(/^【类型：(?:田里|锅里|碗里)；项目状态：([^】]+)】(?:\n|$)/);
 const old=projectNode(row.title);
 const node=projectNode(row.project_status)||projectNode(marked?.[1])||old;
 const title=row.project_name||(!old?row.title:'');
 const prefix=node?'【类型：'+node.type+'；项目状态：'+node.status+'】':'';
 return {node,title,demand:[prefix,marked&&projectNode(marked[1])?demand.slice(marked[0].length):demand].filter(Boolean).join('\n')};
}
