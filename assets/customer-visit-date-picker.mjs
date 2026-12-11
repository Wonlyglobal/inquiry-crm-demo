const weekdays = ['一', '二', '三', '四', '五', '六', '日'];
const pad = value => String(value).padStart(2, '0');
const formatDay = date => date.toISOString().slice(0, 10);

function utcDay(value) {
  return new Date(value + 'T00:00:00Z');
}

function shiftDay(value, offset) {
  const date = utcDay(value);
  date.setUTCDate(date.getUTCDate() + offset);
  return formatDay(date);
}

export function isVisitDate(value) {
  if (!/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = utcDay(value);
  return Number.isFinite(date.getTime()) && formatDay(date) === value;
}

export function visitDateValue(date, hour, minute) {
  const validPart = (value, max) => /^\d{1,2}$/.test(value) && Number(value) <= max;
  return isVisitDate(date) && validPart(hour, 23) && validPart(minute, 59)
    ? date + 'T' + pad(Number(hour)) + ':' + pad(Number(minute))
    : '';
}

export function calendarDays(date) {
  const first = date.slice(0, 7) + '-01';
  const offset = (utcDay(first).getUTCDay() + 6) % 7;
  return Array.from({length: 42}, (_, index) => shiftDay(first, index - offset));
}

function shiftMonth(value, offset) {
  const date = utcDay(value);
  const day = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + offset);
  const next = new Date(date);
  next.setUTCMonth(next.getUTCMonth() + 1, 0);
  date.setUTCDate(Math.min(day, next.getUTCDate()));
  const shifted = formatDay(date);
  return isVisitDate(shifted) ? shifted : value;
}

