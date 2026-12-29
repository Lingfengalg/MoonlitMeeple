// SPDX-License-Identifier: GPL-3.0-or-later
const get = id => document.getElementById(id);
const destinations = new Map([
  ['/', '桌游大厅'],
  ['/freekill', '新月杀牌桌'],
  ['/freekill#resources', '新月杀 · 资源包'],
  ['/freekill#voice', '新月杀 · 音效'],
  ['/freekill#music', '新月杀 · 音乐'],
  ['/freekill#effects', '新月杀 · 特效'],
  ['/freekill#index', '新月杀 · 原包索引']
]);

// A fragment can be encoded in next or supplied as the page's own hash.
// Always return a literal same-origin path from the list above.
function destination(search, hash) {
  const values = new URLSearchParams(search).getAll('next');
  if (values.length !== 1) return '/';
  const path = values[0] === '/freekill' ? values[0] + hash : values[0];
  return destinations.has(path) ? path : '/';
}
const target = destination(location.search, location.hash);
get('destination').textContent = destinations.get(target);
get('continue').href = target;

const tabs = [get('login'), get('register')];
const nameField = get('name'), password = get('password');
const confirmPassword = get('confirm'), invite = get('invite');
const fields = [nameField, password, confirmPassword, invite];
const submit = get('submit'), error = get('error');
let registering = false, pending = null;

function clearError() {
  error.textContent = '';
  for (const field of fields) field.removeAttribute('aria-invalid');
}

function invalid(field, message) {
  field.setAttribute('aria-invalid', 'true');
  error.textContent = message;
  field.focus();
}

function reveal(visible) {
  password.type = visible ? 'text' : 'password';
  get('reveal').textContent = visible ? '隐藏' : '显示';
  get('reveal').setAttribute('aria-pressed', String(visible));
}

function clearSecrets() {
  password.value = confirmPassword.value = invite.value = '';
  reveal(false);
}

function setBusy(busy) {
  for (const control of [...tabs, submit, get('logout'), get('reveal')]) {
    control.disabled = busy;
  }
  for (const field of fields) field.readOnly = busy;
  get('continue').setAttribute('aria-disabled', String(busy));
  get('access').setAttribute('aria-busy', String(busy));
  submit.textContent = busy ? '请稍候…' : registering ? '注册并进入' : '登录并进入';
}

function selectTab(mode) {
  clearError();
  clearSecrets();
  registering = mode;
  const active = tabs[Number(mode)];
  for (const tab of tabs) {
    tab.setAttribute('aria-selected', String(tab === active));
    tab.tabIndex = tab === active ? 0 : -1;
  }
  get('entry').setAttribute('aria-labelledby', active.id);
  get('extra').hidden = !mode;
  for (const field of [confirmPassword, invite]) {
    field.disabled = !mode;
    field.required = mode;
  }
  setBusy(false);
}

function showSession(name) {
  nameField.value = '';
  selectTab(false);
  get('checking').hidden = true;
  get('current').textContent = name || '';
  get('member').hidden = !name;
  get('guest').hidden = Boolean(name);
}

async function request(action, data) {
  if (pending) return;
  clearError();
  const controller = new AbortController();
  pending = controller;
  setBusy(true);
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch('/_account/' + action, {
      method: action === 'status' ? 'GET' : 'POST',
      headers: {'Content-Type':'application/json', 'X-Moonlit-Account':'1'},
      body: data === undefined ? undefined : JSON.stringify(data),
      mode: 'same-origin', credentials: 'same-origin', redirect: 'error',
      cache: 'no-store', signal: controller.signal
    });
    const result = await response.json();
    if (pending !== controller) return;
    if (!response.ok || result?.ok !== true) {
      if (action === 'status') showSession(null);
      error.textContent = typeof result?.error === 'string' && result.error
        ? result.error : '账号服务暂时不可用，请稍后重试。';
      return;
    }
    if (action === 'logout' || (action === 'status' && result.name === null)) {
      if (action === 'logout') {
        try {
          sessionStorage.removeItem('jiangyue.local.seat.v1');
          sessionStorage.removeItem('jy.tables.v1');
          sessionStorage.removeItem('jy.alias');
        } catch {}
        try {
          const channel = new BroadcastChannel('jiangyue.session.v1');
          channel.postMessage('logout');
          channel.close();
        } catch {}
      }
      showSession(null);
    } else {
      if (typeof result.name !== 'string' || !result.name) throw new Error('Invalid account response');
      showSession(result.name);
      if (action !== 'status') location.replace(target);
    }
  } catch {
    if (pending !== controller) return;
    if (action === 'status') showSession(null);
    error.textContent = controller.signal.aborted
      ? '请求超时，请刷新页面确认登录状态。'
      : '暂时无法连接会馆，请检查网络后重试。';
  } finally {
    clearTimeout(timeout);
    if (pending === controller) {
      pending = null;
      setBusy(false);
    }
  }
}

// Keep character counting and normalization in sync with server/account_store.py.
// Reserved names and account permissions are always checked by the server.
const accountName = /^[A-Za-z0-9_\u3007\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\u{20000}-\u{2ee5f}\u{30000}-\u{323af}-]{2,16}$/u;
get('access').addEventListener('submit', event => {
  event.preventDefault();
  if (pending) return;
  clearError();
  const name = nameField.value;
  if (name.length > 256 || [...name].length > 128 || !accountName.test(name.normalize('NFKC'))) {
    return invalid(nameField, '账号名须为 2–16 个汉字、英文字母、数字、下划线或连字符。');
  }
  const value = password.value;
  const length = value.length > 256 ? 129 : [...value].length;
  if (length < 8 || length > 128 || !value.trim()) {
    return invalid(password, '密码须为 8–128 个字符，不能全为空白。');
  }
  if (registering && value !== confirmPassword.value) {
    return invalid(confirmPassword, '两次输入的密码不一致。');
  }
  if (registering && !/^[0-9]{8}$/.test(invite.value)) {
    return invalid(invite, '请输入完整的 8 位数字邀请码。');
  }
  reveal(false);
  const data = {name, password: value};
  if (registering) data.code = invite.value;
  request(registering ? 'register' : 'login', data);
});

get('access').addEventListener('input', clearError);
get('reveal').addEventListener('click', () => reveal(password.type === 'password'));
get('logout').addEventListener('click', () => request('logout', {}));
get('continue').addEventListener('click', event => { if (pending) event.preventDefault(); });

tabs.forEach((tab, index) => {
  tab.addEventListener('click', () => {
    if (!pending && Boolean(index) !== registering) selectTab(Boolean(index));
  });
  tab.addEventListener('keydown', event => {
    if (pending || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? 1 : 1 - index;
    if (next !== index) selectTab(Boolean(next));
    tabs[next].focus();
  });
});

window.addEventListener('pagehide', () => {
  pending?.abort();
  pending = null;
  clearSecrets();
  nameField.value = get('current').textContent = '';
  get('guest').hidden = get('member').hidden = true;
  get('checking').hidden = false;
  clearError();
});
window.addEventListener('pageshow', event => { if (event.persisted) request('status'); });
get('checking').hidden = false;
request('status');
