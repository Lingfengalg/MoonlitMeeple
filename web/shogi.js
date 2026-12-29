// SPDX-License-Identifier: GPL-3.0-or-later
// Rendering and selection only. Every move, drop and promotion must be in
// this seat's current USI list. No board or movement rule lives in the client.
const digits='一二三四五六七八九';
const names={P:'步兵',L:'香车',N:'桂马',S:'银将',G:'金将',B:'角行',R:'飞车',K:'玉将',
  '+P':'と','+L':'成香','+N':'成桂','+S':'成银','+B':'龙马','+R':'龙王'};
const sequence='RBGSNLP';
const title=code=>code==='k'?'王将':names[code.toUpperCase()]||'';
const side=id=>id===1?'先手':'后手';
const coord=i=>String(9-i%9)+String.fromCharCode(97+Math.floor(i/9));
const kanji=square=>square[0]+digits[square.charCodeAt(1)-97];
function el(tag,cls='',text=''){
  const item=document.createElement(tag);
  if(cls)item.className='sj-'+cls;
  if(text)item.textContent=text;
  return item;
}
function button(id,cls,text,fn){
  const b=el('button',cls,text);
  b.type='button';
  b.dataset.testid='sj-'+id;
  b.addEventListener('click',fn);
  return b;
}
function piece(code,reverse=false){
  const tag=el('span','piece');
  tag.classList.toggle('sj-promoted',code[0]==='+');
  tag.classList.toggle('sj-reverse',reverse);
  tag.classList.toggle('sj-pawn',code.toUpperCase()==='P');
  tag.classList.toggle('sj-major',['R','B','K'].includes(code.at(-1).toUpperCase()));
  tag.setAttribute('aria-hidden','true');
  const face=el('span','face');
  for(const letter of title(code))face.append(el('span','ideograph',letter));
  tag.append(face);
  return tag;
}
function history(items,full=false){
  const list=el('ol','moves');
  if(!items.length)list.append(el('li','empty','双方尚未落子'));
  for(const text of [...items].reverse().slice(0,full?36:5)){
    const [ply,who,mark,usi]=text.trim().split(/\s+/);
    const line=el('li','line');
    line.append(el('span','index',ply),el('strong','notation',who+'  '+mark),el('code','usi',usi));
    list.append(line);
  }
  return list;
}
export function render(root,state,send){
  const p=state.position,me=state.me,own=!p.over&&p.turn===me;
  const desk=el('section','desk');
  desk.setAttribute('aria-label','日本将棋棋局');
  desk.dataset.revision=String(state.revision);
  const grid=el('div','grid'),board=el('div','board'),buttons=new Map(),tiles=new Map();
  const choices=new Map();
  const name=id=>state.players.find(x=>x.id===id)?.name||side(id);
  let selected='',locked=false;
  for(const usi of p.legal){
    const key=usi.slice(0,2),to=usi.slice(2,4);
    if(!choices.has(key))choices.set(key,new Map());
    const moves=choices.get(key);
    if(!moves.has(to))moves.set(to,[]);
    moves.get(to).push(usi);
  }
  function submit(action){
    if(locked||p.over||!desk.isConnected)return;
    if(send(action)!==false){
      locked=true;
      desk.setAttribute('aria-busy','true');
      for(const b of desk.querySelectorAll('button'))b.disabled=true;
    }
  }
  function dialog(text,id){
    const box=el('dialog','dialog');
    box.dataset.testid='sj-'+id;
    box.setAttribute('aria-label',text);
    const header=el('div','dialog-head');
    header.append(el('h2','dialog-title',text),button('close','text-button','关闭',()=>box.close()));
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
  function confirm(op,question,caption){
    const box=dialog(question,op+'-prompt');
    box.append(el('p','copy',caption),button(op+'-yes','primary','确认'+(op==='claim'?'宣言':'认输'),()=>{
      box.close();submit({op});
    }));
    box.showModal();
  }
  function stand(pid){
    const mine=pid===me,current=!p.over&&p.turn===pid;
    const seat=el('section','seat'),head=el('div','seat-name');
    seat.classList.add(mine?'sj-ally':'sj-rival');
    seat.classList.toggle('sj-active',current);
    const person=state.players.find(t=>t.id===pid);
    head.append(el('span','camp',(pid===1?'▲ ':'△ ')+side(pid)),el('b','nickname',name(pid)),
      el('span','badge',!person.online?'重连中':mine?'我':person.bot?'陪练':'对手'));
    const bank=el('div','reserve');
    const supply=p.reserves[pid-1];
    bank.dataset.testid=mine?'sj-reserve':'sj-foe-reserve';
    bank.setAttribute('aria-label',name(pid)+'的持驹');
    for(const code of sequence){
      const count=supply[code];
      if(!count)continue;
      const key=code+'*';
      const cell=mine?button('drop-'+code,'hand','',()=>select(key)):el('span','hand');
      cell.append(piece(code),el('b','quantity',String(count)));
      cell.setAttribute('aria-label','持驹 '+title(code)+' '+count+' 枚');
      if(mine){
        cell.disabled=!choices.has(key);
        buttons.set(key,cell);tiles.set(key,code);
      }
      bank.append(cell);
    }
    if(!bank.childElementCount)bank.append(el('span','empty','暂无持驹'));
    seat.append(head,bank);
    return seat;
  }
  const status=el('div','status'),summary=el('div','summary');
  status.setAttribute('aria-live','polite');
  status.classList.toggle('sj-alert',!!p.check&&!p.over);
  const primary=p.over?(p.winner?(p.winner===me?'你获胜了':name(p.winner)+' 获胜'):'和棋'):
    p.check?(own?'被将军，请应将':'将军'):own?'轮到你了':'等待'+side(p.turn);
  const indicator=el('strong','headline',primary);
  indicator.dataset.testid=p.over?'sj-result':'sj-turn';
  summary.append(el('span','number','第 '+p.ply+' 手'),indicator);
  const detail=el('span','detail');
  status.append(summary,detail);
  function select(key){
    if(!own||locked)return;
    selected=selected===key?'':key;
    refresh();
  }
  function refresh(){
    const possible=choices.get(selected);
    for(const [key,b] of buttons){
      const enabled=choices.has(key)||possible?.has(key);
      b.disabled=!enabled;
      b.classList.toggle('sj-chosen',key===selected);
      b.classList.toggle('sj-legal',!!possible?.has(key));
      b.setAttribute('aria-pressed',String(key===selected));
    }
    cancel.hidden=!selected;quit.hidden=p.over||!!selected;
    const face=selected?title(tiles.get(selected)):'';
    const previous=p.history.at(-1)?.split(/\s+/).slice(1,3).join(' ');
    detail.textContent=p.over?p.message:selected?face+(selected[1]==='*'?'打入':'移至')+' · '+possible.size+' 个可选位置':
      p.repetitions>1?'本局面出现 '+p.repetitions+' 次':own?'点选棋子或持驹，再选着点':previous?'上手  '+previous:'先手先行';
  }
  function clickCell(to){
    if(!own||locked)return;
    const options=choices.get(selected)?.get(to);
    if(!options){
      if(choices.has(to))select(to);
      return;
    }
    const sendMove=usi=>submit({op:'move',usi});
    if(options.length===1)return sendMove(options[0]);
    const moving=tiles.get(selected);
    const box=dialog(kanji(to)+' · 是否升变？','promotion');
    const row=el('div','promotion-actions');
    for(const promote of [true,false]){
      const action=options.find(usi=>usi.endsWith('+')===promote);
      const option=button(promote?'promote':'keep','promotion-choice','',()=>{
        box.close();sendMove(action);
      });
      const code=(promote?'+':'')+moving;
      option.append(piece(code),el('strong','',promote?'升变':'不升变'),el('span','',title(code)));
      row.append(option);
    }
    box.append(row);box.showModal();
  }
  const files=el('div','files'),ranks=el('div','ranks');
  for(let i=0;i<9;i++){
    files.append(el('span','',String(me===1?9-i:i+1)));
    ranks.append(el('span','',digits[me===1?i:8-i]));
  }
  for(let j=0;j<81;j++){
    const i=me===1?j:80-j;
    const code=p.board[i],key=coord(i),cell=button('sq-'+key,'cell','',()=>clickCell(key));
    cell.dataset.square=key;
    const enemy=code&&((code===code.toUpperCase())!==(me===1));
    cell.setAttribute('aria-label',kanji(key)+' '+(code?(enemy?'对方':'己方')+title(code):'空格'));
    if(code){
      cell.append(piece(code,enemy));tiles.set(key,code);
      cell.classList.add('sj-filled');
    }
    if(key===p.last.slice(0,2))cell.classList.add('sj-from');
    if(key===p.last.slice(2,4))cell.classList.add('sj-last');
    if(key===p.check)cell.classList.add('sj-check');
    if((j%9===2||j%9===5)&&[2,5].includes(Math.floor(j/9)))cell.append(el('i','star'));
    buttons.set(key,cell);grid.append(cell);
  }
  board.append(files,grid,ranks);
  const journal=el('section','journal');
  const journalHead=el('div','journal-head');
  journalHead.append(el('strong','','棋谱'),el('span','',p.history.length?'近 '+Math.min(p.history.length,5)+' 手':'平手局'));
  journal.append(journalHead,history(p.history));
  const actions=el('div','actions');
  const notes=button('history','control','棋谱',()=>{
    const box=dialog('棋谱 · 最近 36 手','log');
    box.append(history(p.history,true));box.showModal();
  });
  const guide=button('guide','control','走法',()=>{
    const box=dialog('棋子走法','manual');
    for(const [k,v] of [
      ['玉将、王将','向任一方向走一格。金将不能向斜后方走。'],
      ['银将、桂马','银将走正前或四个斜向一格。桂马向前两格再偏左右一格，能跳过其他棋子。'],
      ['步兵、香车','步兵前进一格。香车沿正前方走任意格，不能越子。'],
      ['角行、飞车','角走斜线，飞走直线，都不能越子。升变为龙马、龙王后，额外可沿其余四向走一格。'],
      ['升变','从敌阵三段出发、进入或留在敌阵均可升变。步、香、桂、银升变后等同金将。无路可走时自动升变。'],
      ['持驹打入','吃到的棋子还原后放入己方持驹。选一枚打到空格，不能同时升变。不可二步、打步诘或打入无路可走之处。'],
      ['千日手','棋盘、双方持驹及行棋方完全相同的局面第四次出现时和棋，连续将军一方判负。达 500 手且当前无将军时和棋。']
    ]){
      box.append(el('h3','',k),el('p','copy',v));
    }
    box.showModal();
  });
  const claim=button('declare','control',p.claim?'可宣言':'入玉',()=>{
    const box=dialog('入玉宣言','declaration');
    box.append(el('p','copy','轮到你时，己王须在敌阵且未被将军。敌阵内的己方非王棋子不少于 10 枚。只计算敌阵内非王棋子和手中持驹，飞、角各 5 分，其余各 1 分，升变同价。'));
    for(const [i,camp] of p.camps.entries()){
      const text=(camp.entered?'已入玉':'未入玉')+'　敌阵 '+camp.count+'/10 枚　'+camp.score+'/'+camp.minimum+' 分';
      box.append(el('h3','',side(i+1)+(i+1===me?' · 我':'')),el('p','copy',text));
    }
    if(p.claim)box.append(button('claim','primary','宣言获胜',()=>{box.close();submit({op:'claim'});}));
    box.showModal();
  });
  const cancel=button('clear','control','取消选择',()=>{selected='';refresh();});
  cancel.hidden=true;
  const quit=button('resign','control','认输',()=>confirm('resign','确认认输？','对手将赢得本局。'));
  quit.hidden=p.over;
  actions.append(notes,guide,claim,quit,cancel);
  desk.append(board,stand(3-me),status,journal,stand(me),actions);
  desk.addEventListener('keydown',event=>{
    if(event.key==='Escape'&&!desk.querySelector('dialog[open]')){selected='';refresh();}
  });
  refresh();
  root.replaceChildren(desk);
}
