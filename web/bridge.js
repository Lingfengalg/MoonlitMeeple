// SPDX-License-Identifier: GPL-3.0-or-later
// Four-seat bridge. The host validates every action and chooses the acting hand.
const dirs=['','北','东','南','西'], teams={NS:'南北',EW:'东西'};
const suits={C:'♣',D:'♦',H:'♥',S:'♠',N:'NT'}, full={C:'梅花',D:'方块',H:'红桃',S:'黑桃',N:'无将'};
const words={pass:'不叫', double:'加倍', redouble:'再加倍'};
const side=id=>id%2?'NS':'EW';
const pad=n=>String(n).padStart(2,'0');
const nick=(s,p)=>s.players.find(row=>row.id===p)?.name??'';
const axis=(id,me)=>['south','west','north','east'][(id+4-me)%4];
const bid=b=>b[0]+suits[b[1]];
const call=m=>m.op==='bid'?bid(m.bid):words[m.op];
const contract=c=>c?bid(c.bid)+['','',' ×','',' ××'][c.multiplier]:'待定';
const vul=v=>v.NS?(v.EW?'双方有局':'南北有局'):(v.EW?'东西有局':'双方无局');
const cardName=c=>full[c[1]]+(c[0]==='T'?'10':c[0]);
const isRed=c=>c[1]==='D'||c[1]==='H';
const net=d=>d>0?'超 '+d+' 墩':d<0?'宕 '+(-d)+' 墩':'正好完成';
const shown=r=>r.passed?'四家不叫':contract(r.contract)+' · '+net(r.delta);
const winner=v=>v.winners.length===4?'双方平分':teams[side(v.winner)]+'获胜';
function el(tag,cls='',value=''){
  const n=document.createElement(tag);
  if(cls)n.className='br-'+cls;
  n.textContent=value;
  return n;
}
const box=(cls,value)=>el('div',cls,value);
const span=(cls,value)=>el('span',cls,value);
const test=(n,id)=>{n.dataset.testid='br-'+id;return n;};
function btn(id,text,kind,fn){
  const n=test(el('button','button br-'+kind,text),id);
  n.type='button';n.onclick=fn;return n;
}
function face(c){
  const n=span('face'+(isRed(c)?' br-red':''));
  n.setAttribute('aria-hidden','true');
  const index=span('index',c[0]==='T'?'10':c[0]);
  index.append(el('i','',suits[c[1]]));
  n.append(index,span('mark',suits[c[1]]),index.cloneNode(true));
  return n;
}
function chip(c){
  return span('card-chip'+(isRed(c)?' br-red':''),(c[0]==='T'?'10':c[0])+suits[c[1]]);
}

function top(s,show){
  const p=s.position,row=box('top');
  const board=box('board-id');
  board.append(el('b','','第 '+p.board+' 副'),span('vul',vul(p.vulnerable)));
  const center=box('score');
  for(const [i,key] of ['NS','EW'].entries()){
    if(i)center.append(span('divider','/'));
    const tag=span('side'+(side(s.me)===key?' br-us':''),teams[key]);
    tag.append(el('strong','',p.scores[key]));
    center.append(tag);
  }
  row.append(board,center,btn('ledger','牌谱','book-open',show));
  return row;
}