export function mountVisitDatePicker(host, today) {
  const panel = document.createElement('dialog');
  panel.className = 'visit-date-dialog';
  panel.setAttribute('aria-labelledby', 'visit-date-picker-title');
  panel.innerHTML = `<div class="visit-date-card">
    <div class="visit-date-heading">
      <div><h3 id="visit-date-picker-title"></h3><p>北京时间</p></div>
      <button class="visit-date-nav" type="button" data-date-cancel aria-label="关闭日期选择">×</button>
    </div>
    <div class="visit-calendar-nav">
      <button class="visit-date-nav" type="button" data-date-month="-1" aria-label="上个月">‹</button>
      <strong aria-live="polite"></strong>
      <button class="visit-date-nav" type="button" data-date-month="1" aria-label="下个月">›</button>
    </div>
    <div class="visit-calendar-weekdays" aria-hidden="true">${weekdays.map(day => `<span>${day}</span>`).join('')}</div>
    <div class="visit-calendar-days" role="group" aria-label="日历日期"></div>
    <div class="visit-date-entry">
      <label>日期<input data-date-value type="text" autocomplete="off" placeholder="YYYY-MM-DD" maxlength="10"></label>
      <div class="visit-time-entry" role="group" aria-label="时间">
        <label>小时<input data-date-hour type="text" inputmode="numeric" autocomplete="off" placeholder="HH" maxlength="2"></label>
        <span aria-hidden="true">:</span>
        <label>分钟<input data-date-minute type="text" inputmode="numeric" autocomplete="off" placeholder="MM" maxlength="2"></label>
      </div>
    </div>
    <p class="visit-date-error" role="status" hidden></p>
    <div class="visit-date-footer">
      <button class="visit-date-quick" type="button" data-date-today>今天</button>
      <button class="visit-date-quick" type="button" data-date-clear>清空</button>
      <button class="primary" type="button" data-date-apply>确定</button>
    </div>
  </div>`;
  host.append(panel);

  const find = selector => panel.querySelector(selector);
  const dateField = find('[data-date-value]');
  const hourField = find('[data-date-hour]');
  const minuteField = find('[data-date-minute]');
  const timeFields = find('.visit-time-entry');
  const grid = find('.visit-calendar-days');
  const monthTitle = find('.visit-calendar-nav strong');
  const error = find('.visit-date-error');
  let trigger, field, focusDay, currentDay, withTime;

  function renderCalendar(focus = false) {
    const [year, month] = focusDay.split('-');
    const selected = dateField.value.trim();
    monthTitle.textContent = year + '年' + Number(month) + '月';
    grid.innerHTML = calendarDays(focusDay).map(date => {
      if (!isVisitDate(date)) return '<span></span>';
      const [y, m, d] = date.split('-').map(Number);
      return `<button type="button" data-calendar-day="${date}" tabindex="${date === focusDay ? 0 : -1}"
        aria-label="${y}年${m}月${d}日 周${weekdays[(utcDay(date).getUTCDay() + 6) % 7]}"
        aria-pressed="${date === selected}"${date === currentDay ? ' aria-current="date"' : ''}
        class="${date.slice(0, 7) !== focusDay.slice(0, 7) ? 'other-month' : ''}">${d}</button>`;
    }).join('');
    if (focus) grid.querySelector('[tabindex="0"]')?.focus();
  }

  function chooseDate(value) {
    dateField.value = value;
    focusDay = value;
    error.hidden = true;
    renderCalendar(true);
  }

  function changeMonth(offset, focusGrid = false) {
    focusDay = shiftMonth(focusDay, offset);
    renderCalendar(focusGrid);
  }

  function finish(value) {
    field.value = value;
    trigger.querySelector('[data-visit-date-display]').textContent =
      value ? value.replace('T', ' ') : (withTime ? '选择日期和时间' : '选择日期');
    trigger.classList.toggle('has-date', Boolean(value));
    panel.close();
  }

  function apply() {
    const day = dateField.value.trim();
    const value = withTime ? visitDateValue(day, hourField.value.trim(), minuteField.value.trim()) : day;
    if (isVisitDate(day) && value) {
      finish(value);
      return;
    }
    error.hidden = false;
    error.textContent = isVisitDate(day) ? '请输入 00:00 至 23:59 的时间' : '请输入有效日期（YYYY-MM-DD）';
    (isVisitDate(day) ? (visitDateValue(day, hourField.value.trim(), '00') ? minuteField : hourField) : dateField).focus();
  }

  function positionPicker() {
    if (!panel.open || !trigger?.isConnected) return;
    const bounds = trigger.getBoundingClientRect();
    const viewport = window.visualViewport;
    const offsetTop = viewport?.offsetTop ?? 0;
    const offsetLeft = viewport?.offsetLeft ?? 0;
    const width = viewport?.width ?? window.innerWidth;
    const height = viewport?.height ?? window.innerHeight;
    const outside = 12;
    const gap = 8;
    const topEdge = offsetTop + outside;
    const bottomEdge = offsetTop + height - outside;
    const left = Math.max(offsetLeft + outside, Math.min(bounds.left, offsetLeft + width - outside - panel.offsetWidth));
    const naturalHeight = Math.min(panel.scrollHeight + 2, height - 2 * outside);
    const below = bottomEdge - bounds.bottom - gap;
    const above = bounds.top - topEdge - gap;
    let maxHeight = height - 2 * outside;
    let top = topEdge + (maxHeight - naturalHeight) / 2;
    if (below >= naturalHeight || (below >= 290 && below >= above)) {
      maxHeight = below;
      top = bounds.bottom + gap;
    } else if (above >= 290) {
      maxHeight = above;
      top = bounds.top - gap - Math.min(above, naturalHeight);
    }
    panel.style.setProperty('--visit-picker-left', left + 'px');
    panel.style.setProperty('--visit-picker-top', top + 'px');
    panel.style.setProperty('--visit-picker-height', maxHeight + 'px');
  }

  const listeners = new AbortController();
  window.addEventListener('resize', positionPicker, {signal: listeners.signal});
  window.visualViewport?.addEventListener('resize', positionPicker, {signal: listeners.signal});
  host.addEventListener('click', event => {
    const button = event.target.closest('[data-visit-date-open]');
    if (!button || button.matches(':disabled') || panel.open) return;
    trigger = button;
    field = trigger.parentElement.querySelector('input[type="hidden"]');
    const [date = '', time = ''] = field.value.split('T');
    const [hour = '', minute = ''] = time.split(':');
    currentDay = today();
    focusDay = isVisitDate(date) ? date : currentDay;
    withTime = trigger.hasAttribute('data-visit-date-time');
    find('#visit-date-picker-title').textContent = trigger.parentElement.querySelector('.visit-date-label').textContent;
    dateField.value = date;
    hourField.value = hour;
    minuteField.value = minute;
    timeFields.hidden = !withTime;
    find('[data-date-clear]').hidden = trigger.hasAttribute('data-visit-date-required');
    error.hidden = true;
    renderCalendar();
    panel.showModal();
    trigger.setAttribute('aria-expanded', 'true');
    positionPicker();
    grid.querySelector('[tabindex="0"]')?.focus();
  }, {signal: listeners.signal});

  panel.addEventListener('click', event => {
    if (event.target === panel) panel.close();
    const button = event.target.closest('button');
    if (!button) return;
    if (button.dataset.calendarDay) chooseDate(button.dataset.calendarDay);
    if (button.dataset.dateMonth) changeMonth(Number(button.dataset.dateMonth));
    if (button.hasAttribute('data-date-today')) chooseDate(currentDay);
    if (button.hasAttribute('data-date-clear')) finish('');
    if (button.hasAttribute('data-date-apply')) apply();
    if (button.hasAttribute('data-date-cancel')) panel.close();
  });
  panel.addEventListener('close', () => {
    trigger?.setAttribute('aria-expanded', 'false');
    trigger?.focus();
  });
  dateField.addEventListener('change', () => {
    const value = dateField.value.trim();
    if (isVisitDate(value)) focusDay = value;
    renderCalendar();
  });
  panel.addEventListener('keydown', event => {
    if (event.key === 'Enter' && event.target.matches('input')) {
      event.preventDefault();
      apply();
    }
    if (!event.target.hasAttribute('data-calendar-day')) return;
    const weekday = (utcDay(focusDay).getUTCDay() + 6) % 7;
    const offset = {ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7, Home: -weekday, End: 6 - weekday}[event.key];
    if (offset !== undefined) {
      event.preventDefault();
      const next = shiftDay(focusDay, offset);
      if (isVisitDate(next)) {
        focusDay = next;
        renderCalendar(true);
      }
    } else if (event.key === 'PageUp' || event.key === 'PageDown') {
      event.preventDefault();
      changeMonth((event.key === 'PageUp' ? -1 : 1) * (event.shiftKey ? 12 : 1), true);
    }
  });

  return () => {
    listeners.abort();
    if (panel.open) panel.close();
    panel.remove();
  };
}
