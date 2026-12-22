const phonePattern = /^\+?[0-9(][0-9 ().-]*(?: *(?:x|ext\.?|转) *[0-9]{1,8})?$/;
const emailPattern = /^[a-z0-9.!#$%&'*+/=?^_{|}~-]+@[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/i;
const fields = {
  phone: {name:'电话',type:'tel',max:48,placeholder:'可含国际区号',
    normalize: value => value.trim(),
    valid: value => phonePattern.test(value) && /^\d{5,20}$/.test(value.split(/x|ext|转/)[0].replace(/\D/g,'')),
    error:'请输入有效的电话，主号码需含 5 至 20 位数字。'},
  email: {name:'邮箱',type:'email',max:254,placeholder:'name@example.com',
    normalize: value => value.trim().toLowerCase(),
    valid: value => emailPattern.test(value) && !/^\.|\.\.|\.@/.test(value) && value.split('@')[0].length <= 64,
    error:'请输入一个有效的邮箱地址。'},
  whatsapp: {name:'WhatsApp',type:'tel',max:48,placeholder:'含国家区号，例如 +34 612 345 678',
    normalize: value => '+'+value.replace(/\D/g,''),
    valid: (value,raw) => /^\+?[0-9() .-]+$/.test(raw) && /^\+[1-9]\d{7,14}$/.test(value),
    error:'请填写带国家区号的 WhatsApp 号码，共 8 至 15 位数字。'}
};

export async function mountContactPhones(root, companyId, contacts, client, onSaved) {
  const status = root.querySelector('.phone-note');
  status.textContent = '正在核对联系方式修改权限…';
  try {
    const {data, error} = await client.rpc('can_correct_customer_phone', {target_company_id: companyId});
    if (error) throw error;
    if (data !== true) {
      status.textContent = '联系方式只读，仅可修改本人独立负责客户的联系方式。';
      return;
    }
  } catch {
    status.textContent = '联系方式修改权限暂时无法核实，请重新打开客户资料。';
    return;
  }
  status.textContent = '';
  const byId = new Map(contacts.map(item => [item.id, item]));
  const buttons = [];
  for (const cell of root.querySelectorAll('[data-contact-field]')) {
    const item = byId.get(cell.closest('tr').dataset.contactId);
    const key = cell.dataset.contactField;
    if (!item || !Object.hasOwn(fields,key)) continue;
    const field = fields[key];
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'phone-edit';
    const label = () => {
      button.textContent = (item[key] ? '修改' : '补填') + field.name;
      button.setAttribute('aria-label', [button.textContent,item.full_name,item[key]].filter(Boolean).join(' · '));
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
          <label>新${field.name} *<input class="input" type="${field.type}" autocomplete="off" name="replacement" maxlength="${field.max}" required placeholder="${field.placeholder}" aria-describedby="phone-error"></label>
          <label>修改原因 *<input class="input" autocomplete="off" name="reason" maxlength="200" required placeholder="例如，客户已确认新联系方式" aria-describedby="phone-error"></label>
        </div>
        <div id="phone-error" role="alert"></div>
        <div class="phone-actions"><small>仅修改本行${field.name}，操作将留痕。</small>
          <button type="button">取消</button><button type="submit">保存${field.name}</button>
        </div>
      </form>`;
      const form = panel.querySelector('form');
      const {replacement, reason} = form.elements;
      const cancel = form.querySelector('[type=button]');
      const save = form.querySelector('[type=submit]');
      const message = form.querySelector('[role=alert]');
      form.querySelector('strong').textContent = [item.full_name || '未命名联系人','原'+field.name+' '+(item[key] || '未填写')].join(' · ');
      status.textContent = '';
      replacement.value = item[key] || '';
      replacement.focus();
      replacement.select();
      let pending = false, blocked = false;
      function close() {
        if (pending) return;
        editor.remove();
        if (blocked) {
          buttons.forEach(b => b.remove());
          status.textContent = message.textContent;
          status.tabIndex = -1;
          status.focus();
          return;
        }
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
      function invalid(input, text) {
        message.textContent = text;
        input.setAttribute('aria-invalid','true');
        input.focus();
      }
      form.onsubmit = async event => {
        event.preventDefault();
        if (pending || blocked) return;
        replacement.removeAttribute('aria-invalid');
        reason.removeAttribute('aria-invalid');
        const raw = replacement.value.trim(), next = field.normalize(raw), why = reason.value.trim();
        if (raw.length > field.max || !field.valid(next,raw)) return invalid(replacement,field.error);
        if (next === field.normalize(item[key] || '')) return invalid(replacement,'新旧'+field.name+'相同，请核对。');
        if (!why || /[\x00-\x1f\x7f]/.test(why)) return invalid(reason,'请填写修改原因，限 200 字。');
        message.textContent = '';
        pending = replacement.readOnly = reason.readOnly = save.disabled = cancel.disabled = true;
        save.textContent = '正在保存…';
        const args = {target_company_id: companyId, target_contact_id: item.id,
          previous_updated_at: item.updated_at, change_reason: why};
        try {
          const {data,error} = key === 'phone'
            ? await client.rpc('correct_customer_phone',{...args,previous_phone:item.phone,new_phone:next})
            : await client.rpc('correct_customer_channel',{...args,channel_name:key,previous_value:item[key],new_value:next});
          if (error) throw error;
          if (data?.id !== item.id || !data.updated_at ||
              (key === 'phone' ? data.phone !== next : data.channel !== key || data.value !== next)) throw new Error();
          item[key] = next;
          item.updated_at = data.updated_at;
        } catch (error) {
          blocked = ['42501','P4090'].includes(error?.code);
          if (blocked) message.textContent = '资料或权限已变化，请关闭并重新打开客户资料核对。';
          else if (error?.code === 'P4091') message.textContent = '该邮箱无法使用，请核对是否重复。';
          else if (error?.code === '22023') message.textContent = field.error;
          else message.textContent = '未能确认保存结果，请核对联系方式和网络后重试。';
        } finally {
          pending = cancel.disabled = false;
          replacement.readOnly = reason.readOnly = save.disabled = blocked;
          save.textContent = '保存'+field.name;
        }
        if (blocked) return cancel.focus();
        if (message.textContent) return invalid(replacement,message.textContent);
        close();
        status.textContent = '联系人'+field.name+'已保存，已记录修改原因。';
        cell.querySelector('span').textContent = next;
        onSaved?.(item,key);
      };
    };
  }
}
