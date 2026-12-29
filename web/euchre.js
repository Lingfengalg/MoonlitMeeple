// SPDX-License-Identifier: GPL-3.0-or-later
// The server supplies the hand and every legal choice. No opponent hands enter the DOM.
const direction=['','北','东','南','西'], teams={NS:'南北',EW:'东西'};
const suits={S:'♠',H:'♥',C:'♣',D:'♦'}, names={S:'黑桃',H:'红桃',C:'梅花',D:'方块'};
const twin={S:'C',C:'S',H:'D',D:'H'};
const results={passed:'两轮全过',euchred:'防守反击',made:'叫主成功',march:'五墩全胜',lone:'单打全胜'};
const side=id=>id%2?'NS':'EW';
const axis=(id,me)=>['south','west','north','east'][(id+4-me)%4];
const rank=c=>c[0]==='T'?'10':c[0];
const red=s=>s==='H'||s==='D';
const brief=c=>rank(c)+suits[c[1]];
const effective=(c,t)=>t&&c==='J'+twin[t]?t:c[1];
const bower=(c,t)=>!t?'':c==='J'+t?'右杰克':c==='J'+twin[t]?'左杰克':'';
const node=(tag,cls='',text='')=>{
  const n=document.createElement(tag);if(cls)n.className='eu-'+cls;n.textContent=text;return n;
};
const box=(cls,text)=>node('div',cls,text);
const span=(cls,text)=>node('span',cls,text);
function button(id,cls,label,run){
  const b=node('button',cls,label);b.type='button';b.dataset.testid='eu-'+id;b.onclick=run;return b;
}
function mark(s){
  const n=span('suit',suits[s]);
  n.classList.toggle('eu-red',red(s));
  return n;
}
function chip(c){
  const n=span('chip',rank(c));n.append(mark(c[1]));
  n.classList.toggle('eu-red',red(c[1]));
  return n;
}
function card(c,t){
  const face=span('card'), suit=c[1], title=bower(c,t);
  face.classList.toggle('eu-red',red(suit));
  face.classList.toggle('eu-trump',!!t&&effective(c,t)===t);
  const index=span('index',rank(c));index.append(mark(suit));
  const medallion=span('medallion');
  if('KQJ'.includes(c[0]))medallion.append(span('crown'));
  medallion.append(mark(suit));
  face.append(index,medallion,index.cloneNode(true));
  if(title)face.append(span('ribbon',title[0]+' · '+suits[t]));
  face.setAttribute('role','img');
  face.setAttribute('aria-label',names[suit]+rank(c)+(title?'，'+title+'，算'+names[t]:''));
  return face;
}

function header(s){
  const p=s.position, bar=box('bar'), mid=box('mid');
  mid.append(span('board','第 '+p.board+' 副'),node('strong','limit','先到 '+p.target+' 分'));
  for(const key of [side(s.me),side(s.me)==='NS'?'EW':'NS']){
    const ours=side(s.me)===key, entry=box('team'), dots=box('dots');
    entry.classList.toggle('eu-ours',ours);
    for(let i=0;i<p.target;i++)dots.append(span(i<p.scores[key]?'filled':'hole'));
    dots.setAttribute('aria-hidden','true');
    const label=box('label');
    label.append(span('team-name',teams[key]+(ours?' · 我方':' · 对手')),dots);
    entry.append(label,node('b','number',p.scores[key]));
    if(!ours)bar.append(mid);
    bar.append(entry);
  }
  return bar;
}

function seat(s,member){
  const p=s.position,id=member.id,n=box('seat');
  n.classList.add('eu-'+axis(id,s.me));
  n.classList.toggle('eu-live',p.turn===id);
  n.classList.toggle('eu-idle',p.resting===id&&p.phase==='play');
  const name=node('b','name',member.name), text=box('identity');
  name.title=member.name;
  const call=p.calls.findLast(c=>c.id===id);
  let role=side(id)===side(s.me)?'搭档':'对手';
  if(!member.online)role='重连中';
  else if(id===p.dealer&&p.phase==='discard')role='扣牌中';
  else if(id===p.resting)role='旁观';
  else if(id===p.maker)role=p.alone?'单打':'叫主';
  else if(!p.maker&&call)role='已过';
  else if(id===p.dealer)role='发牌';
  text.append(name,span('role',role+' · '+p.counts[id-1]+' 张'));
  n.append(span('wind',direction[id]),text);
  return n;
}

