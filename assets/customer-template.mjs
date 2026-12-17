import {projectFields} from './project-nodes.mjs?v=20261216-nodes17';
export const inputHeaders=['公司名称','联系人','客户邮箱（选填）','电话','WhatsApp','国家/地区','来源渠道','渠道明细','需求摘要','产品品类','数量','工程 / 项目名称（商机标题）','预计金额','币种','预计采购日期','类型','项目状态'];
const auditHeaders=['项目负责人','创建人','创建时间','修改人','修改时间'];
// Preserve the historical identity order independently of visible column positions.
export const originalHeaders=[...inputHeaders,...auditHeaders];
export const previousHeaders=[
 '公司名称','工程 / 项目名称（商机标题）','联系人','客户邮箱（选填）','电话','WhatsApp','国家/地区',
 '产品品类','数量','预计金额','币种','预计采购日期','类型','项目状态',...auditHeaders,
 '来源渠道','渠道明细','需求摘要'
];
const cityHeader='合作方所在城市';
export const signingTerms=['3个月','6个月','9个月','1年','2年'];
export const systemHeaders=["商机编号","线索编号","记录类型",...auditHeaders,cityHeader];
export const cityHeaders=[previousHeaders[0],cityHeader,...previousHeaders.slice(1)];
export const termHeaders=[...cityHeaders.slice(0,15),"签约期限",...cityHeaders.slice(15)];
export const numberedHeaders=["商机编号",...termHeaders];
export const customerHeaders=["商机编号","线索编号","记录类型",...termHeaders];
const sourceHeaders=["商机编号","线索编号","记录类型",...originalHeaders,cityHeader,"签约期限"];
const displayOrder=customerHeaders.map(h=>sourceHeaders.indexOf(h));
export function customerTable(records,trace,display){
 const companies=new Map(records.customers.map(c=>[c.id,c]));
 const contacts=new Map(records.contacts.map(c=>[c.id,c]));
 const usedContacts=new Set(),usedCompanies=new Set(),rows=[];
 // Only the selected, authorized lead snapshot participates in this join.
 const origins=new Map();
 for(const lead of records.leads){
  if(!lead.inquiry_id||!lead.lead_no)continue;
  if(!origins.has(lead.inquiry_id))origins.set(lead.inquiry_id,new Set());
  origins.get(lead.inquiry_id).add(lead.lead_no);
 }
 function append(r,p,kind,number='',leadNumber=''){
  const id=r.company_id||r['关联公司编号']||p.company_id;
  const c=companies.get(id)||{};
  if(id)usedCompanies.add(id);
  if(p.id)usedContacts.add(p.id);
  const project=projectFields(r);
  // Use only the source row's own audit data, never infer actors from the project owner.
  const record=r.id?r:p.id?p:c;
  const owner=r.id?(r['负责业务员姓名']||r['外部负责人姓名']):'';
  const original=[number,leadNumber,kind,c.name||r['关联公司名称']||r.company,p.full_name||r['联系人姓名']||r.contact,
   p.email||r.email,p.phone||r.phone,p.whatsapp||r.whatsapp,r.target_country||r.country||c.country,
   r.source,r.source_detail,project.demand,r.product_category,r.quantity,project.title,
   r.estimated_amount,r.currency,r.expected_purchase_date||r.expected_close_date,project.node?.type,project.node?.status,
   owner,record['记录人姓名'],display('created_at',record.created_at||''),record['修改人姓名'],display('updated_at',record.updated_at||''),c.city||record['合作方所在城市'],kind==='商机'?r.signing_term:''];
  rows.push(displayOrder.map(i=>String(original[i]??'')));
 }
 for(const r of records.opportunities){
  const p=contacts.get(r.contact_id);
  // Use the authorized opportunity snapshot only. UUIDs and row indices are not business numbers.
  const digits=String(r.inquiry_no??'').trim().replace(/^#/,'');
  const number=/^0*[1-9]\d{0,17}$/.test(digits)?'#'+digits.padStart(6,'0'):'';
  append(r,p&&(!r.company_id||!p.company_id||p.company_id===r.company_id)?p:{},'商机',number,[...(origins.get(r.id)||[])].sort().join('、'));
 }
 const linked=new Set(records.opportunities.map(r=>r.id));
 for(const l of records.leads)if(!l.inquiry_id||!linked.has(l.inquiry_id))append(l,{},l.inquiry_id?'客户线索（已转化）':'客户线索','',l.lead_no);
 for(const p of records.contacts)if(!usedContacts.has(p.id))append({},p,'联系人');
 for(const c of records.customers)if(!usedCompanies.has(c.id))append({company_id:c.id},{},'客户公司');
 return {kind:'customer',name:'CRM客户导入模板',keys:customerHeaders,headers:customerHeaders,hiddenFrom:customerHeaders.length,rows,trace};
}
