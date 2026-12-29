// SPDX-License-Identifier: GPL-3.0-or-later
// The server is the sole arbiter. Selection only filters legal UCCI moves.
const characters={K:'帅',A:'仕',B:'相',N:'马',R:'车',C:'炮',P:'兵',k:'将',a:'士',b:'象',n:'马',r:'车',c:'炮',p:'卒'};
const red=code=>code.toUpperCase()===code;
const side=id=>id===1?'红方':'黑方';
const square=index=>String.fromCharCode(97+index%9)+String(9-Math.floor(index/9));
const files='一二三四五六七八九', blackFiles='123456789';
const marks=new Set(['b2','h2','b7','h7','a3','c3','e3','g3','i3','a6','c6','e6','g6','i6']);
function element(tag,cls,text){
  const n=document.createElement(tag);
  if(cls)n.className='xq-'+cls;
  if(text!=null)n.textContent=text;
  return n;
}
function button(id,cls,label,click){
  const b=element('button',cls,label);
  b.type='button';
  b.dataset.testid='xq-'+id;
  b.addEventListener('click',click);
  return b;
}
function token(code){
  const n=element('span','piece');
  n.classList.add(red(code)?'xq-red':'xq-black');
  n.setAttribute('aria-hidden','true');
  n.append(element('span','glyph',characters[code]));
  return n;
}
function inscription(reverse){
  const lines=element('div','lines');
  lines.setAttribute('aria-hidden','true');
  for(let i=0;i<72;i++){
    const square=element('i','box');
    if([3,12,59,68].includes(i))square.classList.add('xq-descend');
    if([4,11,60,67].includes(i))square.classList.add('xq-ascend');
    lines.append(square);
  }
  const river=element('div','river');
  for(const text of reverse?['汉　界','楚　河']:['楚　河','汉　界']){
    river.append(element('span','legend',text));
  }
  lines.append(river);
  return lines;
}
function coords(bottom,reverse){
  const row=element('div',bottom?'south':'north');
  let labels=bottom?'九八七六五四三二一':blackFiles;
  if(reverse)labels=bottom?'987654321':files;
  for(const digit of labels)row.append(element('span','',digit));
  row.setAttribute('aria-hidden','true');
  return row;
}
function record(rows,count){
  const list=element('ol','record');
  if(!rows.length)list.append(element('li','no-moves','红方先行'));
  for(const text of [...rows].reverse().slice(0,count)){
    const [ply,move,key,check]=text.split(' ');
    const row=element('li','entry');
    row.append(element('span','ply',ply),element('span',Number(ply)%2?'red-mark':'black-mark',
      Number(ply)%2?'红':'黑'),element('b','notation',move),element('span','warning',check||''),element('code','coord',key));
    list.append(row);
  }
  return list;
}

