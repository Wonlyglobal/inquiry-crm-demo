import test from 'node:test';import assert from 'node:assert/strict';
import {memberAccess} from '../supabase/functions/member-admin/access.mjs';
import {emptyMemberWorkspace,allowedMemberRoles,memberCreateRequestAllowed,configureMemberRoles} from '../assets/member-account-access.mjs';
const caller={role:'marketing',active:true,is_test_data:false,data_environment:'production'};
const user={role:'crm_marketing_readonly',app_metadata:{crm_read_only:true}};
const workspace={can_create:true,allowed_roles:['sales']};const body={action:'create',role:'sales',email:'newmember@wonlyglobal.com'};
test('verified read-only creator gets only explicit creation, never existing-account controls',()=>{
 assert.equal(memberAccess(caller,user,workspace,body).owner,false);
 for(const action of ['enable','disable','grant','reset'])assert.throws(()=>memberAccess(caller,user,workspace,{...body,action}));
 for(const role of ['owner','marketing','sales_manager'])assert.throws(()=>memberAccess(caller,user,workspace,{...body,role}));
 assert.throws(()=>memberAccess(caller,user,emptyMemberWorkspace(),body));
 assert.throws(()=>memberAccess({...caller,active:false},user,workspace,body));
 assert.throws(()=>memberAccess(caller,{...user,app_metadata:{crm_read_only:true,crm_disabled:true}},workspace,body));
 for(const email of ['employee@external.example','member@wangligroup.com','member+tag@another.example'])assert.equal(memberAccess(caller,user,workspace,{...body,email}).owner,false);
 for(const email of ['invalid','two@@example.com','member@bad domain.com'])assert.throws(()=>memberAccess(caller,user,workspace,{...body,email}));
 assert.throws(()=>memberAccess({...caller,role:'owner'},user,emptyMemberWorkspace(),body));
 assert.equal(memberAccess({...caller,role:'owner'},{role:'authenticated'}, {can_create:true,allowed_roles:['owner']},{...body,role:'owner'}).owner,true);
});
test('read-only browser exception is exact endpoint, create action and allowed role',()=>{
 const allow=(path='/functions/v1/member-admin',action='create',role='sales')=>memberCreateRequestAllowed(path,'POST',{body:JSON.stringify({action,role})},workspace);
 assert.equal(allow(),true);for(const action of ['enable','disable','grant'])assert.equal(allow(undefined,action),false);
 assert.equal(allow(undefined,'create','owner'),false);assert.equal(allow('/functions/v1/mailbox-send'),false);
 assert.equal(memberCreateRequestAllowed('/functions/v1/member-admin','GET',{},workspace),false);
 assert.equal(memberCreateRequestAllowed('/functions/v1/member-admin','POST',{body:'bad'},workspace),false);
 const options=['owner','sales','marketing'].map(value=>({value}));const select={options,value:'owner'};configureMemberRoles(select,workspace);assert.equal(select.value,'sales');assert.equal(options[0].disabled,true);assert.deepEqual(allowedMemberRoles(emptyMemberWorkspace()),[]);
});
import {readFile} from 'node:fs/promises';import vm from 'node:vm';
test('actual read-only UI boundary enables only delegated member controls and keeps pending submits disabled',async()=>{
 const html=await readFile(new URL('../index.html',import.meta.url),'utf8');const start=html.indexOf('      function readOnlyMutationControl('),end=html.indexOf('      function applyReadOnlyControls(',start);const c=vm.createContext({memberAccountWorkspace:workspace,customerImportWorkspace:{can_import:false}});vm.runInContext(html.slice(start,end),c);
 const button=(id,label,member=false,flag=false)=>({id,textContent:label,disabled:true,title:'readonly',dataset:flag?{crmReadOnlyDisabled:'true'}:{},closest:s=>member&&s==='#member-modal'?{}:null,matches:()=>false});
 const add=button('add-member','新增成员',false,true);assert.equal(c.readOnlyMutationControl(add),false);assert.equal(add.disabled,false);
 const saving=button('','创建成员账号',true);assert.equal(c.readOnlyMutationControl(saving),false);assert.equal(saving.disabled,true);
 assert.equal(c.readOnlyMutationControl(button('','发送邮件')),true);assert.equal(c.readOnlyMutationControl(button('','保存客户')),true);
 c.memberAccountWorkspace=emptyMemberWorkspace();assert.equal(c.readOnlyMutationControl(button('add-member','新增成员')),true);
});

test('both actual member forms stop normalized duplicate email before invoking account creation',async()=>{
 for(const name of ['index.html','grace.html']){
  const html=await readFile(new URL('../'+name,import.meta.url),'utf8');const start=html.indexOf('      $("#member-form").addEventListener("submit"');const end=html.indexOf('      $("#mailbox-user").addEventListener',start);
  let submit,message;const fields={'#member-role':{value:'sales'},'#member-email':{value:'  MEMBER@EXAMPLE.TEST  '}};
  const c=vm.createContext({$:id=>id==='#member-form'?{addEventListener:(_,fn)=>submit=fn}:fields[id],memberAccountWorkspace:{...workspace,members:[{email:'member@example.test'}]},allowedMemberRoles,toast:m=>message=m,supabase:{functions:{invoke(){throw Error('duplicate must not reach network')}}}});
  vm.runInContext(html.slice(start,end),c);await submit({preventDefault(){},submitter:{}});assert.match(message,/账号已存在/);
 }
});
