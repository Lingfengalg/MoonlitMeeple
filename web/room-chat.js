// SPDX-License-Identifier: GPL-3.0-or-later
// Deliberately separate from the game's render tree and from its action queue.
export function roomChat(transmit) {
  const find = () => document.querySelector('[data-testid="chat-open"]');
  const node = (tag, cls, value, test) => {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (value) el.textContent = value;
    if (test) el.dataset.testid = test;
    return el;
  };
  let code = '', me = 0, subscribed = false, ready = false;
  let unread = 0, last = 0, pending = '', timeout, currentRequest;
  let panel, input, log, send, status, caption, jump, meter;
  const badge = () => {
    const b = find();
    if (!b) return;
    b.dataset.unread = String(unread);
    b.setAttribute('aria-expanded', String(!!panel && !panel.hidden));
    b.setAttribute('aria-label', unread ? '聊天，' + unread + ' 条未读' : '房间聊天');
  };
  function refresh(text = '') {
    if (!panel) return;
    const count = Array.from(input.value.normalize('NFC').trim()).length;
    status.textContent = text || (!ready ? '正在连接聊天…' : pending ? '正在发送…' : '全桌可见 · 只保留最近 48 条');
    meter.textContent = count + '/160';
    meter.classList.toggle('over', count > 160);
    send.disabled = !ready || !!pending || !count || count > 160;
  }
  function read() {
    if (!log) return;
    unread = 0;
    log.scrollTop = log.scrollHeight;
    jump.hidden = true;
    badge();
  }
  function close(refocus = false) {
    if (panel) panel.hidden = true;
    badge();
    if (refocus) find()?.focus({preventScroll:true});
  }
  function submit() {
    if (!code || !ready || pending || send.disabled) return;
    pending = input.value.normalize('NFC').trim();
    if (!transmit({type:'chat', text:pending})) {
      pending = '';
      refresh('发送失败，请在重连后重试。');
      return;
    }
    refresh();
    clearTimeout(timeout);
    timeout = setTimeout(() => {
      pending = '';
      refresh('暂未收到确认，请先查看消息记录。');
    }, 10000);
  }
  function build() {
    const sheet = node('link');
    sheet.rel = 'stylesheet';
    sheet.href = './room-chat.css';
    document.head.append(sheet);
    panel = node('section','room-chat',null,'chat-panel');
    panel.hidden = true;
    panel.setAttribute('role','dialog');
    panel.setAttribute('aria-label','房间聊天');
    const head = node('header','room-chat-head');
    caption = node('span','room-chat-room');
    const x = node('button','room-chat-close','×','chat-close');
    x.type = 'button';
    x.setAttribute('aria-label','关闭聊天');
    x.onclick = () => close(true);
    head.append(node('strong','','同桌聊天'),caption,x);
    log = node('div','room-chat-log',null,'chat-log');
    log.tabIndex = 0;
    log.setAttribute('role','log');
    log.setAttribute('aria-label','房间消息');
    log.setAttribute('aria-relevant','additions');
    jump = node('button','room-chat-jump','查看新消息');
    jump.type = 'button';
    jump.hidden = true;
    jump.onclick = read;
    log.onscroll = () => {
      if (!panel.hidden && !jump.hidden && log.scrollHeight-log.scrollTop-log.clientHeight < 24) read();
    };
    const composer = node('div','room-chat-composer');
    const row = node('div','room-chat-row');
    input = node('input','room-chat-field',null,'chat-input');
    input.autocomplete = 'off';
    input.placeholder = '给同桌发消息';
    input.setAttribute('aria-label','给同桌发消息');
    input.enterKeyHint = 'send';
    input.maxLength = 320;
    input.oninput = () => refresh();
    input.onkeydown = ev => {
      if (ev.key === 'Enter' && !ev.isComposing && ev.keyCode !== 229) {
        ev.preventDefault();
        submit();
      }
    };
    send = node('button','room-chat-submit','发送','chat-send');
    send.type = 'button';
    send.onclick = submit;
    row.append(input,send);
    const hint = node('div','room-chat-hint');
    status = node('span','',null,'chat-status');
    status.setAttribute('role','status');
    meter = node('span','room-chat-meter');
    hint.append(status,meter);
    composer.append(row,hint);
    panel.append(head,log,jump,composer);
    panel.onkeydown = ev => {
      ev.stopPropagation();
      if (ev.key === 'Escape' && !ev.isComposing) close(true);
    };
    document.body.append(panel);
    const stage = document.querySelector('#app .stage');
    if (stage) new MutationObserver(badge).observe(stage,{childList:true});
    refresh();
  }
  function toggle() {
    if (!code || !panel) return;
    if (!panel.hidden) return close(true);
    panel.hidden = false;
    refresh();
    read();
    if (!matchMedia('(pointer:coarse)').matches) input.focus({preventScroll:true});
  }
  function put(row, historical) {
    if (!row || !Number.isSafeInteger(row.id) || row.id <= last) return;
    const atEnd = log.scrollHeight-log.scrollTop-log.clientHeight < 48;
    const own = row.seat === me;
    const el = node('article', 'room-chat-line' + (own ? ' is-mine' : ''));
    const title = node('header','room-chat-meta');
    const clock = new Date(row.at*1000);
    title.append(node('bdi','',own ? '我' : row.name),
      node('time','',clock.toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',hour12:false})));
    const words = node('p','room-chat-text',row.text);
    words.dir = 'auto';
    el.append(title,words);
    log.append(el);
    while (log.childElementCount > 48) log.firstElementChild.remove();
    last = row.id;
    if (own && pending && row.text === pending) {
      if (input.value.normalize('NFC').trim() === pending) input.value = '';
      pending = '';
      clearTimeout(timeout);
      refresh();
    }
    if (!historical && !own && (panel.hidden || !atEnd)) {
      unread = Math.min(48,unread+1);
      jump.hidden = panel.hidden;
      badge();
    } else if (!panel.hidden && (atEnd || own)) read();
  }
  function offline() {
    subscribed = ready = false;
    pending = '';
    clearTimeout(timeout);
    refresh('连接中断，草稿已保留。');
  }
  function room(state) {
    const next = state?.code || '';
    if (next && !panel) build();
    if (next !== code) {
      offline();
      code = next;
      me = last = unread = 0;
      currentRequest = null;
      if (panel) {
        close();
        input.value = '';
        log.replaceChildren();
        caption.textContent = next ? '房间 ' + next : '';
        refresh();
      }
    }
    if (!code) return;
    me = state.me;
    const incoming = state.request?.windowId ?? state.request?.id;
    if (incoming && incoming !== currentRequest && !panel.hidden && matchMedia('(max-width:740px)').matches) close();
    currentRequest = incoming;
    if (!subscribed) subscribed = !!transmit({type:'chat_sync'});
    badge();
  }
  function receive(message) {
    if (!['chat','chat_log','chat_error'].includes(message.type)) return false;
    if (!panel || !code) return true;
    if (message.type === 'chat_error') {
      pending = '';
      clearTimeout(timeout);
      refresh(message.message || '这条消息未能发送。');
    } else if (message.code === code && message.type === 'chat_log') {
      const initial = last === 0;
      for (const item of message.messages) put(item,initial);
      ready = true;
      refresh();
    } else if (message.code === code) put(message.message,false);
    return true;
  }
  document.addEventListener('click', ev => {
    if (!ev.target.closest?.('[data-testid="chat-open"]') || !code) return;
    ev.stopPropagation();
    toggle();
  }, true);
  document.addEventListener('pointerdown', ev => {
    if (panel && !panel.hidden && !panel.contains(ev.target) && !find()?.contains(ev.target)) close();
  },true);
  return {room,receive,offline};
}
