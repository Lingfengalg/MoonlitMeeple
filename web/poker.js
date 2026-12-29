// SPDX-License-Identifier: GPL-3.0-or-later
// The table only paints the server's per-seat view. No deck or client-side adjudication.
const street = {preflop:'翻牌前', flop:'翻牌', turn:'转牌', river:'河牌'};
const suit = {c:'♣',d:'♦',h:'♥',s:'♠'}, suitName = {c:'梅花',d:'方块',h:'红桃',s:'黑桃'};
const two = n => String(n).padStart(2,'0');
const delta = n => n > 0 ? '+' + n : String(n);
const name = (s,id) => s.players.find(p => p.id === Number(id))?.name || '座位 ' + id;
const winners = (s,ids) => ids.map(id => name(s,id)).join('、');
function el(tag,cls='',str=''){
  const n=document.createElement(tag);
  if(cls)n.className=cls;
  n.textContent=str;
  return n;
}
const box=(cls,str) => el('div','pk-'+cls,str);
const span=(cls,str) => el('span','pk-'+cls,str);
const test=(n,id)=>{n.dataset.testid='pk-'+id;return n;};
function button(id,title,cls,fn){
  const b=test(el('button','pk-btn pk-'+cls,title),id);
  b.type='button';
  b.onclick=fn;
  return b;
}
function pile(){
  const stack=span('pile');
  stack.setAttribute('aria-hidden','true');
  for(let i=0;i<3;i++)stack.append(el('i'));
  return stack;
}

// A real pip layout, scaled from each card's own inline width.
const pipLayout = {
  2:[[50,14],[50,86]],3:[[50,14],[50,50],[50,86]],
  4:[[21,14],[79,14],[21,86],[79,86]]
};
pipLayout[5]=[...pipLayout[4],[50,50]];
pipLayout[6]=[...pipLayout[4],[21,50],[79,50]];
pipLayout[7]=[...pipLayout[6],[50,32]];
pipLayout[8]=[...pipLayout[7],[50,68]];
pipLayout[9]=[...pipLayout[4],[21,38],[79,38],[21,62],[79,62],[50,50]];
pipLayout[10]=[...pipLayout[9].slice(0,8),[50,26],[50,74]];
function card(code, fresh=false){
  const n=span('card'+(fresh?' pk-deal':''));
  n.setAttribute('role','img');
  if(!code){
    n.classList.add('pk-back');
    n.setAttribute('aria-label','暗牌');
    n.append(el('i','','✦'));
    return n;
  }
  const mark=suit[code[1]], rank=code[0]==='T'?'10':code[0];
  n.classList.add('pk-face');
  if('hd'.includes(code[1])) n.classList.add('pk-red');
  n.setAttribute('aria-label',suitName[code[1]]+rank);
  const index=span('index',rank);
  index.append(el('i','',mark));
  const center=span('pips');
  if(pipLayout[rank]){
    for(const [x,y] of pipLayout[rank]){
      const p=el('i','',mark);
      p.style.left=x+'%';p.style.top=y+'%';
      if(y>50)p.className='pk-invert';
      center.append(p);
    }
  }else{
    center.classList.add(rank==='A'?'pk-ace':'pk-court');
    center.append(el('b','',mark));
    if(rank!=='A')center.append(el('em','',rank));
  }
  n.append(index,center,index.cloneNode(true));
  return n;
}

