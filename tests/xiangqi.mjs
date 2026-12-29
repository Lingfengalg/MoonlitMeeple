// SPDX-License-Identifier: GPL-3.0-or-later
// Seven plies to a stacked-cannon mate from the initial position.
import assert from 'node:assert/strict';
import {tabletop} from './tablekit.mjs';
const line=['h2e2','a6a5','e2e6','i6i5','b2b5','g6g5','b5e5'];

await tabletop('xiangqi',async ({a,b,players,join,act,captures,check,leave,report})=>{
  async function ready(){
    for(const c of players){
      await c.page.locator('.xq-desk[data-revision="'+c.state.revision+'"]').waitFor();
      const shape=await c.page.evaluate(()=>{
        const board=document.querySelector('.xq-board').getBoundingClientRect();
        const controls=document.querySelector('.xq-actions').getBoundingClientRect();
        const desk=document.querySelector('.xiangqi');
        return {
          count:document.querySelectorAll('.xq-point').length,
          widthOverflow:desk.scrollWidth-desk.clientWidth,
          right:Math.max(board.right,controls.right)-innerWidth,
          bottom:Math.max(board.bottom,controls.bottom)-innerHeight
        };
      });
      assert.equal(shape.count,90);
      assert(shape.widthOverflow<=1&&shape.right<1.5&&shape.bottom<1.5,JSON.stringify(shape));
      const p=c.state.position;
      if(c.state.me!==p.turn||p.over)assert.deepEqual(p.legal,[]);
    }
    for(const name of ['board','history','captured','last','offered','check','quiet','repetitions']){
      assert.deepEqual(a.state.position[name],b.state.position[name],name);
    }
  }
  await join();await ready();
  assert.equal(a.state.position.legal.length,44);
  assert.equal(await a.page.locator('.xq-grid .xq-piece').count(),32);
  assert.equal(await a.page.locator('.xq-point').first().getAttribute('data-square'),'a9');
  assert.equal(await b.page.locator('.xq-point').first().getAttribute('data-square'),'i0');
  assert(await b.ui('xq-sq-a6').isDisabled());
  check('Two mirrored boards with 32 pieces and 44 opening moves for red alone');
  await captures('opening');
  await b.tap('xq-guide');await b.ui('xq-guidebook').waitFor();await b.tap('xq-close');
  await a.tap('xq-resign');await a.ui('xq-resign-dialog').waitFor();await a.tap('xq-close');
  await a.tap('xq-sq-h2');
  assert(await a.ui('xq-sq-e2').isEnabled());
  assert(await a.ui('xq-sq-h7').isDisabled());
  assert(await a.ui('xq-sq-h9').isEnabled());
  await a.tap('xq-clear');assert(await a.ui('xq-sq-e2').isDisabled());
  assert.equal(a.state.position.ply,0);
  check('Guide and resignation close safely. A cannon cannot capture its screen');
  for(const [index,ucci] of line.entries()){
    const position=await act(async c=>{
      assert(c.state.position.legal.includes(ucci),ucci);
      if(index===0){
        await c.tap('xq-draw');assert.equal(await c.ui('xq-draw').textContent(),'取消提和');
      }
      if(index===1){
        assert.equal(c.state.position.offered,1);
        await c.tap('xq-draw');await c.ui('xq-accept-dialog').waitFor();await c.tap('xq-close');
      }
      const target='xq-sq-'+ucci.slice(2);
      await c.tap('xq-sq-'+ucci.slice(0,2));
      assert(await c.ui(target).isEnabled());
      assert.equal(await c.page.locator('.xq-legal').count(),
        c.state.position.legal.filter(key=>key.startsWith(ucci.slice(0,2))).length);
      if(index===2)await captures('target');
      await c.tap(target);
    });
    await ready();
    assert.equal(position.ply,index+1);
    assert.equal(position.last,ucci);
    if(index===1){
      assert.equal(position.offered,0);
      check('An offer travels with the move. Playing on declines it');
    }
    if(index===2){
      assert.deepEqual(position.captured,[['p'],[]]);assert.equal(position.quiet,0);
      assert.match(await b.ui('xq-taken-1').textContent(),/已吃 1 子/);
      check('A cannon captures over a pawn. Both clients agree on captures and counter reset');
    }
    if(index===5)await captures('stack');
  }
  const end=a.state.position;
  assert.equal(a.state.stage,'over');assert.equal(end.reason,'mate');
  assert.equal(end.winner,1);assert.equal(end.check,'e9');assert.equal(end.quiet,4);
  assert.equal(end.history[0],'1 炮二平五 h2e2');
  assert.equal(end.history.at(-1),'7 炮八平五 b5e5 将');
  assert.deepEqual(end,b.state.position);
  for(const c of players){
    await c.ui('xq-result').waitFor();
    assert.equal(await c.page.locator('.xq-check').getAttribute('data-square'),'e9');
    assert.equal(await c.page.locator('.xq-point:enabled').count(),0);
  }
  await captures('mate');
  check('Stacked cannon mate in seven plies without resignation. No further moves allowed');
  report.outcome={ply:end.ply,winner:end.winner,reason:end.reason};
  await b.tap('xq-history');await b.ui('xq-log').waitFor();
  assert.equal(await b.ui('xq-log').locator('.xq-entry').count(),7);
  await b.tap('xq-close');
  check('The touch client displays all seven moves in Chinese and UCCI notation');
  await leave();
});
