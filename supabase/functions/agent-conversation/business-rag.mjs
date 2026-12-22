const SOURCE_LABELS = {
  companies: '客户资料', contacts: '联系人资料',
  email_messages: '邮件正文', follow_ups: '跟进记录',
};
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const TYPES = /客户资料|客户信息|客户|联系人|邮件正文|邮件|跟进记录|跟进|业务资料|CRM资料/iu;
const LOOKUP = /查询|查找|搜索|检索|查看|查一下|查下|查|找一下|找出/;
const WRITE = /发送|转发|删除|导出|下载全部|批量|保存|修改|更新|移交|分配|执行/;

// Route only explicit business reads. The query and evidence never enter model context.
export function businessRagPlan(question) {
  if (typeof question !== 'string') return null;
  const text = question.normalize('NFKC').trim();
  const quoted = text.match(/[“「《"]([^”」》"\n]{2,200})[”」》"]/u);
  const scopeText = quoted ? text.replace(quoted[0], '') : text.split(/[:：]/u, 1)[0];
  if (!TYPES.test(scopeText) || !LOOKUP.test(scopeText)) return null;
  let sources = [];
  if (/邮件/.test(scopeText)) sources.push('email_messages');
  if (/跟进/.test(scopeText)) sources.push('follow_ups');
  if (/客户资料|客户信息/.test(scopeText)) sources.push('companies', 'contacts');
  if (/联系人/.test(scopeText)) sources.push('contacts');
  if (!sources.length) sources = Object.keys(SOURCE_LABELS);
  sources = [...new Set(sources)];
  if (WRITE.test(scopeText)) return {sources, status: 'read_only'};
  const delimiter = text.indexOf(':');
  let query = quoted?.[1] || (delimiter >= 0 ? text.slice(delimiter + 1).trim() : text.replace(/^.*?(?:查询|查找|搜索|检索|查看|查一下|查下|查|找一下|找出)/u, ''));
  if (!quoted && delimiter < 0) {
    query = query.replace(/^(?:一下|我的|我负责的|当前权限内|CRM|的|客户资料|客户信息|客户|联系人|邮件正文|邮件|跟进记录|跟进|业务资料|资料|关于|包含|含有|关键词|[\s:：、,，])+/u, '');
    query = query.replace(/(?:的|相关|客户资料|客户信息|联系人资料|联系人|邮件正文|邮件|跟进记录|跟进|记录|资料|情况|内容|原文|和|及|与|以及|[\s:：、,，。?？!！])+$/u, '');
    query = query.trim();
  }
  if (query.length < 2 || query.length > 200 || (!quoted && delimiter < 0 && /^(?:所有|全部|最近|最新|客户|我的|我负责的|这些|这个|上面|上一条|详情|记录|什么|哪些)$/u.test(query))) {
    return {sources, status: 'clarify'};
  }
  if (/sk-[A-Za-z0-9_-]{12,}|Bearer\s+\S+|-----BEGIN .*PRIVATE KEY|(?:密码|密钥|银行卡号|身份证号)\s*[:：=]/i.test(query)) {
    return {sources, status: 'sensitive_query'};
  }
  return {sources, query, status: 'search'};
}

function response(answer, status, citations = []) {
  return {answer, provider: 'internal', model: 'crm-business-rag', context: {
    route: 'crm_business_rag', status, citations, ephemeral: true, external_model_called: false,
  }};
}

export async function businessRagReply(client, plan, {signal} = {}) {
  if (plan.status === 'read_only') return response('这里可以查询客户资料、邮件正文和跟进记录。请单独提出要查的关键词，业务操作请通过相应审批入口办理。', 'read_only');
  if (plan.status === 'sensitive_query') return response('请移除凭证和高度敏感标识，再用公司名称或普通业务关键词查询。', 'clarification');
  if (plan.status !== 'search') return response('请补充公司名称或至少两个字的业务关键词，例如“查邮件：到货时间”或“查客户资料：示例公司”。', 'clarification');
  if (signal?.aborted) throw Object.assign(Error('查询已停止'), {name: 'AbortError'});
  let result;
  try {
    let request = client.rpc('search_crm_business_rag', {query_text: plan.query, source_names: plan.sources});
    if (signal && typeof request.abortSignal === 'function') request = request.abortSignal(signal);
    result = await request;
  } catch (error) {
    if (signal?.aborted) throw Object.assign(Error('查询已停止'), {name: 'AbortError'});
    return {error: '业务资料暂时未能完整读取，请稍后重试。', status: 503};
  }
  const {data, error} = result;
  if (error) {
    const status = error.code === '42501' ? 403 : error.code === '54000' ? 429 : 503;
    const message = status === 403 ? '当前账号无权查询这些业务资料，请核对账号状态与访问权限。' : status === 429 ? '查询较多，请一分钟后重试。' : '业务资料暂时未能完整读取，请稍后重试。';
    return {error: message, status};
  }
  if (!Array.isArray(data) || data.some(row => !plan.sources.includes(row?.source) || !UUID.test(row?.source_id || '') || typeof row.excerpt !== 'string' || row.excerpt.length > 600) || data.length > 10) {
    return {error: '业务资料返回格式异常，请稍后重试。', status: 503};
  }
  if (!data.length) return response('当前权限和已同步资料内没有找到与该关键词匹配的记录。可以换一个公司名称或正文关键词再查。', 'no_match');
  const citations = data.map((row, index) => ({number: index + 1, source: row.source, source_id: row.source_id}));
  const excerpts = data.map((row, index) => `[${index + 1}] ${SOURCE_LABELS[row.source]}\n原文片段\n${row.excerpt.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/gu, '')}\n来源：[${index + 1}] ${SOURCE_LABELS[row.source]}，记录 ${row.source_id}`);
  return response(`查到 ${data.length} 条关键词匹配记录，以下为当前权限内的原文片段。\n\n${excerpts.join('\n\n')}\n\n本次最多展示 10 条，每条最多 600 字。可用更具体的关键词继续查询。`, 'available', citations);
}
