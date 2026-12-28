import {splitMailText} from './mail-pipeline-signals.mjs?v=20261202-concise1';
const norm=x=>String(x||'').toLowerCase().trim();
const internal=/@(?:[^@.]+\.)*(?:wonlyglobal\.com|wonly\.net)$/i;
export function automatic(m){
 const auto=norm(m.raw_headers?.['auto-submitted']||m.raw_headers?.['Auto-Submitted']);
 return (!!auto&&auto!=='no')||/^(?:mailer-daemon|postmaster|no-?reply)@/i.test(norm(m.sender_email))||
  /(?:^\s*(?:fw|fwd|rv|转发|转寄|reenviado)\s*[:：]|auto(?:matic)?[ -]?(?:reply|response)|out of (?:the )?office|delivery status notification|undeliver|respuesta autom[aá]tica|fuera de (?:la )?oficina|r[eé]ponse automatique|resposta autom[aá]tica|自动回复|退信)/i.test(m.subject||'');
}
export function freshBody(body){
 return splitMailText(String(body||'').slice(0,24000)).text.split(/^\s*(?:>|--\s*$|(?:Le |Em |El )[^\n]{1,300}(?:a [ée]crit|escreveu|escribi[oó])\s*:|(?:De|From|发件人):\s+[^\n]*@|[- ]*(?:Mensaje original|Message d'origine|Mensagem original)|(?:best |kind )?regards[,.]?\s*$|atentamente[,.]?\s*$)/im)[0];
}
const rules=[
 ['stop','要求停止联系',/unsubscribe|remove me (?:from|off)|do not (?:contact|email)|stop (?:emailing|contacting)|no (?:me |nos )?(?:contacten|escriban|env[ií]en m[aá]s)|darse de baja|ne (?:me |nous )?contactez plus|descadastrar|退订|不要再联系|停止联系/i,'暂停外联，先核实退订与联系限制。'],
 ['pause','采购暂停或暂不考虑',/not (?:yet )?(?:ready (?:to order|to (?:place|buy|proceed))|interested|looking to buy|purchasing|going to order)|no (?:longer interested|plans? to buy)|(?:cancel(?:led)?|postpone|hold|pause) (?:our |the |this )?(?:order|project|purchase)|(?:order|project) (?:is |has been )?(?:on hold|cancelled|postponed)|no (?:estamos (?:interesad|list)|nos interesa|queremos (?:comprar|hacer)|vamos a comprar)|(?:proyecto|pedido) (?:est[aá] |ha sido )?(?:cancelado|aplazado|en pausa)|n[aã]o (?:temos interesse|estamos interessados)|pas int[ée]ress|暂不采购|不再考虑|暂停采购|项目暂停|取消订单|暂不下单|没有采购计划|不感兴趣|暂时不考虑/i,'确认暂停原因和允许再次联系的时间，先核对历史承诺。'],
 ['price','有价格异议',/too expensive|price (?:is )?too high|over (?:our )?budget|precio (?:es |est[aá] )?(?:demasiado |muy )?(?:alto|caro)|demasiado car[oa]s?|supera (?:nuestro |el )?presupuesto|prix (?:est )?trop|pre[cç]o (?:est[aá] )?muito|价格太高|太贵|超出预算/i,'核对预算、数量、配置和贸易条款，再讨论替代规格。'],
 ['order','明确表达下单意愿',/\bwe (?:confirm (?:our |the )?order|accept (?:your |the )?(?:quote|quotation)|would like to place an order)\b|confirmamos el pedido|aceptamos su cotizaci[oó]n|请发\s*PI\b|ready to (?:place (?:our |an |the )?order|order|buy)|(?:please send|we need|could you send).{0,30}proforma invoice|(?:list[oa]s? para|queremos) (?:hacer|realizar|confirmar) (?:un|el) pedido|(?:env[ií]en(?:nos|me)?|solicitamos) (?:una |la )?factura proforma|pr[êe]ts? [àa] passer (?:la |une )?commande|prontos? para (?:fazer|confirmar) (?:um |o )?pedido|准备下单|请发形式发票|确认下单/i,'先核对采购人、规格、数量、付款条件与交付地，凭正式订单确认成交。'],
 ['sample','提出样品要求',/\bsamples?\b|\bmuestras?\b|[ée]chantillon|\bamostras?\b|样品|寄样/i,'确认测试用途、样品规格、收件地和运费承担方式。'],
 ['quote','询价',/\b(?:rfq|quot(?:e|ation)|pricing|prices?|precios?|cotizaci[oó]n|presupuesto|devis|prix|pre[cç]os?|cota[cç][aã]o)\b|询价|报价|批发价|价格/i,'确认型号、首批数量、目的港和报价条款。'],
 ['delivery','核对交付条件',/lead time|delivery (?:date|time)|freight|plazos? de entrega|tiempo de entrega|flete|d[eé]lai de livraison|prazo de entrega|交期|交货|运费/i,'确认收货城市、最晚到货时间和运输方式。'],
 ['spec','核对产品要求',/certific|test report|specifications?|modelos?|ficha t[eé]cnica|especifica|认证|规格|尺寸|型号/i,'请对方确认应用场景、安装尺寸和当地认证要求。'],
 ['info','了解产品',/catalog|brochure|more information|m[aá]s informaci[oó]n|更多资料|产品资料|画册/i,'先了解对方经营渠道、用途和关注的产品系列。']
];
const request=/[?？¿]|please|can you|could you|we (?:want|would|need|are interested)|i (?:want|need|am interested|would)|send (?:us|me)|\brfq\b|por favor|necesit|queremos|podr[ií]a|solicit|env[ií]|me interesa|quisi[eé]ramos|merci de|pouvez|veuillez|precisamos|envie|请|想|需要|能否|多少|询价|求购|希望/i;
const negate=/\b(?:not|no|without|never|cannot|won't|don't|can't|sin|n[aã]o|pas|aucun|cancel(?:led)?|if|unless|would be|could be|si )\b|无需|不需要|没有|尚未|不打算|不准备|暂不|不想|无法|未确定|取消|如果|假如|并非/i;
const autoBody=/^(?:i am (?:currently )?out of (?:the )?office|automatic reply|respuesta autom[aá]tica|estoy fuera de la oficina|自动回复)/i;
const firm=/^(?:[^\s@<>]+)@[^\s@<>]+\.[^\s@<>]+$/;
export function classifyText(body){
 const text=freshBody(body).trim(),found=new Map();
 if(!text||autoBody.test(text)||/verify (?:the )?(?:identity|employment)|does .{1,40} work (?:for|at)|核实.{0,12}(?:员工|身份)|是否.{0,8}员工/i.test(text))return [];
 for(const line of text.split(/\n+|(?<=[。！？!?])|(?<=\.)\s+/u)){
  const sentence=line.trim();if(!sentence)continue;
  for(const [kind,title,pattern,next] of rules){
   const at=sentence.search(pattern);
   if(at<0||found.has(kind))continue;
   if(kind==='stop'&&/if you|to unsubscribe|click here|si desea|如果您|点击退订/i.test(sentence))continue;
   if(kind==='pause'&&/\b(?:if|unless)\b|如果|并未|没有取消/i.test(sentence))continue;
   if(!['stop','pause'].includes(kind)&&negate.test(sentence))continue;
   if(kind==='order'&&/^(?:are you|when|would you|do you)|\b(?:you are ready|customer is ready|we were ready)\b/i.test(sentence))continue;
   if(!['stop','pause','price','order'].includes(kind)&&!request.test(sentence))continue;
   const start=Math.max(0,at-85);
   found.set(kind,{kind,title,next,quote:(start?'…':'')+sentence.slice(start,start+200)+(sentence.length>start+200?'…':'')});
  }
 }
 if(found.has('stop'))return [found.get('stop')];
 if(found.has('pause'))return [found.get('pause')];
 return rules.map(([key])=>found.get(key)).filter(Boolean);
}
export function assessIntent(records,ctx,now=Date.now()){
 const i=ctx?.inquiry;
 if(!ctx?.available||ctx.readOnly||!i?.id||!['sales','owner','sales_manager'].includes(ctx.role)||
   (ctx.role==='sales'&&(!ctx.actorId||i.owner_id!==ctx.actorId)))return null;
 const addr=norm(ctx.customerEmails?.[0]),own=new Set((ctx.ownEmails||[]).map(norm).filter(x=>firm.test(x)));
 if(ctx.customerEmails?.length!==1||!firm.test(addr)||!own.size||internal.test(addr)||own.has(addr))return {ambiguous:true,events:[]};
 const seen=new Set(),events=[];
 for(const m of [...records].sort((a,b)=>Date.parse(b.at)-Date.parse(a.at))){
  const timestamp=Date.parse(m.at);
  if(!m.id||m.direction!=='inbound'||norm(m.sender_email)!==addr||i.id!==m.inquiry_id||m.association_status!=='matched'||
   automatic(m)||m.historical||m.body_truncated||['truncated','unavailable'].includes(m.body_status)||
   /draft|outbox|草稿|发件箱/i.test(m.folder)||!Number.isFinite(timestamp)||timestamp>now)continue;
  const key=String(m.message_id||m.id).replace(/^<|>$/g,'');
  if(seen.has(key))continue;
  seen.add(key);
  const signals=classifyText(m.body_text);
  if(signals.length)events.push({at:m.at,id:m.id,signals});
 }
 const current=events.find(e=>e.signals.some(s=>s.kind==='stop'))||events[0];
 const lead=current?.signals[0],closed=['won','lost'].includes(i.status)||i.validity==='invalid';
 return {events,current,lead,closed,stale:!!current&&now-Date.parse(current.at)>30*86400000};
}