function auction(s,send){
  const p=s.position, first=p.phase==='order', mine=p.turn===s.me;
  const panel=box('auction'), fan=box('upcard');
  fan.append(span('back'),span('back'),card(p.up,null));
  if(!first)fan.classList.add('eu-down');
  panel.append(span('eyebrow',first?'首轮 · 翻牌叫主':'二轮 · 另选花色'),fan);
  const hint=box('instruction');
  if(!mine){
    hint.textContent='等待'+direction[p.turn]+'家叫主';
    panel.append(hint,span('muted',first?'翻牌为'+names[p.up[1]]:'不能再叫'+names[p.up[1]]));
    return panel;
  }
  let suit=p.legal.suits[0];
  const controls=box('actions');
  const pair=button('call','main','',()=>send({op:'call',suit,alone:false}));
  const solo=button('alone','solo','单打',()=>send({op:'call',suit,alone:true}));
  const pass=button('pass','plain','过',()=>send({op:'pass'}));
  function choose(value){
    suit=value;
    pair.textContent='叫'+names[suit];
    solo.setAttribute('aria-label',names[suit]+'单打');
    for(const b of hint.children)b.setAttribute('aria-pressed',String(b.dataset.suit===suit));
  }
  if(first)hint.textContent=direction[p.dealer]+'家将收起翻牌并扣掉一张';
  else{
    for(const key of Object.keys(suits)){
      const opt=button('suit-'+key,'choose',suits[key],()=>choose(key));
      opt.setAttribute('aria-label',names[key]);
      opt.classList.toggle('eu-warm',red(key));
      opt.dataset.suit=key;opt.disabled=!p.legal.suits.includes(key);hint.append(opt);
    }
  }
  choose(suit);
  controls.append(pass,pair,solo);
  panel.append(hint,controls);
  return panel;
}

function contest(s,previous){
  const p=s.position, panel=box('contest'), title=box('contract');
  title.append(mark(p.trump),node('b','',names[p.trump]+'主'),span('divider','/'),
    span('maker',direction[p.maker]+'家'+(p.alone?'单打':'叫主')));
  panel.append(title);
  if(p.phase==='discard'){
    const pickup=box('pickup');
    pickup.append(card(p.up,p.trump),span('instruction',p.turn===s.me?'请从下方六张牌中扣掉一张':direction[p.dealer]+'家正在扣牌'));
    panel.append(pickup);
  }else{
    const ring=box('ring'),last=!p.trick.length&&p.log.at(-1);
    for(const member of s.players){
      const id=member.id, move=(last?last.cards:p.trick).find(x=>x.id===id), slot=box('slot');
      slot.classList.add('eu-'+axis(id,s.me));
      if(move){
        const face=card(move.card,p.trump);
        if(!last&&!previous?.trick.some(old=>old.card===move.card))face.classList.add('eu-land');
        slot.append(face);
        if(last?.winner===id)slot.classList.add('eu-took');
      }else slot.append(span('empty',id===p.resting?'休':direction[id]));
      ring.append(slot);
    }
    const foot=box('foot');
    foot.append(span('count','南北 '+p.tricks.NS),node('b','',last?'上墩'+direction[last.winner]+'赢':'第 '+(p.log.length+1)+' 墩'),
      span('count','东西 '+p.tricks.EW));
    panel.append(ring,foot);
  }
  return panel;
}
const scoreText=r=>r.side?teams[r.side]+' +'+r.points:'无得分';
function finish(s,send,show){
  const p=s.position,r=p.result, panel=box('finish');
  const title=p.over?teams[r.side]+'获胜':results[r.reason];
  panel.append(span('eyebrow',p.over?'全局结算':'第 '+p.board+' 副结算'),node('strong','title',title),
    span('award',(p.over?results[r.reason]+' · ':'')+scoreText(r)));
  if(p.maker)panel.append(span('muted',direction[p.maker]+'家'+names[p.trump]+(p.alone?'单打':'叫主')+'　南北 '+p.tricks.NS+' ∶ '+p.tricks.EW+' 东西'));
  const actions=box('actions');
  actions.append(button('details','plain','查牌谱',show));
  if(p.legal.next)actions.append(button('next','main','下一副',()=>send({op:'next'})));
  else if(!p.over)actions.append(span('muted','等待发牌'));
  panel.append(actions);
  return panel;
}

