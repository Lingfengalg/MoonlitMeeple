// SPDX-License-Identifier: GPL-3.0-or-later
import {roomChat} from './room-chat.js';
import {bindAccount} from './account-session.js';
import {games, hostLight, seats as seatCount, optionValue} from './games.js';
import {cover, ship, shoreline} from './atelier.js';

const chat = roomChat(message => !waiting && write(message));
const el = id => document.getElementById(id);
const node = (tag, cls='', text='') => {
  const n=document.createElement(tag); if(cls)n.className=cls; n.textContent=text; return n;
};
const btn = (name,cls,fn) => {const b=node('button',cls,name);b.type='button';b.onclick=fn;return b;};
const use=(key,v)=>{try{if(v===undefined)return sessionStorage.getItem(key)||''; if(v)sessionStorage.setItem(key,v);else sessionStorage.removeItem(key);}catch{}return '';};
const auth='jy.tables.v1', player='jy.alias';
let state=null, socket, stopped=false, attempts=0, online=false, waiting=false, token=use(auth);
let tableKey='',activeRoot=null, loaded=new Map(), serial=0, page='home', ranks, selected='全部', rooms=[],gamesOnline=[];
const sheet=el('sheet'), body=el('sheet-body'),mount=el('mount');
const recheck=bindAccount(()=>{stopped=true; socket?.close();});
let fade;
function notify(message){
  const target=sheet.open?body.querySelector('.form-error'):null;
  if(target){target.textContent=message;return;}
  const n=el('toast'); n.textContent=message; n.hidden=false;
  clearTimeout(fade);fade=setTimeout(()=>n.hidden=true,3500);
}
function remember(value){token=value;use(auth, value);}
function write(data) {
  if(!online || socket.readyState!==WebSocket.OPEN){notify('正在连接会馆');return false;}
  const message=JSON.stringify(data);
  if(new TextEncoder().encode(message).length>4096){notify('本次输入太长，请分次提交');return false;}
  socket.send(message);return true;
}
function act(action){return write({type:'act',revision:state.revision,action});}
function status(on){
  online=on;
  if(!on)chat.offline();
  el('signal').textContent=on?'已连接':'连接中';
  el('signal').classList.toggle('live',on);
  el('down').hidden=on||!token;
}
function connect(){
  status(false);
  const ws=socket=new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://')+location.host+'/tables','moonlit.v1');
  ws.onopen=()=>{
    if(ws!==socket)return;
    attempts=0;
    waiting=!!token;
    if(waiting)ws.send(JSON.stringify({type:'resume',token}));
    else status(true);
  };
  ws.onmessage=event=>{
    if(ws!==socket)return;
    const msg=JSON.parse(event.data);
    if(chat.receive(msg))return;
    if(msg.type==='rooms'){rooms=msg.rooms; renderRooms();return;}
    if(msg.type==='session'){remember(msg.token);return;}
    if(msg.type==='error'){
      if(waiting){waiting=false;status(true);remember('');show({stage:'hall',rooms,games:gamesOnline});}
      notify(msg.message);return;
    }
    if(msg.type!=='state')return;
    if(msg.state.stage==='hall'){
      rooms=msg.state.rooms;
      gamesOnline=msg.state.games;
      for(const card of document.querySelectorAll('button.game-card[data-game]')){
        card.disabled=!gamesOnline.includes(card.dataset.game);
      }
      if(page==='ranking')listRanks();
      if(waiting)return;
      remember('');
    }
    status(true);waiting=false;show(msg.state);
  };
  ws.onclose=event=>{
    if(ws!==socket||stopped)return;
    recheck(event);
    if(stopped)return;
    status(false);
    setTimeout(()=>{if(ws===socket&&!stopped)connect();},Math.min(7000,400*2**attempts++));
  };
}
window.addEventListener('pagehide',()=>{stopped=true; chat.offline(); socket?.close();});
window.addEventListener('pageshow',e=>{if(stopped||e.persisted){stopped=false;connect();}});
function show(s){
  state=s;serial++;
  chat.room(s);
  const hall=s.stage==='hall';
  el('home').hidden=!hall;el('table').hidden=hall;
  if(hall){
    document.title='江月 · 桌游会馆 | MoonlitMeeple';
    tableKey='';activeRoot=null;mount.replaceChildren();
    if(sheet.open&&body.dataset.mode!=='create'&&body.dataset.mode!=='join')sheet.close();
    renderRooms();if(s.note)notify(s.note);return;
  }
  if(['create','join'].includes(body.dataset.mode))sheet.close();
  const game=games[s.game];
  document.title=game.title+' · 江月';
  el('game-name').textContent=game.title;
  el('room-code').textContent=s.code;
  el('match').textContent=s.match?'第 '+s.match+' 局':'房间';
  el('who').textContent=s.game==='campaign'?(s.host===s.me?'主持人':'玩家'):(s.me+' 号 · '+s.players.find(p=>p.id===s.me).name);
  el('rematch').hidden=s.stage!=='over'||s.host!==s.me;
  document.body.dataset.game=s.game;
  el('table').dataset.stage=s.stage;
  if(s.stage==='waiting'){
    tableKey='';activeRoot=null;room(s);return;
  }
  const key=s.code+':'+s.match;
  if(key!==tableKey){
    tableKey=key;
    activeRoot=node('div',s.game);mount.replaceChildren(activeRoot);
    sheet.close();
  }
  const v=serial;
  if(!loaded.has(s.game)){
    const mod=game.client||s.game;
    if(!/^[a-z][a-z0-9_]{0,31}$/.test(mod))throw Error('无效的游戏入口');
    const link=node('link');link.rel='stylesheet';link.href='./'+mod+'.css';
    const style=new Promise((resolve,reject)=>{link.onload=resolve;link.onerror=reject;});
    document.head.append(link);
    loaded.set(s.game,Promise.all([import('./'+mod+'.js'),style]).then(([m])=>m));
  }
  loaded.get(s.game).then(module=>{
    if(v===serial)module.render(activeRoot,s,act);
  }).catch(error=>{console.error(error);notify('载入牌桌失败，请刷新重连');loaded.delete(s.game);});
}
function room(s){
  const box=node('section','room-card'), key=games[s.game];
  const visual=node('div','room-art');
  cover(visual,s.game);
  const content=node('div','room-content'), heading=node('h1','',key.title);
  const code=btn(s.code+'   ⧉','copy-code',copyRoom); code.setAttribute('aria-label','复制房间码 '+s.code);
  const line=node('div','room-line');line.append(heading,code);
  content.append(line,node('p','muted',Object.entries(key.options||{}).map(([id,rule])=>rule.choices.find(([v])=>v===s.options[id])?.[1]).filter(Boolean).join(' · ')||key.description));
  const seats=node('ol','seats');
  for(let i=1;i<=s.size;i++){
    const p=s.players.find(p=>p.id===i);
    const item=node('li',p?'taken':'');
    item.append(node('b','',String(i).padStart(2,'0')),node('span','',p?p.name:'等待入座'),
      node('small','',p?(!p.online?'重连中':p.id===s.host?(s.game==='campaign'?'主持人':'房主'):p.id===s.me?'我':'已入座'):(s.game==='campaign'?'可中途加入':'开局补陪练')));
    seats.append(item);
  }
  const actions=node('div','room-bottom');
  const start=btn(s.me===s.host?'开始游戏':'等待房主开局','solid',()=>write({type:'start',revision:s.revision}));
  start.dataset.testid='start';start.disabled=s.me!==s.host||s.players.some(p=>!p.online);
  actions.append(btn('离开房间','outline',leave),start);
  content.append(seats,node('p','muted room-note',(s.listed?'大厅可见 · ':'私密房间 · ')+'请同伴在同一会馆输入上方房间码。'),actions);
  box.append(visual,content);mount.replaceChildren(box);
}
async function copyRoom(){
  try{await navigator.clipboard.writeText(state.code);notify('已复制房间码');}catch{notify('房间码 '+state.code);}
}
function pop(mode,title){
  body.replaceChildren();body.dataset.mode=mode;
  body.append(node('div','kicker','江月　·　桌游会馆'),node('h2','',title));
  if(!sheet.open)sheet.showModal();sheet.scrollTop=0;
}
function leave(){
  if(state.stage==='waiting'||state.stage==='over'&&state.game!=='campaign'){
    write({type:'leave'});return;
  }
  pop('leave','离开房间？');
  const message=state.game==='campaign'?(state.host===state.me?'主持人离开后本团将关闭。请先在剧本面板存档并记下恢复码。':'离团后会保留角色位置，但你将无法凭房号取回这个角色。'):'本局未结束，离开后由陪练接替你的座位。';
  body.append(node('p','sheet-copy',message),btn('确认离开','solid wide',()=>{if(write({type:'leave'}))sheet.close();}));
}
function openForm(key='',code=''){
  const creating=!!key;
  if(key==='freekill'){location.assign('/freekill');return;}
  const g=games[key];
  pop(creating?'create':'join',creating?g.title:'加入房间');
  const form=node('form','create');
  const field=(name,control)=>{
    const label=node('label','field');label.append(node('span','',name),control);form.append(label);
  };
  const name=node('input');
  name.autocomplete='off';name.required=true;name.placeholder='取一个称呼';name.maxLength=12;name.value=use(player)||'行舟';
  name.dataset.testid='name';field('你的称呼',name);
  let seatN,invite,listed;
  const fields=[];
  function pick(title,values,def,testid){
    const sel=node('select');sel.dataset.testid=testid;
    for(const [n,v] of values){const o=node('option','',v);o.value=n;sel.append(o);}
    sel.value=String(def);field(title,sel);return sel;
  }
  if(creating){
    const [lo,hi]=g.seats;
    const note=node('p','sheet-copy',g.description);form.prepend(note);
    seatN=pick(key==='campaign'?'席位上限':'对局人数', Array.from({length:hi-lo+1},(_,i)=>[i+lo,(i+lo)+' 人']),g.suggested??lo,'size');
    if(lo===hi)seatN.disabled=true;
    for (const [id,rule] of Object.entries(g.options||{})) {
      const choices=rule.choices.map(([v,label])=>[optionValue(v),label]);
      const field=pick(rule.label,choices,optionValue(rule.default),rule.control);
      fields.push({id,field,choices:rule.choices});
    }
    const flag=node('label','flag');listed=node('input');listed.type='checkbox';listed.dataset.testid='listed';
    flag.append(listed,'在会馆公开房间列表展示');form.append(flag);
    form.append(node('p','muted',key==='campaign'?'房主担任主持人，成员可以中途加入。':'开局时空位会由陪练补齐，邀请朋友请先等他们入座。'));
  }else{
    invite=node('input');invite.required=true;invite.maxLength=6;invite.autocomplete='off';invite.value=code;
    invite.placeholder='6 位房间码';invite.dataset.testid='code';
    invite.oninput=()=>invite.value=invite.value.toUpperCase().trim();
    field('桌游或跑团房间码',invite);
    const a=node('a','fk-link','加入新月杀牌局 →');a.href='/freekill';form.append(a);
  }
  const submit=node('button','solid wide',creating?'创建房间':'入座');submit.type='submit';submit.dataset.testid='submit';
  const error=node('div','form-error');error.role='alert';
  form.append(error,submit);body.append(form);form.onsubmit=e=>{
    e.preventDefault();
    if(!name.value.trim()){notify('请输入你的称呼');return;}
    use(player,name.value.trim());
    const options=Object.fromEntries(fields.map(({id,field,choices})=>[id,choices[field.selectedIndex][0]]));
    if(creating)write({type:'create',name:name.value.trim(),game:key,size:+seatN.value,options,listed:listed.checked});
    else if(/^\d{6}$/.test(invite.value)){notify('这是新月杀的六位数字房号，请点上面的牌局入口');}
    else write({type:'join',name:name.value.trim(),code:invite.value.trim().toUpperCase()});
  };
  if(creating||code)name.select();else invite.focus();
}
function renderRooms(){
  el('room-n').textContent=rooms.length?' '+rooms.length:'';
  const area=el('rooms');area.replaceChildren();
  if(!rooms.length)area.append(node('p','empty','暂无公开房间。开桌时可选择在大厅展示。'));
  for(const r of rooms){
    const row=node('div','listed');
    row.append(node('strong','',games[r.game]?.title),node('span','',r.code),node('span','muted',r.count+' / '+r.size+' 人'),btn('加入','outline',()=>openForm('',r.code)));
    area.append(row);
  }
}
function renderShelf(){
  el('shelf').replaceChildren();
  el('shelf').classList.toggle('all-games',selected==='全部');
  for(const [id,info] of Object.entries(games)){
    if(selected!=='全部'&&info.category!==selected)continue;
    const b=id==='freekill'?node('a','game-card'):btn('','game-card',()=>openForm(id));
    if(id==='freekill')b.href='/freekill';
    else b.disabled=!gamesOnline.includes(id);
    b.dataset.testid=(id==='harbor'?'shelf-':'open-')+id;b.dataset.game=id;
    const art=node('div','card-cover');cover(art,id);
    const rank=info.rank;
    art.append(node('span','card-tag',rank?'BGG  #'+rank:info.tag));
    const name=node('div','card-name');name.append(node('h3','',info.title),node('small','',seatCount(info.seats)));
    b.append(art,name,node('p','',info.description));
    el('shelf').append(b);
  }
}
function listRanks(){
  if(!ranks)return;
  const query=el('find').value.trim().toLowerCase().replace(/^#/,'');
  const rows=ranks.entries.filter(e=>(!el('ready-only').checked||e.game&&gamesOnline.includes(e.game))&&(!query||
    String(e.rank)===query||(e.zh+' '+e.title).toLowerCase().includes(query)));
  const list=el('ranking');list.replaceChildren();
  for(const e of rows){
    const line=node('li');
    const name=node('div','rk-name');name.append(node('strong','',e.zh||e.title),node('small','',e.zh?e.title:''));
    const go=e.game&&gamesOnline.includes(e.game);
    const reason=node('span','rk-reason',go?games[e.game].description:e.reason||'待核对版本及授权');
    const action=go?btn('开桌','solid',()=>openForm(e.game)):node('span','rk-muted','待接入');
    line.append(node('b','number','#'+e.rank),name,reason,action);list.append(line);
  }
  if(!rows.length)list.append(node('p','empty','没有符合条件的条目'));
  el('asof').textContent='BGG 综合榜　·　'+ranks.asOf;
  const total=ranks.entries.length, ready=ranks.entries.filter(e=>e.game&&gamesOnline.includes(e.game)).length;
  el('rank-copy').textContent='收录 '+total+' 项，'+ready+' 项可开桌，'+(total-ready)+' 项待接入。前 121 名连续，其后为精选。';
}
function navigate(target) {
  page=target;
  for(const b of document.querySelectorAll('[data-nav]')){
    const on=b.dataset.nav===page;b.setAttribute('aria-pressed',String(on));
    el(b.dataset.nav+'-page').hidden=!on;
  }
  if(page==='ranking')loadRanks();
  if(page==='rooms')renderRooms();
  scrollTo(0,0);
}
for(const b of document.querySelectorAll('[data-nav]'))b.onclick=()=>navigate(b.dataset.nav);
for(const name of new Set(['全部','对弈','策略','卡牌','聚会','跑团', ...Object.values(games).map(g=>g.category)])){
  const f=btn(name,'',()=>{
    selected=name;for(const sibling of el('filter').children)sibling.setAttribute('aria-pressed',String(sibling===f));
    renderShelf();
  });
  f.setAttribute('aria-pressed',String(name===selected));el('filter').append(f);
}
document.querySelector('[data-create]').onclick=()=>openForm('harbor');
el('join').onclick=el('room-join').onclick=()=>openForm();
el('room-code').onclick=copyRoom;
el('leave').onclick=leave;
el('rematch').onclick=()=>write({type:'rematch',revision:state.revision});
el('rules').onclick=()=>{
  pop('help',games[state.game].title+' · 玩法');
  games[state.game].help.forEach(p=>body.append(node('p','sheet-copy',p)));
  if(state.game==='crokinole'){
    const view=btn('查看古董棋盘照片 · 约 2 MB','outline',()=>{
      const img=node('img','historic-photo');img.src='./crokinole.jpg';
      img.alt='魁北克古董弹棋盘，Fgingras47 摄，CC0 1.0';
      view.replaceWith(img,node('p','muted',img.alt));
    });
    body.append(view);
  }
};
document.querySelector('[data-close]').onclick=()=>sheet.close();
sheet.addEventListener('click',e=>{if(e.target===sheet)sheet.close();});
el('ready-only').onchange=el('find').oninput=listRanks;
function scenery(lite) {
  document.documentElement.classList.toggle('painted',!lite);
  el('low-data').setAttribute('aria-pressed',String(lite));
  el('low-data').textContent='省流背景 · '+(lite?'已开启':'未开启');
  el('shore').hidden=!lite;
  if(lite)shoreline(el('shore'));
}
const forced=new URLSearchParams(location.search).get('lite');
const pref=forced==='1'||forced==='0'?forced:use('jy.light');
scenery(pref==='1'||pref!=='0'&&(hostLight||!!navigator.connection?.saveData));
el('low-data').onclick=()=>{
  const lite=document.documentElement.classList.contains('painted');
  scenery(lite);use('jy.light',lite?'1':'0');
  if(forced!==null){
    const url=new URL(location.href);url.searchParams.delete('lite');history.replaceState(null,'',url);
  }
  notify(lite?'本标签页已切换为省流背景':'已切换为画卷背景，首次约 296 KiB');
};
connect();ship(el('boat'));renderShelf();
let pendingRank;
async function loadRanks() {
  try{
    pendingRank??=fetch('./rankings.json').then(r=>r.json());
    ranks=await pendingRank;
    listRanks();
  }catch{pendingRank=null;notify('榜单文件未能载入');}
}
