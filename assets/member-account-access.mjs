export const emptyMemberWorkspace=()=>({can_create:false,allowed_roles:[],members:[]});
export function allowedMemberRoles(workspace){return workspace?.can_create===true?(workspace.allowed_roles||[]).filter(x=>['sales','marketing','sales_manager','owner'].includes(x)):[]}
export function memberCreateRequestAllowed(path,method,init,workspace){
 if(path!=='/functions/v1/member-admin'||method!=='POST'||!allowedMemberRoles(workspace).length)return false;
 try{const body=JSON.parse(init.body);return body.action==='create'&&allowedMemberRoles(workspace).includes(body.role)}catch{return false}
}
export function configureMemberRoles(select,workspace){const allowed=allowedMemberRoles(workspace);for(const option of select.options){option.hidden=!allowed.includes(option.value);option.disabled=option.hidden}if(!allowed.includes(select.value))select.value=allowed[0]||'';}
