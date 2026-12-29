// SPDX-License-Identifier: GPL-3.0-or-later
// A seat is scoped to the tab. The reconnect token is never in a URL.
import { mount } from './ui.js';

const storageKey = 'jiangyue.local.seat.v1';
let seat = '';
try { seat = sessionStorage.getItem(storageKey) || ''; } catch {}
function remember(value) {
  seat = value;
  try {
    if (value) sessionStorage.setItem(storageKey, value);
    else sessionStorage.removeItem(storageKey);
  } catch {}
}
let socket;
let timer;
let attempt = 0;
let resuming = false;
let closed = false;
let lobby;
const ui = mount(document.getElementById('app'), message => {
  if (socket?.readyState !== WebSocket.OPEN || resuming)
    throw new Error('正在恢复本机连接，请稍候。');
  socket.send(JSON.stringify(message));
});
function connect() {
  clearTimeout(timer);
  ui.connection('connecting');
  const ws = socket = new WebSocket('ws://' + location.host + '/ws','moonlit.v1');
  ws.onopen = () => {
    if (ws !== socket) return;
    attempt = 0;
    resuming = !!seat;
    if (resuming) ws.send(JSON.stringify({type:'resume', token:seat}));
    else ui.connection('online');
  };
  ws.onmessage = e => {
    if (ws !== socket) return;
    const msg = JSON.parse(e.data);
    if (msg.type === 'session') remember(msg.token);
    if (msg.type === 'error') {
      if (resuming) {
        remember('');
        resuming = false;
        ui.connection('online');
        if (lobby) ui.render(lobby);
      }
      ui.error(msg.message);
    }
    if (msg.type === 'state') {
      if (msg.state.stage === 'lobby') {
        lobby = msg.state;
        if (resuming) return;
        remember('');
      }
      resuming = false;
      ui.connection('online');
      ui.render(msg.state);
    }
  };
  ws.onclose = () => {
    if (ws !== socket || closed) return;
    ui.connection('offline');
    timer = setTimeout(connect, Math.min(8000, 450 * 2 ** Math.min(attempt++, 5)));
  };
}
window.addEventListener('pagehide', () => {
  closed = true;
  clearTimeout(timer);
  socket?.close();
});
window.addEventListener('pageshow', () => {
  if (closed) { closed = false; connect(); }
});
connect();

window.addEventListener('jiangyue-catalog', async event => {
  try {
    const {openCatalog} = await import('./catalog.js');
    openCatalog(event.detail || {});
  } catch {
    ui.error('图鉴载入失败，请检查本地文件。');
  }
});