// Seat 0 is always the viewer. The rest follow clockwise from the viewer's left.
const layout={
  2:[[50,84],[50,15]],
  3:[[50,84],[25,19],[75,19]],
  4:[[50,84],[12,52],[50,15],[88,52]],
  5:[[50,84],[13,69],[25,17],[75,17],[87,69]],
  6:[[50,84],[13,70],[13,28],[50,13],[87,28],[87,70]]
};
function seat(s,row,slot,previous){
  const p=s.position,id=row.id, member=s.players.find(m=>m.id===id);
  const self=slot===0, live=row.inHand&&!row.folded;
  const active=p.turn===id&&p.phase==='betting';
  const winner=p.result?.pots.some(pot=>pot.winners.includes(id));
  const n=test(box('seat'),'seat-'+id);
  n.dataset.slot=slot;
  n.classList.toggle('pk-self',self);
  n.classList.toggle('pk-active',active);
  n.classList.toggle('pk-won',!!winner);
  n.classList.toggle('pk-out',!live);
  const [x,y]=layout[p.players.length][slot];
  n.style.setProperty('--pk-x',x+'%');
  n.style.setProperty('--pk-y',y+'%');
  const fan=box('fan');
  const old=previous?.players.find(r=>r.id===id);
  const fresh=previous?.hand!==p.hand||(!old?.shown&&row.shown&&!self);
  if(row.cards.length)fan.append(...row.cards.map(code=>card(code,fresh)));
  else if(live)fan.append(card(null,fresh),card(null,fresh));
  const plate=box('plate'), line=box('line');
  const nickname=span('name',member.name);
  nickname.title=member.name;
  const token=span('number',id);
  token.title='第 '+id+' 位';
  line.append(token,nickname);
  if(self)line.append(span('me','我'));
  const chips=box('points');
  chips.append(span('disc'),el('b','',row.stack));
  if(p.result){
    const diff=p.result.delta[id];
    chips.append(span(diff<0?'minus':'plus',delta(diff)));
  }
  plate.append(line,chips);
  const role=box('role');
  if(id===p.dealer)role.append(span('dealer','D'));
  if(id===p.sb||id===p.bb)role.append(span('blind',id===p.sb?'小盲':'大盲'));
  if(role.childElementCount)plate.append(role);
  let status=active?'思考中':row.last?.word || '';
  if(active&&self)status='轮到你';
  if(row.allin)status='已全下';
  if(row.folded)status='已弃牌';
  if(!row.inHand)status='已出局';
  if(!member.online)status='重连中';
  if(row.shown)status=row.rank;
  else if(winner)status='赢得底池';
  else if(self&&row.rank&&live&&!active&&!p.result)status=row.rank;
  if(status)plate.append(span('status',status));
  if(!p.result&&row.streetBet>0&&live){
    const bet=span('bet',row.streetBet);
    bet.prepend(span('disc'));
    if(old?.streetBet!==row.streetBet||previous?.street!==p.street)bet.classList.add('pk-new-bet');
    plate.append(bet);
  }
  n.append(fan,plate);
  return n;
}

function center(s,previous){
  const p=s.position, mid=box('mid'), value=test(box('pot'),'pot');
  value.append(pile(),span('pool-label',p.result?'已分配':'底池'),el('strong','',p.result?.total??p.pot));
  const board=test(box('board'),'board');
  board.setAttribute('aria-label','公共牌');
  for(let i=0;i<5;i++){
    const c=p.board[i];
    if(c){
      const n=card(c,previous?.hand!==p.hand||previous?.board[i]!==c);
      n.style.animationDelay=Math.min(i,2)*55+'ms';
      board.append(n);
    }else{
      const n=span('blank',i<3?'✦':i===3?'Ⅳ':'Ⅴ');
      n.setAttribute('aria-hidden','true');
      board.append(n);
    }
  }
  const steps=box('steps');
  for(const [key,word] of Object.entries(street)){
    const stage=span('step',word);
    if(key===p.street)stage.setAttribute('aria-current','step');
    steps.append(stage);
  }
  mid.append(value,board,steps);
  return mid;
}

function head(s,open){
  const p=s.position,top=box('top'), progress=box('progress');
  progress.append(span('counter','第 '+two(p.hand)+' 手'),span('limit',' / '+two(p.limit)));
  const bars=box('bars');
  for(let i=1;i<=p.limit;i++)bars.append(el('i',i<=p.hand?'pk-lit':''));
  progress.append(bars);
  top.append(progress,span('stakes','盲注  '+p.small+' / '+p.big),span('free','虚拟积分'));
  const details=button('ledger','牌谱','open',open);
  details.setAttribute('aria-label','查看本局牌谱与排名');
  top.append(details);
  return top;
}

function settlement(s,r){
  const div=box('settlement');
  div.append(el('strong','',r.showdown?'摊牌分池':'无人跟注'));
  r.pots.forEach((pot,i)=>{
    const group=box('distribution');
    group.append(span('pool-name',(i?'边池 '+i:'主池')+' · '+pot.amount));
    for(const pid of pot.winners){
      const line=box('award');
      line.append(span('nick',name(s,pid)),span('plus','+'+pot.awards[pid]));
      group.append(line);
    }
    if(r.showdown)group.append(el('small','',pot.label));
    div.append(group);
  });
  for(const [pid,v] of Object.entries(r.refund))div.append(el('small','',name(s,pid)+' 收回未跟注的 '+v+' 分'));
  return div;
}

