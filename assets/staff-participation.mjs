// Presentation classification only: permissions and historical ownership stay unchanged.
export function isSalesContributor(person){
 if(!person)return false;
 if(person.active===false)return false;
 if(String(person.full_name||'').trim()==='凌子学')return false; // Project owner confirmed general manager, not salesperson.
 if(/^(?:总经理|总裁|董事长|首席执行官|CEO|General Manager|Managing Director)$/i.test(String(person.job_title||'').trim()))return false;
 return !person.role||['sales','sales_manager'].includes(person.role);
}