export function render(root,state,send){
  const p=state.position,me=state.me,reverse=me===2,mine=!p.over&&p.turn===me;
  const canAccept=mine&&p.offered===3-me;
  const desk=element('section','desk');
  desk.dataset.revision=String(state.revision);
  desk.setAttribute('aria-label','中国象棋对局');
  const choices=new Map(),buttons=new Map(),pieces=new Map();
  let selection='',offer=false,busy=false;
  for(const key of p.legal){
    const from=key.slice(0,2);
    if(!choices.has(from))choices.set(from,new Set());
    choices.get(from).add(key.slice(2));
  }
  const member=id=>state.players.find(x=>x.id===id);

  function submit(action){
    if(p.over||busy||!desk.isConnected)return;
    if(send(action)===false)return;
    busy=true;desk.setAttribute('aria-busy','true');
    for(const b of desk.querySelectorAll('button'))b.disabled=true;
  }
  function modal(title,key){
    const box=element('dialog','dialog');
    const header=element('header','dialog-top');
    box.setAttribute('aria-label',title);
    box.dataset.testid='xq-'+key;
    header.append(element('h2','',title),button('close','btn','关闭',()=>box.close()));
    box.append(header);
    desk.append(box);
    box.addEventListener('close',()=>box.remove(),{once:true});
    box.addEventListener('click',e=>{
      if(e.target!==box)return;
      const r=box.getBoundingClientRect();
      if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)box.close();
    });
    return box;
  }
  function decide(op){
    const agree=op==='accept';
    const dialog=modal(agree?'接受和棋？':'确认认输？',op+'-dialog');
    dialog.append(element('p','copy',agree?'双方同意，本局记为和棋。也可关闭并直接走棋拒绝提和。':'确认后本局结束，对方获胜。'),
      button(op+'-yes','primary',agree?'同意和棋':'确认认输',()=>{
        dialog.close();submit({op});
      }));
    dialog.showModal();
  }
  function seat(id){
    const person=member(id),card=element('section','seat');
    card.classList.add(id===me?'xq-home':'xq-away');
    card.classList.toggle('xq-active',!p.over&&p.turn===id);
    const team=element('div','team');
    const medallion=token(id===1?'K':'k');
    const labels=element('div','who');
    const tag=id===me?'我':person.bot?'陪练':'对手';
    labels.append(element('small','',side(id)+' · '+(person.online?tag:'重连中')),
      element('strong','name',person.name));
    team.append(medallion,labels);
    const gains=element('div','taken');
    const captured=p.captured[id-1];
    gains.dataset.testid='xq-taken-'+id;
    gains.append(element('span','taken-count','已吃 '+captured.length+' 子'));
    const row=element('div','taking');
    const groups=new Map();
    for(const code of captured)groups.set(code,(groups.get(code)||0)+1);
    for(const [code,n] of groups){
      const label=element('span','captured',characters[code]);
      if(n>1)label.append(element('small','',n));
      row.append(label);
    }
    if(captured.length)gains.append(row);
    card.append(team,gains);
    return card;
  }
  function select(key){
    if(!mine||busy)return;
    if(choices.get(selection)?.has(key)){
      const ucci=selection+key;
      return submit(offer?{op:'move',ucci,offer:true}:{op:'move',ucci});
    }
    if(choices.has(key)){
      selection=selection===key?'':key;
      refresh();
    }
  }
  const board=element('div','board'),field=element('div','field'),grid=element('div','grid');
  for(let j=0;j<90;j++){
    const i=reverse?89-j:j;
    const key=square(i),code=p.board[i];
    const b=button('sq-'+key,'point','',()=>select(key));
    b.dataset.square=key;
    b.setAttribute('aria-label',key+' '+(code?side(red(code)?1:2)+characters[code]:'空点'));
    if(marks.has(key)){
      const mark=element('span','mark');
      for(let n=0;n<4;n++)mark.append(element('i',''));
      b.append(mark);
    }
    if(code){
      b.classList.add('xq-filled');b.append(token(code));pieces.set(key,code);
    }
    if(p.last.slice(0,2)===key)b.classList.add('xq-origin');
    if(p.last.slice(2)===key)b.classList.add('xq-destination');
    if(p.check===key)b.classList.add('xq-check');
    buttons.set(key,b);grid.append(b);
  }
  field.append(inscription(reverse),grid);
  board.append(coords(false,reverse),field,coords(true,reverse));
  const banner=element('div','banner'),header=element('div','headline');
  banner.setAttribute('aria-live','polite');
  const winner=p.winner?(p.winner===me?'你获胜了':side(p.winner)+'胜'):'和棋';
  const title=element('strong','result',p.over?winner:p.check?(mine?'请应将':'将军'):mine?'轮到你了':'等待'+side(p.turn));
  title.dataset.testid=p.over?'xq-result':'xq-turn';
  header.append(title,element('span','counter',p.ply?'第 '+p.ply+' 手':'开局'));
  const tip=element('div','tip');
  banner.classList.toggle('xq-danger',!!p.check&&!p.over);
  banner.append(header,tip);
  const log=element('section','journal'),logHead=element('div','log-title');
  logHead.append(element('b','','棋谱'),element('span','',p.repetitions>1?'局面重复 '+p.repetitions+' 次':'未吃子 '+p.quiet+' / 120 手'));
  log.append(logHead,record(p.history,6));
  const controls=element('div','actions');
  const past=button('history','btn','棋谱',()=>{
    const box=modal('棋谱 · 最近 40 手','log');
    box.append(element('p','copy','连续 '+p.quiet+' 手未吃子 · 当前局面出现 '+p.repetitions+' 次'),record(p.history,40));
    box.showModal();
  });
  const help=button('guide','btn','走法',()=>{
    const box=modal('走法与裁定','guidebook');
    for(const [label,value] of [
      ['将帅与士','将帅每次走一格直线，士每次走一格斜线，都不得离开九宫。将帅之间不能同路无遮挡。'],
      ['车、马、炮','车横竖走，不越子。马走日，先直行一格的位置若有子就蹩腿。炮走法如车，吃子须隔一个炮架。'],
      ['象与兵卒','相、象斜走两格，不能过河或塞象眼。兵卒向前走一格，过河后也可横走一格。'],
      ['胜负','受将时必须应将，任何着法不能让己方将帅受攻。被将死或困毙的一方判负。'],
      ['重复与和棋','盘面和轮值方相同的局面第三次出现，单方长将判负，其他重复和棋。本桌不另判长捉。连续 120 手未吃子或双方只余将帅士象时和棋。'],
      ['提和','点提和，再照常走子。对方可接受，继续走棋则拒绝。关闭确认窗不会认输或议和。']
    ])box.append(element('h3','',label),element('p','copy',value));
    box.showModal();
  });
  const draw=button('draw','btn','提和',()=>{
    if(canAccept)return decide('accept');
    if(mine){offer=!offer;refresh();}
  });
  const clear=button('clear','btn','取消',()=>{selection='';refresh();});
  const resign=button('resign','btn','认输',()=>decide('resign'));
  controls.append(past,help,draw,clear,resign);
  desk.append(board,seat(3-me),banner,log,seat(me),controls);
  function refresh(){
    const moves=choices.get(selection);
    for(const [key,b] of buttons){
      const target=moves?.has(key)===true;
      b.disabled=!choices.has(key)&&!target;
      b.classList.toggle('xq-legal',target);
      b.classList.toggle('xq-selected',selection===key);
      b.setAttribute('aria-pressed',String(selection===key));
    }
    draw.hidden=p.over;draw.disabled=!mine;
    draw.textContent=canAccept?'接受提和':offer?'取消提和':'提和';
    draw.classList.toggle('xq-draw-on',canAccept||offer);
    clear.hidden=!selection;
    resign.hidden=!!selection||p.over;
    tip.textContent=p.over?p.message:offer?'本手走子时一并提和':canAccept?'对方提和，走子即婉拒':
      selection?characters[pieces.get(selection)]+' · '+moves.size+' 个合法着点':
      !mine&&p.offered===me?'已随本手提和':mine?'点选己方棋子，再选着点':
      p.ply?'上手　'+p.history.at(-1).split(' ')[1]:'红方先行';
  }
  desk.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&!desk.querySelector('dialog[open]')){selection='';offer=false;refresh();}
  });
  refresh();root.replaceChildren(desk);
}
