// SPDX-License-Identifier: GPL-3.0-or-later
import {connectLocal,helperCommand} from './local-pair.js';
import {roomChat} from './room-chat.js';
import {bindAccount} from './account-session.js';
import {games, hostLight, seats as seatCount, optionValue} from './games.js';
import {cover, ship, shoreline} from './atelier.js';

import {deskCue,mountSoundButton} from './audio-bridge.js';
// Only compare consecutive server views. Membership changes also advance revision.
function tableCue(old,s){
  if(!old||!s?.position||s.game!==old.game||s.code!==old.code||s.me!==old.me||
      !Number.isSafeInteger(s.revision)||s.revision!==old.revision+1)return;
  const g=s.game,a=old.position,b=s.position;
  if(s.stage==='play'&&s.match===old.match+1&&['waiting','over'].includes(old.stage)){
    if(['backgammon','liarsdice'].includes(g))return 'dice';
    if(g==='mahjong')return 'tile';
    return ['bridge','euchre','hearts','spades','poker','cribbage'].includes(g)?'deal':'tap';
  }
  if(!a||s.match!==old.match||old.stage!=='play')return;
  if(g==='campaign'&&a.restores!==b.restores)return;
  if(s.stage==='over')return 'finish';
  if(s.stage!=='play')return;
  const changed=(...ks)=>ks.some(k=>JSON.stringify(a[k])!==JSON.stringify(b[k]));
  switch(g){
    case 'chess':case 'xiangqi':case 'shogi':case 'taikyoku':
      if(b.ply>a.ply){
        const take=(g==='shogi'||g==='taikyoku')?b.board.filter(Boolean).length<a.board.filter(Boolean).length:changed('captured');
        return take?'capture':b.check?'clash':'place';
      }
      if(changed('offered','offer'))return 'tap';
      break;
    case 'go':
      if(b.ply>a.ply)return b.last==null?'tap':changed('captures')?'capture':'stone';
      if(changed('dead','accepted','review'))return 'tap';
      break;
    case 'nim':if(changed('piles'))return 'stone';break;
    case 'carrom':if(b.shot>a.shot)return b.last?.sunk?.length?'capture':'hit';break;
    case 'crokinole':if(b.last?.id!==a.last?.id)return b.round===a.round&&changed('holes')?'capture':'hit';break;
    case 'backgammon':
      if(b.moves>a.moves)return b.last?.hit?'capture':'place';
      if(b.last?.op==='roll'&&changed('last','round','phase'))return 'dice';
      break;
    case 'liarsdice':
      if(b.round>a.round)return 'dice';
      if(changed('bid'))return 'tap';break;
    case 'mahjong':
      if(b.round>a.round||b.ply>a.ply&&changed('last','wallLeft'))return 'tile';
      if(changed('phase','turn'))return 'tap';break;
    case 'bridge':case 'euchre':case 'hearts':case 'spades':
      if(b.board>a.board)return 'deal';
      if(changed('trick','log','counts')&&(a.phase==='play'||a.phase==='discard'||a.phase==='pass'))return 'play';
      if(changed('auction','calls','ready','bids','phase','turn'))return a.phase==='pass'?'play':'tap';
      break;
    case 'poker':
      if(b.hand>a.hand||changed('board'))return 'deal';
      if(changed('actions','phase','pot','turn'))return 'tap';break;
    case 'cribbage':
      if(b.handNo>a.handNo)return 'deal';
      if(changed('counts','starter','cribCount','pile'))return 'play';
      if(changed('turn','ready','phase'))return 'tap';break;
    case 'wetland':if(b.ply>a.ply)return 'place';break;
    case 'harbor':
      if(changed('last','queue','round'))return b.last?.op==='craft'?'equip':b.last?.op==='deliver'?'play':'place';
      break;
    case 'campaign':{
      const pub=v=>v.history.filter(e=>!e.whisper);
      const x=pub(a),y=pub(b);
      let n=Math.max(0,y.length-x.length);
      while(n<Math.min(y.length,4)&&JSON.stringify(x.at(-1))!==JSON.stringify(y.at(-1-n)))n++;
      if(n&&y.slice(-n).some(e=>e.roll&&['roll','check'].includes(e.kind)))return 'dice';
      const pieces=v=>v.pieces.filter(p=>!p.hidden).map(p=>[p.id,p.x,p.y]);
      if(JSON.stringify(pieces(a))!==JSON.stringify(pieces(b))||
          b.crew.some(p=>a.crew.some(q=>q.id===p.id&&(q.x!==p.x||q.y!==p.y))))return 'place';
      if(changed('board','stage','tide','rules'))return 'tap';
    }
  }
}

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
const audioSlot=node('span','desk-audio-slot');
document.querySelector('.head-in').append(audioSlot);
mountSoundButton(audioSlot);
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
  if(!on){
    chat.offline();unpairAgent(false);
    if(activeRoot?.arena)activeRoot.arena.reconnecting=true;
  }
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
      activeRoot?.onActionRejected?.();
      notify(msg.message);return;
    }
    if(msg.type!=='state')return;
    if(msg.state.stage==='hall'){
      rooms=msg.state.rooms;
      gamesOnline=msg.state.games;
      for(const card of document.querySelectorAll('button.game-card[data-game],.ty-pair button[data-game]')){
        card.disabled=!gamesOnline.includes(card.dataset.game);
      }
      if(page==='ranking')listRanks();
      if(waiting)return;
      remember('');
    }
    const prev=online&&!waiting&&!document.hidden?state:null;
    status(true);waiting=false;show(msg.state);
    try{const cue=tableCue(prev,msg.state);if(cue)deskCue(cue);}catch{ /* Presentation only. */ }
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
let agent=null;
function unpairAgent(send=true){
  const a=agent;agent=null;
  if(a){clearTimeout(a.delay);a.link?.close();}
  if(send&&online&&state?.arena&&(state.arena.ready.includes(state.me)||a?.confirmed))
    write({type:'arena_ready',ready:false});
}
function agentState(s){
  const a=agent;
  if(!a)return;
  if(!s.arena||s.code!==a.room||s.me!==a.seat||s.game!==a.game){unpairAgent(false);return;}
  if(!a.confirmed)return;
  if(s.arena.ready.includes(s.me))a.seen=true;
  else if(a.seen){
    unpairAgent(false);
    if(s.arena.timedOut===s.me)notify('本机超时，已暂停。重新绑定后继续。');
    return;
  }
  const p=s.position;
  if(a.match!==s.match){a.match=s.match;a.recent=[];a.lastPly=-1;}
  if(p&&p.ply!==a.lastPly){
    if(p.last)a.recent=[...a.recent.slice(-11),p.last];
    a.lastPly=p.ply;
  }
  if(s.arena.ready.length!==2||s.stage!=='play'||p.turn!==s.me||!p.legal.length||a.request===s.revision)return;
  a.request=s.revision;a.since=performance.now();
  const {game,match,revision,me}=s;
  const {turn,board,ply,last,check,legal}=p;
  a.link.send({type:'think',v:1,game,match,revision,me,turn,board,ply,last,check:check??'',legal,
    ...(game==='taikyoku'?{noProgress:p.noProgress}:{}),
    reserves:p.reserves||[],recent:a.recent,budgetMs:s.arena.limitMs===5000?3500:12000});
}
function duelLinks(){
  const box=node('div','ty-links');
  for(const [label,path] of [['统一接口与教程','blob/main/docs/taikyoku-arena.md'],['下载源码与示例','archive/refs/heads/main.zip']]){
    const link=node('a','',label);
    link.href='https://github.com/Lingfengalg/MoonlitMeeple/'+path;
    link.target='_blank';link.rel='noopener noreferrer';box.append(link);
  }
  return box;
}
function pairAgent(){
  if(!state?.arena||!online)return;
  const {code:room,game,me:seat}=state;
  pop('pair','连接自己的电脑');
  const port=node('input');port.type='number';port.min='8790';port.max='8799';port.value='8790';port.dataset.testid='ai-port';
  const label=node('label','field');label.append(node('span','','本机端口'),port);
  const cmd=node('code','ai-command');
  port.oninput=()=>cmd.textContent=/^879[0-9]$/.test(port.value)?helperCommand('strategy',port.value,game):'仅支持 8790 到 8799';
  port.oninput();
  const explain=node('p','sheet-copy','在自己电脑的项目根目录执行这行命令，可把示例路径换成自己审查过的策略。每步只读取本席的棋局，限时 '+(state.arena.limitMs/1000)+' 秒。');
  const tips=node('p','sheet-copy','配对码只填在弹出的 127.0.0.1 页面。比赛时保留窗口。每个人都要在自己的电脑上运行。');
  const error=node('div','form-error');error.role='alert';
  const go=btn('打开本机窗口','solid wide',()=>{
    if(!online||state?.code!==room||state?.me!==seat)return;
    unpairAgent();
    const a=agent={room,seat,game};
    const fail=reason=>{if(agent===a){unpairAgent();notify(reason);}};
    try{
      a.link=connectLocal('strategy',port.value,data=>{
        if(agent!==a||!online||state?.code!==room||state?.me!==seat)return;
        if(data.type==='paired'){
          a.confirmed=true;write({type:'arena_ready',ready:true});return;
        }
        if(data.type!=='move'||data.revision!==a.request||data.revision!==state.revision||a.submitted===data.revision)return;
        const i=data.index,s=state;
        if(!Number.isSafeInteger(i)||i<0||i>=s.position.legal.length)return fail('本机返回无效编号，比赛暂停');
        a.submitted=data.revision;
        a.delay=setTimeout(()=>{
          if(agent===a&&online&&state===s&&s.stage==='play'&&s.position.turn===seat&&s.arena.ready.length===2)
            write({type:'arena_move',revision:s.revision,index:i});
        },Math.max(0,620-(performance.now()-a.since)));
      },fail);
      sheet.close();notify('请在本机窗口完成确认');
    }catch(e){fail(e.message);}
  });go.dataset.testid='ai-pair';
  if(game==='taikyoku')body.append(duelLinks());
  body.append(explain,label,cmd,tips,error,go);
}
function pairButton(s){
  const on=s.arena.ready.includes(s.me);
  const b=btn(on?(s.stage==='play'?'暂停 AI':'解除绑定'):'绑定本机 AI','ai-bind',()=>on?unpairAgent():pairAgent());
  b.dataset.testid='ai-bind';
  return b;
}
// An arena is replayable. A step is animated only on the adjacent live snapshot.
function routeFrame(root,last,take,check){
  if(!/^(?:[a-i][0-9][a-i][0-9]|(?:[1-9][a-i]|[PLNSGBR]\*)[1-9][a-i]\+?)$/.test(last))return;
  const board=root.querySelector('.xq-grid,.sj-grid');
  const cell=s=>board?.querySelector('[data-square="'+s+'"]');
  const end=cell(last.slice(2,4)),start=cell(last.slice(0,2));
  if(!end||!board)return;
  const b=board.getBoundingClientRect();
  if(!b.width||!b.height)return;
  const center=el=>{
    const r=el.getBoundingClientRect();
    return [r.left+r.width/2-b.left,r.top+r.height/2-b.top];
  };
  const [x,y]=center(end);
  const stage=node('div','ai-trace'+(check?' check':take?' take':''));
  stage.setAttribute('aria-hidden','true');
  if(start){
    const [sx,sy]=center(start);
    const ray=node('i','ai-ray');
    ray.style.left=sx+'px';ray.style.top=sy+'px';
    ray.style.width=Math.hypot(x-sx,y-sy)+'px';
    ray.style.setProperty('--angle',Math.atan2(y-sy,x-sx)+'rad');
    stage.append(ray);
  }
  const wave=node('i','ai-land');
  wave.style.left=x+'px';wave.style.top=y+'px';stage.append(wave);
  if(check||take||!start||last.endsWith('+')){
    const tag=node('b','ai-seal',check?'将军':take?'吃子':!start?'打入':'成');
    tag.style.left=Math.max(30,Math.min(b.width-30,x))+'px';
    tag.style.top=(y>50?y-36:y+36)+'px';
    stage.append(tag);
  }
  board.append(stage);
  stage.onanimationend=event=>{if(event.target===stage)stage.remove();};
}
function downloadDuel(s){
  const {match,position:p,arena:a}=s;
  const result={v:1,game:'taikyoku',match,limitMs:a.limitMs,
    players:s.players.map(({id,name})=>({id,name})),score:a.score,
    ply:p.ply,winner:p.winner,reason:p.reason,message:p.message,counts:p.counts,
    complete:a.record.length===p.ply,moves:a.record};
  const file=new Blob([JSON.stringify(result,null,2)],{type:'application/json'});
  const link=node('a');
  link.href=URL.createObjectURL(file);
  link.download='taikyoku-'+match+'-'+Date.now()+'.json';
  link.click();setTimeout(()=>URL.revokeObjectURL(link.href),30000);
}
function arenaDesk(root,s,module){
  const p=s.position,x=s.game==='xiangqi',side=id=>(x?['红方','黑方']:['先手','后手'])[id-1];
  const ty=s.game==='taikyoku';
  const live=s.arena.ready.length===2&&!p.over;
  const m=root.arena??={rows:[],back:null},rows=m.rows,old=rows.at(-1);
  const advance=old&&old.p.ply+1===p.ply&&m.back===null&&!m.reconnecting&&m.running;
  m.reconnecting=false;
  if(m.fx===undefined){
    m.fx=true;
    try{m.fx=localStorage.getItem('jy.arena.fx')!=='off';}catch{}
  }
  if(!old||old.p.ply!==p.ply){
    if(old&&old.p.ply+1!==p.ply){rows.length=0;m.back=null}
    rows.push({take:rows.length>0&&old.p.board.filter(Boolean).length>p.board.filter(Boolean).length});
    if(rows.length>32)rows.shift();
    m.since=performance.now();
  }
  rows.at(-1).p={...p,legal:[]};
  if(!m.running&&live)m.since=performance.now();
  if(m.running&&!live)m.back=null;
  m.running=live;
  function draw(step=false){
    clearInterval(m.timer);
    const i=m.back===null?rows.length-1:Math.max(0,rows.findIndex(r=>r.p.ply===m.back));
    const {p:q,take}=rows[i],past=i<rows.length-1;
    module.render(root,{...s,position:q},()=>false);
    const strip=root.querySelector(ty?'.summary':'.xq-banner,.sj-status'),bar=root.querySelector(ty?'.actions':'.xq-actions,.sj-actions');
    strip.classList.add('ai-panel');strip.dataset.testid='ai-panel';
    const outcome=p.winner?side(p.winner)+'胜':'和棋';
    const clock=node('code'),title=node('strong','',past?'回看 · '+q.ply+' 手':p.over?outcome:live?side(p.turn)+' AI 思考中':s.arena.timedOut?(s.arena.timedOut===s.me?'本机策略超时，请重新连接':'对手超时 · 等待重连'):'暂停 · 等待绑定');
    clock.setAttribute('aria-live','off');
    const last=q.history.at(-1)||'双机策略赛';
    const hint=node('span','',[last,take&&'吃子',q.check&&!last.includes('将军')&&'将军'].filter(Boolean).join(' · '));
    const reduced=globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    const animate=!ty&&step&&m.fx&&!reduced&&!document.hidden&&!past;
    if(animate){
      if(q.check||take)hint.className='ai-flash';
      try{routeFrame(root,q.last,take,q.check);}catch{/* The rules and clock are independent of the drawing. */}
    }
    strip.classList.toggle('ai-end',!past&&p.over);
    strip.replaceChildren(title,clock,hint);
    if(ty){
      const [draws,first,second]=s.arena.score;
      if(!past&&p.over){
        title.dataset.testid='ty-result';
        title.textContent=p.winner?s.players.find(v=>v.id===p.winner).name+' · '+outcome:outcome;
      }
      hint.dataset.testid='ty-score';
      hint.textContent='第 '+q.ply+' 手　先手 '+first+' : '+second+' 后手　和 '+draws;
    }else if(!past&&p.over)hint.append(' · '+(p.message||'本局结束'));
    clock.textContent=p.over?(past?outcome:'终局'):'就绪 '+s.arena.ready.length+'/2';
    if(live){
      const tick=()=>{
        if(!clock.isConnected)return clearInterval(m.timer);
        clock.textContent='约 '+((performance.now()-m.since)/1000).toFixed(1)+' / '+(s.arena.limitMs/1000)+'s';
      };
      tick();m.timer=setInterval(tick,250);
    }
    const jump=(label,j)=>{
      const b=btn(label,'',()=>{m.back=j===rows.length-1?null:rows[j].p.ply;draw()});
      b.disabled=j<0||j>rows.length-1||j===i;return b;
    };
    bar.classList.add('ai-bar');
    const notes=ty&&bar.querySelector('[data-testid="ty-history"]');
    bar.replaceChildren(jump(ty?'前一手':'上手',i-1),jump(ty?'后一手':'下手',i+1),jump('实时 '+p.ply,rows.length-1),pairButton(s));
    if(ty){
      bar.append(notes);
      if(p.over){
        const save=btn(s.arena.record.length===p.ply?'导出战报':'导出部分战报','ty-save',()=>downloadDuel(s));
        save.dataset.testid='ty-export';bar.append(save);
      }
    }else{
      const fx=btn(m.fx&&!reduced?'棋效开':'棋效关','',()=>{
        m.fx=!m.fx;
        try{localStorage.setItem('jy.arena.fx',m.fx?'on':'off');}catch{}
        draw();
      });
      fx.dataset.testid='arena-effects';fx.disabled=!!reduced;
      fx.setAttribute('aria-pressed',String(m.fx&&!reduced));
      fx.title=reduced?'系统已开启减少动态效果':'仅切换本机棋步动效';
      bar.append(fx);
    }
    if(!past&&!p.over)bar.append(btn('认输','',()=>{
      pop('concede','确认本局认输？');
      body.append(btn('确认认输','solid wide',()=>{
        sheet.close();
        if(state?.code===s.code&&state.match===s.match&&state.stage==='play')write({type:'arena_resign',revision:state.revision});
      }));
    }));
  }
  draw(advance);
}
function show(s){
  state=s;serial++;agentState(s);
  const solo=s.game==='taikyoku'&&s.options?.solo===true;
  chat.room(solo?null:s);
  document.querySelector('[data-testid="chat-open"]').hidden=solo;
  el('room-code').hidden=solo;
  if(activeRoot?.arena)clearInterval(activeRoot.arena.timer);
  if(activeRoot?.cleanup&&(s.stage==='hall'||s.stage==='waiting'||tableKey!==s.code+':'+s.match)){
    activeRoot.cleanup();activeRoot.cleanup=null;
  }
  const hall=s.stage==='hall';
  const header=document.querySelector(hall?'.head-in':'.desk-head>div:last-child');
  if(header&&audioSlot.parentElement!==header)header.append(audioSlot);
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
  el('match').textContent=(solo?'人机 · ':s.game==='taikyoku'&&s.arena?'双机擂台 · ':'')+(s.match?'第 '+s.match+' 局':'房间');
  el('who').textContent=s.game==='campaign'?(s.host===s.me?'主持人':'玩家'):(s.me+' 号 · '+s.players.find(p=>p.id===s.me).name);
  el('rematch').hidden=s.stage!=='over'||s.host!==s.me;
  el('rematch').disabled=!!s.options?.arena&&s.arena.ready.length!==2;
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
    if(v===serial){
      activeRoot.cleanup=module.dispose;
      if(s.options?.arena)arenaDesk(activeRoot,s,module);else module.render(activeRoot,s,act);
    }
  }).catch(error=>{console.error(error);notify('载入牌桌失败，请刷新重连');loaded.delete(s.game);});
}
function room(s){
  const box=node('section','room-card'), key=games[s.game];
  const needsPair=key.bot===false||s.game==='taikyoku'&&!s.options.solo;
  const visual=node('div','room-art');
  cover(visual,s.game);
  const content=node('div','room-content'), heading=node('h1','',key.title);
  const code=btn(s.code+'   ⧉','copy-code',copyRoom); code.setAttribute('aria-label','复制房间码 '+s.code);
  const line=node('div','room-line');line.append(heading,code);
  const duel=s.game==='taikyoku'&&s.arena;
  content.append(line,node('p','muted',duel?'双机擂台 · 每手 '+s.options.clock+' 秒 · 各自在自己的电脑上绑定 AI':s.game==='taikyoku'?'双人联机 · 双方入座后由房主开局':Object.entries(key.options||{}).filter(([id])=>!s.arena?id!=='clock':id!=='practice').map(([id,rule])=>rule.choices.find(([v])=>v===s.options[id])?.[1]).filter(Boolean).join(' · ')||key.description));
  const seats=node('ol','seats');
  for(let i=1;i<=s.size;i++){
    const p=s.players.find(p=>p.id===i);
    const item=node('li',p?'taken':'');
    item.append(node('b','',String(i).padStart(2,'0')),node('span','',p?p.name:'等待入座'),
      node('small','',p?(!p.online?'重连中':s.options?.arena?(s.arena.ready.includes(i)?'AI 已就绪':'待绑定'):p.id===s.host?(s.game==='campaign'?'主持人':'房主'):p.id===s.me?'我':'已入座'):(s.game==='campaign'?'可中途加入':s.options?.arena||needsPair?'等待对手':'开局补陪练')));
    seats.append(item);
  }
  const actions=node('div','room-bottom');
  const missing=needsPair&&s.players.length<s.size;
  const start=btn(s.me===s.host?(missing?'等待对手入座':'开始游戏'):'等待房主开局','solid',()=>write({type:'start',revision:s.revision}));
  start.dataset.testid='start';start.disabled=missing||s.me!==s.host||s.players.some(p=>!p.online);
  actions.append(btn('离开房间','outline',leave),start);
  content.append(seats,node('p','muted room-note',(s.listed?'大厅可见 · ':'私密房间 · ')+'请同伴在同一会馆输入上方房间码。'),actions);
  if(s.options?.arena){
    start.disabled||=s.arena.ready.length!==2;
    const bar=node('div','ai-wait');
    if(duel){
      content.insertBefore(duelLinks(),actions);
      if(s.me===s.host&&!missing)start.textContent=start.disabled?'等待双方绑定':'开始对战';
    }
    bar.append(node('b','',(duel?'双机擂台':'双机策略赛')+' · '+s.arena.ready.length+'/2 就绪'),pairButton(s));
    content.insertBefore(bar,actions);
  }
  box.append(visual,content);mount.replaceChildren(box);
}
async function copyRoom(){
  try{await navigator.clipboard.writeText(state.code);notify('已复制房间码');}catch{notify('房间码 '+state.code);}
}
function pop(mode,title){
  body.replaceChildren();body.dataset.mode=mode;
  const heading=node('h2','',title);heading.id='sheet-title';
  body.append(heading);sheet.setAttribute('aria-labelledby',heading.id);
  if(!sheet.open)sheet.showModal();sheet.scrollTop=0;
}
function leave(){
  if(state.stage==='waiting'||state.stage==='over'&&state.game!=='campaign'){
    write({type:'leave'});return;
  }
  pop('leave','离开房间？');
  const message=state.options?.solo?'离开将结束这局人机对战。':state.options?.arena?'离开后将关闭双方的对局。':state.game==='campaign'?(state.host===state.me?'主持人离开后本团将关闭。请先在剧本面板存档并记下恢复码。':'离团后会保留角色位置，但你将无法凭房号取回这个角色。'):state.game==='taikyoku'||games[state.game]?.bot===false?'离开后本局停止，对方可留在房间重新邀请玩家。':'本局未结束，离开后由陪练接替你的座位。';
  body.append(node('p','sheet-copy',message),btn('确认离开','solid wide',()=>{if(write({type:'leave'}))sheet.close();}));
}
function openForm(key='',code='',solo=false,duel=false){
  const creating=!!key;
  if(key==='freekill'){location.assign('/freekill');return;}
  const g=games[key];
  pop(creating?'create':'join',creating?g.title+(key==='taikyoku'?(duel?' · 双机擂台':solo?' · 人机对战':' · 双人联机'):''):'加入房间');
  const form=node('form','create');
  const field=(name,control)=>{
    const label=node('label','field');label.append(node('span','',name),control);form.append(label);
  };
  const name=node('input');
  name.autocomplete='off';name.required=true;name.placeholder='取一个称呼';name.maxLength=12;name.value=use(player)||'行舟';
  name.dataset.testid='name';field(duel?'你的 AI 名称':creating?'你的称呼':'你的称呼或 AI 名称',name);
  let seatN,invite,listed;
  const fields=[];
  function pick(title,values,def,testid){
    const sel=node('select');sel.dataset.testid=testid;
    for(const [n,v] of values){const o=node('option','',v);o.value=n;sel.append(o);}
    sel.value=String(def);field(title,sel);return sel;
  }
  if(creating){
    const [lo,hi]=g.seats;
    const note=node('p','sheet-copy',solo?'单人开局，无需等人。电脑与玩家使用相同规则。':key==='taikyoku'?'创建房间后，把房间码发给一位朋友。':g.description);form.prepend(note);
    if(duel)note.textContent='各自运行自己的 AI，无需上传源码。建房后把房间码发给对方，两边绑定就能开赛。';
    seatN=pick(key==='campaign'?'席位上限':'对局人数', Array.from({length:hi-lo+1},(_,i)=>[i+lo,(i+lo)+' 人']),(+party.value>=lo&&+party.value<=hi)?+party.value:(g.suggested??lo),'size');
    if(lo===hi)seatN.disabled=true;
    if(key==='taikyoku')seatN.parentNode.hidden=true;
    for (const [id,rule] of Object.entries(g.options||{})) {
      if(key==='taikyoku'&&!(duel?id==='clock':solo&&['level','side'].includes(id)))continue;
      const choices=rule.choices.map(([v,label])=>[optionValue(v),label]);
      const field=pick(rule.label,choices,optionValue(rule.default),rule.control);
      fields.push({id,field,choices:rule.choices});
    }
    const flag=node('label','flag');listed=node('input');listed.type='checkbox';listed.dataset.testid='listed';
    flag.append(listed,'在会馆公开房间列表展示');form.append(flag);
    const hint=node('p','muted',key==='campaign'?'房主担任主持人，成员可以中途加入。':key==='taikyoku'||g.bot===false?'仅限真人对弈，双方入座后由房主开局。':'开局时空位会由陪练补齐，邀请朋友请先等他们入座。');
    if(duel){
      hint.textContent='1 号先手，2 号后手。实时观战，超时暂停，终局可下载棋谱与比分。';
      form.append(duelLinks());
    }
    form.append(hint);
    if(solo){
      flag.hidden=true;
      const level=fields.find(f=>f.id==='level').field;
      level.onchange=()=>{hint.textContent={
        easy:'入门 · 主要看眼前的吃子和升变，适合熟悉走法。',
        normal:'标准 · 预判你的下一手，权衡吃子和王族安全。',
        hard:'进阶 · 比较更多应手，寻找连续进攻的机会。'
      }[level.value];};
      level.onchange();
    }
    const mode=fields.find(f=>f.id==='arena');
    if(mode){
      const copy=form.lastElementChild;
      mode.field.onchange=()=>{
        const arena=mode.choices[mode.field.selectedIndex][0];
        for(const f of fields){
          if(!['clock','practice'].includes(f.id))continue;
          const hide=f.id==='clock'?!arena:arena;
          f.field.parentNode.hidden=f.field.disabled=hide;
          if(hide)f.field.value=optionValue(g.options[f.id].default);
        }
        copy.textContent=arena?'双机策略赛 · 各自在电脑上绑定策略，超时暂停。':'真人对弈 · 可补陪练。邀请同伴请等双方入座。';
      };
      mode.field.onchange();
    }
  }else{
    invite=node('input');invite.required=true;invite.maxLength=32;invite.autocomplete='off';invite.value=code;
    invite.placeholder='J 开头的房间码或六位数字';invite.dataset.testid='code';
    field('房间码',invite);
    const a=node('a','fk-link','加入新月杀牌局 →');a.href='/freekill#join';form.append(a);
    invite.oninput=()=>{
      invite.value=invite.value.normalize('NFKC').replace(/[\s-]/g,'').toUpperCase();
      error.textContent='';
      const fk=/^[0-9]{6}$/.test(invite.value);
      a.hidden=fk;submit.textContent=fk?'去新月杀确认入座':'加入房间';
    };
  }
  const submit=node('button','solid wide',solo?'开始人机对战':creating?'创建房间':'加入房间');submit.type='submit';submit.dataset.testid='submit';
  const error=node('div','form-error');error.role='alert';
  form.append(error,submit);body.append(form);form.onsubmit=e=>{
    e.preventDefault();
    if(!name.value.trim()){notify('请输入你的称呼');name.focus();return;}
    use(player,name.value.trim());
    const options=Object.fromEntries(fields.map(({id,field,choices})=>[id,choices[field.selectedIndex][0]]));
    if(solo)options.solo=true;
    if(duel)options.arena=true;
    if(creating)write({type:'create',name:name.value.trim(),game:key,size:+seatN.value,options,listed:listed.checked});
    else if(/^\d{6}$/.test(invite.value)){
      use('jy.fk.join',invite.value);location.assign('/freekill#join');
    }else if(!/^J[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{5}$/.test(invite.value)){
      notify('请输入 J 开头的六位房间码或六位数字房号。');invite.focus();
    }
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
    row.append(node('strong','',games[r.game]?.title+(r.arena?r.game==='taikyoku'?' · 双机擂台':' · 策略赛':'')),node('span','',r.code),node('span','muted',r.count+' / '+r.size+' 人'),btn('加入','outline',()=>openForm('',r.code)));
    area.append(row);
  }
}
const party=el('party-size');
for(let n=2;n<=Math.max(...Object.values(games).map(g=>g.seats[1]));n++){
  const o=node('option','',n+' 人');o.value=String(n);party.append(o);
}
party.onchange=()=>renderShelf();
function renderShelf(){
  el('shelf').replaceChildren();
  el('shelf').classList.toggle('all-games',selected==='全部');
  for(const [id,info] of Object.entries(games)){
    if(selected!=='全部'&&info.category!==selected)continue;
    if(+party.value&&(+party.value<info.seats[0]||+party.value>info.seats[1]))continue;
    if(id==='taikyoku'){
      const card=node('div','game-card'),art=node('div','card-cover'),title=node('div','card-name'),actions=node('div','ty-pair');
      card.dataset.game=id;cover(art,id);
      title.append(node('h3','',info.title),node('small','','1–2 人 · 36 路'));
      for(const solo of [true,false]){
        const mode=btn(solo?'人机对战':'双人联机',solo?'ty-solo':'ty-friends',()=>openForm(id,'',solo));
        mode.dataset.testid=solo?'open-taikyoku-ai':'open-taikyoku';
        mode.dataset.game=id;mode.disabled=!gamesOnline.includes(id);
        actions.append(mode);
      }
      const duel=btn('双机擂台 · AI 对 AI','ty-arena',()=>openForm(id,'',false,true));
      duel.dataset.testid='open-taikyoku-arena';duel.dataset.game=id;duel.disabled=!gamesOnline.includes(id);
      actions.append(duel);
      card.append(art,title,actions);el('shelf').append(card);continue;
    }
    const b=id==='freekill'?node('a','game-card'):btn('','game-card',()=>openForm(id));
    if(id==='freekill')b.href='/freekill'+(+party.value?'#seats-'+party.value:'');
    else b.disabled=!gamesOnline.includes(id);
    b.dataset.testid=(id==='harbor'?'shelf-':'open-')+id;b.dataset.game=id;
    const art=node('div','card-cover');cover(art,id);
    const rank=info.rank;
    art.append(node('span','card-tag',info.options?.arena?'双机策略赛 · 可选':rank?'BGG  #'+rank:info.tag));
    const name=node('div','card-name');name.append(node('h3','',info.title),node('small','',seatCount(info.seats)));
    b.append(art,name,node('p','',info.description));
    el('shelf').append(b);
  }
  if(!el('shelf').childElementCount)el('shelf').append(btn('没有匹配的游戏，清除筛选','outline',()=>{
    party.value='0';el('filter').firstElementChild.click();party.focus();
  }));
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
