// SPDX-License-Identifier: GPL-3.0-or-later
// 大局将棋牌桌：只负责把服务端局面画出来并提交服务端给出的走法令牌（token）。
// 电脑选招和规则判定都在服务器完成。
import {CATALOG} from './taikyoku-names.js';
const B36 = '0123456789abcdefghijklmnopqrstuvwxyz';
const CELLS = 1296;
const COLS = 36;
const SIDE = ['', '先手', '后手'];

function b36(n) { return B36[Math.floor(n / 36)] + B36[n % 36]; }
function unb36(s) { return B36.indexOf(s[0]) * 36 + B36.indexOf(s[1]); }
function parseToken(token) {
  const from = unb36(token.slice(0, 2));
  const to = unb36(token.slice(2, 4));
  const suffix = token.slice(4);
  if (!suffix) return { from, to, kind: 'normal', promo: 0, mid: null, token };
  const promo = suffix[0] === suffix[0].toUpperCase() ? 1 : 0;
  const low = suffix[0].toLowerCase();
  if (low === 'r') return { from, to, kind: 'range', promo, mid: null, token };
  if (low === 'a') return { from, to, kind: 'area', promo, mid: unb36(suffix.slice(1, 3)), token };
  if (low === 'i') return { from, to, kind: 'igui', promo, mid: unb36(suffix.slice(1, 3)), token };
  return { from, to, kind: 'normal', promo, mid: null, token };
}
// For preview only. Legality still comes exclusively from the acting seat's tokens.
function losses(mv,board){
  const path=[];
  if (mv.kind==='range'){
    const r=Math.floor(mv.from/COLS),c=mv.from%COLS;
    const dy=Math.floor(mv.to/COLS)-r,dx=mv.to%COLS-c;
    const inc=Math.sign(dy)*COLS+Math.sign(dx);
    for(let j=1;j<Math.max(Math.abs(dy),Math.abs(dx));j++)path.push(mv.from+inc*j);
  }
  if(mv.mid!=null)path.push(mv.mid);
  if(mv.from!==mv.to)path.push(mv.to);
  const taken=path.filter(i=>board[i]);
  const friends=taken.filter(i=>Math.sign(board[i])===Math.sign(board[mv.from]));
  return {friends,opponents:taken.length-friends.length};
}
function pieceInfo(code) { return CATALOG[Math.abs(code)] || ['？', '未知', 0, '']; }
function coord(idx) { return '行' + (Math.floor(idx / COLS) + 1) + '列' + (idx % COLS + 1); }
function el(tag, cls = '', text = '') {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text) node.textContent = text;
  return node;
}
function button(id, cls, text, onClick) {
  const node = el('button', cls, text);
  node.type = 'button';
  node.dataset.testid = id;
  node.addEventListener('click', onClick);
  return node;
}

