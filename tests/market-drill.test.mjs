import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'
for(const page of ['index','grace'])test(page+' marketing tasks route by mail, company or inquiry ID',()=>{
 const html=readFileSync(new URL('../'+page+'.html',import.meta.url),'utf8')
 const src=html.slice(html.indexOf('function renderMarketingWorkbench('),html.indexOf('async function loadWebsiteIntakeAlert('))
 const nodes={},actions=[],links={}
 const context={displayCountry:String,sourceNames:{email:'企业邮箱'},displayInquiryStage:r=>r.status||'待确认',profile:{role:'owner'},dashboardHasSuccessfulLoad:true,dashboardState:{emailIntakes:[{id:'mail',processing_status:'pending_review'}],researchCompanies:[{id:'company'}]},marketingRange:()=>({type:'month'}),inRange:()=>true,pct:()=>'',esc:String,fmtDate:String,showBusiness(){},showMarketMetrics(){},loadWebsiteIntakeAlert(){},openEmailIntakeDetail:id=>actions.push('mail:'+id),openInquiryDetail:id=>actions.push('inquiry:'+id),openCompanyResearch:id=>actions.push('company:'+id),openDashboardModal(title,body){if(title.startsWith("询盘详情"))assert.match(body,/企业邮箱.*业务员.*最近跟进/)},$:key=>nodes[key]??={classList:{add(){}},focus(){}},$$:key=>links[key]??=Array.from({length:key.includes('kpis')?5:key.includes('task')?3:1},(_,i)=>({dataset:{marketingTask:String(i)},addEventListener(_,cb){this.onclick=cb},focus(){}}))}
 vm.runInNewContext(src+";renderMarketingWorkbench([{id:'lead',screenedInquiry:true,company_id:'company',source:'email',validity:'valid',status:'pending_assignment'},{id:'check',screenedInquiry:true,source:'email',validity:'pending'}])",context)
 for(const button of links['#marketing-workbench-kpis button']){button.onclick();links['#dashboard-modal-body [data-market-row]'][0].onclick()}
 links['[data-marketing-task]'][0].onclick()
 links['#marketing-source-overview button'][0].onclick()
 links['#dashboard-modal-body [data-market-row]'][0].onclick()
 assert.deepEqual(actions,['inquiry:lead','mail:mail','inquiry:check','company:company','inquiry:lead','mail:mail','inquiry:lead'])
})
