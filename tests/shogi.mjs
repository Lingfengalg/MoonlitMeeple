// SPDX-License-Identifier: GPL-3.0-or-later
// A seven-ply legal mate via two real clients, including a captured bishop drop.
import assert from 'node:assert/strict';
import {tabletop} from './tablekit.mjs';
const line=['7g7f','3c3d','8h2b+','4a5b','B*4b','5a4a','2b3a'];

await tabletop('shogi',async ({a,b,players,join,act,captures,check,leave,report})=>{
  async function ready(){
    await Promise.all(players.map(c=>c.page.locator('.sj-desk[data-revision="'+c.state.revision+'"]').waitFor()));
    for(const c of players){
      const shape=await c.page.evaluate(()=>{
        const board=document.querySelector('.sj-board').getBoundingClientRect();
        const desk=document.querySelector('.shogi');
        const controls=document.querySelector('.sj-actions').getBoundingClientRect();
        return {
          count:document.querySelectorAll('.sj-cell').length,
          right:Math.max(board.right,controls.right)-innerWidth,
          bottom:Math.max(board.bottom,controls.bottom)-innerHeight,
          widthOverflow:desk.scrollWidth-desk.clientWidth
        };
      });
      assert.equal(shape.count,81);
      assert(shape.widthOverflow<=1&&shape.right<1.5&&shape.bottom<1.5,JSON.stringify(shape));
    }
    assert.deepEqual(a.state.position.board,b.state.position.board);
    assert.deepEqual(a.state.position.history,b.state.position.history);
    assert.deepEqual(a.state.position.reserves,b.state.position.reserves);
    for(const c of players){
      if(c.state.me!==c.state.position.turn||c.state.position.over)assert.deepEqual(c.state.position.legal,[]);
    }
  }
  await join();await ready();
  assert.equal(a.state.position.legal.length,30);
  assert.equal(await a.page.locator('.sj-cell').first().getAttribute('data-square'),'9a');
  assert.equal(await b.page.locator('.sj-cell').first().getAttribute('data-square'),'1i');
  assert.equal(await b.ui('sj-sq-3c').isDisabled(),true);
  assert.equal(await a.page.locator('.sj-piece').count(),40);
  check('Two mirrored boards and a private initial list of 30 legal moves');
  await captures('opening');
  await b.tap('sj-declare');await b.ui('sj-declaration').waitFor();
  assert.equal(await b.ui('sj-claim').count(),0);await b.tap('sj-close');
  await a.tap('sj-sq-7g');
  assert(await a.ui('sj-sq-7f').isEnabled());
  assert(await a.ui('sj-sq-7e').isDisabled());
  await a.tap('sj-clear');assert(await a.ui('sj-sq-7f').isDisabled());
  assert.equal(a.state.position.ply,0);
  check('Premature declaration blocked, selection cancelled without a move');
  for(const [index,usi] of line.entries()){
    const state=await act(async c=>{
      assert(c.state.position.legal.includes(usi));
      const from=usi.slice(0,2),to=usi.slice(2,4);
      await c.tap(from[1]==='*'?'sj-drop-'+from[0]:'sj-sq-'+from);
      assert(await c.ui('sj-sq-'+to).isEnabled());
      if(usi==='B*4b'){
        assert.equal(c.state.position.reserves[0].B,1);
        assert.equal(await c.ui('sj-sq-5a').isDisabled(),true);
        await captures('drop');
      }
      await c.tap('sj-sq-'+to);
      if(usi.endsWith('+')){
        await c.ui('sj-promotion').waitFor();
        assert(await c.ui('sj-keep').isEnabled());
        assert.equal(c.state.position.ply,index);
        await captures('promotion');
        await c.tap('sj-promote');
      }
    });
    await ready();
    assert.equal(state.ply,index+1);assert.equal(state.last,usi);
    if(usi==='8h2b+'){
      assert.equal(state.board[16],'+B');assert.equal(state.reserves[0].B,1);
      check('Bishop captured and promoted; both players see the same stand');
    }
    if(usi==='B*4b'){
      assert.equal(state.board[14],'B');assert.deepEqual(state.reserves[0],{});
      check('Bishop drop consumes the reserve and returns an unpromoted piece');
    }
  }
  const end=a.state.position;
  assert.equal(a.state.stage,'over');assert.equal(end.reason,'mate');
  assert.equal(end.winner,1);assert.equal(end.check,'4a');assert.deepEqual(end.reserves,[{S:1},{}]);
  assert.deepEqual(end,b.state.position);
  for(const c of players)await c.ui('sj-result').waitFor();
  await captures('mate');
  check('Mate in seven plies, no resignation, independent seats agree');
  report.outcome={ply:end.ply,winner:end.winner,reason:end.reason};
  await b.tap('sj-history');await b.ui('sj-log').waitFor();
  assert.equal(await b.ui('sj-log').locator('.sj-line').count(),7);
  await b.tap('sj-close');check('All seven plies visible on the touch client');
  await leave();
});