function hand(s,id,send,dummy=false){
  const p=s.position, row=p.players.find(r=>r.id===id), active=p.phase==='play'&&
    p.turn===s.me&&p.nextSeat===id, small=dummy;
  const strip=test(box('strip'+(small?' br-public':' br-own')),(small?'dummy':'hand'));
  if(active)strip.classList.add('br-live');
  const header=box('hand-head');
  let title=dummy?'明手 · '+dirs[id]:dirs[id]+' · 我的手牌';
  if(!dummy&&s.me===p.dummy&&p.exposed)title='我的明手';
  header.append(el('b','',title),span('quantity',row.count+' 张'));
  let hint='';
  if(dummy)hint=active?'代明手出牌':'由'+dirs[p.declarer]+'家控制';
  else if(p.phase==='auction')hint=p.turn===s.me?'轮到你叫牌':'等待'+dirs[p.turn]+'家叫牌';
  else if(p.result)hint='本副已结束';
  else if(p.turn===s.me)hint=p.nextSeat===p.dummy?'请操作上方明手':
    p.trick.length?(row.cards.some(c=>c[1]===p.trick[0].card[1])?'请跟'+full[p.trick[0].card[1]]:'缺门 · 可出任意牌'):'请首引';
  else if(p.dummy===s.me)hint='明手由庄家操作';
  else hint='等待'+dirs[p.nextSeat]+'家出牌';
  const prompt=span('hand-hint',hint);
  prompt.setAttribute('role','status');
  header.append(prompt);strip.append(header);
  const list=box('hand-list');
  if(!row.cards.length)list.append(span('empty','已出完'));
  for(const c of row.cards){
    const legal=active&&p.legal.cards.includes(c);
    const n=test(el('button','pick'),(small?'public-':'own-')+c);
    n.type='button';n.disabled=!legal;
    n.setAttribute('aria-label',(dummy?'明手 ':'手牌 ')+cardName(c));
    if(legal){
      n.dataset.play=c;
      n.onclick=()=>send({op:'play',card:c});
    }
    n.append(face(c));list.append(n);
  }
  strip.append(list);
  return strip;
}

function seat(s,id){
  const p=s.position, member=s.players.find(r=>r.id===id);
  const active=p.nextSeat===id, place=axis(id,s.me);
  const n=test(box('seat br-'+place+(active?' br-active':'')),'seat-'+id);
  if(id===p.declarer||id===p.dummy)n.classList.add('br-contract-seat');
  const monogram=span('wind',dirs[id]);
  const text=box('identity'),name=el('b','',member.name);
  name.title=member.name;
  let status=id===s.me?'我':member.bot?'陪练':teams[side(id)];
  if(!member.online)status='重连中';
  else if(p.phase==='auction'){
    const last=p.auction.findLast(m=>m.id===id);
    status=last?call(last):id===p.dealer?'发牌':'待叫';
  }else if(id===p.declarer)status='庄家';
  else if(id===p.dummy)status=p.exposed?'明手':'未亮牌';
  else if(p.declarer)status='防守';
  const tags=box('tags');
  tags.append(span('role',status));
  if(p.phase==='play')tags.append(span('remain',p.players.find(r=>r.id===id).count+' 张'));
  text.append(name,tags);
  n.append(monogram,text);
  return n;
}

function bidding(s,send){
  const p=s.position,a=p.legal, mine=s.me===p.turn;
  const panel=box('auction'),head=box('auction-head');
  head.append(span('caption','当前叫品'),el('strong','',p.contract?contract(p.contract):'等待开叫'),
    span('caption',p.contract?dirs[p.contract.bidder]+'家':''));
  const sequence=box('recent');
  if(p.auction.length){
    p.auction.slice(-4).forEach(m=>{
      const ticket=span('ticket');ticket.append(el('i','',dirs[m.id]),el('b','',call(m)));
      sequence.append(ticket);
    });
  }else sequence.append(span('quiet',dirs[p.dealer]+'家先叫 · 顺时针轮流'));
  panel.append(head,sequence);
  if(!mine){
    const waiting=box('instruct');
    waiting.append(el('strong','',dirs[p.turn]+'家正在叫牌'),span('quiet','最后一个叫品后连续三家不叫即定约'));
    panel.append(waiting);
    return panel;
  }
  let level=Number(a.bids[0]?.[0]||7),strain=a.bids[0]?.[1]||'N';
  const levels=box('levels'), strains=box('strains'), acts=box('calls');
  const confirm=btn('bid','叫牌','main',()=>send({op:'bid',bid:String(level)+strain}));
  const double=a.redouble?'redouble':'double';
  const multi=btn(double,words[double],'special',()=>send({op:double}));
  multi.disabled=!a[double];
  acts.append(btn('pass','不叫','neutral',()=>send({op:'pass'})),multi,confirm);
  const note=span('bid-note');
  note.setAttribute('role','status');
  function select(){
    const key=String(level)+strain;
    for(const b of levels.children){
      b.disabled=!a.bids.some(v=>v[0]===b.dataset.value);
      b.setAttribute('aria-pressed',String(!b.disabled&&+b.dataset.value===level));
    }
    for(const b of strains.children){
      b.disabled=!a.bids.includes(String(level)+b.dataset.value);
      b.setAttribute('aria-pressed',String(!b.disabled&&b.dataset.value===strain));
    }
    confirm.disabled=!a.bids.includes(key);
    confirm.textContent=confirm.disabled?'已封顶':'叫 '+bid(key);
    note.textContent=confirm.disabled?'无更高叫品':level+' 阶'+full[strain]+' · 需赢 '+(level+6)+' 墩';
  }
  for(let i=1;i<=7;i++){
    const b=btn('level-'+i,String(i),'choice',()=>{
      level=i;
      if(!a.bids.includes(String(i)+strain))strain=a.bids.find(v=>v[0]===String(i))[1];
      select();
    });
    b.dataset.value=String(i);
    b.setAttribute('aria-label',i+' 阶');
    levels.append(b);
  }
  for(const [k,mark] of Object.entries(suits)){
    const b=btn('suit-'+k,mark,'choice'+('DH'.includes(k)?' br-warm':''),()=>{strain=k;select();});
    b.dataset.value=k;
    b.setAttribute('aria-label',full[k]);
    strains.append(b);
  }
  panel.append(levels,strains,note,acts);
  select();
  return panel;
}

