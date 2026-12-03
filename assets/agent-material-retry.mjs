// A failed read-only follow-up must not erase the last successful product scope.
// Explicit new topics, permission errors and deliberate cancellation never inherit it.
export function materialHistoryAfterFailure(question,error,previous=[]){
 if(!previous.length||[401,403].includes(Number(error?.status))||error?.name==='AbortError')return [];
 const q=String(question||'').normalize('NFKC').trim().replace(/[？?。！!，,\s]/g,'');
 const quiz=typeof previous.at(-1)==='string'&&previous.at(-1).startsWith('knowledge-quiz:v1|');
 if(quiz){
  const numbered=/第(?:[0-9]{1,2}|[一二两三四五六七八九十]{1,2})(?:道)?题/u;
  const next=/^(?:那|再说|接着说|接着答)?下一(?:道)?题(?:的答案(?:是什么)?|答案是什么|怎么答|呢)?$/u;
  if(/换题|换一套|重出|出题|客户|第.{0,5}(?:页|章)/u.test(q))return [];
  return next.test(q)||numbered.test(q)&&(/答案|怎么答|怎么说/u.test(q)||/^(?:那|再说|再讲)?第.{1,5}题(?:呢|是什么)?$/u.test(q))?previous:[];
 }
 return /^(?:那|那么)?(?:它|这个|这款|该产品|该型号)?(?:的)?(?:保修多久|质保多久|保修期|质保期|怎么供电|如何供电|供电|电源|尺寸|材质|隔声|隔音|厚度|重量|留缝|缝隙|空隙)(?:呢|是多少|多少|是什么)?$/.test(q)?previous:[];
}
