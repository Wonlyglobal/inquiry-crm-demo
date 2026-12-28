import {automatic,classifyText,freshBody} from './purchase-intent.mjs?v=20261228-3';
import {projectFields,milestones,projectNode} from './project-nodes.mjs';

const topics=[
 ['报价',/\b(?:devis|prix|or[cç]amentos?|cota[cç][aã]o|pre[cç]os?|cotizaci[oó]n|cotizaciones|presupuestos?|precios?|tarifas?)\b|报价|价格|\b(?:quot(?:e|ation)|pricing|prices?|rfq)\b/i,/devis ci-joint|or[cç]amento em anexo|cotizaci[oó]n adjunta|adjuntamos (?:la )?cotizaci[oó]n|precio unitario|报价如下|单价为|附上报价|报价已发|quotation attached|attached.{0,20}quot|price is|(?:USD|EUR)\s*\d/i],
 ['样品',/(?:\b(?:amostras?|muestras?|muestrarios?)|[ée]chantillons?)\b|样品|送样|\bsamples?\b/i,/amostras? enviadas?|[ée]chantillons? envoy[ée]s?|muestras? enviadas?|n[uú]mero de seguimiento|已寄|已发|tracking (?:no|number)|shipped|dispatched/i],
 ['认证',/\b(?:certificats?|certificados?|certificaci[oó]n|homologaci[oó]n)\b|认证|证书|\b(?:certificates?|certification|test report)\b/i,/certificats? ci-joints?|certificados? em anexo|certificados? adjuntos?|附上|见附件|attached|enclosed/i],
 ['运费',/\b(?:fret|frete|frais de port|flete|cost[eo]s? de env[ií]o)\b|运费|freight|shipping cost/i,/flete (?:es |de )?|cost[eo] de env[ií]o:|为|[:：]|USD|EUR|\$/i],
 ['交期',/\b(?:d[eé]lais? de livraison|prazos? de entrega|plazos? de entrega|tiempo de entrega|fecha de entrega)\b|交期|交货时间|lead time|delivery (?:time|date)/i,/[0-9]+ (?:d[ií]as|semanas|jours|semaines)|\d+\s*(?:天|周|days?|weeks?)|\d{4}[-/]\d/i]
];
const ask=/¿|merci de|pouvez-vous|precisamos|por favor|pourriez-vous|veuillez|envie|\b(?:por favor|necesitamos|necesito|podr[ií]an?|solicitamos|env[ií]en(?:me|nos)?|enviar|quisi[eé]ramos)\b|请|需要|能否|何时|多少|[?？]|\b(?:please|could you|can you|need|request|rfq|send us)\b/i;
const promise=/nous enverrons|\b(?:enviaremos|mandaremos|voy a enviar|vamos a enviar)\b|我们将|我会|我司将|承诺|\b(?:we|i)(?: will|['’]ll)\b/i;
const negative=/\b(?:sin (?:inter[eé]s|necesidad)|cancelar|cancelamos|nunca|tampoco|pas|aucun|jamais|sem interesse|n[aã]o|not|no|never|cannot|cancelled|won't|can't)\b|不需要|无需|尚未|无法|取消|没有|未能/i;
const norm=v=>String(v||'').trim().toLowerCase();
export function insights(rows,ctx,now=Date.now()){
  if(!ctx.available||ctx.readOnly||!ctx.inquiry?.id||ctx.customerEmails?.length!==1)return [];
  const customer=norm(ctx.customerEmails[0]),own=new Set(ctx.ownEmails?.map(norm));
  if(!customer||!own.size||own.has(customer)||/@(?:[^@.]+\.)*(?:wonlyglobal\.com|wonly\.net)$/.test(customer))return [];
  const items=new Map();
  for(const m of [...rows].sort((a,b)=>Date.parse(a.at)-Date.parse(b.at))){
    if(m.inquiry_id!==ctx.inquiry.id||m.association_status!=='matched'||m.historical||automatic(m)||m.body_truncated||
       ['truncated','unavailable'].includes(m.body_status)||!m.at||!(Date.parse(m.at)<=now)||
       /draft|outbox|草稿|发件箱/i.test(m.folder)||/^\s*(?:fw|fwd|转发|转寄|r[eé]ponse automatique|resposta autom[aá]tica|respuesta autom[aá]tica|fuera de (?:la )?oficina|reenviado|autom[aá]tico|自动回复|auto reply|out of office)\s*[:：]/i.test(m.subject))continue;
    const inbound=m.direction==='inbound'&&norm(m.sender_email)===customer;
    if(!inbound&&!(m.direction==='outbound'&&own.has(norm(m.sender_email))&&m.recipient_emails?.length===1&&norm(m.recipient_emails[0])===customer))continue;
    const signals=inbound?classifyText(m.body_text):[];
    if(signals.some(x=>x.kind==='stop'))return [];
    if(signals.some(x=>x.kind==='pause')){items.clear();continue}
    for(const text of freshBody(m.body_text).split(/[。！!\n]|\.\s+/)){
      const source={id:m.id,at:m.at,text:text.trim().slice(0,180)};
      if(!source.text||negative.test(text))continue;
      if(inbound){
        if(/prix (?:est )?trop (?:cher|[ée]lev[ée])|pre[cç]o (?:est[aá] )?muito (?:alto|caro)|precio (?:es |est[aá] )?(?:demasiado |muy )?(?:alto|caro)|supera (?:nuestro |el )?presupuesto|demasiado car[oa]s?|价格太高|超出预算|too expensive|price is too high|over budget/i.test(text))
          items.set('risk',{title:'价格异议',action:'核对预算、数量和报价范围',source});
        if(classifyText(text).some(x=>x.kind==='order'))items.set('intent',{title:'采购意向',action:'确认规格、付款条件和采购人',source});
        const node=milestones.find(status=>text.trim()===status||text.trim()==='项目状态：'+status);
        if(node)items.set('node',{title:'客户提及节点 · '+projectNode(node).type+' / '+node,action:'与项目凭据核对',source});
      }
      for(const [topic,pattern,answer] of topics){
        if(!pattern.test(text))continue;
        const prior=items.get(topic);
        if(inbound&&ask.test(text))items.set(topic,{title:topic,request:source});
        else if(!inbound&&promise.test(text))items.set(topic,{title:topic,request:prior?.request,commitment:source});
        else if(!inbound&&prior&&answer.test(text)&&!/[?？]/.test(text)&&Date.parse(m.at)>Date.parse((prior.commitment||prior.request).at))prior.reply=source;
      }
    }
  }
  return [...items.values()].sort((a,b)=>Number(!!a.reply)-Number(!!b.reply));
}

export function paintInsights(host,records,ctx,inquiry,partial,open){
  if(!host)return;
  host.replaceChildren();
  const items=insights(records,ctx);
  if(!items.length)return;
  function add(parent,tag,text){
    const el=document.createElement(tag);
    el.textContent=text;
    parent.append(el);
    return el;
  }
  const panel=add(host,'details','');
  const pending=items.filter(x=>!x.source&&!x.reply).length;
  add(panel,'summary','业务判断 · '+pending+' 项待核对回复 · '+items.length+' 条提示');
  const node=projectFields(inquiry).node;
  add(panel,'p','当前节点 · '+(node?node.type+' / '+node.status:'未确定')+'。仅核对已加载、身份明确的非历史邮件正文，未检查附件。'+(partial?'记录不完整。':'')+'不自动更新商机。');
  for(const item of items){
    const block=add(panel,'div','');
    add(block,'strong',item.title+' · '+(item.action||(item.reply?'找到相关回复，请核实是否满足要求':item.commitment?'核实承诺期限及交付':'未见明确答复，请核对')));
    for(const [key,label] of [['source','客户原文'],['request','客户要求'],['commitment','我方承诺'],['reply','可能的答复']]){
      const ref=item[key];
      if(!ref)continue;
      const line=add(block,'p','');
      const button=add(line,'button',label+' ↗');
      button.type='button';
      button.onclick=()=>open(ref.id);
      line.append(' '+new Date(ref.at).toLocaleDateString('zh-CN')+' · '+ref.text);
    }
  }
}
