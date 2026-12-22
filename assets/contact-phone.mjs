const phonePattern = /^\+?[0-9(][0-9 ().-]*(?: *(?:x|ext\.?|转) *[0-9]{1,8})?$/;

export async function mountContactPhones(root, companyId, contacts, client) {
  const status = root.querySelector('.phone-note');
  status.textContent = '正在核对电话修改权限…';
  try {
    const {data, error} = await client.rpc('can_correct_customer_phone', {target_company_id: companyId});
    if (error) throw error;
    if (data !== true) {
      status.textContent = '电话只读，仅可修改本人独立负责客户的联系人电话。';
      return;
    }
  } catch {
    status.textContent = '电话修改权限暂时无法核实，请重新打开客户资料。';
    return;
  }
  status.textContent = '';
  const byId = new Map(contacts.map(item => [item.id, item]));
  const buttons = [];
  for (const cell of root.querySelectorAll('[data-contact-phone]')) {
    const item = byId.get(cell.dataset.contactPhone);
    if (!item) continue;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'phone-edit';
    const label = () => {
      button.textContent = item.phone ? '修改电话' : '补填电话';
      button.setAttribute('aria-label', [button.textContent,item.full_name,item.phone].filter(Boolean).join(' · '));
      button.setAttribute('aria-expanded','false');
    };
    label();
    cell.append(button);
    buttons.push(button);
    button.onclick = () => {
      for (const b of buttons) b.disabled = true;
      button.setAttribute('aria-expanded','true');
      const row = cell.closest('tr');
      const editor = row.parentElement.insertRow(row.sectionRowIndex + 1);
      editor.className = 'phone-editor';
      const panel = editor.insertCell();
      panel.colSpan = 6;
      panel.innerHTML = `<form novalidate>
        <strong></strong>
        <div class="phone-fields">
          <label>新电话号码 *<input class="input" type="tel" autocomplete="off" name="phone" maxlength="48" required placeholder="可含国际区号" aria-describedby="phone-error"></label>
          <label>修改原因 *<input class="input" autocomplete="off" name="reason" maxlength="200" required placeholder="例如，客户确认已更换号码" aria-describedby="phone-error"></label>
        </div>
        <div id="phone-error" role="alert"></div>
        <div class="phone-actions"><small>仅修改本行电话，操作将留痕。</small>
          <button type="button">取消</button><button type="submit">保存电话</button>
        </div>
      </form>`;
      const form = panel.querySelector('form');
      const {phone, reason} = form.elements;
      const cancel = form.querySelector('[type=button]');
      const save = form.querySelector('[type=submit]');
      const message = form.querySelector('[role=alert]');
      form.querySelector('strong').textContent = [item.full_name || '未命名联系人','原电话 '+(item.phone || '未填写')].join(' · ');
      status.textContent = '';
      phone.value = item.phone || '';
      phone.focus();
      phone.select();
      let pending = false;
      function close() {
        if (pending) return;
        editor.remove();
        for (const b of buttons) b.disabled = false;
        label();
        button.focus();
      }
      cancel.onclick = close;
      form.onkeydown = event => {
        if (event.key === 'Escape') {
          event.preventDefault();
          close();
        }
      };
      function invalid(field, text) {
        message.textContent = text;
        field.setAttribute('aria-invalid','true');
        field.focus();
      }
      form.onsubmit = async event => {
        event.preventDefault();
        if (pending || save.disabled) return;
        phone.removeAttribute('aria-invalid');
        reason.removeAttribute('aria-invalid');
        const next = phone.value.trim(), why = reason.value.trim();
        const digits = next.split(/x|ext|转/)[0].replace(/\D/g,'').length;
        if (!phonePattern.test(next) || digits < 5 || digits > 20)
          return invalid(phone,'请输入有效的电话，主号码需含 5 至 20 位数字。');
        if (next === item.phone?.trim()) return invalid(phone,'新号码与原号码相同，请核对。');
        if (!why || /[\x00-\x1f\x7f]/.test(why)) return invalid(reason,'请填写修改原因，限 200 字。');
        message.textContent = '';
        pending = phone.readOnly = reason.readOnly = save.disabled = cancel.disabled = true;
        save.textContent = '正在保存…';
        let blocked = false;
        try {
          const {data,error} = await client.rpc('correct_customer_phone', {
            target_company_id: companyId, target_contact_id: item.id, previous_phone: item.phone,
            previous_updated_at: item.updated_at, new_phone: next, change_reason: why
          });
          if (error) throw error;
          if (data?.id !== item.id || data.phone !== next || !data.updated_at) throw new Error();
          item.phone = data.phone;
          item.updated_at = data.updated_at;
          cell.querySelector('span').textContent = item.phone;
          pending = false;
          close();
          status.textContent = '联系人电话已保存，已记录修改原因。';
          button.textContent = '已保存 · 修改电话';
          return;
        } catch (error) {
          blocked = ['42501','P4090'].includes(error?.code);
          message.textContent = blocked
            ? '资料或权限已变化，请关闭并重新打开客户资料核对。'
            : '未能确认保存结果，请核对号码和网络后重试。';
        } finally {
          pending = phone.readOnly = reason.readOnly = cancel.disabled = false;
          save.disabled = blocked;
          save.textContent = '保存电话';
        }
        if (blocked) {
          cancel.onclick = () => {
            editor.remove();
            buttons.forEach(b => b.remove());
            status.textContent = message.textContent;
            status.tabIndex = -1;
            status.focus();
          };
          form.onkeydown = e => {
            if (e.key === 'Escape') { e.preventDefault(); cancel.click(); }
          };
          cancel.focus();
        } else save.focus();
      };
    };
  }
}