function ledger(s,close){
  const p=s.position, dock=el('aside','pk-ledger'), body=box('book');
  dock.setAttribute('aria-label','本局牌谱');
  const title=box('section-head');
  title.append(el('h2','',p.over?'最终排名':'本局排名'));
  if(close)title.append(button('close','收起','close',close));
  body.append(title);
  const board=test(box('ranks'),close?'dialog-ranks':'ranks');
  let rank=0,last=null;
  [...p.players].sort((a,b)=>b.stack-a.stack).forEach((row,i)=>{
    if(row.stack!==last)rank=i+1;
    last=row.stack;
    const line=box('rank'+(row.id===s.me?' pk-mine':''));
    line.append(span('order',two(rank)), span('nick',name(s,row.id)),
      span('badge',row.id===s.me?'我':s.players.find(m=>m.id===row.id).bot?'陪练':''),
      el('b','',row.stack));
    board.append(line);
  });
  body.append(board);
  if(p.result)body.append(settlement(s,p.result));
  const log=box('log'),caption=box('section-head');
  caption.append(el('h2','','行动记录'),span('muted','第 '+two(p.hand)+' 手'));
  body.append(caption);
  let lastStreet='';
  for(const move of [...p.actions].reverse()){
    if(move.street!==lastStreet){log.append(el('h3','',street[move.street]));lastStreet=move.street;}
    const row=box('move');
    row.append(span('nick',name(s,move.player)),span('verb',move.word),
      el('b','',move.amount||''));
    log.append(row);
  }
  body.append(log);
  if(p.history.length){
    body.append(el('h2','','往手结算'));
    for(const r of [...p.history].reverse()){
      const item=el('details','pk-summary');
      item.append(el('summary','','第 '+two(r.hand)+' 手　我的净分 '+delta(r.delta[s.me])),settlement(s,r));
      body.append(item);
    }
  }
  dock.append(body);
  return dock;
}

