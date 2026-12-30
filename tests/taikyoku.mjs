// SPDX-License-Identifier: GPL-3.0-or-later
// 由大厅进入，两端分别操作。校验认输、吃光王族、重复局面和离桌。
import assert from 'node:assert/strict';
import {tabletop} from './tablekit.mjs';
import {until} from './local.mjs';

await tabletop('taikyoku', async ({a, b, join, sync, act, captures, check, leave, report}) => {
  report.winners = [];
  await join();
  assert.equal(a.state.position.turn, 1);
  assert.equal(a.state.position.ply, 0);
  assert.equal(a.state.position.legal.length, 512);
  assert.equal(b.state.position.legal.length, 0);
  check('Two human seats start without any trainer bot');

  const rendered=async()=>Promise.all([a,b].map(c=>c.page.locator(
    '.taikyoku[data-revision="'+c.state.revision+'"]').waitFor()));
  await rendered();
  await a.tap('chat-open');await b.tap('chat-open');
  await a.ui('chat-input').fill('看得到我下一手吗');
  await a.tap('chat-send');
  await b.ui('chat-log').getByText('看得到我下一手吗',{exact:true}).waitFor();
  await a.tap('chat-close');await b.tap('chat-close');
  check('Room chat arrives on the touch device before the first move');
  const centerCheck=async c=>{
    await c.tap('ty-zoom-0');
    await c.tap('ty-zoom-2');
    const error=await c.page.locator('.taikyoku .scroll').evaluate(s=>
      [Math.abs(s.scrollLeft-(s.scrollWidth-s.clientWidth)/2),
       Math.abs(s.scrollTop-(s.scrollHeight-s.clientHeight)/2)]);
    assert(error.every(x=>x<=1),'center offset '+error);
  };
  await centerCheck(a);await centerCheck(b);

  // Check deliberate loss confirmation on an untouched initial board.
  await a.tap('ty-cell-1193');
  await a.tap('ty-cell-1217');
  await a.tap('ty-option-0');
  assert.match(await a.ui('ty-accept-cost').innerText(),/24/);
  await a.tap('ty-cancel-cost');
  assert.equal(a.state.position.ply,0);
  await a.tap('ty-clear');
  await b.tap('ty-zoom-3');
  const scroll=b.page.locator('.taikyoku .scroll');
  const before=await scroll.evaluate(e=>{e.scrollTop=530;e.scrollLeft=714;return [e.scrollLeft,e.scrollTop];});
  assert(before.every(n=>n>100));
  check('Friendly loss is not submitted when cancelled and the touch board can pan');

  // 先手（a）走 歩兵：行26列1 -> 行25列1（索引 900 -> 864）
  await act(async c => {
    await c.tap('ty-cell-900');
    assert.equal(await c.ui('ty-cell-864').getAttribute('class').then(v => v.includes('legal')), true);
    await c.tap('ty-cell-864');
  });
  assert.equal(a.state.position.ply, 1);
  assert.equal(a.state.position.turn, 2);
  assert.equal(a.state.position.board[900], 0);
  assert.ok(a.state.position.board[864] > 0);
  check('Seat 1 moves a pawn and both seats synchronize');
  await b.page.locator('.taikyoku[data-revision="'+b.state.revision+'"]').waitFor();
  const after=await scroll.evaluate(e=>[e.scrollLeft,e.scrollTop]);
  assert(after.every((n,i)=>Math.abs(n-before[i])<=1));
  await b.tap('ty-inspect');
  await b.tap('ty-cell-360');
  assert.match(await b.ui('ty-detail').innerText(),/行11列1/);
  await b.tap('ty-inspect');
  await b.tap('ty-home');
  check('Pan survives a new turn and the opposite file is reachable');

  // 后手（b，触控）走对面的 歩兵：行11列36 -> 行12列36（索引 395 -> 431，按自身视角旋转显示）
  await act(async c => {
    await c.tap('ty-cell-395');
    await c.tap('ty-cell-431');
  });
  assert.equal(b.state.position.ply, 2);
  assert.equal(b.state.position.turn, 1);
  assert.ok(b.state.position.board[431] < 0);
  await captures('ply-2');
  await b.page.setViewportSize({width:844,height:390});
  await centerCheck(b);
  await b.tap('ty-zoom-0');
  assert(await b.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await b.tap('ty-last');
  await captures('landscape');
  await b.page.setViewportSize({width:390,height:844});
  check('Seat 2 moves from the rotated board on touch');

  // 先手认输：二次确认后后手获胜
  const revision = a.state.revision;
  await a.tap('ty-resign');
  await a.tap('ty-resign-yes');
  await sync(revision + 1);
  assert.equal(a.state.stage, 'over');
  assert.equal(a.state.position.over, true);
  assert.equal(a.state.position.winner, 2);
  assert.equal(a.state.position.reason, 'resign');
  report.winners.push(a.state.position.winner);
  await b.ui('ty-result').waitFor();
  await a.ui('ty-result').waitFor();
  await captures('result');
  check('Resign is confirmed twice and both seats reach the expected winner');

  for(const width of [320,390]){
    await a.page.setViewportSize({width,height:width===320?568:844});
    assert(await a.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    const again=await a.ui('rematch').boundingBox();
    const inspect=await a.ui('ty-inspect').boundingBox();
    assert(again&&inspect&&again.y+again.height<=inspect.y,'rematch covers the toolbar');
    await a.tap('ty-inspect');
    assert.equal(await a.ui('ty-inspect').getAttribute('aria-pressed'),'true');
    await a.tap('ty-inspect');
  }
  await captures('narrow-host');
  await a.page.setViewportSize({width:1440,height:900});
  check('Rematch and board are both usable on small host screens');

  async function sequence(tokens,reason,winner){
    const rev=a.state.revision;
    await a.tap('rematch');await sync(rev+1);await rendered();
    assert.equal(a.state.position.ply,0);
    assert.equal(a.state.stage,'play');
    for(const token of tokens){
      await act(async c=>{
        assert(c.state.position.legal.includes(token));
        const alternatives=c.state.position.legal.filter(t=>t.slice(0,4)===token.slice(0,4));
        await c.tap('ty-cell-'+parseInt(token.slice(0,2),36));
        await c.tap('ty-cell-'+parseInt(token.slice(2,4),36));
        if(await c.ui('ty-choice').isVisible())await c.tap('ty-option-'+alternatives.indexOf(token));
        if(await c.ui('ty-accept-cost').isVisible())await c.tap('ty-accept-cost');
      });
      await rendered();
      for(const c of [a,b])assert.equal(c.state.position.last,token);
    }
    for(const c of [a,b]){
      assert.equal(c.state.stage,'over');
      assert.equal(c.state.position.reason,reason);
      assert.equal(c.state.position.winner,winner);
      await c.ui('ty-result').waitFor();
      await c.tap('ty-history');
      assert.equal(await c.ui('ty-log').locator('li').count(),tokens.length);
      await c.tap('ty-log-close');
    }
    report.winners.push(winner);
    await captures(reason);
    check('Both views agree after '+tokens.length+' moves: '+reason);
  }
  await sequence(['wh1hr','bpcp','1h1jr','cpbp','xh0h','bpcp','0h0i'],'royal',1);
  const cycle=['oana','bpcp','naoa','cpbp'];
  await sequence([...cycle,...cycle],'repetition',0);
  await leave();

  // Two separate private games: desktop takes sente, touchscreen takes gote.
  for (const c of [a,b]) {
    await c.ui('open-taikyoku-ai').scrollIntoViewIfNeeded();
    assert(await c.ui('open-taikyoku').isVisible());
  }
  await captures('modes');
  for (const c of [a,b]) {
    await c.tap('open-taikyoku-ai');
    assert(!await c.ui('listed').isVisible());
    await c.ui('ty-side').selectOption(c.mobile?'2':'1');
    await c.ui('ty-level').selectOption(c.mobile?'hard':'normal');
    assert.equal(await c.ui('submit').innerText(),'开始人机对战');
  }
  await captures('solo-settings');
  for (const c of [a,b]) {
    const side=c.mobile?2:1;
    await c.tap('submit');
    await until(()=>c.state?.stage==='play'&&c.state.position.turn===side,'solo start');
    assert.equal(c.state.host,side);
    assert.equal(c.state.me,side);
    assert.equal(c.state.position.ply,side-1);
    assert.equal(c.state.players[2-side].bot,true);
    assert.equal(c.state.listed,false);
    assert.equal(c.state.options.level,c.mobile?'hard':'normal');
    assert(!await c.ui('room-code').isVisible());
    assert(!await c.ui('chat-open').isVisible());
    const token=c.state.position.legal.find(t=>t.length===4);
    assert(token);
    await c.tap('ty-cell-'+parseInt(token.slice(0,2),36));
    await c.tap('ty-cell-'+parseInt(token.slice(2,4),36));
    if(await c.ui('ty-choice').isVisible())await c.tap('ty-option-0');
    await until(()=>c.state.position.ply===side+1,'computer reply');
    await c.page.locator('.taikyoku[data-revision="'+c.state.revision+'"]').waitFor();
    assert.equal(c.state.position.turn,side);
    assert.equal(await c.ui('ty-turn').innerText(),'轮到你了');
    assert.match(await c.ui('ty-detail').innerText(),/电脑：.*上手/);
    await c.tap('ty-last');
    await c.tap('ty-home');
    report.moves+=2;
  }
  assert.notEqual(a.state.code,b.state.code);
  check('Dedicated private games start without a lobby, computer plays both sides');
  await captures('solo');
  for(const c of [a,b]){
    await c.tap('ty-resign');await c.tap('ty-resign-yes');
    await c.tap('rematch');
    await until(()=>c.state.match===2&&c.state.position.turn===c.state.me,'solo rematch');
    assert.equal(c.state.position.ply,c.state.me-1);
    assert.equal(c.state.options.level,c.mobile?'hard':'normal');
    await c.tap('ty-resign');await c.tap('ty-resign-yes');
    await c.ui('ty-result').waitFor();
  }
  await leave();
  check('Solo rematch keeps side and level, including a new computer opening');
});
