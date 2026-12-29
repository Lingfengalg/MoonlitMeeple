// SPDX-License-Identifier: GPL-3.0-or-later
// Fixed point numbers, with each viewer bearing off towards their lower right.
const BAR=0, OFF=25;
const labels={single:'单胜',gammon:'双胜',backgammon:'三胜'};
const color=id=>id===1?'白':'黑';
const place=i=>i===BAR?'杠':i===OFF?'收子':i+' 点';
const name=(s,id)=>s.players.find(p=>p.id===id)?.name??'';
const point=(me,n)=>me===1?n:25-n;
const tone=id=>id===1?'bg-ivory':'bg-ink';
const pips=[[],[4],[0,8],[0,4,8],[0,2,6,8],[0,2,4,6,8],[0,2,3,5,6,8]];

function el(tag,cls,text=''){
  const n=document.createElement(tag);
  n.className='bg-'+cls;n.textContent=text;
  return n;
}
const block=(cls,text)=>el('div',cls,text);
const span=(cls,text)=>el('span',cls,text);
const test=(n,id)=>{n.dataset.testid='bg-'+id;return n;};
function btn(id,cls,text,fn){
  const b=test(el('button',cls,text),id);
  b.type='button';b.onclick=fn;return b;
}
function die(n,id){
  const d=span('die '+tone(id));
  d.setAttribute('role','img');d.setAttribute('aria-label',n+' 点骰子');
  for(const i of pips[n]){
    const pin=el('i','pin');
    pin.style.gridArea=(Math.floor(i/3)+1)+' / '+(i%3+1);
    d.append(pin);
  }
  return d;
}
function checker(id,label=''){
  const disc=span('disc '+tone(id),label);
  disc.setAttribute('aria-hidden','true');
  return disc;
}
function dice(p,animate){
  const row=block('dice'+(animate?' bg-cast':''));
  const pair=p.rolled, remaining=p.dice.slice();
  const all=pair[0]===pair[1]?[...pair,...pair]:pair;
  for(const [i,value] of all.entries()){
    const d=die(value,p.round===1?i+1:p.rollBy);
    const index=remaining.indexOf(value);
    if(index<0)d.classList.add('bg-spent');
    else remaining.splice(index,1);
    row.append(d);
  }
  return row;
}
function player(s,id){
  const p=s.position,person=s.players.find(r=>r.id===id);
  const line=block('player'+((p.over?p.winner:p.turn)===id?' bg-active':''));
  const nick=el('b','nick',person.name);nick.title=person.name;
  const whose=!person.online?'重连中':id===s.me?'我':person.bot?'陪练':'对手';
  const stats=block('stats');
  for(const [label,n] of [['步点',p.pips[id-1]],['杠上',p.bar[id-1]],['已收',p.off[id-1]]]){
    const stat=span('stat',label);
    stat.append(el('b','',n));
    stats.append(stat);
  }
  line.append(checker(id),nick,span('whose',whose),stats);
  return line;
}

function describe(action){
  const {op,player,src,dst,hit,skipped,pair}=action;
  let text=color(player)+'方 ';
  if(op==='roll')text+='掷出 '+pair.join('、');
  else text+=place(src)+' → '+place(dst)+(hit?' · 吃子':'');
  if(skipped?.length)text+=' · 余骰无着';
  return text;
}
function history(p){
  const ledger=block('ledger');
  ledger.append(el('h3','history-head','最近行动'));
  for(const m of [...p.history].reverse()){
    const row=block('event');
    const note=m.op==='roll'&&p.round===1?'开局各掷一骰，'+color(p.rollBy)+'方先走':describe(m);
    row.append(span('small-dot '+tone(m.player)),span('note',note));
    ledger.append(row);
  }
  return ledger;
}

function board(s,select,changed){
  const p=s.position,me=s.me,opp=3-me;
  const area=test(block('board'),'board');
  area.setAttribute('aria-label','双陆棋盘');
  const points=new Map();
  function quadrant(start,step,where){
    const q=block('quarter bg-'+where);
    for(let j=0;j<6;j++){
      const i=point(me,start+j*step),v=p.board[i-1],count=Math.abs(v),id=v>0?1:2;
      const b=btn('point-'+i,'point','',()=>select(i));
      b.dataset.count=String(count);
      b.setAttribute('aria-label',i+' 点，'+(count?color(id)+'子 '+count+' 枚':'空点'));
      const stack=span('stack');
      for(let k=0;k<Math.min(count,5);k++){
        const d=checker(id,k===4&&count>5?count:'');
        if(changed&&i===p.last?.dst&&k===Math.min(4,count-1))d.classList.add('bg-land');
        stack.append(d);
      }
      b.append(span('triangle'),span('point-label',i),stack,span('target-mark'));
      q.append(b);points.set(i,b);
    }
    area.append(q);
  }
  quadrant(13,1,'nw');quadrant(19,1,'ne');
  quadrant(12,-1,'sw');quadrant(6,-1,'se');
  const bar=block('bar');
  for(const id of [opp,me]){
    const n=p.bar[id-1],b=btn('bar-'+id,'bar-seat','',()=>select(BAR));
    b.setAttribute('aria-label',color(id)+'方杠上 '+n+' 枚');
    b.dataset.count=String(n);b.disabled=true;
    if(n)b.append(checker(id,n));
    else b.append(span('empty-bar','杠'));
    if(id===me)points.set(BAR,b);
    bar.append(b);
  }
  const cast=dice(p,changed&&p.last?.op==='roll');
  const status=block('lane',p.over?'已结算':'第 '+p.round+' 回合');
  area.append(bar,cast,status);
  return {area,points};
}

