// SPDX-License-Identifier: GPL-3.0-or-later
// A worked example for a PR. Actions go through real desktop and touch buttons.
import assert from 'node:assert/strict';
import {tabletop} from './tablekit.mjs';
await tabletop('nim',async ({a,b,join,act,captures,check,leave,report})=>{
  report.winners=[];
  for(const misere of [false,true]){
    await join({'nim-rule':Number(misere)});
    assert.equal(a.state.position.misere,misere);
    assert.deepEqual(a.state.position.piles,[1,3,5,7]);
    assert.equal(await b.ui('nim-pile-0').isEnabled(),false);
    check('Only the active seat can select, rule '+Number(misere));
    if(!misere){
      await a.tap('nim-pile-3');await a.tap('nim-count-2');
      assert.equal(b.state.position.moves,0);
      await captures('selection');check('Preview stays on this client');
    }
    for(const pile of [0,1,2,3]){
      const state=await act(async c=>{
        await c.tap('nim-pile-'+pile);
        await c.tap('nim-all');await c.tap('nim-take');
      });
      assert.equal(state.piles[pile],0);assert.deepEqual(state,b.state.position);
      if(pile===0&&misere)await captures('misere');
    }
    assert.equal(a.state.stage,'over');
    assert.equal(a.state.position.winner,misere?1:2);
    report.winners.push(a.state.position.winner);
    await b.ui('nim-result').waitFor();await a.ui('nim-result').waitFor();
    if(misere)await captures('result');
    check('Both seats reached the expected winner under rule '+Number(misere));
    await leave();
  }
});
