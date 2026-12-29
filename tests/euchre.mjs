// SPDX-License-Identifier: GPL-3.0-or-later
// node tests/euchre.mjs 8766 · seed 1234, two real clients and two computer players.
import assert from 'node:assert/strict';
import {tabletop} from './tablekit.mjs';
import {until} from './local.mjs';

await tabletop('euchre',async ({a,b,players,join,act,captures,check,leave,report})=>{
  const pos=()=>a.state.position;
  const counts={order:0,name:0,discard:0,play:0,settled:0};
  const team=who=>who%2?'NS':'EW';
  const shown=new Set();
  const deals=[];
  const totals={NS:0,EW:0};
  let forced=0, solo=0, serial=0;
  const view=async c=>{
    const p=c.state.position;
    for(const key of ['deck','hands','rng','seed','kitty','discard'])assert(!Object.hasOwn(p,key));
    assert.equal(p.hand.length,p.counts[c.state.me-1]);
    if(p.turn!==c.state.me)assert.deepEqual(p.legal,{});
    const played=p.log.flatMap(x=>x.cards).concat(p.trick);
    const allSeen=[...p.hand,...played.map(m=>m.card)];
    assert.equal(new Set(allSeen).size,allSeen.length);
    assert.equal(played.length+p.counts.reduce((n,v)=>n+v,0),p.phase==='discard'?21:20);
    assert.equal(p.log.length,p.tricks.NS+p.tricks.EW);
    const cards=await c.page.locator('.eu-pick').evaluateAll(list=>list.map(n=>[n.dataset.card,!n.disabled]));
    assert.deepEqual(cards.map(([k])=>k),p.result?[]:p.hand);
    assert.deepEqual(cards.filter(([,enabled])=>enabled).map(([k])=>k),p.legal.cards||[]);
    if(p.phase==='play' && p.legal.cards && p.legal.cards.length<p.hand.length)forced++;
  };
  const paired=async ()=>{
    await until(()=>!report.errors.length&&a.state.revision===b.state.revision&&
      (pos().over||players.some(c=>c.state.me===pos().turn)),'settled or human to act',24000,15);
    const revision=a.state.revision;
    assert(revision>serial);serial=revision;
    await Promise.all(players.map(c=>c.page.locator('.euchre[data-revision="'+revision+'"]').waitFor()));
    const {hand,legal,...publicA}=pos(), {hand:guest,legal:other,...publicB}=b.state.position;
    assert.deepEqual(publicA,publicB);
    assert(!hand.some(c=>guest.includes(c)));
    await Promise.all(players.map(view));
  };
  async function layout(c){
    const flags=await c.page.locator('.euchre').evaluate(root=>{
      const r=el=>el.getBoundingClientRect();
      const seat=[...root.querySelectorAll('.eu-seat')].map(r);
      const center=r(root.querySelector('.eu-center>*')),bound=r(root),panel=r(root.querySelector('.eu-hand'));
      const cross=(a,b)=>Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1.5&&
        Math.min(a.right,b.right)-Math.max(a.left,b.left)>1.5;
      const outside=b=>b.width>0&&(b.left<bound.left-1||b.right>bound.right+1||
        b.top<bound.top-1||b.bottom>bound.bottom+1);
      const faces=[...root.querySelectorAll('.eu-pick .eu-card')].map(r);
      const edges=[...root.querySelectorAll('div.eu-main button,.eu-seat,.eu-center>*')].map(r);
      return {spots:seat.filter(x=>cross(x,center)).length,hand:cross(panel,center),
        clipped:edges.filter(outside).length,spill:root.scrollWidth>root.clientWidth+1,
        squashed:faces.some(f=>f.width<38||f.height<51),invisible:faces.filter(outside).length};
    });
    assert.deepEqual(flags,{spots:0,hand:false,clipped:0,spill:false,squashed:false,invisible:0},
      c.label+' layout '+JSON.stringify(flags));
  }
  async function capture(label){
    if(shown.has(label))return;
    await Promise.all(players.map(layout));
    await captures(label);shown.add(label);
  }
  async function decide(){
    const p=pos();
    const c=players.find(x=>x.state.me===p.turn);
    assert(c,'human decision required');
    const own=c.state.position;
    counts[p.phase]++;
    switch(p.phase){
      case 'order':
        if(p.board===1){
          await capture('order');
          await b.page.setViewportSize({width:320,height:568});await layout(b);
          await b.page.setViewportSize({width:844,height:390});await layout(b);
          await b.page.setViewportSize({width:390,height:844});
          await act(client=>client.tap('eu-alone'));
          solo++;
        }else if(p.board===2||counts.name>0){
          await act(client=>client.tap('eu-call'));
        }else{
          await act(client=>client.tap('eu-pass'));
        }
        break;
      case 'name': {
        assert.equal(own.legal.suits.length,3);
        assert(await c.ui('eu-suit-'+p.up[1]).isDisabled());
        const choice=own.legal.suits.at(-1);
        await c.tap('eu-suit-'+choice);
        assert.equal(await c.ui('eu-suit-'+choice).getAttribute('aria-pressed'),'true');
        await capture('second');
        await act(client=>client.tap('eu-call'));
        break;
      }
      case 'discard':
        assert.equal(c.state.me,p.dealer);assert.equal(own.hand.length,6);
        await capture('pickup');
        await act(client=>client.tap('eu-card-'+own.legal.cards[0]));
        break;
      case 'play':
        if(p.alone){
          assert.equal(p.resting,((p.maker+1)%4)+1);
          assert(!p.trick.some(m=>m.id===p.resting));
          if(p.trick.length>=2)await capture('solo');
        }else if(p.trick.length>=2)await capture('play');
        await act(client=>client.tap('eu-card-'+own.legal.cards[0]));
        break;
      case 'settled':
        assert.equal(c.state.me,a.state.host);
        assert(!(await b.ui('eu-next').count()));
        if(!shown.has('score')){
          await b.tap('eu-details');await b.page.locator('dialog.eu-dialog[open]').waitFor();
          assert.equal(await b.page.locator('dialog.eu-dialog .eu-best').count(),p.log.length);
          await capture('score');await b.tap('eu-close');
        }
        await act(client=>client.tap('eu-next'));
        break;
      default: throw Error('Unknown phase');
    }
  }
  function score(){
    const p=pos(),r=p.result;
    assert.equal(r.board,deals.length+1);
    if(r.maker){
      assert.equal(p.log.length,5);
      const taken=p.tricks[team(r.maker)], success=taken>=3;
      const expected=success?(taken===5?(r.alone?4:2):1):2;
      assert.equal(r.points,expected);
      assert.equal(r.side,team(r.maker+(success?0:1)));
      for(const t of p.log){
        assert.equal(t.cards.length,r.alone?3:4);
        assert(t.cards.some(move=>move.id===t.winner));
      }
      totals[r.side]+=expected;
    }else{
      assert.equal(r.points,0);assert.equal(p.calls.length,8);
    }
    assert.deepEqual(p.scores,totals);
    deals.push({board:r.board,alone:r.alone,reason:r.reason,points:r.points,side:r.side,tricks:p.log.length});
  }
  await join();
  assert.equal(a.state.players.length,4);assert.equal(a.state.players.filter(c=>c.bot).length,2);
  check('Two independent browser contexts joined a four-seat table with two computer players');
  while(report.moves<1200){
    await paired();
    if(pos().result)score();
    if(pos().over)break;
    await decide();
  }
  assert(pos().over);assert.equal(a.state.stage,'over');assert.equal(b.state.stage,'over');
  assert.deepEqual(pos().winners,totals.NS>=10?[1,3]:[2,4]);
  assert(Math.max(totals.NS,totals.EW)>=10 && Math.min(totals.NS,totals.EW)<10);
  assert(solo===1 && counts.discard && counts.play && counts.settled && forced);
  assert(counts.name,'Use seed 1234 for the second-round suit selection');
  check('No private cards or stock exposed; only legal options were enabled on the acting seat');
  check('First-round loner, dealer pickup, second-round suit exclusion, mandatory follow and live scorebook');
  check('All played hands completed five tricks each. Final score and winning team matched for both clients');
  await capture('final');
  check('Live buttons, seats and played area fit desktop, portrait, narrow and landscape layouts');
  report.deals=deals;report.tricks=deals.reduce((v,d)=>v+d.tricks,0);
  report.scores=totals;report.phases=counts;report.forcedFollows=forced;report.soloCalls=solo;
  await leave();check('Returned to the lobby from natural settlement');
});