const prior=new WeakMap();
export function render(root,s,send){
  const p=s.position,me=s.me,mine=p.turn===me,previous=prior.get(root);
  const changed=!previous||previous.moves!==p.moves||previous.phase!==p.phase||previous.round!==p.round;
  const layout=block('layout'),table=block('table'),sidebar=block('sidebar');
  let selected=mine&&p.bar[me-1]&&p.phase==='move'?BAR:null;
  const {area,points}=board(s,select,changed);
  table.append(player(s,3-me),area,player(s,me));
  const controller=block('control'),header=block('head');
  const title=el('h2','title');
  title.setAttribute('role','status');
  const clear=btn('clear','clear','重选',()=>{selected=null;preview();});
  header.append(title,clear);
  const message=el('p','hint');
  const actions=block('choices');
  const recent=block('recent',p.round===1&&p.moves===0?
    '开局白 '+p.opening[0]+' 点，黑 '+p.opening[1]+' 点，'+color(p.turn)+'方先走':describe(p.last));
  controller.append(header,message,actions,recent);
  sidebar.append(controller,history(p));
  layout.append(table,sidebar);
  root.replaceChildren(layout);
  root.dataset.revision=String(s.revision);
  prior.set(root,p);

  function dispatch(action){
    if(send(action)!==false){
      for(const b of layout.querySelectorAll('button'))b.disabled=true;
    }
  }
  function move(m){dispatch({op:'move',src:m.src,die:m.die});}
  function select(i){
    const landing=p.legal.find(m=>m.src===selected&&m.dst===i);
    if(landing){move(landing);return;}
    if(p.legal.some(m=>m.src===i)){
      selected=i;
      preview();
    }
  }
  function preview(){
    actions.replaceChildren();
    const choices=p.legal.filter(m=>m.src===selected);
    for(const [i,b] of points){
      const possible=p.legal.some(m=>m.src===i),dest=choices.find(m=>m.dst===i);
      b.disabled=!possible&&!dest;
      b.classList.toggle('bg-source',possible);
      b.classList.toggle('bg-selected',selected===i);
      b.classList.toggle('bg-dest',!!dest);
      b.setAttribute('aria-pressed',String(selected===i));
      const marker=b.querySelector('.bg-target-mark');
      if(marker)marker.textContent=dest?String(dest.die):'';
      if(dest)b.title='用 '+dest.die+' 点走到 '+place(i)+(dest.hit?'并吃子':'');
      else if(possible)b.title='选取'+place(i)+'的棋子';
      else b.removeAttribute('title');
    }
    clear.hidden=selected===null||selected===BAR;
    if(p.over){
      title.dataset.testid='bg-result';
      title.textContent=name(s,p.winner)+' 获胜';
      message.textContent='率先收齐 15 枚棋子';
      actions.append(el('strong','score',labels[p.result.kind]+' · '+p.result.points+' 分'));
    }else if(!mine){
      title.textContent=name(s,p.turn)+(p.phase==='roll'?' 准备掷骰':' 正在走棋');
      message.textContent='你执'+color(me)+'子，向右下方收子';
    }else if(p.phase==='roll'){
      title.textContent='轮到你掷骰';
      message.textContent=p.last.skipped?'余下骰子无合法走法，已换手。':'一次掷两骰，两骰同点可走四步。';
      actions.append(btn('roll','roll','掷骰',()=>dispatch({op:'roll'})));
    }else if(selected===null){
      title.textContent='轮到你走棋';
      message.textContent='选择亮起的起点，再点落点或走法。';
      actions.append(span('available','可用点数　'+p.dice.join(' · ')));
    }else{
      title.textContent=selected===BAR?'先从杠上回场':'从 '+place(selected)+' 出发';
      message.textContent='选择下方走法，或点棋盘上的金色落点。';
      for(const m of choices){
        const b=btn('play-'+m.die,'go','',()=>move(m));
        b.append(die(m.die,me),span('where',m.dst===OFF?'收子':place(m.dst)+(m.hit?' · 吃子':'')));
        b.setAttribute('aria-label',m.die+' 点骰子，'+place(m.dst)+(m.hit?'，吃子':''));
        actions.append(b);
      }
    }
  }
  preview();
}