function tricks(s,old){
  const p=s.position, last=!p.trick.length&&p.lastTrick;
  const center=box('play'), cloth=test(box('trick'),'trick');
  const contractInfo=box('contract-line');
  contractInfo.append(el('strong','',contract(p.contract)),span('target',dirs[p.declarer]+'庄 · '+p.contract.target+' 墩'));
  const cards=last?last.cards:p.trick;
  const compass=box('compass');compass.setAttribute('aria-hidden','true');
  cloth.append(compass);
  for(let id=1;id<=4;id++){
    const slot=box('slot br-'+axis(id,s.me));
    const m=cards.find(move=>move.id===id);
    if(m){
      const c=face(m.card);
      c.setAttribute('aria-hidden','false');
      c.setAttribute('aria-label',dirs[id]+'家 '+cardName(m.card));
      c.setAttribute('role','img');
      if(!last&&!old?.trick?.some(t=>t.card===m.card))c.classList.add('br-arrive');
      slot.append(c);
      if(last?.winner===id)slot.classList.add('br-took');
    }else slot.append(span('spot',dirs[id]));
    cloth.append(slot);
  }
  const status=box('trick-caption');
  status.append(el('b','',last?'上墩'+dirs[last.winner]+'家赢':'第 '+(p.log.length+1)+' 墩'),
    span('total','南北 '+p.tricks.NS+'　东西 '+p.tricks.EW));
  center.append(contractInfo,cloth,status);
  return center;
}

function result(s,send,show){
  const p=s.position,r=p.result,center=test(box('result'),'result');
  center.append(span('result-id','第 '+p.board+' 副 · '+shown(r)));
  const text=r.passed?'本副无得分':teams[r.side]+'  +'+r.points;
  center.append(el('strong','',p.over?winner(p):text),span('quiet',p.over?text+' · 四副结束':
    '南北 '+p.scores.NS+'　东西 '+p.scores.EW));
  const actions=box('result-actions');
  actions.append(btn('details','计分详情','neutral',show));
  if(p.legal.next)actions.append(btn('next','下一副','main',()=>send({op:'next'})));
  else if(!p.over)actions.append(span('quiet','等待发牌'));
  center.append(actions);
  return center;
}

