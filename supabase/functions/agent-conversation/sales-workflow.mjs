import {materialModelCodes} from './product-input.mjs';

const GUIDES=[
 ['door_intake',/客户.*(?:一款好门|还没给尺寸|没给尺寸).*(?:先问|确认)|^(?=.*(?:防盗门|安全门|木门|门窗))(?=.*报价)(?=.*(?:先问|问清|确认需求|报价前.{0,12}(?:确认|问|核实)))(?!.*(?:防火|证书|检测报告)).+$/u,
 '先问四项：\n1. 门用在哪里，是室内还是室外？\n2. 能否提供门洞宽、高、墙厚和开启方向？没有实测值时先要现场照片或图纸。\n3. 项目在哪个国家，有哪些必须满足的性能或验收要求？\n4. 需要多少樘，目标交付时间是什么？'],
 ['ce_scope',/(?:CE|欧盟).*(?:都通过|都有|全系列|所有).*(?:吗|么)|(?:能|可以).*说.*(?:都通过|全系列).*(?:认证|吗)|(?:所有|全系列).{0,14}(?:锁|门).{0,8}(?:都|均).{0,8}(?:CE|欧盟).{0,8}(?:认证|吗)/i,
 '不能向客户承诺王力所有锁都通过 CE。先确认完整型号、配置和销售市场，再核对适用于该型号的符合性声明及对应技术资料。'],
 ['fire_checks',/^(?=.*防火门)(?=.*(?:报价|报防火门前|承诺|按型号和目标市场|项目|沿用|核对证书|(?:怎么|如何).{0,14}(?:核对|检查)))(?=.*(?:核对|检查|确认|核实|什么资料|哪份文件|什么文件|能否|能不能|可以吗|能直接|还用|直接换算))(?=.*(?:报告|证书|认证文件|文件|资料|依据|耐火等级))(?!(?:.*(?:发我|打开|下载).{0,16}(?:报告|证书|认证文件))).+$/u,
 '先锁定项目国家、用途和要求的耐火等级。再逐项核对报告或证书的持有人、有效状态、适用标准，以及覆盖的门型、尺寸、门框、五金、墙体和安装条件。请项目方确认文件是否满足其验收要求。仅有画册标注、相同耐火时长或旧报告时，应先核对适用范围，再确认能否承诺。'],
 ['shipping',/(?:能|可以|可否)发到.{1,22}(?:确认|事项|条件)/,
 '能否发货要按订单确认。先收齐完整型号及配置、数量、收货城市和邮编、目标到货日期。再核对贸易条款、进口及项目文件要求、包装运输条件和可选物流路线。排产和货代确认后再给报价与交付时间。'],
 ['interface',/第三方.*平台.*(?:确认|核对|验证|承诺)|(?:确认|核对|承诺).*第三方.*平台/,
 '先确认完整锁型号、固件及网关版本、第三方平台名称和版本、要实现的功能、账号权限，以及断网或撤销授权时的要求。请技术人员用对应版本验证接口或联动后再答复。兼容范围、可远程执行的操作和离线能力都需要逐项确认。'],
 ['inquiry_steps',/新询盘.*(?:确认需求|报价).*(?:跟进|清单)/,
 '1. 收到询盘后记录来源、客户、项目和联系人，检查重复记录并确认负责人。\n2. 确认产品用途、安装条件、型号或规格、数量、目的地、验收要求及目标交期。缺项一次问清。\n3. 核对配置、价格、贸易条款、税费和交期，注明有效期与待确认项，按流程审批后发报价。\n4. 记录发出时间、客户反馈和下一次跟进日期。'],
 ['lead_time',/客户.*(?:要我|要求|催).{0,15}交期.*(?:没确认|未确认).*(?:怎么|怎样|先).*回复|交期.{0,10}(?:没确认|未确认).*客户.*(?:怎么|怎样)(?:先)?回/,
 '可以这样回复：“收到您的交期要求。请先确认门洞尺寸、所需数量和目标到货日期。我会核对配置、排产和运输安排后，尽快给您一个可确认的时间。”'],
 ['outreach',/^(?=.*(?:写|起草))(?=.*经销商)(?=.*英文)(?=.*(?:初次|首次)联系|.*开发信)(?=.*(?:安全门|防盗门))(?=.*智能锁)[\s\S]+$/,
 'Subject: Security doors and smart locks for your market\n\nHi [Name],\n\nI’m [Your Name] from WONLY. We supply security doors and smart locks. Which product categories are you currently sourcing, and are they for retail or a specific project? I’d be happy to share the relevant catalogues.\n\nBest,\n[Your Name]'],
 ['sample_sent',/^(?=.*英文)(?=.*(?:WhatsApp|消息))(?=.*样品(?:已经|已)寄出|.*(?:已经|已)寄出样品)(?=.*(?:单号|占位))[\s\S]+$/i,
 'Hi [Name], your samples have been shipped. The tracking number is [TRACKING NUMBER]. Please let me know when they arrive or if you have any questions.'],
 ['first_inquiry',/^(?=.*(?:首次询价|第一次询价))(?=.*经销商)(?=.*英文)(?=.*(?:回复|问))(?=.*(?:品类|数量|应用场景|用途))[\s\S]+$/,
 'Hi [Name], thank you for your inquiry. Could you share the product categories you’re interested in, your estimated quantity, and where the products will be used? I’ll then send the relevant options and catalogues.'],
];

export function salesWorkflow(question){
 const q=String(question||'').normalize('NFKC');
 if(/只.{0,5}(?:按|查|引用).{0,10}(?:原文|资料)|(?:下载|发我).{0,18}\.(?:pdf|docx?)/i.test(q))return null;
 const reply=GUIDES.find(([,pattern])=>pattern.test(q));
 if(!reply)return null;
 if(reply[0]==='ce_scope'&&materialModelCodes(q).length)return null;
 return {kind:reply[0],answer:reply[2]};
}
