// SPDX-License-Identifier: GPL-3.0-or-later
// Run against the test service with --seed 1234. No direct WebSocket actions.
import assert from 'node:assert/strict';
import {tabletop} from './tablekit.mjs';

function verifyPositions([a,b]){
  const {legal:left,...first}=a.state.position;
  const {legal:right,...second}=b.state.position;
  assert.deepEqual(first,second);
  const p=first;
  for(const [player,moves] of [[1,left],[2,right]]){
    const sign=player===1?1:-1;
    const onboard=p.board.reduce((sum,n)=>sum+Math.max(0,sign*n),0);
    assert.equal(onboard+p.bar[player-1]+p.off[player-1],15);
    if(p.turn!==player||p.phase!=='move')assert.equal(moves.length,0);
    else {
      assert(moves.length>0);
      if(p.bar[player-1])assert(moves.every(m=>m.src===0));
    }
  }
}

// A deliberately simple test policy, independent of the server's bot.
// Bear off if possible, then favor the closest checker and the larger die.
function pick(p){
  const distance=m=>m.src===0?25:p.turn===1?m.src:25-m.src;
  return [...p.legal].sort((a,b)=>Number(b.dst===25)-Number(a.dst===25)
      ||distance(a)-distance(b)||b.die-a.die)[0];
}

async function rendered(players){
  for(const p of players){
    await p.page.locator('.backgammon[data-revision="'+p.state.revision+'"] .bg-board').waitFor();
  }
}

async function inspect(players){
  await rendered(players);
  for(const seat of players){
    const dims=await seat.page.evaluate(()=>{
      const board=document.querySelector('.bg-board').getBoundingClientRect();
      const actions=document.querySelector('.bg-control').getBoundingClientRect();
      const points=[...document.querySelectorAll('.bg-point')];
      return {
        first:points[0].dataset.testid,last:points.at(-1).dataset.testid,count:points.length,
        visible:board.left>=-.5&&board.right<=innerWidth+.5&&board.top>=-.5&&board.bottom<=innerHeight+.5,
        controls:actions.left>=-.5&&actions.right<=innerWidth+.5&&actions.bottom<=innerHeight+.5,
        blocked:points.filter(node=>!node.disabled).length
      };
    });
    assert.equal(dims.count,24);
    assert.equal(dims.first,seat.state.me===1?'bg-point-13':'bg-point-12');
    assert.equal(dims.last,seat.state.me===1?'bg-point-1':'bg-point-24');
    assert(dims.visible&&dims.controls,JSON.stringify(dims));
    if(seat.state.me!==seat.state.position.turn)assert.equal(dims.blocked,0);
  }
}

await tabletop('backgammon',async({a,b,players,join,act,captures,check,leave,report})=>{
  const stats=report.details={hits:0,returns:0,doubles:0,forcedPasses:0,bearOffs:0,pointClicks:0,menuClicks:0};
  await join();
  assert.deepEqual(a.state.position.opening,[4,1],'Use the fixed-seed server (--seed 1234)');
  assert.deepEqual(a.state.position.pips,[167,167]);
  verifyPositions(players);
  await inspect(players);
  check('Both seats show mirrored boards, correct opening dice and 167 pips');
  await captures('opening');
  await b.page.setViewportSize({width:844,height:390});
  await inspect(players);
  check('Compact touch landscape keeps the board and controls in view');
  await b.page.setViewportSize({width:390,height:844});
  await inspect(players);

  while(!a.state.position.over && report.moves<450){
    const before=a.state.position;
    const current=players.find(p=>p.state.me===before.turn);
    const actor=current.state.position;
    await rendered(players);
    if(before.phase==='roll'){
      const next=await act(c=>c.tap('bg-roll'));
      assert.equal(next.last.op,'roll');
      assert.equal(next.moves,before.moves);
      if(next.rolled[0]===next.rolled[1]){
        stats.doubles++;
        if(next.phase==='move')assert.equal(next.dice.length,4);
        if(stats.doubles===1){await rendered(players);await captures('double');}
      }
    }else{
      const m=pick(actor);
      assert(m&&actor.dice.includes(m.die));
      if(m.src!==0){
        const point='bg-point-'+m.src;
        await current.tap(point);
        if(!report.moves){
          assert.equal(await current.ui(point).getAttribute('aria-pressed'),'true');
          await current.tap('bg-clear');
          assert.equal(await current.ui(point).getAttribute('aria-pressed'),'false');
          assert.equal(a.state.revision,b.state.revision);
          await current.tap(point);await captures('target');
          check('Preview and undo the local source selection without consuming a die');
        }
      }else{
        assert.equal(await current.ui('bg-bar-'+actor.turn).getAttribute('aria-pressed'),'true');
        if(!stats.returns){await inspect(players);await captures('return');}
      }
      const menu='bg-play-'+m.die;
      assert(await current.ui(menu).isEnabled());
      if(m.dst===25&&!stats.bearOffs)await captures('bearoff');
      const viaBoard=m.dst!==25&&before.moves%2===0;
      const next=await act(c=>c.tap(viaBoard?'bg-point-'+m.dst:menu));
      if(viaBoard)stats.pointClicks++;else stats.menuClicks++;
      assert.equal(next.moves,before.moves+1);
      for(const key of ['src','die','dst','hit'])assert.equal(next.last[key],m[key]);
      assert.equal(next.pips[actor.turn-1],before.pips[actor.turn-1]-
        (m.dst===25?(actor.turn===1?m.src:25-m.src):m.die));
      if(m.hit){
        stats.hits++;
        assert.equal(next.bar[2-actor.turn],before.bar[2-actor.turn]+1);
      }
      if(m.src===0){
        stats.returns++;
        assert.equal(next.bar[actor.turn-1],before.bar[actor.turn-1]-1);
      }
      if(m.dst===25){
        stats.bearOffs++;
        assert.equal(next.off[actor.turn-1],before.off[actor.turn-1]+1);
      }
    }
    if(a.state.position.last.skipped?.length)stats.forcedPasses++;
    verifyPositions(players);
  }
  const p=a.state.position;
  assert.equal(p.phase,'over');assert.equal(a.state.stage,'over');
  assert.deepEqual(p.result,{winner:1,kind:'single',points:1});
  assert.deepEqual(p.off,[15,3]);
  assert.equal(p.pips[p.winner-1],0);
  assert.equal(p.moves,117);assert.equal(report.moves,173);
  assert(Object.values(stats).every(count=>count>0));
  check('Both clients agree after all 173 actions and keep exactly 15 checkers per side');
  check('Every hit, compulsory re-entry and bear-off matches the chosen legal move');
  check('Doubles, unusable dice, board and accessible menu inputs all exercised');
  await inspect(players);
  for(const c of players)await c.ui('bg-result').waitFor();
  await captures('result');
  report.winner=p.winner;report.turns=p.round;report.checkerMoves=p.moves;
  check('Both seats show a one-point win after all 15 white checkers bear off');
  await leave();
  check('Both clients returned to the hall');
});
