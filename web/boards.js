// SPDX-License-Identifier: GPL-3.0-or-later
// Server state is the sole rules authority. Local selection and aiming are disposable.
import {discView} from './discs.js';
const el=(t,c='',v='')=>{const n=document.createElement(t);n.className=c;n.textContent=v;return n;};
const box=(c,...kids)=>{const n=el('div',c);n.append(...kids);return n;};
const button=(label,fn,c='tb-btn',test='')=>{
  const n=el('button',c,label);n.type='button';n.onclick=fn;if(test)n.dataset.testid=test;return n;
};
const stat=(caption,value)=>box('tb-stat',el('span','',caption),el('strong','',value));
const cache=new WeakMap();
const names=['','黑','白'];
const types={k:'王',q:'后',b:'象',r:'车',n:'马',p:'兵'};
const faces={k:'♚',q:'♛',b:'♝',r:'♜',n:'♞',p:'♟'};
const white=k=>k===k.toUpperCase();

function detail(game,p,id){
  if(game==='chess')return (id===1?'白方':'黑方')+'　吃子 '+p.captured[id-1].length;
  if(game==='go')return names[id]+'方　提子 '+p.captures[id-1];
  if(game==='crokinole')return (id===1?'蓝':'红')+'方　赛点 '+p.points[id-1]+' · 余 '+p.remaining[id-1]+' 枚';
  return p.counts[id]?'剩余 '+p.counts[id]+' 颗':'已出局';
}
function layout(root,state,p,send){
  const group=box('tb-players');
  for(const m of state.players){
    const item=box('tb-person seat-'+m.id+(m.id===p.turn&&!p.over?' current':'')+(m.id===p.winner?' champion':''));
    item.append(el('b','tb-icon',m.id),box('tb-who',el('strong','',m.name+(state.me===m.id?' · 我':'')),
      el('span','',m.online?detail(state.game,p,m.id):'等待重连')));group.append(item);
  }
  const left=box('tb-left',group),center=box('tb-center'),right=box('tb-right');
  const focus=state.players.find(m=>m.id===(p.over?p.winner:p.turn))?.name;
  const now=el('h2','tb-focus',p.over?(focus?focus+' 获胜':'双方平局'):p.review?'共同点目':p.turn===state.me?'轮到你了':(focus||'对方')+' 行动中');
  if(p.over){now.dataset.testid='game-result';now.classList.add('end');}
  else if(p.turn===state.me)now.classList.add('your-turn');
  const message=el('div','tb-message',p.message||'');message.role='status';
  const controls=box('tb-commands'),foot=box('tb-foot');
  right.append(box('tb-summary',now,message),controls);
  if(state.game!=='crokinole'){
    const log=el('ol','tb-log');
    for(const row of p.history.slice().reverse())log.append(el('li','',row));
    if(!p.history.length)log.append(el('li','quiet','等待第一手'));
    right.append(box('tb-history',el('h3','',state.game==='liarsdice'?'叫数记录':'最近着手'),log));
  }
  if(!p.over&&state.game!=='liarsdice'){
    const quit=button('认输',()=>{quit.hidden=true;ask.hidden=false;},'tb-quiet','forfeit');
    const ask=box('tb-confirm',el('span','','确认认输？'),button('确认',()=>send({op:'resign'}),'tb-danger','forfeit-confirm'),
      button('取消',()=>{quit.hidden=false;ask.hidden=true;},'tb-quiet'));
    ask.hidden=true;foot.append(quit,ask);
  }
  right.append(foot);root.replaceChildren(left,center,right);
  return {left,center,right,controls,foot,message,button,box,el,stat};
}