function controls(s,send,open,reset){
  const p=s.position, a=p.legal, mine=p.players.find(row=>row.id===s.me), footer=box('controls');
  const note=box('note'), buttons=box('buttons');
  const choose=(op,amount)=>{
    const action=amount===undefined?{op}:{op,to:amount};
    if(send(action)!==false){
      for(const b of footer.querySelectorAll('button,input'))b.disabled=true;
    }
  };
  note.setAttribute('role','status');
  if(p.result){
    const result=p.result, diff=result.delta[s.me], summary=test(box('summary-line'),'result');
    const mains=result.pots[0];
    const headline=p.over?winners(s,p.winners)+(p.winners.length>1?' 并列第一':' 获胜'):
      (mains?winners(s,mains.winners)+' 赢得'+(result.pots.length>1?'主池':'底池'):'本手结束');
    const heading=el('strong','',headline);
    heading.title=headline;
    const reason=result.showdown?mains?.label:'其余玩家弃牌';
    summary.append(heading,span('reason',(p.over?'终局 · ':'')+(reason||'')+
      (result.pots.length>1?' · '+(result.pots.length-1)+' 个边池':'')+'　我的净分 '+delta(diff)));
    const group=box('resolution');
    group.append(summary,button('details','分池明细','secondary',open));
    if(a.next)group.append(button('next','下一手','primary',()=>choose('next')));
    else if(!p.over)group.append(span('waiting','等待发牌'));
    footer.append(group);
    return footer;
  }

  if(p.turn!==s.me){
    const wait=box('wait');
    let message=mine.folded?'本手已弃牌':!mine.inHand?'你已出局':mine.allin?'已全下':'等待行动';
    wait.append(span('pulse'),el('strong','',name(s,p.turn)+' 正在思考'),span('muted',message));
    if(mine.rank&&mine.inHand&&!mine.folded)wait.append(span('info',mine.rank));
    footer.append(wait);
    return footer;
  }

  function allInConfirmation(){
    const line=box('approval');
    line.append(span('explain','确认投入剩余 '+mine.stack+' 分？'),
      button('cancel','取消','secondary',reset),
      button('confirm-allin','确认全下','danger',()=>choose('allin')));
    footer.replaceChildren(line);
    line.querySelector('button').focus({preventScroll:true});
  }

  function raiseEditor(){
    const wrap=box('editor'), presets=box('presets'), step=box('slider'), amount=test(el('input','pk-value'),'amount');
    const range=test(el('input','pk-range'),'range');
    const submit=button('confirm-raise','确认加注','primary',()=>{
      const value=Number(amount.value);
      if(value===a.max)allInConfirmation();
      else if(amount.checkValidity())choose('raise',value);
    });
    amount.type='number';range.type='range';
    amount.inputMode='numeric';amount.required=true;
    for(const input of [range,amount]){
      input.min=String(a.min);input.max=String(a.max);input.step='1';
      input.setAttribute('aria-label','本轮加至总分');
    }
    function update(value,keep=false){
      if(!keep)amount.value=String(Math.min(a.max,Math.max(a.min,value)));
      const n=Number(amount.value);
      const valid=amount.checkValidity()&&Number.isInteger(n);
      if(valid)range.value=String(n);
      submit.disabled=!valid;
      submit.textContent=!valid?'区间 '+a.min+'–'+a.max:n===a.max?'全下 '+mine.stack:(p.target?'加至 ':'下注 ')+n;
      amount.setAttribute('aria-invalid',String(!valid));
    }
    amount.oninput=()=>update(0,true);
    range.oninput=()=>update(+range.value);
    const afterCall=p.pot+a.call;
    for(const [testid,title,value] of [['min','最低',a.min],['half','半池',p.target+Math.ceil(afterCall/2)],
      ['pot-size','底池',p.target+afterCall],['max','全下',a.max]]){
      presets.append(button(testid,title,'preset',()=>update(value)));
    }
    step.append(span('explain',p.target?'加至':'下注'),range,amount);
    const cta=box('edit-cta');
    cta.append(button('cancel','取消','secondary',reset),submit);
    wrap.append(step,presets,cta);
    update(a.min);
    footer.replaceChildren(wrap);
    range.focus({preventScroll:true});
  }

  note.append(el('strong','','轮到你'),span('muted','本轮已投 '+mine.streetBet));
  if(mine.rank)note.append(span('info',mine.rank));
  buttons.append(button('fold','弃牌','danger',()=>choose('fold')));
  if(a.check)buttons.append(button('check','过牌','primary',()=>choose('check')));
  else buttons.append(button('call',a.call===mine.stack?'跟注全下 '+a.call:'跟注 '+a.call,'primary',
    a.call===mine.stack?allInConfirmation:()=>choose('call')));
  if(a.raise)buttons.append(button('raise',p.target?'加注':'下注','gold',raiseEditor));
  else if(a.allin&&a.call<mine.stack)buttons.append(button('allin','全下','gold',allInConfirmation));
  footer.append(note,buttons);
  return footer;
}

const cache=new WeakMap();
export function render(root,s,send){
  const previous=cache.get(root),p=s.position;
  const wrapper=box('layout'),arena=box('arena'),stage=box('field'),felt=box('felt');
  wrapper.dataset.count=p.players.length;
  const hadDialog=!!root.querySelector('dialog[open]');
  const dialog=el('dialog','pk-dialog');
  dialog.setAttribute('aria-label','牌谱与分池明细');
  const open=()=>{
    if(!dialog.open)dialog.showModal();
  };
  const close=()=>dialog.close();
  dialog.addEventListener('click',e=>{if(e.target===dialog)close();});
  dialog.append(ledger(s,close));
  const reset=()=>{
    const next=controls(s,send,open,reset);
    arena.querySelector('.pk-controls').replaceWith(next);
  };
  const players=p.players, me=players.findIndex(row=>row.id===s.me);
  felt.setAttribute('aria-hidden','true');
  stage.append(felt,center(s,previous));
  [...players.slice(me),...players.slice(0,me)].forEach((row,i)=>stage.append(seat(s,row,i,previous)));
  arena.append(head(s,open),stage,controls(s,send,open,reset));
  wrapper.append(arena,ledger(s,null),dialog);
  root.replaceChildren(wrapper);
  if(hadDialog)open();
  root.dataset.revision=String(s.revision);
  cache.set(root,p);
}
