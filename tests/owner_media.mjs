// SPDX-License-Identifier: GPL-3.0-or-later
// Optional operator check. Uses owner-supplied material only on the loopback origin.
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {base,wsOrigin} from './local.mjs';

const {chromium}=createRequire(import.meta.url)('playwright');
const browser=await chromium.launch({headless:true,args:[
  '--mute-audio','--disable-background-networking','--disable-sync','--no-first-run'
]});
const problems=[];
try{
  const ctx=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:'block'});
  await ctx.route(u=>u.origin!==base,route=>{problems.push('wrong address');return route.abort();});
  await ctx.routeWebSocket(u=>u.origin!==wsOrigin,ws=>{problems.push('wrong WS');return ws.close();});
  const page=await ctx.newPage();
  let reads=0;
  page.on('response',r=>{
    if(r.status()>=400)problems.push('HTTP '+r.status());
    if(r.url()===base+'/_local/desktop-track')reads++;
  });
  page.on('pageerror',e=>problems.push(e.name));
  page.setDefaultTimeout(14000);
  const ui=id=>page.getByTestId(id);
  await page.goto(base+'/freekill#resources');
  await ui('pack-pool-fusion').waitFor();
  const counts={};
  for(const pack of ['standard','tenyear','mobile','fusion']){
    counts[pack]=await ui('pack-pool-'+pack).evaluate(b=>['covered','alternate','avatar','fallback','total'].map(k=>+b.dataset[k]));
    const [exact,alt,avatar,fallback,total]=counts[pack];
    assert.equal(exact+alt+avatar+fallback,total);
  }
  console.log('Exact, alternate, avatar only, fallback, total',JSON.stringify(counts));
  if(process.argv.includes('--snapshot')){
    assert.deepEqual(counts.fusion,[724,18,0,3,745]);
    assert.deepEqual(counts.tenyear,[606,10,0,2,618]);
    assert.deepEqual(counts.mobile,[143,8,0,1,152]);
  }
  await ui('pack-voice').tap();
  await ui('voice-directory').waitFor();
  assert.equal(await ui('voice-enable').getAttribute('aria-pressed'),'false');
  if(process.argv.includes('--snapshot'))assert.match(await ui('voice-directory').innerText(),/5752/);
  await ui('pack-music').tap();
  await ui('music-desktop').waitFor();
  assert.equal(reads,0);
  if(process.argv.includes('--track')){
    await ui('music-desktop').tap();
    await ui('music-track').first().waitFor();
    assert.equal(reads,1);
    assert.equal(await ui('music-play').getAttribute('aria-pressed'),'false');
    assert.equal(await ui('music-mute').getAttribute('aria-pressed'),'true');
    await page.reload();
    await ui('music-track').first().waitFor();
    assert.equal(reads,1);
    assert.equal(await ui('music-play').getAttribute('aria-pressed'),'false');
    assert.equal(await ui('music-mute').getAttribute('aria-pressed'),'true');
    console.log('PASS opt-in local pointer, no autoplay, restored from this browser only');
  }
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  assert.deepEqual(problems,[]);
  console.log('PASS private media UI');
}finally{await browser.close();}