function chessView({left,center,controls,message},state,p,s,send){
  const own=state.me===p.turn&&!p.over;
  const board=box('tb-checker'),rot=(state.me===2)!==!!s.flip;
  const spots={};
  const hint=el('small','tb-sub');
  const promo=box('tb-promote');
  function redraw(){
    for(const [sq,b] of Object.entries(spots)){
      b.classList.toggle('chosen',s.from===sq);
      b.classList.toggle('possible',p.legal.some(m=>s.from===m.slice(0,2)&&sq===m.slice(2,4)));
    }
    hint.textContent=own?(s.from?'已选择 '+s.from.toUpperCase()+'，点亮处可走':'点选棋子查看合法落点'):'';
  }
  function click(sq){
    if(!own)return;
    promo.replaceChildren();
    if(s.from===sq){s.from=null;redraw();return;}
    const moves=p.legal.filter(m=>s.from&&m.startsWith(s.from+sq));
    if(moves.length===1){
      s.from=null;send({op:'move',uci:moves[0]});
    }else if(moves.length>1){
      promo.append(el('b','','升变为'));
      for(const m of moves)promo.append(button(faces[m[4]]+' '+types[m[4]],()=>{s.from=null;send({op:'move',uci:m});},'tb-btn','promote-'+m[4]));
    }else{
      s.from=p.legal.some(m=>m.startsWith(sq))?sq:null;
      redraw();
    }
  }
  for(let i=0;i<64;i++){
    const x=rot?7-i%8:i%8,y=rot?Math.floor(i/8):7-Math.floor(i/8);
    const name='abcdefgh'[x]+(y+1);
    const b=button('',()=>click(name),'tb-square '+((x+y)%2?'ivory':'moss'));
    b.dataset.square=name;
    if(p.last&&(name===p.last.slice(0,2)||name===p.last.slice(2,4)))b.classList.add('last');
    if(p.check===name)b.classList.add('alarm');
    const piece=p.pieces[name],key=piece?.toLowerCase();
    if(piece){
      b.append(el('span','tb-man '+(white(piece)?'white':'black'),faces[key]));b.classList.add('occupied');
    }
    b.setAttribute('aria-label',name+(piece?' '+(white(piece)?'白':'黑')+types[key]:' 空格'));
    if(i%8===0)b.append(el('small','sq-y',String(y+1)));
    if(i>=56)b.append(el('small','sq-x',name[0]));
    spots[name]=b;board.append(b);
  }
  center.append(box('chess-frame',board));
  left.append(box('tb-stats',stat('回合',Math.floor(p.ply/2)+1),stat('手数',p.ply)));
  const captures=box('tb-captures');
  for(const [i,list] of p.captured.entries())captures.append(box('captured-row',el('span','',i===0?'白方吃子':'黑方吃子'),el('b','',list.map(k=>faces[k.toLowerCase()]).join('')||'—')));
  left.append(captures);
  controls.append(hint,promo,button('旋转棋盘',()=>{s.flip=!s.flip;s.from=null;s.redraw();},'tb-quiet','rotate'));
  if(!p.over){
    if(p.claim)controls.append(button('申请和棋',()=>send({op:'claim'}),'tb-btn main','claim'));
    if(!p.offer)controls.append(button('提和',()=>send({op:'offer'}),'tb-btn','offer'));
    else if(p.offer!==state.me){
      message.textContent='对方向你提和';
      controls.append(button('接受和棋',()=>send({op:'accept'}),'tb-btn main','accept'),button('拒绝',()=>send({op:'decline'}),'tb-btn','decline'));
    }else controls.append(el('small','tb-sub','已提出和棋'));
  }
  redraw();
}

function goView({left,center,controls},state,p,s,send){
  const n=p.size, own=p.turn===state.me&&!p.over;
  const board=box('go-grid size-'+n);
  board.style.setProperty('--n',n);
  const letters='ABCDEFGHJKLMNOPQRST',stars=n===9?[2,6]:n===13?[3,9]:[3,9,15];
  for(let i=0;i<n*n;i++){
    const y=Math.floor(i/n),x=i%n,c=p.board[i], label=letters[x]+(n-y);
    const b=button('',()=>{
      if(!p.over&&p.review&&c)send({op:'mark',i});
      else if(own&&!p.review&&!c)send({op:'place',i});
    },'go-point');
    b.dataset.point=String(i); b.setAttribute('aria-label',label+(c?' '+names[c]+'子':' 空位'));
    if(!x)b.classList.add('west');if(x===n-1)b.classList.add('east');
    if(!y)b.classList.add('north');if(y===n-1)b.classList.add('south');
    if((stars.includes(x)&&stars.includes(y))||(x===y&&x===((n-1)/2)))b.append(el('i','go-star'));
    if(c){
      const stone=el('span','go-stone player-'+c);
      if(i===p.last)stone.classList.add('last');
      if(p.dead.includes(i))stone.classList.add('dead');
      b.append(stone);
    }else if(own&&!p.review)b.classList.add('free','place-'+state.me);
    if(p.area?.[i])b.append(el('span','go-area area-'+p.area[i]));
    if(!p.review&&!own||p.over)b.tabIndex=-1;
    board.append(b);
  }
  center.append(box('go-frame',board));
  left.append(box('tb-stats',stat('路数',n+' × '+n),stat('手数',p.ply)));
  left.append(el('p','tb-note','全局同形禁入 · 面积计分 · 白贴 '+p.komi+' 目'));
  if(p.review){
    left.append(box('tb-stats score',stat('黑方',p.score[0]),stat('白方',p.score[1])));
    if(!p.over){
      const accept=button(p.accepted.includes(state.me)?'等待对方确认':'确认点目',()=>send({op:'accept'}),'tb-btn main','score');
      accept.disabled=p.accepted.includes(state.me);
      controls.append(el('small','tb-sub','点选棋块标记死子，双方确认后结算。'),accept,button('续弈',()=>send({op:'resume'}),'tb-btn','continue'));
    }
  }else if(!p.over){
    const pass=button(p.passes?'停手并点目':'停一手',()=>send({op:'pass'}),'tb-btn main','pass');
    pass.disabled=!own;controls.append(pass);
  }
}

