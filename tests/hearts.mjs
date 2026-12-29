// SPDX-License-Identifier: GPL-3.0-or-later
// node tests/hearts.mjs 8766 · localhost only, two private sessions and two bots.
import assert from 'node:assert/strict';
import {tabletop} from './tablekit.mjs';
import {until} from './local.mjs';

await tabletop('hearts',async ({a,b,players,join,act,captures,check,leave,report})=>{
  const pos=()=>a.state.position, seen=new Set(), deals=[], totals=[0,0,0,0];
  const cycle=['left','right','across','hold'], directions=new Set();
  const costs=c=>c==='QS'?13:Number(c[1]==='H');
  const rank=c=>'23456789TJQKA'.indexOf(c[0]);
  const publicView=({hand,sent,received,legal,...rest})=>rest;
  const chosen=new Map();
  const counts={pass:0,play:0,settled:0};
  let serial=0,forced=0,peak=0,passes=0;
  async function view(c){
    const p=c.state.position, me=c.state.me;
    for(const key of ['hands','choices','deck','seed','rng','pending','stock'])assert(!Object.hasOwn(p,key));
    assert.equal(p.hand.length,p.counts[me-1]);
    const out=p.log.flatMap(t=>t[1]).concat(p.trick);
    assert.equal(out.length+p.counts.reduce((n,k)=>n+k,0),52);
    assert.equal(new Set(out.concat(p.hand)).size,out.length+p.hand.length);
    assert.equal(p.broken,out.some(k=>k[1]==='H'));
    if(p.turn!==me)assert.deepEqual(p.legal,{});
    if(p.phase==='pass'){
      assert.equal(p.received.length,0);
      assert.equal(p.sent.length,p.ready>=me?3:0);
      assert(p.sent.every(k=>p.hand.includes(k)));
    }else if(p.direction==='hold'){
      assert.deepEqual(p.sent,[]);assert.deepEqual(p.received,[]);
    }else{
      assert.equal(p.sent.length,3);assert.equal(p.received.length,3);
      assert.deepEqual(p.sent,chosen.get(me));
      assert(p.received.every(k=>p.hand.includes(k)||out.includes(k)));
    }
    const btns=await c.page.locator('.ht-pick').evaluateAll(nodes=>nodes.map(n=>[n.dataset.card,!n.disabled]));
    assert.deepEqual(btns.map(([card])=>card),p.hand);
    assert.deepEqual(btns.filter(([,ok])=>ok).map(([card])=>card),p.legal.count?p.hand:p.legal.cards||[]);
    if(p.legal.cards){
      if(!out.length)assert.deepEqual(p.legal.cards,['2C']);
      if(p.trick.length){
        const same=p.hand.filter(k=>k[1]===p.trick[0][1]);
        if(same.length)assert.deepEqual(p.legal.cards,same);
        else if(!p.log.length&&p.hand.some(k=>!costs(k)))assert(p.legal.cards.every(k=>!costs(k)));
      }else if(!p.broken&&p.hand.some(k=>k[1]!=='H'))assert(p.legal.cards.every(k=>k[1]!=='H'));
      if(p.legal.cards.length<p.hand.length)forced++;
    }
    peak=Math.max(peak,Buffer.byteLength(JSON.stringify(p)));
  }
  async function paired(){
    await until(()=>!report.errors.length&&a.state.revision===b.state.revision&&
      (pos().over||players.some(c=>c.state.me===pos().turn)),'human turn or end of match',24000,15);
    const rev=a.state.revision,p=pos(),q=b.state.position;
    assert(rev>serial);serial=rev;
    await Promise.all(players.map(c=>c.page.locator('.hearts[data-revision="'+rev+'"]').waitFor()));
    assert.equal(p.direction,cycle[(p.board-1)%4]);
    assert.deepEqual(publicView(p),publicView(q));
    assert(!p.hand.some(k=>q.hand.includes(k)));
    if(p.phase==='play'&&!directions.has(p.direction))directions.add(p.direction);
    if(p.phase==='play'){
      if(p.direction==='left')assert.deepEqual(p.sent,q.received);
      if(p.direction==='right')assert.deepEqual(q.sent,p.received);
    }
    await Promise.all(players.map(view));
  }
  async function layout(c){
    const metrics=await c.page.locator('.hearts').evaluate(root=>{
      const rect=e=>e.getBoundingClientRect(),bound=rect(root);
      const outside=r=>r.width>0&&(r.left<bound.left-1||r.right>bound.right+1||r.top<bound.top-1||r.bottom>bound.bottom+1);
      const overlap=(a,b)=>Math.min(a.right,b.right)-Math.max(a.left,b.left)>1.5&&
        Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1.5;
      const center=rect(root.querySelector('.ht-center>*'));
      const faces=[...root.querySelectorAll('.ht-pick .ht-card')].map(rect);
      const live=[...root.querySelectorAll('.ht-main button,.ht-seat,.ht-center>*')].map(rect);
      return {spill:root.scrollWidth>root.clientWidth+1,clipped:live.concat(faces).filter(outside).length,
        small:faces.filter(f=>f.width<37||f.height<50).length,
        covered:faces.filter((x,i)=>faces.slice(i+1).some(y=>overlap(x,y))).length,
        panels:[...root.querySelectorAll('.ht-seat,.ht-hand')].map(rect).filter(r=>overlap(r,center)).length};
    });
    assert.deepEqual(metrics,{spill:false,clipped:0,small:0,covered:0,panels:0},c.label+' '+JSON.stringify(metrics));
  }
  async function snap(label){
    if(seen.has(label))return;
    await Promise.all(players.map(layout));await captures(label);seen.add(label);
  }
  function score(){
    const p=pos(),sum=[0,0,0,0];
    assert.equal(p.log.length,13);assert.equal(p.log[0][1][0],'2C');
    let expected=p.log[0][0];
    for(const [lead,cards,winner,n] of p.log){
      assert.equal(lead,expected);assert.equal(cards.length,4);
      const best=cards.filter(k=>k[1]===cards[0][1]).sort((x,y)=>rank(y)-rank(x))[0];
      assert.equal(winner,(lead-1+cards.indexOf(best))%4+1);
      assert.equal(n,cards.reduce((v,c)=>v+costs(c),0));
      sum[winner-1]+=n;expected=winner;
    }
    assert.deepEqual(sum,p.taken);assert.equal(sum.reduce((n,k)=>n+k),26);
    const moon=sum.indexOf(26)+1, delta=moon?sum.map(k=>k===26?0:26):sum;
    assert.equal(p.result.moon,moon||null);assert.deepEqual(p.result.delta,delta);
    for(let i=0;i<4;i++)totals[i]+=delta[i];
    assert.deepEqual(totals,p.scores);
    const tied=Math.max(...totals)>=100&&totals.filter(n=>n===Math.min(...totals)).length>1;
    assert.equal(p.result.tied,tied);assert.equal(p.over,Math.max(...totals)>=100&&!tied);
    deals.push({board:p.board,direction:p.direction,delta,moon:moon||null});
  }
  await join();
  assert.equal(a.state.players.length,4);assert.equal(a.state.players.filter(p=>p.bot).length,2);
  check('Two independent clients joined a four-seat table with two bots');
  while(report.moves<1250){
    await paired();
    const p=pos();
    if(p.result)score();
    if(p.over)break;
    const c=players.find(client=>client.state.me===p.turn),own=c.state.position;
    counts[p.phase]++;
    if(p.phase==='pass'){
      if(!seen.has('deal')){
        await snap('deal');
        await b.page.setViewportSize({width:320,height:568});await layout(b);
        await b.page.setViewportSize({width:844,height:390});await layout(b);
        await b.page.setViewportSize({width:390,height:844});
      }
      const list=own.hand.slice(-3);
      chosen.set(c.state.me,list);
      assert(await c.ui('ht-pass').isDisabled());
      for(const card of list)await c.tap('ht-card-'+card);
      assert(await c.ui('ht-pass').isEnabled());assert(await c.ui('ht-card-'+own.hand[0]).isDisabled());
      if(!passes){
        await c.tap('ht-card-'+list[0]);assert(await c.ui('ht-pass').isDisabled());
        await c.tap('ht-card-'+list[0]);assert(await c.ui('ht-pass').isEnabled());
        await snap('choice');
      }
      passes++;
      await act(client=>client.tap('ht-pass'));
    }else if(p.phase==='play'){
      if(!p.log.length&&p.direction!=='hold')await snap('exchange');
      if(p.direction==='hold'&&p.trick.length>=2)await snap('hold');
      if(p.broken&&p.trick.length>=2)await snap('broken');
      const card=own.legal.cards[0];
      await act(client=>client.tap('ht-card-'+card));
    }else{
      assert.equal(p.phase,'settled');assert.equal(c.state.me,a.state.host);
      if(!seen.has('ledger')){
        await b.tap('ht-details');await b.page.locator('dialog.ht-dialog[open]').waitFor();
        assert.equal(await b.page.locator('dialog.ht-dialog .ht-top').count(),13);
        await snap('ledger');await b.tap('ht-close');
      }
      await act(client=>client.tap('ht-next'));
    }
  }
  assert(pos().over&&deals.length);assert.equal(a.state.stage,'over');assert.equal(b.state.stage,'over');
  assert.deepEqual(pos().winners,[totals.indexOf(Math.min(...totals))+1]);
  assert.deepEqual([...directions],cycle);
  assert.equal(counts.play,deals.length*26);assert(forced>0);
  assert.equal(passes,deals.filter(x=>x.direction!=='hold').length*2);
  assert(seen.has('broken')&&seen.has('hold'));
  check('All four pass directions, hidden commitments and private incoming hands');
  check('Both clients enabled only legal plays, including mandatory follows and opening restrictions');
  check('Recomputed every trick, penalty, hand total and winner through natural settlement');
  await snap('final');
  check('Uncovered card targets and controls on desktop, portrait, narrow and landscape viewports');
  report.deals=deals;report.tricks=deals.length*13;report.scores=totals;report.phases=counts;
  report.forced=forced;report.maxPositionBytes=peak;
  await leave();check('Returned to the lobby without surrender');
});
