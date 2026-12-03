// "Grace 直连 CRM" (owner, 2026-10-01): questions that ask for CRM numbers or lists (who sold most, how many
// inquiries, which deals are at risk, the funnel, channel counts) are answered from the live CRM data already
// loaded in this browser under the user's own permissions - computed locally, never sent to an external model.
// Advice questions ("为什么/怎么/建议…") still go to the model, which only sees desensitised summaries.
const DATA=/报价.{0,8}(?:没|未|还没|无)(?:回|跟进|反馈|消息|动静)|(?:多少|几)条?询盘|询盘.{0,6}(?:对比|环比|同比)|(?:对比|环比|同比).{0,6}询盘|排名|排行|销售额|成交额|业绩|成交(?:了)?(?:多少|几)|谁.{0,8}(?:最高|最多|最好|最少|最低|第一)|风险|超时|逾期|未跟进|没跟进|漏斗|阶段|转化率|成交率|商机|进行中|询盘(?:数|量|有多少|多少|几)|新增(?:了)?(?:多少|几)?(?:条)?询盘|响应率|首次响应|来源|渠道.{0,6}(?:询盘|分布|多少|几)|经营(?:摘要|情况|数据)|数据看板/;
const LOOKUP=/这个月|这周|这季度|怎么样|对比|环比|同比|多少|几|谁|哪|排名|排行|最高|最低|最多|最少|列出|列一下|统计|汇总|分布|情况|数据|本月|上月|本周|上周|今天|昨天|今年|本季|季度|最近|当前|现在|有哪些/;
const ADVICE=/为什么|怎么(?:办|做|提升|改|起量|优化)|如何|建议|策略|方案|值不值|值得|要不要|该不该|分析一下原因|原因/;

const VIEWS=[
 [/排名|排行|销售额|成交额|业绩|谁.{0,8}(?:最高|最多|最好|最少|最低|第一)|成交/,'dashboard','经营看板'],
 [/报价/,'inquiries','询盘商机'],
 [/风险|超时|逾期|未跟进|没跟进/,'risk-review','风险审查中心'],
 [/进行中|询盘|商机|漏斗|阶段|转化/,'inquiries','询盘商机'],
 [/来源|渠道/,'dashboard','经营看板'],
];

export function crmDataIntent(question){
 const q=String(question||'').trim();
 // Ambiguous words such as 来源/风险/排名 do not establish CRM intent.
 // Product evidence and source questions must reach the authenticated material gateway.
 if(!/CRM|询盘|商机|客户|成交|销售额|成交额|业绩|经营|渠道|数据看板|首次响应|响应率/i.test(q))return null;
 // Never substitute the dashboard date filter for an explicit date or a different source.
 if(/社媒|社交媒体|TikTok|Instagram|YouTube|Facebook|LinkedIn|SEO|GSC|GA4|曝光|播放量/i.test(q))return null;
 if(/(?:20\d{2}[年/.-])?\d{1,2}月(?:\d{1,2}日|份|整月)?|20\d{2}[-/]\d{1,2}|昨天|昨日/.test(q)&&!/本月|这个月|上月|上个月/.test(q))return null;
 // A dated private report must not be replaced with today's browser aggregates.
 if(/周报|日报|私有知识|私有证据|新增证据|内部简报|同步的报告|同步.*证据/.test(q))return null;
 if(/[；;\n]|(?:并且|同时|另外|以及|然后|还要)(?:请|介绍|说明|告诉|查询|检查|列出|解释|给出|比较|分析|如何|怎么|帮我)/.test(q))return null;
 if(!q||q.length>120||!DATA.test(q)||!LOOKUP.test(q)||ADVICE.test(q))return null;
 const hit=VIEWS.find(([re])=>re.test(q));
 return {view:hit?.[1]||'dashboard',label:hit?.[2]||'经营看板'};
}

// Builds the answer object the conversation shows; `compute` is the CRM's own local statistics.
export function crmLiveAnswer(question,{compute,ready,chart=null,metric=null,snapshot=null,stale=false}){
 const navigation=/^(?:请问|请告诉我|请问一下)?(?:CRM[ 的]*)?询盘商机(?:的入口)?(?:在哪里|在哪儿|在哪|怎么打开|怎么进入|入口在哪里)[？?。！!]*$/i;
 if(navigation.test(String(question).trim()))return {answer:'在 CRM 左侧导航点击「询盘商机」即可进入。在 Grace App 中，可在 CRM 网页打开这个菜单。若菜单不可见，请联系管理员核对账号权限。',windows:[],labels:['CRM 操作指南']};
 if(/询盘|商机/.test(question)&&/(?:\d{1,3}\s*天|十五天)/.test(question)&&/没有进度|没进度|未更新|无更新|没有.{0,6}更新|没.{0,6}更新|未有进展|没有进展|无进展|未跟进/.test(question))return null;
 // These requests use the same period and disclosure rules on web and mobile.
 const q=String(question||'').normalize('NFKC');
 if(/询盘|商机|线索/.test(q)&&/(?:近|最近|过去)\s*\d+\s*天|本月|这个月|上月|上个月|本周|上周|本季度|今年|今天|昨天|阶段.{0,8}积压|积压.{0,8}阶段/.test(q)
  &&/数量|多少|几条|总数|分布|来源|渠道|国家|地区|询盘数|积压/.test(q)&&!/成交额|销售额|ROI|转化率|为什么|环比|同比/i.test(q))return null;
 const intent=crmDataIntent(question);if(!intent)return null;
 if(stale)return {answer:'CRM 本次刷新失败，不能把上次成功快照当作当前统计。本次不返回数字或图表，请刷新成功后重试。',windows:[],labels:['CRM 数据待更新']};
 if(!ready)return {answer:'CRM 实时数据还在加载，稍等几秒再问我一次。',windows:[],labels:['CRM 实时数据']};
 const current=snapshot?.(question);const text=String(compute(question,current)||'').trim();if(!text)return null;
 // Every data answer says where it came from and comes with a chart (owner, 2026-10-01).
 let spec=null;try{spec=chart?.(question,current)||null}catch{spec=null}
 const windows=[...(spec?[{type:'data_chart',source:'crm',metric:String(metric?.(question)||''),question:String(question).slice(0,200),label:spec.title||'数据图表',chart:spec}]:[]),{type:'crm_view',view:intent.view,label:intent.label}];
 return {answer:text+'\n\n来源：CRM 实时数据（询盘与成交记录），在你的浏览器里按你的权限计算，没有发送给外部模型。'+(spec?'图表已在窗口里打开。':''),windows,labels:['CRM 实时数据']};
}