export function render(root, state, send) {
  const p = state.position;
  const me = state.me;
  const own = !state.arena && !p.over && p.turn === me;
  const board = p.board;
  const id=[state.code,state.match,me].join('/');
  let prior=root.tyView?.id===id?root.tyView:null;
  const retained=prior?.ply===p.ply&&prior?.last===p.last;
  const oldFocus=prior?.grid.contains(document.activeElement);
  const oldX=prior?.scroll.scrollLeft??0, oldY=prior?.scroll.scrollTop??0;
  const desk = el('section', 'desk');
  desk.setAttribute('aria-label', '大局将棋棋局');
  root.dataset.revision = String(state.revision);

  const nameOf = id => state.players.find(x => x.id === id)?.name || SIDE[id] || '';
  const fromMap = new Map();
  for (const token of p.legal) {
    const mv = parseToken(token);
    Object.assign(mv,losses(mv,board));
    if (!fromMap.has(mv.from)) fromMap.set(mv.from, new Map());
    const byTo = fromMap.get(mv.from);
    if (!byTo.has(mv.to)) byTo.set(mv.to, []);
    byTo.get(mv.to).push(mv);
  }
  const lastMove = p.last ? parseToken(p.last) : null;
  const visualToActual = j => me === 1 ? j : CELLS - 1 - j;
  const actualToVisual = i => me === 1 ? i : CELLS - 1 - i;

  let selected=retained&&own&&fromMap.has(prior.selected)?prior.selected:-1;
  let inspect=!!prior?.inspect,point=prior?.point??visualToActual(25*COLS+17);
  let locked = false;
  const cells = prior?.cells??new Map();
  root.onActionRejected=()=>{
    if(!desk.isConnected||!locked)return;
    locked=false;
    desk.removeAttribute('aria-busy');
    refresh();
  };

  function submit(action) {
    if (locked || p.over || !desk.isConnected) return;
    if (send(action) !== false) {
      locked = true;
      desk.setAttribute('aria-busy', 'true');
      detail.textContent='等待对局确认…';
    }
  }
  function dialog(text, id) {
    const box = el('dialog', 'dialog');
    box.dataset.testid = id;
    box.setAttribute('aria-label', text);
    const head = el('div', 'dialog-head');
    head.append(el('h2', 'dialog-title', text), button(id + '-close', 'text-button', '关闭', () => box.close()));
    box.append(head);
    desk.append(box);
    box.addEventListener('close', () => box.remove(), { once: true });
    box.addEventListener('click', e => {
      if (e.target !== box) return;
      const r = box.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) box.close();
    });
    return box;
  }
  function confirmResign() {
    if(locked||p.over)return;
    const box = dialog('确认认输？', 'ty-resign-prompt');
    box.append(el('p', 'copy', '对手将赢得本局。'),
      button('ty-resign-yes', 'primary', '确认认输', () => { box.close(); submit({ op: 'resign' }); }));
    box.showModal();
  }
  function promoName(id) {
    const info = CATALOG[id];
    return info && info[3] ? info[3] : '成子';
  }
  function optionLabel(mv) {
    const id = Math.abs(board[mv.from]);
    let text;
    if (mv.kind === 'igui') text = '居食：原地吃掉 ' + coord(mv.mid);
    else if (mv.kind === 'area') text = '两步吃：经 ' + coord(mv.mid) + ' → ' + coord(mv.to);
    else {
      text = '走到 ' + coord(mv.to);
      if (mv.kind === 'range') text += '（飞越吃）';
    }
    if (mv.promo) text += ' · 升变为' + promoName(id);
    if(mv.opponents)text+=' · 吃对手 '+mv.opponents+' 枚';
    if(mv.friends.length)text+=' · 损失己方 '+mv.friends.length+' 枚';
    return text;
  }
  function choose(to, options) {
    if (options.length === 1 && !options[0].friends.length && to!==selected) {
      submit({ op: 'move', m: options[0].token });
      return;
    }
    const risky=options.some(x=>x.friends.length);
    const box = dialog(risky?'这步会移除己方棋子':coord(to) + ' · 选择走法', 'ty-choice');
    if(risky)box.append(el('p','loss-note','飞越吃会清除沿途和落点的低阶子。关闭窗口可保留选择。'));
    const row = el('div', 'options');
    options.forEach((mv, index) => {
      const choice=button('ty-option-' + index, 'option', optionLabel(mv), () => {
        // Choosing a variant never doubles as consent to friendly loss.
        if(mv.friends.length){
          const names=mv.friends.map(i=>pieceInfo(board[i])[0]+' '+coord(i)).join('、');
          row.replaceChildren(el('strong','warning','将失去 '+mv.friends.length+' 枚己棋'),
            el('p','loss-list',names),
            button('ty-cancel-cost','option','取消，保留选择',()=>box.close()),
            button('ty-accept-cost','primary','确认损失 '+mv.friends.length+' 枚并落子',()=>{
              box.close();submit({op:'move',m:mv.token});
            }));
          row.querySelector('button')?.focus();
          return;
        }
        box.close();submit({op:'move',m:mv.token});
      });
      if(mv.friends.length)choice.classList.add('risk');
      row.append(choice);
    });
    box.append(row);
    box.showModal();
  }
  function clickCell(i) {
    if(locked)return;
    setPoint(i);
    if(inspect||!own){picked();return;}
    const possible = selected >= 0 ? fromMap.get(selected) : null;
    const options = possible ? possible.get(i) : null;
    if (options) { choose(i, options); return; }
    if (i === selected){selected=-1;refresh();return;}
    if (fromMap.has(i)) { selected = i; refresh(); return; }
    if (selected < 0 && board[i]) { picked();return; }
    if (selected >= 0) { selected = -1; refresh(); }
  }

  const grid = prior?.grid??el('div', 'board');
  grid.setAttribute('role','group');
  grid.setAttribute('aria-label','大局将棋，36行36列。方向键移动，空格或回车确认。');
  for (let j = 0; j < CELLS; j++) {
    const i = visualToActual(j);
    const code = board[i];
    let cell=cells.get(i);
    if(!cell){
      cell=el('button','cell');
      cell.type='button';
      cells.set(i,cell);grid.append(cell);
    }
    const priorMark=prior?.marks.has(i);
    const marked=lastMove&&[lastMove.from,lastMove.to,lastMove.mid].includes(i);
    cell.tabIndex=i===point?0:-1;
    if(prior&&prior.board[i]===code&&!priorMark&&!marked)continue;
    cell.className='cell';cell.replaceChildren();
    cell.dataset.testid = 'ty-cell-' + i;
    cell.dataset.idx = String(i);
    if (j % 3 === 2) cell.classList.add('seam-x');
    if (Math.floor(j / COLS) % 3 === 2) cell.classList.add('seam-y');
    let label = coord(i) + ' 空格';
    if (code) {
      const info = pieceInfo(code);
      const side = code > 0 ? 1 : 2;
      cell.classList.add('s' + side);
      if (info[2]) cell.classList.add('prom');
      const kanji = info[0];
      let length = 1;
      try { length = Array.from(kanji).length; } catch (e) { length = kanji.length; }
      const span = el('span', 'pc len' + Math.min(4, length), kanji);
      span.setAttribute('aria-hidden', 'true');
      cell.append(span);
      label = coord(i) + ' ' + kanji + ' ' + SIDE[side];
    }
    if (lastMove) {
      if (i === lastMove.from) cell.classList.add('from');
      if (i === lastMove.to){
        cell.classList.add('last');
        if(prior&&prior.ply+1===p.ply&&!document.hidden)cell.classList.add('fresh');
      }
      if (i === lastMove.mid){cell.classList.add('via');label+=' 上手吃子处';}
    }
    cell.setAttribute('aria-label', label);
    cell.dataset.label=label;
  }

  function setPoint(i){
    cells.get(point).tabIndex=-1;
    point=i;cells.get(i).tabIndex=0;
    if(root.tyView)root.tyView.point=i;
  }
  grid.onclick=event=>{
    const cell=event.target.closest?.('[data-idx]');
    if(cell)clickCell(Number(cell.dataset.idx));
  };
  grid.onkeydown=event=>{
    const pos=actualToVisual(point);
    const dx={ArrowLeft:-1,ArrowRight:1}[event.key]||0;
    const dy={ArrowUp:-1,ArrowDown:1}[event.key]||0;
    if(!dx&&!dy)return;
    event.preventDefault();
    const x=pos%COLS+dx,y=Math.floor(pos/COLS)+dy;
    if(x<0||x>=COLS||y<0||y>=COLS)return;
    setPoint(visualToActual(y*COLS+x));
    cells.get(point).focus({preventScroll:true});
    cells.get(point).scrollIntoView({block:'nearest',inline:'nearest'});
    if(inspect)picked();
  };

  // 辅助指针提示。触屏和键盘可以用常驻查子按钮。
  const tip = el('div', 'tip');
  tip.hidden = true;
  desk.append(tip);
  function hideTip() { tip.hidden = true; }
  function showTip(cell, idx) {
    const code = board[idx];
    if (!code) { hideTip(); return; }
    const info = pieceInfo(code);
    const side = code > 0 ? 1 : 2;
    tip.replaceChildren(
      el('strong', 'tip-big s' + side, info[0]),
      el('span', 'tip-sub', info[1] + ' · ' + SIDE[side] + (info[2] ? ' · 已成子' : '')));
    tip.hidden = false;
    const r = cell.getBoundingClientRect();
    let x = r.right + 8;
    let y = r.top + r.height / 2 - tip.offsetHeight / 2;
    if (x + tip.offsetWidth > innerWidth - 6) x = r.left - tip.offsetWidth - 8;
    if (x < 6) x = 6;
    if (y < 6) y = 6;
    if (y + tip.offsetHeight > innerHeight - 6) y = innerHeight - tip.offsetHeight - 6;
    tip.style.left = Math.round(x) + 'px';
    tip.style.top = Math.round(y) + 'px';
  }
  grid.onmouseover=event=>{
    if(!window.matchMedia?.('(hover:hover)').matches)return;
    const cell = event.target.closest ? event.target.closest('.cell') : null;
    if (cell) showTip(cell, Number(cell.dataset.idx));
    else hideTip();
  };
  grid.onmouseleave=hideTip;

  const thinking = !p.over && !own && state.players.some(x => x.id === p.turn && x.bot);
  const status = el('section', 'status');
  const summary = el('div', 'summary');
  const headline = el('strong', 'headline',
    p.over ? (p.winner ? (p.winner === me ? '你获胜了' : nameOf(p.winner) + ' 获胜') : '和棋')
      : own ? '轮到你了' : thinking ? '电脑思考中…' : '等待' + (SIDE[p.turn] || ''));
  headline.dataset.testid = p.over ? 'ty-result' : 'ty-turn';
  summary.append(el('span', 'number', '第 ' + p.ply + ' 手'), headline);
  const detail = el('span', 'detail');
  detail.dataset.testid = 'ty-detail';
  detail.setAttribute('aria-live','polite');
  status.append(summary, detail);
  function picked(){
    const code=board[point],info=pieceInfo(code);
    detail.textContent=cells.get(point).dataset.label+(code?' · '+info[1]+(info[3]?' · 可升为'+info[3]:''):'');
  }

  const journal = el('section', 'journal');
  const journalHead = el('div', 'journal-head');
  journalHead.append(el('strong', '', '棋谱'), el('span', '', '无进展 ' + p.noProgress + ' 手'));
  function historyList(items, full = false) {
    const list = el('ol', 'moves');
    if (!items.length) list.append(el('li', 'empty', '双方尚未落子'));
    for (const text of [...items].reverse().slice(0, full ? 36 : 5)) {
      const line = el('li', 'line');
      const parts = text.match(/^(\d+)\s+(\S+)\s+(.*?)\s{2}(\S+)$/);
      if (parts) {
        line.append(el('span', 'index', parts[1]), el('strong', 'notation', parts[2] + ' ' + parts[3]), el('code', 'token', parts[4]));
      } else {
        line.textContent = text;
      }
      list.append(line);
    }
    return list;
  }
  journal.append(journalHead, historyList(p.history));

  function seat(pid) {
    const person = state.players.find(x => x.id === pid);
    const mine = pid === me;
    const active = !p.over && p.turn === pid;
    const box = el('section', 'seat ' + (mine ? 'ally' : 'rival'));
    box.classList.toggle('active', active);
    const head = el('div', 'seat-name');
    head.append(el('span', 'camp', (pid === 1 ? '▲ ' : '△ ') + SIDE[pid]),
      el('b', 'nickname', nameOf(pid)),
      el('span', 'badge', !person || !person.online ? '重连中' : state.arena ?
        (state.arena.ready.includes(pid) ? 'AI 在线' : '待绑定') : mine ? '我' : '对手'));
    const counts = p.counts && p.counts[pid - 1];
    const info = el('div', 'count', counts ? '棋子 ' + counts.pieces + ' · 王族 ' + counts.royals : '');
    box.append(head, info);
    return box;
  }

  const actions = el('div', 'actions');
  const cancel = button('ty-clear', 'control', '取消选择', () => { selected = -1; refresh(); });
  cancel.hidden = true;
  const quit = button('ty-resign', 'control', '认输', confirmResign);
  quit.hidden = p.over;
  const notes = button('ty-history', 'control', '棋谱', () => {
    const box = dialog('棋谱 · 最近 36 手', 'ty-log');
    box.append(historyList(p.history, true));
    box.showModal();
  });
  actions.append(notes, cancel, quit);

  const scroll = el('div', 'scroll');
  scroll.append(grid);
  scroll.addEventListener('scroll', hideTip);
  const frame = el('div', 'frame');
  frame.append(scroll);
  const main = el('div', 'main');
  const toolbar=el('div','mapbar');
  const levels=[0,24,34,44];
  let level=prior?.level??(state.arena?0:window.matchMedia?.('(pointer:coarse)').matches?2:1);
  const view=root.tyView={id,point,ply:p.ply,last:p.last,board,cells,scroll,grid,level,
    marks:new Set(lastMove?[lastMove.to,lastMove.from,lastMove.mid]:[]),selected,inspect};
  const zooms=levels.map((px,i)=>{
    const b=button('ty-zoom-'+i,'size-btn',['全盘','小','中','大'][i],()=>scale(i));
    b.title=px?px+' 像素一格':'缩放至全盘';
    return b;
  });
  const home=button('ty-home','size-btn','己阵',()=>center(visualToActual(25*COLS+17)));
  const last=button('ty-last','size-btn','上手',()=>{if(lastMove)center(lastMove.to);});
  last.disabled=!lastMove;
  const info=button('ty-inspect','size-btn','查子',()=>{
    inspect=!inspect;selected=-1;
    refresh();if(inspect)picked();
  });
  toolbar.append(...zooms,home,last,info);
  main.append(toolbar,frame);
  function center(i){
    const index=actualToVisual(i);
    scroll.scrollLeft=(index%COLS+.5)*grid.offsetWidth/COLS-scroll.clientWidth/2;
    scroll.scrollTop=(Math.floor(index/COLS)+.5)*grid.offsetHeight/COLS-scroll.clientHeight/2;
    setPoint(i);
    if(inspect)picked();
  }
  function scale(i,restore=false){
    // Fit centers the grid in whichever axis has extra space.
    const x=grid.offsetWidth>scroll.clientWidth?(scroll.scrollLeft+scroll.clientWidth/2)/grid.offsetWidth:.5;
    const y=grid.offsetHeight>scroll.clientHeight?(scroll.scrollTop+scroll.clientHeight/2)/grid.offsetHeight:.5;
    level=view.level=i;
    grid.style.setProperty('--pitch',levels[i]+'px');
    grid.classList.toggle('fit',i===0);
    zooms.forEach((b,j)=>b.setAttribute('aria-pressed',String(j===i)));
    hideTip();
    if(restore){scroll.scrollLeft=oldX;scroll.scrollTop=oldY;return;}
    if(selected>=0||inspect)center(selected>=0?selected:point);
    else{
      scroll.scrollLeft=x*grid.offsetWidth-scroll.clientWidth/2;
      scroll.scrollTop=y*grid.offsetHeight-scroll.clientHeight/2;
    }
  }
  const panel = el('aside', 'panel');
  panel.append(seat(3 - me), status, journal, seat(me), actions);
  desk.append(main, panel);
  desk.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !desk.querySelector('dialog[open]') && (selected >= 0||inspect)) {
      inspect=false;selected = -1;
      refresh();
    }
  });

  function refresh() {
    const possible = selected >= 0 ? fromMap.get(selected) : null;
    for(const i of grid.highlighted||[]){
      const cell=cells.get(i);
      cell.classList.remove('legal','cap','igui','risk','chosen');
      cell.setAttribute('aria-label',cell.dataset.label);
      cell.removeAttribute('aria-pressed');
    }
    grid.highlighted=new Set();
    view.selected=selected;view.inspect=inspect;
    info.setAttribute('aria-pressed',String(inspect));
    if(selected>=0){
      grid.highlighted.add(selected);
      const mark=cells.get(selected);mark.classList.add('chosen');
      mark.setAttribute('aria-pressed','true');
    }
    if (possible) {
      for (const [to, options] of possible) {
        const cell = cells.get(to);
        if (!cell) continue;
        const isCap = options.some(m=>m.opponents>0);
        const risk=Math.max(...options.map(m=>m.friends.length));
        grid.highlighted.add(to);
        if(risk)cell.classList.add('risk');
        cell.setAttribute('aria-label',cell.dataset.label+
          (risk?' · 注意，最多损失己方 '+risk+' 枚':isCap?' · 可吃子':' · 可以走到'));
        if (to === selected) cell.classList.add('igui');
        else cell.classList.add('legal');
        if (isCap) cell.classList.add('cap');
      }
    }
    cancel.hidden = selected < 0;
    quit.hidden = p.over;
    if (p.over) {
      detail.textContent = p.message;
    } else if(inspect){
      picked();
    } else if(state.arena){
      detail.textContent=p.history.at(-1)||'双机就绪 · 等待首手';
    } else if (selected >= 0) {
      const info = pieceInfo(board[selected]);
      const count = possible ? possible.size : 0;
      const risk=possible&&Array.from(possible.values()).some(group=>group.some(m=>m.friends.length));
      detail.textContent=info[0]+' · '+coord(selected)+' · '+count+' 个落点'+(risk?'。橙色将损失己棋，请核对。':'');
    } else if (own && lastMove && state.options?.solo) {
      const what=pieceInfo(board[lastMove.to])[0];
      const where=lastMove.kind==='igui'?'居食 '+coord(lastMove.mid):'至'+coord(lastMove.to);
      detail.textContent='电脑：'+what+' '+where+' · 点「上手」定位';
    } else if (own) {
      detail.textContent = '选己方棋子，再点亮起的格子。橙色会损失己棋。';
    } else {
      detail.textContent = thinking ? nameOf(p.turn) + ' 正在选招' : '等待 ' + nameOf(p.turn) + ' 走棋';
    }
  }
  refresh();
  root.replaceChildren(desk);
  scale(level,!!prior);
  if(!prior&&level!==0)center(lastMove?lastMove.to:point);
  if(oldFocus)cells.get(point)?.focus({preventScroll:true});
  prior=null;

}
