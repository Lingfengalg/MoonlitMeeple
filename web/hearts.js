// SPDX-License-Identifier: GPL-3.0-or-later
// Native DOM only. The server decides every legal play and keeps opponents' hands private.
const winds=['','北','东','南','西'];
const suits={C:'♣',D:'♦',S:'♠',H:'♥'};
const names={C:'梅花',D:'方块',S:'黑桃',H:'红心'};
const route={left:'向左传',right:'向右传',across:'传对家',hold:'本副不传'};
const offset={left:1,right:-1,across:2,hold:0};
const rank=c=>c[0]==='T'?'10':c[0];
const title=c=>names[c[1]]+rank(c);
const turn=(pid,n=1)=>(pid+3+n)%4+1;
const place=(pid,me)=>['south','west','north','east'][(pid+4-me)%4];
const mark=(n,cls,yes)=>n.classList.toggle('ht-'+cls,!!yes);
const el=(tag,cls,text='')=>{
  const n=document.createElement(tag);if(cls)n.className='ht-'+cls;n.textContent=text;return n;
};
const box=(cls,text)=>el('div',cls,text);
const span=(cls,text)=>el('span',cls,text);
function button(id,cls,label,hit){
  const b=el('button',cls,label);
  b.type='button';b.dataset.testid='ht-'+id;b.onclick=hit;
  return b;
}
function chip(c){
  const n=span('chip',rank(c)+suits[c[1]]);
  mark(n,'red','HD'.includes(c[1]));mark(n,'queen',c==='QS');
  n.title=title(c);return n;
}
function card(c){
  const face=span('card'),pip=suits[c[1]],index=span('index',rank(c)),seal=span('seal',pip);
  index.append(span('pip',pip));
  mark(face,'red','HD'.includes(c[1]));mark(face,'queen',c==='QS');
  mark(face,'court','JQK'.includes(c[0]));mark(face,'ace',c[0]==='A');
  face.append(index,seal,index.cloneNode(true));
  if(c==='QS')face.append(span('cost','+13'));
  face.setAttribute('role','img');face.setAttribute('aria-label',title(c));
  return face;
}
function banner(s,old){
  const p=s.position, bar=box('bar'), count=box('counter'), progress=box('marks');
  const status=box('status',p.broken?'已破心':'未破心');
  status.prepend(span('heart','♥'));mark(status,'broken',p.broken);
  mark(status,'pulse',p.broken&&!old?.broken);
  count.append(el('b','', '第 '+p.board+' 副'),span('way',route[p.direction]));
  for(let i=0;i<13;i++){
    const n=span('tick');
    mark(n,'done',i<p.log.length);mark(n,'now',i===p.log.length&&p.phase==='play');
    mark(n,'hot',p.log[i]?.[3]);progress.append(n);
  }
  const meter=box('meter');
  meter.append(progress,span('amount',p.phase==='pass'?p.ready+' / 4 已选':p.log.length+' / 13 墩'));
  bar.append(count,meter,status);
  return bar;
}
function seat(s,member){
  const p=s.position,id=member.id,n=box('seat'),who=box('who'),score=box('seat-score');
  mark(n,place(id,s.me),true);mark(n,'live',id===p.turn&&!p.result);
  mark(n,'target',p.phase==='pass'&&id===turn(s.me,offset[p.direction]));
  const name=el('b','name',member.name);
  name.title=member.name;
  let hint=p.counts[id-1]+' 张';
  if(!member.online)hint='重连中';
  else if(p.phase==='pass')hint=id<=p.ready?'已选定':id===p.turn?'选牌中':'待选';
  else if(p.result)hint=p.winners.includes(id)?'获胜':'本副结束';
  who.append(name,span('hint',hint));
  score.append(el('b','total',p.scores[id-1]),span('risk','+'+(p.result?.delta||p.taken)[id-1]));
  n.append(span('wind',winds[id]),who,score);return n;
}
function exchange(s,send,selected){
  const p=s.position, mine=p.turn===s.me, done=!!p.sent.length;
  const panel=box('exchange'),slots=box('slots'),dest=turn(s.me,offset[p.direction]);
  const note=span('note',done?'已锁定，四家选完后同时交换':'等待'+winds[p.turn]+'家选牌');
  const commit=button('pass','gold','',()=>send({op:'pass',cards:[...selected]}));
  panel.append(span('kicker',route[p.direction]+' · '+winds[dest]+'家'),slots,mine?commit:note);
  function refresh(){
    const picks=done?p.sent:[...selected];slots.replaceChildren();
    for(let i=0;i<3;i++){
      const n=span('envelope');
      if(picks[i])n.append(card(picks[i]));
      else if(mine)n.append(span('number',String(i+1)));
      else n.append(span('back','♥'));
      slots.append(n);
    }
    commit.textContent=selected.size===3?'传给'+winds[dest]+'家':'选三张传出 · '+selected.size+'/3';
    commit.disabled=selected.size!==3;
  }
  refresh();
  return {panel,refresh};
}
function contest(s,old){
  const p=s.position,panel=box('contest'),ring=box('ring');
  const last=p.trick.length?null:p.log.at(-1);
  const [lead,cards,winner,cost]=last||[p.leader,p.trick];
  const caption=last?'上墩 '+winds[winner]+'家收下 · +'+cost:
    !p.log.length&&!cards.length?'梅花 2 开局':'第 '+(p.log.length+1)+' 墩 · '+winds[lead]+'家领出';
  for(let i=0;i<4;i++){
    const id=turn(lead,i), c=cards[i], cell=box('cell');
    mark(cell,place(id,s.me),true);mark(cell,'won',id===winner);
    if(c){
      const face=card(c);
      mark(face,'land',old?.board===p.board&&!old.trick.includes(c)&&old.log.length<=p.log.length);
      cell.append(face);
    }else{
      const ghost=span('ghost',winds[id]);
      mark(ghost,'await',p.turn===id);
      cell.append(ghost);
    }
    ring.append(cell);
  }
  panel.append(ring,span('caption',caption));return panel;
}
function finish(s,send,show){
  const p=s.position,r=p.result,panel=box('finish'),actions=box('actions'),scores=box('results');
  const caption=p.over?winds[p.winners[0]]+'家获胜':r.tied?'最低分并列 · 加赛':r.moon?winds[r.moon]+'家全收':'第 '+p.board+' 副结算';
  const detail=r.moon?winds[r.moon]+'家收齐 26 分，其余三家各加 26 分':p.over?'达到 '+p.target+' 分，最低分获胜':'累计分越低越好';
  panel.append(el('strong','title',caption),span('note',detail));
  for(const id of [1,2,3,4]){
    const column=box('result');
    mark(column,'best',p.scores[id-1]===Math.min(...p.scores));
    column.append(span('hint',winds[id]+'家'+(id===s.me?' · 我':'')),el('b','total',p.scores[id-1]),
      span('risk','+'+r.delta[id-1]));
    scores.append(column);
  }
  actions.append(button('details','book','查牌谱',show));
  if(p.legal.next)actions.append(button('next','gold','下一副',()=>send({op:'next'})));
  else if(!p.over)actions.append(span('hint','等待下一副'));
  panel.append(scores,actions);return panel;
}
function guide(s){
  const p=s.position;
  if(p.over)return p.winners.includes(s.me)?'你以最低分获胜':'本场结束';
  if(p.result)return p.result.tied?'同分续局':'本副结束';
  if(p.phase==='pass')return p.turn===s.me?'点选手牌，再次点击可取消':p.sent.length?'等待交换':'等待选牌';
  if(p.turn!==s.me)return '等待'+winds[p.turn]+'家出牌';
  if(!p.trick.length){
    if(!p.log.length)return '请先出梅花 2';
    if(!p.broken)return p.hand.every(c=>c[1]==='H')?'只剩红心，可领出':'领出非红心牌';
    return '由你领出';
  }
  const led=p.trick[0][1];
  if(p.hand.some(c=>c[1]===led))return '须跟'+names[led];
  return !p.log.length&&p.legal.cards.length<p.hand.length?'首墩不可垫分':'缺门，可垫牌';
}
function tray(s,send,show,selected,refresh){
  const p=s.position, hand=box('hand'),row=box('cards'),info=box('info'),own=box('self');
  const tip=el('b','tip',guide(s));
  tip.setAttribute('role','status');mark(tip,'active',p.turn===s.me&&!p.result);
  own.append(span('self-seat',winds[s.me]+'家 · 我'),el('b','total',p.scores[s.me-1]),
    span('risk','+'+(p.result?.delta||p.taken)[s.me-1]));
  info.append(own,tip,button('ledger','book','牌谱',show));
  hand.append(info);
  if(p.result)return hand;
  for(const c of p.hand){
    const passing=p.phase==='pass';
    const pick=button('card-'+c,'pick','',()=>{
      if(!passing){send({op:'play',card:c});return;}
      if(selected.has(c))selected.delete(c);
      else if(selected.size<3)selected.add(c);
      for(const peer of row.children){
        const yes=selected.has(peer.dataset.card);
        peer.setAttribute('aria-pressed',String(yes));
        peer.disabled=!yes&&selected.size===3;
      }
      refresh();
    });
    pick.dataset.card=c;
    pick.setAttribute('aria-label',(passing?'选择':'出')+title(c));
    if(passing)pick.setAttribute('aria-pressed',String(p.sent.includes(c)));
    pick.disabled=passing?!p.legal.count:!p.legal.cards?.includes(c);
    mark(pick,'received',!passing&&!p.log.length&&p.received.includes(c));
    mark(pick,'off',p.turn===s.me&&!passing&&pick.disabled);
    pick.append(card(c));
    row.append(pick);
  }
  if(!p.hand.length)row.append(span('note','手牌已出完'));
  hand.append(row);return hand;
}
function ledger(s,close){
  const p=s.position,panel=el('aside','ledger'),bar=box('book-head');
  bar.append(el('h2','','第 '+p.board+' 副'),span('hint','满 '+p.target+' 分结算'));
  if(close)bar.append(button('close','book','关闭',close));
  panel.append(bar);
  const rules=box('rule');
  rules.append(chip('AH'),span('note','每张红心 1 分'),chip('QS'),span('note','13 分'));
  panel.append(rules);
  if(p.direction!=='hold'){
    const mail=box('mail');
    for(const [k,sign] of [['sent',1],['received',-1]]){
      const line=box('mail-row');
      line.append(span('hint',(sign===1?'传给':'收自')+winds[turn(s.me,sign*offset[p.direction])]+'家'));
      for(const c of p[k])line.append(chip(c));
      if(!p[k].length)line.append(span('hint',sign===1?'尚未选定':'四家选定后交换'));
      mail.append(line);
    }
    panel.append(mail);
  }
  panel.append(el('h3','','本副牌墩'));
  for(const [idx,[lead,cards,winner,cost]] of [...p.log.entries()].reverse()){
    const line=box('trick');
    line.append(span('seq',idx+1));
    for(const [i,c] of cards.entries()){
      const n=chip(c),id=turn(lead,i);
      n.title=winds[id]+'家 '+title(c);mark(n,'top',id===winner);line.append(n);
    }
    line.append(span('collector',winds[winner]+' +'+cost));panel.append(line);
  }
  if(!p.log.length)panel.append(span('hint','首墩结束后显示'));
  panel.append(el('h3','','各副计分'));
  if(p.history.length){
    const key=box('past');
    for(const w of ['副','北','东','南','西'])key.append(span('hint',w));
    panel.append(key);
    for(const [board,delta,moon] of [...p.history].reverse()){
      const line=box('past');
      line.append(span('seq',board));
      for(const [i,d] of delta.entries())line.append(span('gain',moon===i+1?'全收':'+'+d));
      panel.append(line);
    }
  }else panel.append(span('hint','首副结算后显示'));
  return panel;
}

