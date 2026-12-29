// SPDX-License-Identifier: GPL-3.0-or-later
// 先在本地预选，只有确认后才向房间发送一次 take。
const labels = ['一', '二', '三', '四'];

function node(tag, kind, text = '') {
  const n = document.createElement(tag);
  n.className = 'nm-' + kind;
  n.textContent = text;
  return n;
}

function button(id, kind, text, onClick) {
  const b = node('button', kind, text);
  b.type = 'button';
  b.dataset.testid = 'nim-' + id;
  b.onclick = onClick;
  return b;
}

export function render(root, state, send) {
  const p = state.position;
  const mine = !p.over && p.turn === state.me;
  const name = id => state.players.find(player => player.id === id).name;
  const total = p.piles.reduce((sum, n) => sum + n, 0);
  const rule = p.misere ? '取最后一颗者负' : '取最后一颗者胜';
  let pile = p.piles.findIndex(n => n > 0);
  let count = 1;

  const table = node('section', 'table');
  const heading = node('header', 'heading');
  const title = node('div', 'title');
  title.append(node('span', 'eyebrow', p.misere ? '反常玩法' : '正常玩法'), node('h1', 'rule', rule));
  const sky = node('div', 'sky');
  sky.setAttribute('aria-hidden', 'true');
  sky.append(node('i', 'moon'), node('i', 'mountains'), node('i', 'water'));
  heading.append(sky, title);

  const seats = node('div', 'seats');
  for (const member of state.players) {
    const player = node('div', 'player');
    const active = p.over ? p.winner === member.id : p.turn === member.id;
    player.classList.toggle('nm-active', active);
    const role = member.id === state.me ? '我' : member.bot ? '陪练' : '对手';
    const status = !member.online ? '重连中' : active ? (p.over ? '获胜' : '行动中') : role;
    const nick = node('strong', 'name', member.name);
    nick.title = member.name;
    player.append(node('span', 'seat', member.id === 1 ? '先' : '后'), nick, node('span', 'tag', status));
    seats.append(player);
  }

  const board = node('div', 'board');
  const rows = p.piles.map((n, i) => {
    const row = button('pile-' + i, 'pile', '', () => {
      if (pile !== i) {
        pile = i;
        count = 1;
        preview();
      }
    });
    row.disabled = !mine || !n;
    row.setAttribute('aria-label', '第' + labels[i] + '堆，余 ' + n + ' 颗');
    const stones = node('span', 'stones');
    stones.setAttribute('aria-hidden', 'true');
    for (let j = 0; j < n; j++) stones.append(node('i', 'stone'));
    if (!n) stones.append(node('span', 'clear', '已取尽'));
    row.append(node('span', 'label', labels[i]), stones, node('b', 'size', n));
    board.append(row);
    return row;
  });

  const panel = node('div', 'panel');
  const caption = node('div', 'caption');
  caption.append(node('b', 'left', '余 ' + total + ' 颗'), node('span', 'moves', '已走 ' + p.moves + ' 手'));
  const log = node('p', 'log', p.last
    ? name(p.last.player) + ' 从第' + labels[p.last.pile] + '堆取走 ' + p.last.count + ' 颗'
    : '每手只选一堆，至少取一颗。');
  const message = node('h2', 'message');
  message.setAttribute('role', 'status');
  panel.append(caption, log, message);

  const choices = node('div', 'choices');
  const all = button('all', 'all', '取整堆', () => {
    count = p.piles[pile];
    preview();
  });
  const take = button('take', 'take', '', () => {
    if (send({op:'take', pile, count}) !== false) {
      for (const b of table.querySelectorAll('button')) b.disabled = true;
    }
  });
  const quantities = Array.from({length:7}, (_, i) => {
    const b = button('count-' + (i + 1), 'number', String(i + 1), () => {
      count = i + 1;
      preview();
    });
    choices.append(b);
    return b;
  });

  function preview() {
    rows.forEach((row, i) => {
      row.setAttribute('aria-pressed', String(i === pile));
      row.querySelectorAll('.nm-stone').forEach((stone, j) => {
        stone.classList.toggle('nm-lift', i === pile && j >= p.piles[i] - count);
      });
    });
    quantities.forEach((b, i) => {
      b.disabled = i >= p.piles[pile];
      b.setAttribute('aria-pressed', String(i + 1 === count));
    });
    message.textContent = '第' + labels[pile] + '堆 · 选取数量';
    take.textContent = '取走 ' + count + ' 颗';
  }

  if (p.over) {
    message.dataset.testid = 'nim-result';
    message.textContent = name(p.winner) + ' 获胜';
    panel.append(node('p', 'detail', name(p.last.player) + ' 拿到了最后一颗星石。'));
  } else if (mine) {
    const actions = node('div', 'actions');
    actions.append(all, take);
    panel.append(choices, actions);
    preview();
  } else {
    message.textContent = '等待 ' + name(p.turn) + ' 取石';
  }
  table.append(heading, seats, board, panel);
  root.replaceChildren(table);
  root.dataset.revision = String(state.revision);
}
