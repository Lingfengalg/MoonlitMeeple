// SPDX-License-Identifier: GPL-3.0-or-later
const dirs=['北','东','南','西'], suits={S:'♠',D:'♦',C:'♣',H:'♥'};
const tones={S:'黑桃',D:'方块',C:'梅花',H:'红桃'};
const team=p=>p%2?'南北':'东西', signed=n=>n>0?'+'+n:String(n);
const rank=c=>c[0]==='T'?'10':c[0];
function node(name,cls,text=''){
  const n=document.createElement(name);
  if(cls)n.className='sp-'+cls;
  n.textContent=text;
  return n;
}
const box=(c,t)=>node('div',c,t),span=(c,t)=>node('span',c,t);
function button(name,label,action){
  const b=node('button','action',label);b.type='button';b.dataset.testid='sp-'+name;
  b.onclick=action;return b;
}
function face(card){
  const f=span('face');
  f.dataset.suit=card[1];
  const corner=span('corner',rank(card));
  corner.append(node('i','pip',suits[card[1]]));
  f.append(corner,span('crest',suits[card[1]]),corner.cloneNode(true));
  f.setAttribute('aria-label',tones[card[1]]+rank(card));return f;
}
function totals(p,me){
  const bar=box('totals');
  for(const index of [(me-1)%2,me%2]){
    const pair=[index,index+2];
    const total=pair.reduce((s,k)=>s+(p.bids[k]||0),0);
    const taken=pair.reduce((s,k)=>s+(p.bids[k]?p.taken[k]:0),0);
    const side=box('side'),self=index===(me-1)%2;
    side.append(span('team',team(index+1)+(self?' · 我方':' · 对手')),node('b','score',p.scores[index]));
    const bags=span('bags','沙袋 '+p.bags[index]+'/10');
    side.append(span('contract','已收 '+taken+' / 叫 '+total),bags);
    if(self)side.classList.add('sp-us');
    const track=box('track');const progress=span('progress');
    progress.style.width=Math.min(100,Math.max(0,p.scores[index]*100/p.target))+'%';
    track.append(progress);side.append(track);bar.append(side);
  }
  const center=box('center');center.append(span('sign','♠'),span('meta','第 '+p.board+' 副'),span('goal',p.target+' 分制'));
  bar.insertBefore(center,bar.lastChild);return bar;
}
function rail(s){
  const p=s.position,cloth=box('cloth'),inner=box('rose');
  const trick=p.trick.length?p.trick:p.previous;
  if(!p.trick.length&&trick.length)cloth.classList.add('sp-replay');
  for(const player of s.players){
    const id=player.id, i=id-1;
    const seat=box('seat'),key=['s','w','n','e'][(id-s.me+4)%4];
    seat.dataset.axis=key;
    if(p.turn===id)seat.classList.add('sp-active');
    const bid=p.bids[i],name=span('player',player.name);
    const title=box('title');title.append(span('wind',dirs[i]),name);
    if(id===p.dealer)title.append(span('dealer','庄'));
    const status=bid===null?'待叫墩':bid===0?(p.taken[i]?'破零':'叫零'):'收 '+p.taken[i]+' / 叫 '+bid;
    seat.append(title,span('seatstat',status),span('remain',p.counts[i]+' 张'));
    cloth.append(seat);
    const card=trick.find(([who])=>who===id);
    if(card){
      const played=box('played');played.dataset.axis=key;
      played.append(face(card[1]));inner.append(played);
      if(!p.trick.length&&p.lastWinner===id)played.classList.add('sp-taker');
    }
  }
  cloth.append(inner);return cloth;
}
function summary(s,send){
  const p=s.position, sheet=box('sheet');
  const headline=p.over?team(p.winners[0])+'获胜':'第 '+p.board+' 副结算';
  sheet.append(node('h2','headline',headline));
  const grid=box('ledger');
  for(const [label,key] of [['队伍','side'],['有效收墩 / 定约','bid'],['定约分','contract'],['叫零奖罚','nil'],['超墩','extra'],['积袋罚分','penalty'],['本副净得','delta'],['累计','total']]){
    grid.append(span('label',label));
    p.result.forEach((r,i)=>{
      let value=signed(r[key]);
      if(key==='side')value=['南北','东西'][i];
      if(key==='bid')value=r.taken+' / '+r.bid;
      if(key==='penalty')value=signed(-r.penalty);
      if(key==='total')value=p.scores[i];
      grid.append(node('b','value',value));
    });
  }
  sheet.append(grid);
  if(!p.over){
    const next=button('next',p.turn===s.me?'继续发牌':'等待'+dirs[p.turn-1]+'家发牌',()=>send({op:'next'}));
    next.disabled=p.turn!==s.me;sheet.append(next);
  }else sheet.append(span('end',p.winners.includes(s.me)?'你和搭档赢下了这场牌局':'本局已结束，可由房主再开一局'));
  return sheet;
}
function actions(s,send){
  const p=s.position,me=s.me,turn=p.turn===me,deck=box('dock');
  const text=turn?(p.phase==='bid'?'预计你能拿几墩？':p.trick.length?'轮到你跟牌':'由你领出'):('等待'+dirs[p.turn-1]+'家'+(p.phase==='bid'?'叫墩':'出牌'));
  const ribbon=box('ribbon');
  const tip=p.phase==='bid'?'叫零成功 +100，失败 −100':p.trick.length?'首引 '+suits[p.trick[0][1][1]]:p.previous.length?'上墩 · '+dirs[p.lastWinner-1]+'家收':'首墩';
  const message=node('strong','prompt',text);
  message.setAttribute('role','status');
  ribbon.append(message,span('hint',tip),span('trump',p.broken?'♠ 已破':'♠ 未破'));
  deck.append(ribbon);
  if(p.phase==='bid'&&turn){
    const bids=box('bids');
    for(let bid=0;bid<=13;bid++)bids.append(button('bid-'+bid,bid||'叫零',()=>send({op:'bid',bid})));
    deck.append(bids);
  }
  const hand=box('hand');
  for(const c of p.hand){
    const b=button('card-'+c,'',()=>send({op:'play',card:c}));
    b.className='sp-card';b.dataset.card=c;b.disabled=!p.legal.includes(c);
    b.setAttribute('aria-label',tones[c[1]]+rank(c));b.append(face(c));hand.append(b);
  }
  if(turn&&p.phase==='play')hand.classList.add('sp-choose');
  deck.append(hand);return deck;
}
export function render(root,s,send){
  const p=s.position,frame=box('table');
  frame.append(totals(p,s.me));
  if(p.result.length)frame.append(summary(s,send));
  else frame.append(rail(s),actions(s,send));
  root.replaceChildren(frame);
}