const last=new WeakMap();
export function render(root,s,send){
  const p=s.position,layout=box('layout'),main=box('main'),arena=box('arena'),center=box('center');
  const dialog=el('dialog','dialog'), open=!!root.querySelector('dialog[open]');
  const show=()=>{if(!dialog.open)dialog.showModal();};
  dialog.setAttribute('aria-label','红心大战牌谱');
  dialog.append(ledger(s,()=>dialog.close()));
  dialog.onclick=e=>{if(e.target===dialog)dialog.close();};
  const once=action=>{
    if(send(action)!==false)for(const n of main.querySelectorAll('button:not(.ht-book)'))n.disabled=true;
  };
  const prior=last.get(root);
  const old=prior?.match===s.match?prior.p:null;
  const selected=old?.board===p.board&&old.phase==='pass'&&old.turn===s.me&&p.turn===s.me&&p.phase==='pass'?
    prior.selected:new Set();
  const pass=p.phase==='pass'?exchange(s,once,selected):null;
  center.append(pass?.panel||(p.result?finish(s,once,show):contest(s,old)));
  for(const member of s.players)if(member.id!==s.me)arena.append(seat(s,member));
  arena.append(center);main.append(banner(s,old),arena,tray(s,once,show,selected,pass?.refresh));
  layout.append(main,ledger(s,null),dialog);
  root.replaceChildren(layout);root.dataset.phase=p.phase;root.dataset.revision=String(s.revision);
  if(open)show();
  last.set(root,{match:s.match,p,selected});
}