function guide(s){
  const p=s.position,t=p.trump;
  if(p.over)return p.winners.includes(s.me)?'我方获胜':'对手获胜';
  if(p.result)return '本副已结束';
  if(p.turn!==s.me){
    if(p.phase==='play'&&p.resting===s.me)return '搭档单打，本副旁观';
    const verb={order:'叫主',name:'叫主',discard:'扣牌',play:'出牌'}[p.phase];
    return '等待'+direction[p.turn]+'家'+verb;
  }
  if(p.phase==='discard')return '选一张暗扣';
  if(!t)return '轮到你叫主';
  if(!p.trick.length)return '由你领出';
  const led=effective(p.trick[0].card,t);
  return p.hand.some(c=>effective(c,t)===led)?'须跟'+names[led]:'缺门，可任意出牌';
}
function tray(s,send,show){
  const p=s.position, hand=box('hand'), line=box('hand-line'), row=box('cards');
  const hint=node('b','hint',guide(s));
  hint.setAttribute('role','status');
  hint.classList.toggle('eu-now',p.turn===s.me);
  line.append(span('self',direction[s.me]+'家 · 我'+(s.me===p.dealer?' · 发牌':'')),hint,button('ledger','book','牌谱',show));
  if(p.result){
    const score=box('final-score');
    score.append(span('muted','累计比分'),node('strong','', '南北 '+p.scores.NS+'　∶　'+p.scores.EW+' 东西'));
    row.append(score);
  }else{
    for(const c of p.hand){
      const move=button('card-'+c,'pick','',()=>send({op:p.phase,card:c}));
      move.disabled=!p.legal.cards?.includes(c);
      move.dataset.card=c;
      const face=card(c,p.trump);
      move.setAttribute('aria-label',(p.phase==='discard'?'扣掉':'出')+face.getAttribute('aria-label'));
      move.append(face);
      row.append(move);
    }
    if(!p.hand.length)row.append(span('muted','本副手牌已出完'));
  }
  hand.append(line,row);return hand;
}
function ledger(s,close){
  const p=s.position, log=node('aside','ledger'), head=box('log-head');
  head.append(node('h2','','第 '+p.board+' 副'),span('muted',direction[p.dealer]+'家发牌'));
  if(close)head.append(button('close','book','关闭',close));
  log.append(head);
  const rankLine=box('ranks'), t=p.trump;
  if(t){
    rankLine.append(node('b','','主牌从大到小'));
    const jacks=box('jacks');
    jacks.append(chip('J'+t),span('muted','右'),chip('J'+twin[t]),span('muted','左'),span('orders','A K Q 10 9'));
    rankLine.append(jacks,span('muted','左杰克跟'+names[t]+'，不跟'+names[twin[t]]));
  }else rankLine.append(node('b','','首轮翻牌'),chip(p.up),span('muted','叫主方至少拿三墩'));
  log.append(rankLine,node('h3','','叫主'));
  const calls=box('calls');
  if(!p.calls.length)calls.append(span('muted',direction[p.turn]+'家先叫'));
  for(const m of p.calls){
    const item=span('ticket',direction[m.id]+' ');
    item.append(node('b','',m.op==='pass'?'过':suits[m.suit]+(m.alone?'独':'主')));
    calls.append(item);
  }
  log.append(calls,node('h3','','本副牌墩'));
  for(const [i,t] of p.log.entries()){
    const line=box('log-row');
    line.append(span('sequence',String(i+1)));
    for(const move of t.cards){
      const token=chip(move.card);
      token.title=direction[move.id]+'家 '+brief(move.card);
      if(move.id===t.winner)token.classList.add('eu-best');
      line.append(token);
    }
    line.append(node('b','',direction[t.winner]+'赢'));
    log.append(line);
  }
  if(!p.log.length)log.append(span('muted','首墩结束后显示'));
  log.append(node('h3','','近期比分'));
  for(const r of [...p.history].reverse()){
    const item=box('log-row');
    item.append(span('sequence',String(r.board)),span('',results[r.reason]),node('b','',scoreText(r)));log.append(item);
  }
  if(!p.history.length)log.append(span('muted','尚未计分'));
  return log;
}
const previous=new WeakMap();
export function render(root,s,send){
  const p=s.position,layout=box('layout'), main=box('main'), arena=box('arena'), center=box('center');
  const old=previous.get(root), wasOpen=!!root.querySelector('dialog[open]');
  const dialog=node('dialog','dialog');
  dialog.setAttribute('aria-label','本副牌谱');
  const show=()=>{if(!dialog.open)dialog.showModal();};
  dialog.append(ledger(s,()=>dialog.close()));
  dialog.onclick=e=>{if(e.target===dialog)dialog.close();};
  const sendOnce=action=>{
    if(send(action)!==false)for(const b of main.querySelectorAll('button:not(.eu-book)'))b.disabled=true;
  };
  for(const member of s.players)if(member.id!==s.me)arena.append(seat(s,member));
  center.append(p.result?finish(s,sendOnce,show):p.trump?contest(s,old):auction(s,sendOnce));
  arena.append(center);
  main.append(header(s),arena,tray(s,sendOnce,show));
  layout.append(main,ledger(s,null),dialog);
  root.replaceChildren(layout);
  root.dataset.revision=String(s.revision);
  root.dataset.phase=p.phase;
  if(wasOpen)show();
  previous.set(root,p);
}
