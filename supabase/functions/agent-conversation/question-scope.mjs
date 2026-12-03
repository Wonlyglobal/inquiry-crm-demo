// Only remove standalone conversational framing. Keep subjects, evidence requirements and literal text.
const requestLead=/(?:请|麻烦)?(?:帮我|帮忙)?(?:确认|核对|请问|问)(?:一下)?/u;
const taskLead=/(?:(?:我在|正在|计划|打算|要|准备|需要)?给?(?:(?:销售|业务|市场|项目|技术|部门|团队)的?)?(?:同事|团队|伙伴)(?:做交接|交接|准备资料|整理资料)(?:时)?(?:需要确认)?|给同事交接时需要确认|我在准备客户沟通|(?:向|给)领导汇报前|接着刚才的问题|需要确认)/u;
const framing=new RegExp(`^(?:${requestLead.source}|${taskLead.source})[，,。:：]\\s*`,'u');
const presentation=/(?:[。．，,；;？?！!]\s*)(?:请只回答这一个问题|(?:请)?直接给简洁结果|有资料时标一下出处|(?:请)?(?:回答|说|写)(?:简短|简洁|短)些)[。．！？!?\s]*$/u;
const newTopic=/^这次换一个问题[，,]不用沿用之前的回答[。！!]/u;
export function questionScope(value){
 if(typeof value!=='string'||value.length>3000)return {question:value,newTopic:false};
 const raw=value.trim();
 let question=raw, independent=false;
 for(let pass=0;pass<3;pass++){
  const independentLead=newTopic.test(question);
  if(!independentLead&&!framing.test(question))break;
  independent ||= independentLead;
  question=question.replace(independentLead?newTopic:framing,'').trim();
 }
 // A colon introducing text to transform belongs to the user's source, including its final punctuation.
 const explicitCopy=/^[^：:\n]{0,160}(?:翻译|翻成|译成|译为|润色|改写|改得更自然)[^：:\n]{0,80}[：:]/u.test(question);
 if(!explicitCopy){
  for(let pass=0;pass<3&&presentation.test(question);pass++)question=question.replace(presentation,'').trim();
  question=question.replace(/[？?。！!]{2,}$/u,s=>s[0]);
 }
 return {question:question||raw,newTopic:independent&&!!question};
}