function die(c,mini=false){
  const n=el('span','cup-die die-'+c+(mini?' tiny':''));
  n.setAttribute('aria-label',c+' 点');
  for(const i of [[],[5],[1,9],[1,5,9],[1,3,7,9],[1,3,5,7,9],[1,3,4,6,7,9]][c]){
    const pip=el('i');pip.style.gridArea=(Math.floor((i-1)/3)+1)+' / '+((i-1)%3+1);n.append(pip);
  }return n;
}
function diceView({center,controls,message},state,p,s,send){
  const mine=state.me===p.turn&&!p.over;
  const total=Object.values(p.counts).reduce((a,b)=>a+b,0);
  const name=id=>state.players.find(m=>m.id===id)?.name;
  const reveal=p.last;
  const layout=box('dice-table');
  layout.append(el('small','dice-round','第 '+p.round+' 轮　·　'+(p.over?'终局':'全桌 '+total+' 颗')));
  const cap=p.over?'最后一次开盅':p.bid?(name(p.bid.by)+' 叫数'):'新一轮 · 首家叫数';
  const podium=box('dice-core',el('span','',cap));
  if(p.bid)podium.append(box('bid-show',el('strong','',p.bid.count+' 个'),die(p.bid.face)));
  else podium.append(el('strong','',name(p.turn)+' 先叫'));
  layout.append(podium);
  if(reveal){
    const detail=box('dice-reveal',el('p','',name(reveal.by)+' 开盅，实有 '+reveal.actual+' 个 '+reveal.bid.face+' 点。'+name(reveal.loser)+' 失去一骰。'));
    const lines=box('past-cups');
    for(const m of state.players){
      const list=reveal.dice[m.id];
      if(list.length)lines.append(box('past-row',el('span','',m.name),...list.map(c=>die(c,true))));
    }
    if(p.over)detail.append(lines);
    else{
      const view=el('details');view.append(el('summary','','查看上一轮明骰'),lines);detail.append(view);
    }
    layout.append(detail);
  }
  if(!p.over){
    const title=el('span','cup-title',p.cup.length?'我的暗骰　·　仅自己可见':'你已出局，可留在桌边观战');
    const cup=box('dice-cup',...p.cup.map(c=>die(c)));
    cup.dataset.testid='cup';layout.append(box('my-cup',title,cup));
  }
  center.append(layout);
  message.textContent=p.over?'最后一名仍持骰的玩家胜出':p.bid?'加叫数量或同数量提高点数':'1 点只按 1 点计算';
  if(!mine)return;
  const min=p.bid?p.bid.count+Number(p.bid.face===6):1;
  let count=min,face=p.bid&&count===p.bid.count?p.bid.face+1:1;
  if(min<=total){
    const qty=el('strong','',String(count)), faces=box('face-row');
    const submit=button('叫数',()=>send({op:'bid',count,face}),'tb-btn main','bid');
    const update=()=>{
      qty.textContent=count+' 个';minus.disabled=count<=min;plus.disabled=count>=total;
      if(p.bid&&count===p.bid.count&&face<=p.bid.face)face=p.bid.face+1;
      for(const b of faces.children){b.disabled=!!p.bid&&count===p.bid.count&&+b.dataset.face<=p.bid.face;b.setAttribute('aria-pressed',String(+b.dataset.face===face));}
      submit.textContent='叫 '+count+' 个 '+face+' 点';
    };
    const minus=button('−',()=>{count--;update();},'tb-btn','less'),plus=button('+',()=>{count++;update();},'tb-btn','more');
    for(let i=1;i<=6;i++){
      const b=button('',()=>{face=i;update();},'die-pick');b.append(die(i,true));b.dataset.face=i;
      b.setAttribute('aria-label',i+' 点');faces.append(b);
    }
    update();controls.append(box('counter',minus,qty,plus),faces,submit);
  }
  if(p.bid)controls.append(button('开盅',()=>send({op:'call'}),'tb-btn','call'));
}
const adapters={chess:chessView,go:goView,liarsdice:diceView,crokinole:discView};
export function render(root,state,send){
  const s=cache.get(root)||{};
  if(s.position?.ply!==state.position.ply)s.from=null;
  s.redraw=()=>render(root,state,send);
  s.position=state.position;
  cache.set(root,s);
  root.classList.add('tb');
  adapters[state.game](layout(root,state,state.position,send),state,state.position,s,send);
}
