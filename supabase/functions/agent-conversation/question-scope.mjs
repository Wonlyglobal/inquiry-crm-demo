// Only remove standalone conversational framing. Keep subjects, evidence requirements and literal text.
const framing=/^(?:(?:请问(?:一下)?|麻烦问一下|请帮我核对一下|我在准备客户沟通|给同事交接时需要确认|向领导汇报前|给领导汇报前|接着刚才的问题)[，,。:：]\s*|这次换一个问题[，,]不用沿用之前的回答[。！!]\s*)/u;
const presentation=/(?:[。．，,；;]\s*)(?:请只回答这一个问题|请直接给简洁结果|有资料时标一下出处)[。．！？!?\s]*$/u;
const newTopic=/^这次换一个问题[，,]不用沿用之前的回答[。！!]/u;
export function questionScope(value){
 if(typeof value!=='string'||value.length>3000)return {question:value,newTopic:false};
 const raw=value.trim();
 let question=raw, independent=false;
 for(let pass=0;pass<3&&framing.test(question);pass++){
  independent ||= newTopic.test(question);
  question=question.replace(framing,'').trim();
 }
 // A colon introducing text to transform belongs to the user's source, including its final punctuation.
 const explicitCopy=/^[^：:\n]{0,160}(?:翻译|翻成|译成|译为|润色|改写|改得更自然)[^：:\n]{0,80}[：:]/u.test(question);
 if(!explicitCopy){
  for(let pass=0;pass<3&&presentation.test(question);pass++)question=question.replace(presentation,'').trim();
  question=question.replace(/[？?。！!]{2,}$/u,s=>s[0]);
 }
 return {question:question||raw,newTopic:independent&&!!question};
}
