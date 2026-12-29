// SPDX-License-Identifier: GPL-3.0-or-later
// node tests/light.mjs 8766 · start this test instance with --light
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {base,stamp,wsOrigin} from './local.mjs';
const {chromium}=createRequire(import.meta.url)('playwright');
const output=fileURLToPath(new URL('../proof/',import.meta.url));
await mkdir(output,{recursive:true});
const browser=await chromium.launch({headless:true,args:['--disable-background-networking','--mute-audio','--disable-sync']});
const report={...stamp(),browser:browser.version(),pass:false,errors:[],checks:[],samples:[],shots:[]};
try{
  const index=await fetch(base+'/games.json');
  assert.equal(index.headers.get('x-moonlit-mode'),'light');
  const manifest=await index.json(), count=Object.keys(manifest.games).length;
  const ranked=Object.values(manifest.games).filter(g=>g.rank).length;
  for(const mobile of [false,true]){
    const label=mobile?'mobile':'desktop';
    const ctx=await browser.newContext({viewport:mobile?{width:390,height:844}:{width:1440,height:900},
      isMobile:mobile,hasTouch:mobile,reducedMotion:'reduce',locale:'zh-CN',serviceWorkers:'block'});
    const page=await ctx.newPage(),seen=[];
    page.on('request',r=>{
      const url=new URL(r.url());
      if(url.origin!==base)report.errors.push('external request');
      seen.push(url.pathname);
    });
    page.on('pageerror',e=>report.errors.push('Page '+e.name));
    page.on('response',r=>{if(r.status()>=400)report.errors.push('HTTP '+r.status());});
    page.on('websocket',w=>{if(w.url()!==wsOrigin+'/tables')report.errors.push('unexpected socket');});
    await page.goto(base+'/');
    await page.locator('.signal.live').waitFor();
    await page.locator('[data-testid=open-spades]:enabled').waitFor();
    await page.waitForLoadState('networkidle');
    const sample=await page.evaluate(()=>{
      const rows=[...performance.getEntriesByType('navigation'),...performance.getEntriesByType('resource')];
      return {bytes:rows.reduce((a,r)=>a+r.transferSize,0),width:innerWidth,doc:document.documentElement.scrollWidth};
    });
    report.samples.push({label,...sample});
    assert(sample.bytes>0&&sample.bytes<=64*1024);assert.equal(sample.width,sample.doc);
    assert(!seen.some(x=>/\.(jpg|png|webp|ogg|mp3|wav)$|rankings|roster|free-resources|spades[.]js/.test(x)));
    assert.equal(await page.locator('.game-card').count(),count);
    assert.equal(await page.locator('.game-card:disabled').count(),0);
    const toggle=page.getByTestId('low-data');assert.equal(await toggle.getAttribute('aria-pressed'),'true');
    const shot='low-data-'+label+'.png';
    await page.screenshot({path:output+shot,animations:'disabled'});
    report.shots.push(shot);
    const press=async b=>mobile?b.tap():b.click();
    await press(page.locator('[data-nav=ranking]'));
    await page.locator('#ranking li').first().waitFor();
    const entries=await page.locator('#ranking li').count();
    const first=page.locator('#ranking li').first();
    assert.equal(await first.locator('button').count(),0);
    assert.match(await first.innerText(),/伯明翰/);
    await page.locator('#ready-only').check();
    assert.equal(await page.locator('#ranking li').count(),ranked);
    await page.locator('#find').fill('#2324');
    assert.equal(await page.locator('#ranking li').count(),1);
    await press(page.locator('#ranking li button'));
    assert(await page.getByTestId('submit').isVisible());
    await press(page.locator('[data-close]'));
    report.ranking={entries,ranked,pending:entries-ranked};
    assert(!seen.includes('/rivers.jpg'));
    await press(page.locator('[data-nav=home]'));
    await press(toggle);
    await page.waitForLoadState('networkidle');
    await page.waitForFunction(()=>performance.getEntriesByType('resource').some(r=>r.name.endsWith('/rivers.jpg')));
    assert.equal(await toggle.getAttribute('aria-pressed'),'false');
    await press(toggle);
    await page.goto(base+'/?lite=1');
    await page.locator('.signal.live').waitFor();
    assert.equal(await toggle.getAttribute('aria-pressed'),'true');
    assert.equal(seen.filter(x=>x==='/rivers.jpg').length,1);
    report.checks.push(label+' lightweight start, ranked filtering and explicit full art');
    await ctx.close();
  }
  assert.deepEqual(report.errors,[]);report.pass=true;
}finally{
  await browser.close();await writeFile(output+'light-test.json',JSON.stringify(report,null,2)+'\n');
}
console.log('light PASS',report.samples,report.ranking);
