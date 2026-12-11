import {isVisitDate, mountVisitDatePicker} from './customer-visit-date-picker.mjs?v=20261211-1';

const zone = 'Asia/Shanghai';
const dayFormat = new Intl.DateTimeFormat('en-CA', {timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit'});
const clockFormat = new Intl.DateTimeFormat('en-GB', {timeZone: zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23'});
const statuses = {tentative: '待确认', scheduled: '已预约', visited: '已到访', completed: '已完成', cancelled: '已取消'};
const purposes = {samples: '看样选品', factory: '参观验厂', project: '项目洽谈', business: '商务拜访', other: '其他'};
const gifts = {not_needed: '无需准备', pending: '待准备', preparing: '准备中', ready: '已准备'};
const lodgingStatuses = {unknown: '待确认', not_needed: '无需住宿', self_arranged: '客户自理', pending: '待安排', arranged: '已安排'};
const expenseTypes = {lodging: '住宿', meal: '餐饮', transport: '交通', gift: '礼品', other: '其他'};
const defaultCurrencies = ['CNY', 'USD', 'EUR'];
const currencies = [...new Set([...defaultCurrencies, ...(Intl.supportedValuesOf?.('currency') || [])])];
const showLodging = status => ['self_arranged', 'pending', 'arranged'].includes(status);
const dimensions = {country: '国家 / 地区', source: '来源', owner: '负责人'};
const labels = {
  planned_at: '计划到访', actual_at: '实际到访', contact_name: '客户联系人', status: '来访状态',
  purpose: '来访目的', purpose_note: '目的说明', host_id: '我方接待人', gift_status: '礼物状态',
  gift_name: '礼物名称', gift_quantity: '礼物数量', gift_preparer_id: '准备人',
  result: '来访结果', minutes: '沟通纪要', next_action: '下一步', followup_on: '跟进日期',
  lodging_status: '住宿状态', lodging_hotel: '酒店名称', lodging_check_in: '入住日期', lodging_check_out: '退房日期',
  lodging_rooms: '房间数', lodging_coordinator_id: '对接人',
  expense_category: '费用类别', expense_amount: '金额', expense_currency: '币种', expense_note: '备注',
};
const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[char]));
const day = value => dayFormat.format(new Date(value));
const time = value => clockFormat.format(new Date(value));
const local = value => value ? day(value) + 'T' + time(value) : '';
const displayTime = value => value ? day(value) + ' ' + time(value) : '待定';
const parseLocal = value => value ? value + ':00+08:00' : null;

function addDays(iso, offset) {
  const date = new Date(iso + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

export function visitPeriod(period, now = new Date()) {
  const today = day(now);
  if (period === 'week') {
    const weekday = new Date(today + 'T00:00:00Z').getUTCDay();
    const start = addDays(today, -((weekday + 6) % 7));
    return {from_day: start, to_day: addDays(start, 6)};
  }
  return {from_day: today, to_day: addDays(today, 29)};
}

export function visitGroups(items, sourceLabel) {
  const groups = {country: new Map(), source: new Map(), owner: new Map()};
  for (const item of items) {
    if (!(item.planned_at || item.actual_at) || item.status === 'cancelled') continue;
    const keys = {
      country: item.country || '未填写',
      source: sourceLabel(item.source) || '未填写',
      owner: item.owner_name || '未填写',
    };
    for (const key of Object.keys(groups)) {
      const groupId = key === 'owner' && item.owner_id ? item.owner_id : keys[key];
      if (!groups[key].has(groupId)) groups[key].set(groupId, [keys[key], []]);
      groups[key].get(groupId)[1].push(item);
    }
  }
  return Object.fromEntries(Object.entries(groups).map(([key, group]) => [
    key, [...group.values()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0], 'zh-CN')),
  ]));
}

export function upcomingVisits(items, now = Date.now()) {
  return items.filter(item => item.planned_at && Date.parse(item.planned_at) >= now
    && ['tentative', 'scheduled'].includes(item.status));
}

function visitTable(items) {
  if (!items.length) return '<p class="visit-empty">暂无符合条件的来访</p>';
  return `<div class="visit-table"><table>
    <thead><tr><th scope="col">计划到访（北京时间）</th><th scope="col">国家 / 地区</th>
      <th scope="col">公司</th><th scope="col">来源</th><th scope="col">负责人</th>
      <th scope="col">来访状态</th><th scope="col">礼物状态</th></tr></thead>
    <tbody>${items.map(item => `<tr>
      <td>${displayTime(item.planned_at)}</td><td>${escape(item.country || '—')}</td>
      <td><button class="visit-link" type="button" data-visit="${escape(item.id)}">${escape(item.company_name)}</button></td>
      <td>${escape(item.displaySource || '—')}</td><td>${escape(item.owner_name || '—')}</td>
      <td><span class="visit-status" data-status="${escape(item.status)}">${escape(statuses[item.status])}</span></td>
      <td><span class="visit-status" data-status="${escape(item.gift_status)}">${escape(gifts[item.gift_status])}</span></td>
    </tr>`).join('')}</tbody>
  </table></div>`;
}

function input(name, value, attrs = '') {
  return `<label>${labels[name]}<input class="input" name="${name}" value="${escape(value)}" ${attrs}></label>`;
}

function dateField(name, label, value, {withTime = false, disabled = false, required = false} = {}) {
  return `<div class="visit-date-field">
    <span class="visit-date-label" id="visit-date-label-${name}">${escape(label)}</span>
    <input type="hidden" name="${name}" value="${escape(value)}">
    <button type="button" class="visit-date-trigger${value ? ' has-date' : ''}"
      aria-haspopup="dialog" aria-expanded="false" aria-labelledby="visit-date-label-${name} visit-date-display-${name}"
      data-visit-date-open${withTime ? ' data-visit-date-time' : ''}${disabled ? ' disabled' : ''}${required ? ' data-visit-date-required' : ''}>
      <span id="visit-date-display-${name}" data-visit-date-display>${escape(value ? value.replace('T', ' ') : (withTime ? '选择日期和时间' : '选择日期'))}</span>
      <i aria-hidden="true"></i>
    </button>
  </div>`;
}

function select(name, options, value, placeholder = '') {
  return `<label>${labels[name]}<select class="input" name="${name}">${placeholder ? `<option value="">${placeholder}</option>` : ''}
    ${options.map(([key, label]) => `<option value="${escape(key)}"${key === value ? ' selected' : ''}>${escape(label)}</option>`).join('')}
  </select></label>`;
}

function staffOptions(people, id, name) {
  const options = people.map(person => [person.id, person.name]);
  if (id && !options.some(([key]) => key === id)) options.push([id, name || '原登记人员']);
  return options;
}

function textarea(name, value, length) {
  return `<label class="visit-wide">${labels[name]}<textarea class="input" name="${name}" maxlength="${length}" rows="2">${escape(value)}</textarea></label>`;
}

function detail(label, value) {
  return `<div><dt>${escape(label)}</dt><dd>${escape(value || '—')}</dd></div>`;
}

function attendeesLine(person = {}) {
  return `<div class="visit-attendee">
    <label>姓名<input class="input" name="visitor_name" maxlength="120" value="${escape(person.name)}" required></label>
    <label>职务<input class="input" name="visitor_title" maxlength="120" value="${escape(person.title)}"></label>
    <button class="ghost" type="button" data-remove-attendee>移除</button>
  </div>`;
}

function lodgingDetails(item) {
  return `<dl class="visit-metadata">
    ${detail('住宿状态', lodgingStatuses[item.lodging_status] || lodgingStatuses.unknown)}
    ${showLodging(item.lodging_status) ? [
      detail('酒店名称', item.lodging_hotel),
      detail('入住日期', item.lodging_check_in),
      detail('退房日期', item.lodging_check_out),
      detail('房间数', item.lodging_rooms),
      detail('对接人', item.lodging_coordinator_name),
    ].join('') : ''}
  </dl>`;
}

function lodgingFields(item, people) {
  const status = item.lodging_status || 'unknown';
  return `<fieldset class="visit-fields">
    <legend>住宿安排</legend>
    ${select('lodging_status', Object.entries(lodgingStatuses), status)}
    <div class="visit-fields visit-wide visit-lodging-fields"${showLodging(status) ? '' : ' hidden'}>
      ${input('lodging_hotel', item.lodging_hotel, 'maxlength="200"')}
      ${input('lodging_rooms', item.lodging_rooms, 'type="number" min="1" max="10000"')}
      ${dateField('lodging_check_in', labels.lodging_check_in, item.lodging_check_in || '')}
      ${dateField('lodging_check_out', labels.lodging_check_out, item.lodging_check_out || '')}
      ${select('lodging_coordinator_id', staffOptions(people, item.lodging_coordinator_id, item.lodging_coordinator_name), item.lodging_coordinator_id, '未指定')}
    </div>
  </fieldset>`;
}

function expenseLine(expense = {}) {
  const currency = expense.currency || 'CNY';
  const choices = currencies.includes(currency) ? currencies : [...currencies, currency];
  return `<div class="visit-expense">
    ${select('expense_category', Object.entries(expenseTypes), expense.category || 'lodging')}
    ${input('expense_amount', expense.amount, 'inputmode="decimal" maxlength="12" pattern="(0|[1-9][0-9]{0,8})([.][0-9]{1,2})?" placeholder="0.00" required')}
    ${select('expense_currency', choices.map(code => [code, code]), currency)}
    ${input('expense_note', expense.note, 'maxlength="180"')}
    <button class="ghost" type="button" data-remove-expense>移除</button>
  </div>`;
}

function formHTML(item, people, sourceLabel) {
  const isNew = !item.revision;
  const basics = `<dl class="visit-metadata">
    ${detail('公司', item.company_name)}${detail('国家 / 地区', item.country)}
    ${detail('来源', sourceLabel(item.source))}${detail('负责人', item.owner_name)}
    ${detail('关联商机', item.title)}${detail('首次联系日期', item.first_contact_at ? day(item.first_contact_at) : '')}
    ${detail('首次实际到访日期', item.first_visit_at ? day(item.first_visit_at) : '')}
  </dl>`;
  if (!item.can_edit && !item.can_coordinate) return basics + `<dl class="visit-metadata">
    ${detail('计划到访', displayTime(item.planned_at))}${detail('实际到访', item.actual_at && displayTime(item.actual_at))}
    ${detail('联系人', item.contact_name)}${detail('来访状态', statuses[item.status])}
    ${detail('来访目的', [purposes[item.purpose], item.purpose_note].filter(Boolean).join(' · '))}
    ${detail('来访人员', item.visitors.map(person => [person.name, person.title].filter(Boolean).join(' / ')).join('、'))}
    ${detail('接待人', item.host_name)}${detail('礼物状态', gifts[item.gift_status])}
    ${detail('礼物', [item.gift_name, item.gift_quantity].filter(Boolean).join(' × '))}
    ${detail('礼物准备人', item.gift_preparer_name)}</dl>${lodgingDetails(item)}`;
  return `<form class="visit-editor">
    ${isNew ? `<fieldset><legend>关联客户商机</legend><div class="visit-target-search">
      <label class="visit-wide">搜索公司、商机或询盘编号<input class="input" type="search" maxlength="120" name="visit_search"></label>
      <button class="ghost" type="button" data-target-search>搜索</button></div>
      <div class="visit-target-results" aria-live="polite"></div>
      <p class="visit-target-selection" hidden></p></fieldset>` : basics}
    ${item.can_edit ? `<fieldset class="visit-fields"><legend>到访安排（北京时间）</legend>
      ${dateField('planned_at', labels.planned_at, local(item.planned_at), {withTime: true})}
      ${dateField('actual_at', labels.actual_at, local(item.actual_at), {withTime: true, disabled: Boolean(item.followup_id)})}
      ${item.followup_id ? `<label>来访状态<input class="input" value="${escape(statuses[item.status])}" disabled></label>` : select('status', Object.entries(statuses), item.status || 'tentative')}
      ${input('contact_name', item.contact_name, 'maxlength="160"')}
      ${select('purpose', Object.entries(purposes), item.purpose, '请选择')}
      ${textarea('purpose_note', item.purpose_note, 2000)}
      <div class="visit-wide visit-attendees">
        <strong>来访人员</strong>
        <div>${(item.visitors || []).map(attendeesLine).join('')}</div>
        <button type="button" class="ghost" data-add-attendee>添加来访人员</button>
      </div></fieldset>` : `<dl class="visit-metadata">
        ${detail('计划到访', displayTime(item.planned_at))}${detail('实际到访', item.actual_at && displayTime(item.actual_at))}
        ${detail('联系人', item.contact_name)}${detail('来访状态', statuses[item.status])}
        ${detail('来访目的', [purposes[item.purpose], item.purpose_note].filter(Boolean).join(' · '))}
        ${detail('来访人员', item.visitors.map(person => [person.name, person.title].filter(Boolean).join(' / ')).join('、'))}
      </dl>`}
    <fieldset class="visit-fields"><legend>接待与礼物</legend>
      ${select('host_id', staffOptions(people, item.host_id, item.host_name), item.host_id, '未指定')}
      ${select('gift_status', Object.entries(gifts), item.gift_status || 'pending')}
      ${input('gift_name', item.gift_name, 'maxlength="200"')}
      ${input('gift_quantity', item.gift_quantity, 'type="number" min="1" max="10000"')}
      ${select('gift_preparer_id', staffOptions(people, item.gift_preparer_id, item.gift_preparer_name), item.gift_preparer_id, '未指定')}
    </fieldset>
    ${lodgingFields(item, people)}
    ${item.can_edit ? `<fieldset class="visit-expense-fields">
      <legend>费用登记</legend>
      <div class="visit-expense-lines">${(item.expenses || []).map(expenseLine).join('')}</div>
      <button type="button" class="ghost" data-add-expense>添加费用</button>
    </fieldset>` : ''}
    ${item.can_edit ? `<fieldset class="visit-fields"${item.followup_id ? ' disabled' : ''}><legend>来访结果</legend>
      ${textarea('result', item.result, 2000)}
      ${textarea('minutes', item.minutes, 4000)}
      ${textarea('next_action', item.next_action, 2000)}
      ${dateField('followup_on', labels.followup_on, item.followup_on || '')}
    </fieldset>` : ''}
    <div class="visit-editor-status" role="status"></div>
    <div class="visit-actions">
      ${item.can_sync ? '<button type="button" class="ghost" data-sync-visit>同步到跟进</button>' : ''}
      ${item.followup_id ? '<span class="visit-status" data-status="completed">已同步到跟进</span>' : ''}
      <button class="primary" type="submit">${item.can_coordinate ? '保存接待安排' : '保存来访'}</button>
    </div>
  </form>`;
}

function editorFields(form, item, target) {
  const value = name => form.elements.namedItem(name).value.trim();
  const fields = {
    host_id: value('host_id') || null, gift_preparer_id: value('gift_preparer_id') || null,
    gift_name: value('gift_name'), gift_status: value('gift_status'), gift_quantity: Number(value('gift_quantity')) || null,
    lodging_status: value('lodging_status'), lodging_hotel: value('lodging_hotel'),
    lodging_check_in: value('lodging_check_in') || null, lodging_check_out: value('lodging_check_out') || null,
    lodging_rooms: Number(value('lodging_rooms')) || null, lodging_coordinator_id: value('lodging_coordinator_id') || null,
  };
  if (!item.can_edit) return fields;
  const visitors = [...form.querySelectorAll('.visit-attendee')].map(row => ({
    name: row.querySelector('[name=visitor_name]').value.trim(),
    title: row.querySelector('[name=visitor_title]').value.trim(),
  }));
  const expenses = [...form.querySelectorAll('.visit-expense')].map(row => {
    const read = name => row.querySelector('[name=expense_' + name + ']').value.trim();
    return {category: read('category'), amount: read('amount'), currency: read('currency'), note: read('note')};
  });
  return {...fields, expenses, inquiry_id: target, planned_at: parseLocal(value('planned_at')),
    actual_at: item.followup_id ? item.actual_at : parseLocal(value('actual_at')),
    status: item.followup_id ? item.status : value('status'),
    purpose: value('purpose'), purpose_note: value('purpose_note'), contact_name: value('contact_name'), visitors,
    result: value('result'), minutes: value('minutes'), next_action: value('next_action'), followup_on: value('followup_on') || null,
  };
}

export function mountCustomerVisits(host, {rpc, canCreate, sourceLabel}) {
  const abort = new AbortController();
  const on = (element, event, handler) => element.addEventListener(event, handler, {signal: abort.signal});
  let period = 'month', range = visitPeriod(period), activeTab = 'board', filter = null, page = 0;
  let items = [], people = [], workspaceVersion = 0, editorVersion = 0, working = false;
  host.innerHTML = `<section class="visit-panel">
    <div class="visit-toolbar">
      <div class="visit-tabs" role="group" aria-label="来访展示">
        <button type="button" data-tab="board" aria-pressed="true">看板</button>
        <button type="button" data-tab="list" aria-pressed="false">列表</button>
      </div>
      <div class="visit-period">
        <label>时间范围<select class="input" data-period>
          <option value="month">未来 30 天</option><option value="week">本周</option><option value="custom">自定义日期</option>
        </select></label>
        ${canCreate ? '<button type="button" class="primary" data-new-visit>＋ 登记来访</button>' : ''}
      </div>
    </div>
    <form class="visit-custom" id="customer-visit-date-filter" hidden>
      ${dateField('from_day', '开始日期', range.from_day, {required: true})}
      ${dateField('to_day', '结束日期', range.to_day, {required: true})}
      <button class="ghost" type="submit">应用</button>
    </form>
    <div class="visit-feedback" role="status"></div>
    <div class="visit-content"></div>
  </section>
  <dialog class="visit-dialog" aria-labelledby="visit-dialog-title">
    <div class="visit-dialog-heading"><h2 id="visit-dialog-title"></h2>
      <button class="ghost" type="button" data-close-visit aria-label="关闭来访详情">关闭</button>
    </div>
    <div class="visit-dialog-body"></div>
  </dialog>`;
  const destroyPicker = mountVisitDatePicker(host, () => day(Date.now()));
  const find = selector => host.querySelector(selector);
  const custom = find('.visit-custom');
  const feedback = find('.visit-feedback');
  const content = find('.visit-content');
  const dialog = find('.visit-dialog');
  const body = find('.visit-dialog-body');

  function setFeedback(message) {
    feedback.textContent = message;
  }

  function draw() {
    for (const tab of host.querySelectorAll('[data-tab]')) tab.setAttribute('aria-pressed', tab.dataset.tab === activeTab);
    if (activeTab === 'board') {
      const upcoming = upcomingVisits(items);
      const groups = visitGroups(items, sourceLabel);
      content.innerHTML = `<div class="visit-upcoming">
        <div class="visit-heading"><h3>即将到访 <span>${upcoming.length} 场</span></h3>
          ${upcoming.length > 8 ? '<button class="ghost" type="button" data-upcoming>查看全部即将到访</button>' : ''}
        </div>
        ${visitTable(upcoming.slice(0, 8))}
      </div>`;
      content.insertAdjacentHTML('beforeend', `<div class="visit-heading visit-group-heading"><h3>来访分布</h3>
        <span>按日期统计已定时间的来访，不含已取消</span></div>
        <div class="visit-groups">${Object.entries(groups).map(([dimension, entries]) => `
          <section class="visit-group"><h4>按${dimensions[dimension]}</h4>
            ${entries.length ? entries.map(([name, subset], i) => `<button class="visit-bar" type="button"
              aria-label="${escape(name)}，${subset.length} 场来访" data-group="${dimension}" data-group-index="${i}">
                <span>${escape(name)}</span><span class="visit-bar-track" aria-hidden="true">
                  <i style="width:${100 * subset.length / entries[0][1].length}%"></i></span><b>${subset.length}</b>
              </button>`).join('') : '<p class="visit-empty">暂无来访</p>'}
          </section>`).join('')}</div>`);
      for (const button of content.querySelectorAll('[data-group]')) button.onclick = () => {
        const [label, subset] = groups[button.dataset.group][Number(button.dataset.groupIndex)];
        showList({label: dimensions[button.dataset.group] + ' · ' + label, subset});
      };
    } else {
      const list = filter?.subset ?? items;
      const size = 20;
      const pages = Math.max(1, Math.ceil(list.length / size));
      page = Math.min(page, pages - 1);
      content.innerHTML = `<div class="visit-heading"><h3>${escape(filter?.label || '来访列表')} <span>${list.length} 场</span></h3>
        ${filter ? '<button type="button" class="ghost" data-clear-visit-filter>显示全部</button>' : ''}
      </div>${visitTable(list.slice(page * size, (page + 1) * size))}
      ${pages > 1 ? `<div class="visit-pages">
        <button type="button" class="ghost" data-page="-1"${page === 0 ? ' disabled' : ''}>上一页</button>
        <span>第 ${page + 1} / ${pages} 页</span>
        <button type="button" class="ghost" data-page="1"${page === pages - 1 ? ' disabled' : ''}>下一页</button>
      </div>` : ''}`;
    }
  }

  function showList(selection) {
    activeTab = 'list';
    page = 0;
    filter = selection;
    draw();
  }

  async function refresh() {
    const version = ++workspaceVersion;
    filter = null;
    page = 0;
    items = [];
    content.replaceChildren();
    content.setAttribute('aria-busy', 'true');
    setFeedback('正在读取来访…');
    try {
      const collected = new Map();
      for (let offset = 0;; offset += 100) {
        const data = await rpc('customer_visit_workspace', {...range, page_offset: offset});
        if (abort.signal.aborted || version !== workspaceVersion) return;
        if (!offset) people = data.people;
        for (const item of data.items) collected.set(item.id, {...item, displaySource: sourceLabel(item.source)});
        if (data.items.length < 100) break;
      }
      items = [...collected.values()];
      const undated = items.some(item => !item.planned_at && !item.actual_at);
      setFeedback(`${range.from_day} 至 ${range.to_day} · 北京时间${undated ? ' · 来访列表也显示日期待定的记录' : ''}`);
      draw();
    } catch {
      if (abort.signal.aborted || version !== workspaceVersion) return;
      setFeedback('暂时无法读取来访记录');
      content.innerHTML = '<button type="button" class="ghost" data-retry-visits>重新加载</button>';
    } finally {
      if (version === workspaceVersion) content.removeAttribute('aria-busy');
    }
  }

  function renderEditor(item) {
    body.innerHTML = formHTML(item, people, sourceLabel);
    const form = body.querySelector('form');
    if (!form) return;
    const status = form.querySelector('.visit-editor-status');
    const searchResults = form.querySelector('.visit-target-results');
    let target = item.inquiry_id, found = [], targetVersion = 0;
    const current = () => form.isConnected && dialog.open && !abort.signal.aborted;
    const baseline = JSON.stringify(editorFields(form, item, target));

    function showError(error, fallback) {
      const message = error?.code === 'P0001' ? error.message : fallback;
      status.textContent = message;
    }

    async function searchTargets() {
      const version = ++targetVersion;
      const term = form.elements.visit_search.value.trim();
      if (!term) {
        searchResults.textContent = '请输入公司名、商机名称或询盘编号';
        return;
      }
      searchResults.textContent = '正在搜索…';
      try {
        const matches = await rpc('customer_visit_targets', {search_text: term});
        if (!current() || version !== targetVersion) return;
        found = matches;
        searchResults.innerHTML = found.length ? found.map((match, index) => `
          <button class="visit-match" type="button" data-match="${index}" aria-pressed="${match.id === target}">
            <b>${escape(match.company_name)}</b>
            <span>${escape([match.inquiry_no ? '#' + match.inquiry_no : '', match.title, match.owner_name].filter(Boolean).join(' · '))}</span>
          </button>`).join('') : '<p>暂无可关联的客户商机</p>';
      } catch {
        if (current() && version === targetVersion) searchResults.textContent = '搜索失败，请重试';
      }
    }

    form.addEventListener('keydown', event => {
      if (event.key === 'Enter' && event.target.name === 'visit_search') {
        event.preventDefault();
        void searchTargets();
      }
    });
    form.elements.lodging_status.addEventListener('change', event => {
      form.querySelector('.visit-lodging-fields').hidden = !showLodging(event.target.value);
    });
    form.addEventListener('click', async event => {
      const button = event.target.closest('button');
      if (!button || working) return;
      if (button.hasAttribute('data-target-search')) void searchTargets();
      if (button.hasAttribute('data-match')) {
        const match = found[Number(button.dataset.match)];
        target = match.id;
        form.elements.contact_name.value = match.contact_name || '';
        const selection = form.querySelector('.visit-target-selection');
        selection.hidden = false;
        selection.textContent = [match.company_name, match.title, match.owner_name].filter(Boolean).join(' · ');
        for (const candidate of searchResults.querySelectorAll('[data-match]')) candidate.setAttribute('aria-pressed', candidate === button);
        status.textContent = '已关联 ' + match.company_name;
      }
      if (button.hasAttribute('data-remove-attendee')) button.closest('.visit-attendee').remove();
      if (button.hasAttribute('data-add-attendee')) {
        const container = form.querySelector('.visit-attendees > div');
        if (container.children.length >= 30) {
          status.textContent = '来访人员最多登记 30 人';
          return;
        }
        container.insertAdjacentHTML('beforeend', attendeesLine());
        container.lastElementChild.querySelector('input').focus();
      }
      if (button.hasAttribute('data-remove-expense')) button.closest('.visit-expense').remove();
      if (button.hasAttribute('data-add-expense')) {
        const expenses = form.querySelector('.visit-expense-lines');
        if (expenses.children.length >= 30) {
          status.textContent = '每次来访最多登记 30 笔费用';
          return;
        }
        expenses.insertAdjacentHTML('beforeend', expenseLine());
        expenses.lastElementChild.querySelector('[name=expense_amount]').focus();
      }
      if (button.hasAttribute('data-sync-visit')) {
        if (baseline !== JSON.stringify(editorFields(form, item, target))) {
          status.textContent = '请先保存修改，再同步到跟进';
          return;
        }
        await write(button, '正在同步跟进…', '同步未完成，请重试', async () => {
          await rpc('sync_customer_visit_followup', {visit_id: item.id, expected_revision: item.revision});
          return rpc('customer_visit_details', {visit_id: item.id});
        });
      }
    });

    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (working) return;
      if (!target) {
        status.textContent = '请先搜索并选择关联客户商机';
        return;
      }
      if (item.can_edit && !form.elements.purpose.value) {
        status.textContent = '请选择来访目的';
        form.elements.purpose.focus();
        return;
      }
      const fields = editorFields(form, item, target);
      if (fields.lodging_check_in && fields.lodging_check_out && fields.lodging_check_out < fields.lodging_check_in) {
        status.textContent = '退房日期不能早于入住日期';
        form.querySelector('[aria-labelledby^="visit-date-label-lodging_check_out "]').focus();
        return;
      }
      if (fields.expenses?.some(expense => Number(expense.amount) <= 0)) {
        status.textContent = '费用金额应大于 0';
        return;
      }
      await write(event.submitter, '正在保存来访…', '保存未完成，请重试', () => rpc('save_customer_visit', {
        visit_id: item.id, expected_revision: item.revision || 0, fields,
      }));
    });

    async function write(button, progress, failure, submit) {
      working = true;
      const controls = [...form.querySelectorAll('input, select, textarea, button')].filter(element => !element.disabled);
      for (const control of controls) control.disabled = true;
      status.textContent = progress;
      try {
        const updated = await submit();
        if (!current()) return;
        find('#visit-dialog-title').textContent = '来访详情';
        renderEditor(updated);
        body.querySelector('.visit-editor-status').textContent = button?.hasAttribute('data-sync-visit') ? '已写入关联商机的跟进记录' : '来访已保存';
        void refresh();
      } catch (error) {
        if (current()) showError(error, failure);
      } finally {
        working = false;
        for (const control of controls) control.disabled = false;
      }
    }
  }

  async function openVisit(id) {
    const version = ++editorVersion;
    find('#visit-dialog-title').textContent = id ? '来访详情' : '登记来访';
    body.textContent = id ? '正在读取详情…' : '';
    if (!dialog.open) dialog.showModal();
    if (!id) {
      renderEditor({id: crypto.randomUUID(), can_edit: true, visitors: []});
      return;
    }
    try {
      const item = await rpc('customer_visit_details', {visit_id: id});
      if (dialog.open && version === editorVersion && !abort.signal.aborted) renderEditor(item);
    } catch {
      if (dialog.open && version === editorVersion) body.textContent = '暂时无法读取来访详情，请关闭后重试';
    }
  }

  on(dialog, 'cancel', event => { if (working) event.preventDefault(); });
  on(dialog, 'close', () => { editorVersion++; body.replaceChildren(); });
  on(find('[data-close-visit]'), 'click', () => { if (!working) dialog.close(); });
  on(find('[data-period]'), 'change', event => {
    period = event.target.value;
    custom.hidden = period !== 'custom';
    if (period !== 'custom') {
      range = visitPeriod(period);
      void refresh();
    }
  });
  on(custom, 'submit', event => {
    event.preventDefault();
    const from = custom.elements.from_day.value, to = custom.elements.to_day.value;
    if (!isVisitDate(from) || !isVisitDate(to) || to < from || Date.parse(to) - Date.parse(from) >= 366 * 86400000) {
      setFeedback('请选择有效日期范围，最多一年');
      return;
    }
    range = {from_day: from, to_day: to};
    void refresh();
  });
  on(host, 'click', event => {
    const button = event.target.closest('button');
    if (!button || dialog.contains(button)) return;
    if (button.dataset.tab) {
      activeTab = button.dataset.tab;
      filter = null;
      page = 0;
      if (content.getAttribute('aria-busy') !== 'true') draw();
    }
    if (button.dataset.visit || button.hasAttribute('data-new-visit')) void openVisit(button.dataset.visit);
    if (button.hasAttribute('data-upcoming')) showList({label: '即将到访', subset: upcomingVisits(items)});
    if (button.hasAttribute('data-clear-visit-filter')) showList(null);
    if (button.dataset.page) {
      page += Number(button.dataset.page);
      draw();
      content.querySelector('.visit-link')?.focus();
    }
    if (button.hasAttribute('data-retry-visits')) void refresh();
  });
  return {refresh, destroy() { abort.abort(); destroyPicker(); if (dialog.open) dialog.close(); host.replaceChildren(); }};
}