function scoreBreakdown(r){
  const names={contract:'定约墩分',bonus:'成局或部分定约奖励',slam:'满贯奖励',double:'加倍奖励',over:'超墩分',penalty:'宕墩罚分'};
  const summary=box('award');
  summary.append(el('strong','',shown(r)));
  for(const [key,value] of Object.entries(r.breakdown)){
    if(!value)continue;
    const line=box('award-line');
    line.append(span('quiet',names[key]),el('b','',value>0?'+'+value:value));
    summary.append(line);
  }
  if(!r.passed)summary.append(el('b','',teams[r.side]+' +'+r.points));
  return summary;
}
function ledger(s,close){
  const p=s.position, sidePanel=el('aside','ledger'), head=box('ledger-head');
  head.append(el('h2','','第 '+pad(p.board)+' 副'),span('quiet',dirs[p.dealer]+'家发牌'));
  if(close)head.append(btn('close','收起','close',close));
  sidePanel.append(head);
  if(p.result)sidePanel.append(scoreBreakdown(p.result));
  else{
    const summary=box('award');
    summary.append(el('strong','',p.phase==='auction'?'正在叫牌':contract(p.contract)+' · '+dirs[p.declarer]+'家做庄'));
    summary.append(span('quiet',p.phase==='auction'?vul(p.vulnerable):
      teams[p.contract.side]+' 已赢 '+p.tricks[p.contract.side]+' / '+p.contract.target+' 墩'));
    sidePanel.append(summary);
  }
  const calls=box('sheet');
  for(let i=1;i<=4;i++)calls.append(el('b',p.vulnerable[side(i)]?'vulnerable':'plain',dirs[i]));
  for(let i=1;i<p.dealer;i++)calls.append(span('dash','—'));
  p.auction.forEach(m=>calls.append(span(m.op==='bid'?'offer':m.op==='pass'?'muted':'x',call(m))));
  if(p.phase==='auction')calls.append(span('ellipsis','···'));
  sidePanel.append(el('h3','','叫牌记录'),calls);
  if(p.log.length){
    sidePanel.append(el('h3','','牌墩 · 首引在左'));
    const rows=box('trick-log');
    for(const t of [...p.log].reverse()){
      const line=box('log-entry');
      line.append(span('counter',pad(t.number)));
      for(const move of t.cards){
        const n=chip(move.card);
        n.title=dirs[move.id]+'家 '+cardName(move.card);
        if(move.id===t.winner)n.classList.add('br-best');
        line.append(n);
      }
      line.append(el('b','',dirs[t.winner]+'赢'));
      rows.append(line);
    }
    sidePanel.append(rows);
  }
  if(p.history.length){
    sidePanel.append(el('h3','','往副成绩'));
    for(const r of [...p.history].reverse()){
      const item=el('details','previous');
      item.append(el('summary','','第 '+r.board+' 副　'+(r.passed?'四家不叫':teams[r.side]+' +'+r.points)),scoreBreakdown(r));
      sidePanel.append(item);
    }
  }
  return sidePanel;
}

const previous=new WeakMap();
export function render(root,s,send){
  const p=s.position,old=previous.get(root),layout=box('layout'),main=box('main-area');
  const wasOpen=!!root.querySelector('dialog[open]');
  const dialog=el('dialog','dialog');
  dialog.setAttribute('aria-label','本副牌谱与计分');
  const show=()=>{if(!dialog.open)dialog.showModal();};
  dialog.append(ledger(s,()=>dialog.close()));
  dialog.onclick=e=>{if(e.target===dialog)dialog.close();};
  const stage=box('stage');
  layout.dataset.phase=p.phase;
  const mat=box('mat');mat.setAttribute('aria-hidden','true');
  stage.append(mat);
  for(let i=1;i<=4;i++)stage.append(seat(s,i));
  const dispatch=action=>{
    if(send(action)!==false){
      for(const control of main.querySelectorAll('.br-pick,.br-auction button,.br-result button'))control.disabled=true;
    }
  };
  if(p.phase==='auction')stage.append(bidding(s,dispatch));
  else if(p.phase==='play')stage.append(tricks(s,old));
  else stage.append(result(s,dispatch,show));
  main.append(top(s,show));
  const visible=p.exposed&&p.phase==='play';
  // Dummy sees their own cards once, in the lower strip. All others see the open hand above.
  const upper=visible&&s.me!==p.dummy;
  main.classList.toggle('br-with-dummy',upper);
  if(upper)main.append(hand(s,p.dummy,dispatch,true));
  main.append(stage);
  if(p.result){
    const footer=box('finish');
    footer.append(span('quiet',p.over?'四副总分':'累计得分'),
      el('b','','南北 '+p.scores.NS+'　·　东西 '+p.scores.EW));
    main.append(footer);
  }else main.append(hand(s,s.me,dispatch));
  layout.append(main,ledger(s,null),dialog);
  root.replaceChildren(layout);
  root.dataset.revision=String(s.revision);
  if(wasOpen)show();
  previous.set(root,p);
}
