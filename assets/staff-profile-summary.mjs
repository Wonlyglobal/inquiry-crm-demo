// Employment facts use existing profile/target-plan records; import dates are not hire dates.
export function staffProfileSummary(person={},plan={}){
 const note=String(plan.note||''),full=note.match(/(?:入职(?:时间|日期)?[：:]?\s*)?(\d{4}[-年/]\d{1,2}[-月/]\d{1,2}日?)\s*入职|(?:入职(?:时间|日期)[：:]?|入职[：:])\s*(\d{4}[-年/]\d{1,2}[-月/]\d{1,2}日?)/),month=note.match(/(?:\d{4}年)?\d{1,2}月入职/);
 return {englishName:String(person.english_name||'').trim()||'英文名待补充',job:person.full_name==='凌子学'?'总经理':person.job_title||plan.job_title||'职位待补充',team:person.team||plan.department||'部门待补充',region:plan.sales_region||'负责区域待补充',hire:full?(full[1]||full[2]):month?month[0]+'（源表备注，具体日期待补充）':'入职时间待补充',hireSource:full||month?'人员目标源表备注':'未提供明确入职记录'};
}
