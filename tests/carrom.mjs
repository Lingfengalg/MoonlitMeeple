// SPDX-License-Identifier: GPL-3.0-or-later
// Only user-visible controls advance the game. The test host uses --seed 1234.
import assert from 'node:assert/strict';
import {tabletop} from './tablekit.mjs';

async function ready(players){
  await Promise.all(players.map(c=>c.page.locator('.carrom[data-revision="'+c.state.revision+'"] .cr-board').waitFor()));
}
function checkView([a,b]){
  const {hint:first,...p}=a.state.position;
  const {hint:second,...other}=b.state.position;
  assert.deepEqual(p,other);
  for(const [id,hint] of [[1,first],[2,second]]){
    assert.equal(Boolean(hint),p.turn===id);
    const on=p.discs.filter(([i])=>id===1?i>=1&&i<=9:i>=10&&i<=18).length;
    assert.equal(on+p.potted[id-1],9);
  }
  assert.equal(Number(Boolean(p.cover))+Number(Boolean(p.queen))+
    Number(p.discs.some(([i])=>i===19)),1);
}
async function inspect(players){
  await ready(players);
  for(const seat of players){
    const dims=await seat.page.evaluate(()=>{
      const canvas=document.querySelector('.cr-board');
      const rect=canvas.getBoundingClientRect();
      const fire=document.querySelector('.cr-fire');
      const visible=box=>box.top>=-.5&&box.left>=-.5&&box.bottom<=innerHeight+.5&&box.right<=innerWidth+.5;
      const pixels=canvas.getContext('2d').getImageData(canvas.width/2,canvas.height/2,1,1).data;
      return {square:Math.abs(rect.width-rect.height)<1,visible:visible(rect),painted:pixels[3]===255,
        fire:fire?visible(fire.getBoundingClientRect()):null};
    });
    assert(dims.painted&&dims.square&&dims.visible,JSON.stringify(dims));
    assert.equal(dims.fire,seat.state.me===seat.state.position.turn?true:null);
  }
}
async function aim(c){
  const revision=c.state.revision;
  const board=c.ui('cr-board');
  const {width:w,height:h}=await board.boundingBox();
  const position={x:w*.72,y:h*.31};
  if(c.mobile)await board.tap({position});
  else await board.click({position});
  assert(Number(await c.ui('cr-angle').inputValue())>1);
  assert.equal(c.state.revision,revision);
}
await tabletop('carrom',async({a,b,players,join,act,captures,check,leave,report})=>{
  const stats=report.details={strokes:[0,0],chains:0,coverAt:0,claimedAt:0,peakViewBytes:0};
  await join();
  assert.equal(a.state.position.turn,1);
  assert.equal(a.state.position.discs.length,19);
  assert.deepEqual(a.state.position.potted,[0,0]);
  checkView(players);
  await inspect(players);
  await captures('opening');
  check('Both seats render the full board and only white can break');
  await aim(a);
  await a.ui('cr-base').press('ArrowRight');
  await a.ui('cr-power').press('ArrowLeft');
  assert.equal(Number(await a.ui('cr-base').inputValue()),1);
  assert(Number(await a.ui('cr-power').inputValue())<78);
  assert.equal(a.state.position.shot,0);
  check('Aiming and slider edits stay local until the player fires');
  while(!a.state.position.over && report.moves<70){
    await ready(players);
    const before=a.state.position;
    const c=players.find(x=>x.state.me===before.turn);
    if(report.moves===1){
      assert.equal(c,b);
      await inspect(players);
      await aim(b);
      check('The black seat can aim by touch from its rotated perspective');
      await b.page.setViewportSize({width:844,height:390});
      await inspect(players);
      await b.page.setViewportSize({width:390,height:844});
      await inspect(players);
      check('The active mobile seat can reach the board and fire in both orientations');
    }
    await c.tap('cr-hint');
    assert.equal(await c.ui('cr-hint').getAttribute('aria-pressed'),'true');
    const hint=c.state.position.hint;
    assert.equal(Number(await c.ui('cr-base').inputValue()),hint.base);
    assert(Math.abs(Number(await c.ui('cr-angle').inputValue())-hint.angle)<.06);
    assert.equal(Number(await c.ui('cr-power').inputValue()),hint.power);
    if(report.moves===1)await captures('aim');
    const after=await act(actor=>actor.tap('cr-fire'));
    assert.equal(after.shot,before.shot+1);
    assert.equal(after.last.player,before.turn);
    assert(after.last.frames.length>1&&after.last.frames.length<=21);
    stats.strokes[before.turn-1]++;
    if(after.turn===before.turn)stats.chains++;
    checkView(players);
    for(const seat of players){
      stats.peakViewBytes=Math.max(stats.peakViewBytes,Buffer.byteLength(JSON.stringify(seat.state.position)));
    }
    if(after.cover&&!stats.coverAt){
      stats.coverAt=after.shot;await ready(players);await captures('cover');
      for(const seat of players)assert.match(await seat.ui('cr-queen').textContent(),/下一击/);
    }
    if(after.queen&&!before.queen){
      stats.claimedAt=after.shot;
      await ready(players);await captures('claimed');
    }
  }
  const p=a.state.position;
  assert.equal(a.state.stage,'over');
  assert.equal(p.winner,2,'Use the fixed test seed 1234');
  assert.equal(p.shot,21);
  assert.equal(stats.coverAt,18);
  assert.equal(stats.claimedAt,19);
  assert(stats.chains>0&&stats.strokes.every(n=>n>0));
  assert.deepEqual(p.potted,[8,9]);
  assert.deepEqual(p.result,{winner:2,base:1,bonus:3,points:4,kind:'收齐九子'});
  assert(stats.peakViewBytes<16384);
  check('Both clients agree after every stroke, including the queen and the subsequent cover');
  check('The authoritative position and compact replay fit below 16 KiB in this run');
  await inspect(players);
  for(const seat of players){
    assert.match(await seat.ui('cr-result').textContent(),/获胜/);
    assert.match(await seat.ui('cr-points').textContent(),/4 分/);
  }
  report.winner=p.winner;report.points=p.result.points;
  await captures('result');
  check('Black pockets all nine, scoring one remaining coin plus three for the queen');
  await leave();
  check('Both seats return to the hall');
});
