// Explicitly supplied text takes precedence over authenticated saved drafts.
export function standaloneCopy(question){
 const q=String(question||'').trim();
 const operation=/翻译|翻成|译成|译为/.test(q)?'translate':/润色|改得更自然|改写|整理措辞/.test(q)?'edit':'';
 if(!operation)return null;
 const prefix=q.match(/^(?:请|把|帮我|将|给我|以下|这句|这段|翻译|翻成|译成|译为|润色|改写)/);
 if(!prefix)return null;
 const explicit=q.match(/(?:“([^”]{2,1800})”|「([^」]{2,1800})」|"([^"\n]{2,1800})")/);
 const colon=q.match(/^([^\n：:]{1,160})[：:]\s*([\s\S]{2,1800})$/);
 const text=explicit?.slice(1).find(Boolean)||colon?.[2]||'';
 if(!text.trim()||text===q)return null;
 if(operation==='translate'&&!/西班牙语|西语|英语|英文|中文|汉语|法语|德语|葡萄牙语|阿拉伯语|俄语|日语|韩语/.test(q))return null;
 return {operation,text:text.trim()};
}
