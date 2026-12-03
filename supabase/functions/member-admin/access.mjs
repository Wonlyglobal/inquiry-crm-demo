export function memberAccess(caller,user,workspace,body){
 if(!caller?.active||caller.is_test_data||caller.data_environment!=='production'||user?.app_metadata?.crm_disabled===true)throw Error('当前账号不可管理成员');
 const readonly=user?.role==='crm_marketing_readonly'||user?.app_metadata?.crm_read_only===true;
 const owner=caller.role==='owner'&&!readonly;
 const roles=workspace?.can_create===true?(workspace.allowed_roles||[]).filter(x=>owner?['owner','sales','marketing','sales_manager'].includes(x):['sales','marketing','sales_manager'].includes(x)):[];
 const action=String(body.action||'create');if(!['create','enable','disable'].includes(action))throw Error('不支持的账号操作');
 if(action!=='create'&&!owner)throw Error('当前账号只能新增已授权角色的成员');
 if(action==='create'&&!roles.includes(body.role))throw Error('当前账号无权新增此角色');
 if(action==='create'&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(body.email||'').trim()))throw Error('请填写有效邮箱');
 return {owner,action,roles};
}
