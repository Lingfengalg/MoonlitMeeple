// SPDX-License-Identifier: GPL-3.0-or-later
// A seat is scoped to the tab. The reconnect token is never in a URL.
import {roomChat} from './room-chat.js';
import {bindAccount} from './account-session.js';
import { mount } from './ui.js';
import {ensureArt} from './pack.js';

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
const recheck = bindAccount(() => { closed = true; clearTimeout(timer); socket?.close(); });
const chat = roomChat(message => {
  if (socket?.readyState !== WebSocket.OPEN || resuming) return false;
  socket.send(JSON.stringify(message));
  return true;
});
const ui = mount(document.getElementById('app'), message => {
  if (socket?.readyState !== WebSocket.OPEN || resuming)
    throw new Error('正在恢复连接，请稍候。');
  socket.send(JSON.stringify(message));
});
function connect() {
  clearTimeout(timer);
  ui.connection('connecting');
  const ws = socket = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws','moonlit.v1');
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
    if (chat.receive(msg)) return;
    if (msg.type === 'session') remember(msg.token);
    if (msg.type === 'error') {
      if (resuming) {
        remember('');
        resuming = false;
        ui.connection('online');
        if (lobby) { ui.render(lobby); chat.room(lobby); }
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
      if(msg.state.stage!=='lobby')ensureArt().catch(()=>{});
      ui.render(msg.state);
      chat.room(msg.state);
    }
  };
  ws.onclose = event => {
    if (ws !== socket || closed) return;
    recheck(event);
    if (closed) return;
    chat.offline();
    ui.connection('offline');
    timer = setTimeout(connect, Math.min(8000, 450 * 2 ** Math.min(attempt++, 5)));
  };
}
window.addEventListener('pagehide', () => {
  closed = true;
  chat.offline();
  clearTimeout(timer);
  socket?.close();
});
window.addEventListener('pageshow', () => {
  if (closed) { closed = false; connect(); }
});
connect();

// Stable local shortcuts. A fragment selects a panel only. It cannot point to
// a file, change a mixer setting, enter a room or start playback.
const panels=new Map([['#resources',0],['#voice',1],['#music',2],['#effects',3],['#index',4]]);
async function showLocalResources(){
  const index=panels.get(location.hash);
  if(index===undefined)return;
  try{
    const {openPacks}=await import('./pack.js');
    const current=document.getElementById('local-packs');
    if(current){
      current.querySelectorAll('.pack-tabs button')[index]?.click();
    }else await openPacks(index);
  }catch{ui.error('本机资源面板载入失败，请刷新后重试。');}
}
window.addEventListener('hashchange',showLocalResources);
showLocalResources();
try{
  if(localStorage.getItem('jiangyue.voice.preferred.v1')==='on')
    import('./voice.js').then(v=>v.restoreVoice()).catch(()=>{});
}catch{/* Storage can be disabled. Playback still requires an explicit click. */}

window.addEventListener('jiangyue-catalog', async event => {
  try {
    const [{openCatalog}] = await Promise.all([import('./catalog.js'),ensureArt()]);
    openCatalog(event.detail || {});
  } catch {
    ui.error('图鉴载入失败，请检查本地文件。');
  }
});
