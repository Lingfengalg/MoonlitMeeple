// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import {tabletop} from './tablekit.mjs';
import {until} from './local.mjs';

await tabletop('spades',async ({a,b,players,join,act,captures,check,leave,report})=>{
  await join({'sp-target':500});
  const pos=()=>a.state.position;
  const seen=new Set();
  let forced=0,humanBids=0,humanPlays=0;
  async function shot(label) {
    if(seen.has(label))return;
    seen.add(label);
    for(const c of players){
      const size=await c.page.locator('.spades').evaluate(n=>{
        const box=n.getBoundingClientRect();
        const rect=Array.from(n.querySelectorAll('.sp-card,.sp-action,.sp-seat,.sp-played')).map(x=>x.getBoundingClientRect());
        return [n.scrollWidth-n.clientWidth, n.scrollHeight-n.clientHeight, rect.filter(r=>r.left<box.left-1||r.right>box.right+1||r.bottom>box.bottom+1).length];
      });
      assert(size.every(n=>n<=1),label+' '+c.label+' '+size.join(','));
    }
    await captures(label);
  }
  async function stable(){
    await until(()=>a.state.revision===b.state.revision&&(pos().over||players.some(c=>c.state.me===pos().turn)),'human seat or result',14000,12);
    const {hand,legal,...aa}=pos(), {hand:second,legal:other,...bb}=b.state.position;
    assert.deepEqual(aa,bb);
    assert(!hand.some(c=>second.includes(c)));
    for(const c of players){
      const p=c.state.position;
      assert.equal(p.hand.length,p.counts[c.state.me-1]);
      assert.equal(p.counts.reduce((a,b)=>a+b,0)+p.trick.length+p.taken.reduce((a,b)=>a+b,0)*4,52);
      assert(!('hands' in p||'deck' in p||'seed' in p));
      if(c.state.me!==p.turn)assert.deepEqual(p.legal,[]);
      if(!p.result.length){
        const visible=await c.page.locator('.sp-card').evaluateAll(rows=>rows.map(x=>[x.dataset.card,!x.disabled]));
        assert.deepEqual(visible.map(x=>x[0]),p.hand);
        assert.deepEqual(visible.filter(x=>x[1]).map(x=>x[0]),p.legal);
      }
    }
  }
  await stable();
  await shot('bid');
  check('Two independent hands, seat-specific controls, default target 500');
  while(!pos().over&&report.moves<900){
    const c=players.find(x=>x.state.me===pos().turn),p=c.state.position;
    if(p.phase==='bid'){
      const highs=p.hand.filter(card=>'AK'.includes(card[0])).length;
      const bid=Math.max(1,Math.min(5,highs+Math.max(0,p.hand.filter(c=>c[1]==='S').length-3)));
      await act(x=>x.tap('sp-bid-'+bid));humanBids++;
    }else if(p.phase==='play'){
      if(p.legal.length<p.hand.length)forced++;
      assert(p.legal.length);
      if(p.trick.length===1)await shot('follow');
      if(p.trick.length>=3)await shot('trick');
      const next=p.legal[0];
      await act(x=>x.tap('sp-card-'+next));humanPlays++;
    }else{
      assert.equal(p.phase,'score');await shot('deal');
      await act(x=>x.tap('sp-next'));
    }
    await stable();
  }
  const p=pos();
  assert(p.over&&Math.max(...p.scores)>=500);
  assert.equal(p.winners.length,2);assert.equal(p.winners[1]-p.winners[0],2);
  assert.equal(humanBids,p.board*2);assert.equal(humanPlays,p.board*26);
  assert(forced>0);
  assert.equal(p.moves,p.board*57-1);
  assert(p.bags.every(n=>n>=0&&n<=9));
  await shot('result');
  check('Thirteen tricks per complete deal, follow constraints and hand privacy');
  check('Rotating deal, team totals and bag rollover');
  check('Match ends at 500 with two partners winning');
  Object.assign(report,{winner:p.winners,scores:p.scores,bags:p.bags,deals:p.board,
    tricks:p.board*13,actions:p.moves,humanPlays,forced});
  await leave();check('Return to hall');
});
