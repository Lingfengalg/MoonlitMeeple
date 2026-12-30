// SPDX-License-Identifier: GPL-3.0-or-later
// node tests/local_art.mjs 8765 | node tests/local_art.mjs 8766 --fixture
// Run only on loopback. Browsers start with empty storage. No art is uploaded.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import {get} from 'node:http';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { base, wsOrigin, stamp, until, checkView, compareViews } from './local.mjs';
const require=createRequire(import.meta.url);
const {chromium}=require('playwright');
const fixture=process.argv.includes('--fixture');
const media=process.argv.includes('--media');
const skills=process.argv.includes('--skills');
// Use a streamed HTTP reader. Node 24.19's fetch parser can assert on a
// compressed multi-hundred KiB body when the loopback server closes its socket.
function localManifest(which,header){
  return new Promise((resolve,reject)=>{
    const req=get(base+'/_local/'+which+'/manifest',{headers:{[header]:'1','Accept-Encoding':'identity'},
      agent:false,signal:AbortSignal.timeout(12000)},response=>{
      const parts=[];let length=0;
      response.on('error',reject).on('data',chunk=>{
        length+=chunk.length;
        if(length>2*1024*1024)return req.destroy(Error('Oversized local index'));
        parts.push(chunk);
      }).on('end',()=>{
        try{assert.equal(response.statusCode,200);resolve(JSON.parse(Buffer.concat(parts).toString('utf8')));}
        catch(error){reject(error);}
      });
    });
    req.on('error',reject);
  });
}
const soundIndex=new Map();
if(media){
  const names=await localManifest('voice','X-Moonlit-Voice');
  for(const [k,v] of Object.entries(names.sounds))soundIndex.set(v,k);
  assert(soundIndex.size>0);
}
const root=fileURLToPath(new URL('../.local/',import.meta.url));
await mkdir(root,{recursive:true});
const out=await mkdtemp(join(root,fixture?'art-fixture-':'art-daily-'));
const result={...stamp(),fixture,pass:false,screens:[],sessions:[],issues:[]};
const index=await localManifest('art','X-Moonlit-Art');
result.mounted=Object.keys(index.images).length;
result.matchedBlob=index.verified.length;
if(fixture) {
  assert.equal(result.mounted,60);
  assert.equal(result.matchedBlob,0);
}
console.log('Local entries',result.mounted,'matched upstream',result.matchedBlob,'fixture',fixture);
const channel=process.env.BROWSER_CHANNEL;
assert(!channel || ['chrome','msedge'].includes(channel));
const browser=await chromium.launch({headless:true,channel:channel||undefined,
  args:['--disable-background-networking','--disable-sync','--no-first-run','--mute-audio']});
result.browser=browser.version();
async function player(phone) {
  const context=await browser.newContext({viewport:phone?{width:390,height:844}:{width:1366,height:768},
    isMobile:phone,hasTouch:phone,serviceWorkers:'block',acceptDownloads:false,locale:'zh-CN'});
  const p={phone,context,received:0,images:new Set(),events:new Set(),visuals:new Set()};
  await context.route('**/*',r=>{
    const req=r.request(), url=new URL(req.url());
    if(url.origin!==base||req.resourceType()==='media'||req.method()!=='GET') {
      result.issues.push('External or unexpected request');return r.abort();
    }
    return r.continue();
  });
  await context.routeWebSocket(url=>url.origin!==wsOrigin,ws=>{result.issues.push('External socket');return ws.close();});
  if(media)await context.addInitScript(()=>{
    const start=AudioBufferSourceNode.prototype.start;
    window.__played=0;
    AudioBufferSourceNode.prototype.start=function(...args){window.__played++;return start.apply(this,args);};
  });
  p.voices=new Set();p.invocations=new Map();
  const page=p.page=await context.newPage();
  p.ui=id=>page.getByTestId(id);
  p.tap=el=>phone?el.tap():el.click();
  page.setDefaultTimeout(media?25000:9000);
  page.on('response',r=>{
    if(r.status()>=400)result.issues.push('HTTP '+r.status());
    if(media&&r.url().includes('/_local/voice/')&&r.status()===200){
      const key=soundIndex.get(r.url().split('/').at(-1));
      if(key)p.voices.add(key);
    }
    if(r.url().includes('/_local/art/')&&r.request().resourceType()==='image'&&r.status()===200) {
      if(!r.headers()['content-type'].startsWith('image/'))result.issues.push('Not an image');
      p.images.add(r.url().split('/').at(-1));
    }
  });
  page.on('pageerror',e=>result.issues.push('JavaScript '+e.name));
  page.on('console',m=>{if(m.type()==='error')result.issues.push('Console error');});
  page.on('websocket',ws=>{
    ws.on('framesent',({payload})=>{
      if(/resource_pak|_local\/(?:art|voice|fonts)|[.]png|[.]jpg|[.]mp3|[.]ttf|blob:|image\/generals/.test(String(payload)))result.issues.push('Asset leaked to game');
    });
    ws.on('framereceived',({payload})=>{
      try {
        const message=JSON.parse(payload);
        if(message.type==='error')throw new Error('An action was rejected');
        if(message.type!=='state')return;
        p.state=message.state;checkView(p.state);p.received++;
        for(const cue of p.state.cues||[]){
          p.events.add(cue.kind);
          if(media&&cue.kind==='skill'&&cue.title){
            const visible=p.state.players.find(x=>x.id===cue.actor)?.general;
            if(visible)p.invocations.set(cue.seq,{title:cue.title,general:visible.key,voice:cue.voiceNumber});
          }
        }
      } catch(e){p.failure=e;}
    });
  });
  const entry=await page.goto(base+'/freekill',{waitUntil:'domcontentloaded'});
  assert.equal(entry.status(),200);
  await p.ui('lobby').waitFor();
  await page.evaluate(async()=>{await (await import('./pack.js')).ensureArt();});
  if(fixture)assert.equal(p.images.size,0,'Lobby should not download the whole pack');
  return p;
}
function healthy(p){
  if(p.failure)throw p.failure;
  assert.deepEqual(result.issues,[]);
  return true;
}
async function imageCheck(p,selector,key,allowFallback=true) {
  const item=p.page.locator(selector).first();
  await item.waitFor({state:'visible'});
  if(index.images[key]) {
    await item.evaluate(el=>el.decode());
    const data=await item.evaluate(el=>({width:el.naturalWidth,height:el.naturalHeight,
      asset:el.dataset.asset,origin:el.dataset.origin,url:el.src}));
    assert(data.width>0&&data.height>0);
    assert.equal(data.asset,key);
    assert.equal(data.url,base+'/_local/art/'+index.images[key]);
    assert(p.images.has(index.images[key]),'Missing local HTTP response for '+key);
    assert(['原包已核对','本机目录'].includes(data.origin));
  }else if(allowFallback) {
    const kind=await item.getAttribute('data-art');
    assert(['avatar','alternate','fallback'].includes(kind),'Unknown fallback '+kind);
    if(kind==='alternate'){
      const data=await item.evaluate(async el=>{await el.decode();return {...el.dataset,url:el.src};});
      assert.equal(data.requestedAsset,key);
      assert.notEqual(data.asset,key);
      assert(index.images[data.asset] && p.images.has(index.images[data.asset]));
      assert.equal(data.url,base+'/_local/art/'+index.images[data.asset]);
    }
  }
}
async function shot(p,name) {
  const page=p.page;
  await page.evaluate(async()=>{
    const visible=Array.from(document.images).filter(x=>x.loading!=='lazy'&&x.getBoundingClientRect().width);
    await Promise.all(visible.map(x=>x.decode().catch(()=>{})));
  });
  const layout=await page.evaluate(()=>({width:innerWidth,height:innerHeight,scroll:document.documentElement.scrollWidth,
    broken:[...document.images].filter(x=>x.complete&&!x.naturalWidth&&x.getBoundingClientRect().width).length,
    live:[...document.images].filter(x=>x.naturalWidth&&x.getBoundingClientRect().width&&x.src.includes('/_local/art/')).length}));
  assert(layout.scroll<=layout.width+1,'Viewport overflow');
  assert.equal(layout.broken,0);
  const file=name+'-'+(p.phone?'mobile':'desktop')+'.png';
  await page.screenshot({path:join(out,file),animations:name.includes('finish-fx')?'allow':'disabled',caret:'hide'});
  result.screens.push({file,...layout});
}
async function openResources(p) {
  await p.tap(p.ui('resources'));
  await p.ui('pack-dialog').waitFor();
  const counts={};
  for(const key of ['standard','tenyear','mobile','fusion']){
    counts[key]=await p.ui('pack-pool-'+key).evaluate(e=>[+e.dataset.covered,+e.dataset.total]);
  }
  assert.deepEqual(Object.values(counts).map(x=>x[1]),[25,618,152,745]);
  if(fixture)assert.deepEqual(Object.values(counts).map(x=>x[0]),[5,6,6,7]);
  if(!result.mounted)assert(Object.values(counts).every(x=>!x[0]));
  result.pools=counts;
  await shot(p,'resources');
  if(!p.phone) {
    await p.tap(p.ui('pack-rescan'));
    await p.page.waitForFunction(()=>document.querySelector('[data-testid="pack-notice"]')?.textContent.includes('本机目录已更新'));
    await p.tap(p.ui('pack-pool-mobile'));
    assert.match(await p.page.locator('.pack-right h3').innerText(),/手杀/);
    if(fixture) {
      await p.tap(p.ui('pack-check'));
      await p.page.waitForFunction(()=>document.querySelector('[data-testid="pack-notice"]')?.textContent.includes('已解码 60 / 60 项 · 失败 0 项'));
      assert.equal(p.images.size,60);
      result.decoded=60;
      await shot(p,'private-check');
    }
  }
  await p.tap(p.ui('pack-close'));
  await p.page.reload({waitUntil:'domcontentloaded'});
  await p.ui('lobby').waitFor();
  const reloaded=await p.page.evaluate(async()=>{
    const pack=await import('./pack.js');await pack.ensureArt();
    return [pack.listAssets().length,pack.packInfo().length];
  });
  assert.deepEqual(reloaded,[result.mounted,0],'A blank browser profile must reload mounted files');
}
async function move(p,id) {
  const old=p.state.request.id;
  await p.tap(p.ui(id));
  await until(()=>healthy(p)&&p.state?.request?.id!==old,id+' accepted');
}
async function draft(p,who,pool) {
  p.hero=who;
  const label=pool+'-'+who;
  await p.tap(p.ui('pick-general'));
  await p.ui('catalog-search').fill(who);
  const tile='[data-testid="catalog-item"][data-key="'+who+'"]';
  await imageCheck(p,tile+' .war-figure','general:'+who);
  await p.tap(p.page.locator(tile));
  await imageCheck(p,'.index-info .war-figure','general:'+who);
  if(fixture&&who==='liubei')await p.page.locator('.index-info img[data-asset="avatar:liubei"]').waitFor();
  await shot(p,label+'-catalog');
  if(index.images['general:'+who]){
    await p.tap(p.page.locator('.index-headshot .index-hero .pack-magnify'));
    await imageCheck(p,'#pack-zoom .pack-zoom-image','general:'+who);
    await shot(p,label+'-zoom');
    await p.tap(p.ui('pack-zoom-close'));
    await p.page.locator('#pack-zoom').waitFor({state:'detached'});
  }
  await move(p,'catalog-pick');
  const choice='[data-testid="general"][aria-pressed="true"]';
  await imageCheck(p,choice+' .war-figure','general:'+who);
  await shot(p,label+'-draft');
  const peek=p.page.locator('[data-testid="choice-info"][data-id="'+who+'"]');
  await p.tap(peek);
  await imageCheck(p,'dialog[open] .general-detail .war-figure','general:'+who);
  await shot(p,label+'-detail');
  await p.tap(p.ui('close').first());
  await move(p,'confirm');
}
async function board(p,pool) {
  const key='general:'+p.hero;
  await imageCheck(p,'.self .regalia .war-figure',key);
  await p.ui('hand-card').first().waitFor();
  if(fixture||media) {
    await p.page.waitForFunction(()=>{
      const cards=[...document.querySelectorAll('[data-testid="hand-card"]')];
      return cards.length&&cards.every(c=>c.querySelector('.pack-card')?.naturalWidth);
    });
  }
  if(media){
    const original=p.page.locator('.self .regalia img[data-asset^="kingdom:"]').first();
    await original.waitFor();await original.evaluate(el=>el.decode());
    const button=p.page.locator('.skill-wrap button[data-skin]').first();
    await button.waitFor();
    const image=await button.evaluate(el=>getComputedStyle(el).backgroundImage);
    assert(image.includes('/_local/art/'),'Expected local skill background');
    if(!p.phone){
      await p.tap(p.ui('motion'));await p.tap(p.ui('table-music'));
      await p.ui('music-title').waitFor();await p.tap(p.ui('pack-close'));
      await p.page.locator('#local-packs').waitFor({state:'detached'});
    }else{
      await p.tap(p.ui('motion'));await p.tap(p.ui('table-sound'));
      await p.ui('voice-directory').waitFor();await p.tap(p.ui('pack-close'));
      await p.page.locator('#local-packs').waitFor({state:'detached'});
    }
  }
  await shot(p,pool+'-table');
  const info=p.page.locator('.self [data-testid="player-info"].actor-name');
  await p.tap(info);
  await imageCheck(p,'dialog[open] .player-detail .war-figure',key);
  await shot(p,pool+'-player');
  if(index.images[key]){
    await p.tap(p.page.locator('dialog[open] .player-detail .detail-art .pack-magnify').first());
    await imageCheck(p,'#pack-zoom .pack-zoom-image',key);
    await p.tap(p.ui('pack-zoom-close'));
  }
  await p.tap(p.ui('close').first());
}
async function play(pool,hero){
  const a=await player(false),b=await player(true);
  const people=[a,b], rec={pool,hero,actions:0,events:[],pass:false};
  result.sessions.push(rec);
  console.log('Starting',pool,hero);
  try {
    for(const p of people) {
      if(pool==='tenyear')await openResources(p);
      if(media){
        assert(index.images['general:'+hero],'Test hero must have a real local portrait');
        await p.tap(p.ui('resources'));await p.tap(p.ui('pack-voice'));
        await p.ui('voice-directory').waitFor();
        assert.equal(p.voices.size,0,'No sound loads before explicit enable');
        if(await p.ui('voice-enable').getAttribute('aria-pressed')!=='true')await p.tap(p.ui('voice-enable'));
        await p.page.locator('[data-testid="voice-enable"][aria-pressed="true"]').waitFor();
        await p.tap(p.ui('pack-close'));
        await p.page.locator('#local-packs').waitFor({state:'detached'});
      }
      await p.page.evaluate(()=>{
        window.appeared=new Set();
        const listener=new MutationObserver(()=>{
          for(const el of document.querySelectorAll('.fx-scene[data-cue]'))window.appeared.add(el.dataset.cue);
        });
        listener.observe(document.body,{childList:true,subtree:true});
      });
    }
    await a.ui('nickname').fill('江风');await a.ui('size').selectOption('2');
    await a.ui('pack').selectOption(pool);await a.ui('selection').selectOption('free');
    await a.tap(a.ui('create'));await a.ui('room-code').waitFor();
    await b.tap(b.ui('join-tab'));await b.ui('nickname').fill('雪舟');
    await b.ui('room-input').fill((await a.ui('room-code').innerText()).trim());
    await b.tap(b.ui('join'));await b.ui('room-code').waitFor();
    assert.notEqual(a.state.me,b.state.me);
    await a.tap(a.ui('start'));
    let first=true;
    for(let step=0;step<420;step++) {
      const p=await until(()=>{
        people.forEach(healthy);
        if(people.every(q=>q.state?.stage==='over'))return 'done';
        return people.find(q=>q.state?.stage==='game'&&q.state.request);
      },'a live request',30000,25);
      if(p==='done')break;
      await p.page.locator('[data-request="'+p.state.request.id+'"]').waitFor();
      if(p.state.request.command==='AskForGeneral') {
        const isSubject=pool==='mobile'?p===b:p===a;
        await draft(p,isSubject?hero:(skills?'zhouyu':'liubei'),pool);
        continue;
      }
      if(first){
        first=false;
        await until(()=>people.every(q=>q.state?.hand?.length),'two dealt hands');
        compareViews(a.state,b.state);
        for(const q of people)await board(q,pool);
        rec.selected=people.map(q=>q.hero);
        console.log('Passed live draft, player detail, table and both hands',pool);
      }
      const invoke=skills&&p.state.request.command==='AskForSkillInvoke'&&await p.ui('confirm').isEnabled();
      await move(p,invoke?'confirm':'trust');rec.actions++;
    }
    for(const p of people){
      healthy(p);
      assert.equal(p.state.stage,'over');
      await p.ui('result').waitFor();
      if(media){
        await p.page.waitForFunction(()=>window.__played>0);
        assert([...p.voices].some(s=>s.startsWith('audio:card/')),'Card audio should follow a real cue');
        await p.page.waitForFunction(()=>window.appeared.has('mobile'),null,{timeout:6000});
        if(!p.phone){
          await until(()=>p.voices.has('audio:skill/mobile_effect10'),'live finish voice',5500);
          await p.page.waitForFunction(()=>[...document.querySelectorAll('.mfx-sprite')].some(i=>i.naturalWidth),null,{timeout:3500});
          await p.page.waitForFunction(()=>document.querySelector('.mfx-stage')?.getAnimations()[0]?.effect.getComputedTiming().progress>.46,null,{timeout:3500});
          await shot(p,pool+'-finish-fx');
        }
      }
      await shot(p,pool+'-result');
      rec[p.phone?'mobile':'desktop']={states:p.received,images:p.images.size,
        ...(media?{voices:[...p.voices],invocations:[...p.invocations.values()],starts:await p.page.evaluate(()=>window.__played)}:{}),
        visuals:await p.page.evaluate(()=>Array.from(window.appeared))};
    }
    assert.deepEqual(a.state.winners,b.state.winners);
    assert(a.state.winners.length);
    if(skills)assert([...a.voices,...b.voices].some(key=>key.startsWith('audio:skill/')&&!key.includes('mobile_effect')),
      'Expected a real skill voice in this run');
    rec.winners=a.state.winners;rec.round=a.state.round;
    rec.events=[...new Set([...a.events,...b.events])];
    for(const kind of ['draw','turn','play','damage','dying','death'])assert(rec.events.includes(kind),kind);
    console.log('Settled',pool,rec.actions,rec.events.join(','));
    for(const p of people){
      await p.tap(p.ui('result').getByTestId('leave'));
      await p.ui('lobby').waitFor();
    }
    rec.pass=true;
  } catch(err) {
    for(const p of people)await p.page.screenshot({path:join(out,'debug-'+pool+'-'+(p.phone?'phone':'desktop')+'.png')}).catch(()=>{});
    throw err;
  } finally {
    await a.context.close();await b.context.close();
  }
}
async function invalidPixels() {
  // Corruption is simulated in this disposable browser only, after the real
  // games. The two completed sessions above never intercept an image response.
  const p=await player(false);
  const target=base+'/_local/art/'+index.images['general:caocao'];
  try {
    await p.page.route(target,r=>r.fulfill({status:200,contentType:'image/png',body:Buffer.from('not PNG pixels')}));
    await p.tap(p.ui('catalog'));
    await p.ui('catalog-search').fill('caocao');
    await p.page.locator('[data-key="caocao"] [data-art="fallback"]').waitFor();
    const left=await p.page.evaluate(async()=>(await import('./pack.js')).listAssets().length);
    assert.equal(left,59);
    await p.tap(p.ui('catalog-close'));
    await p.page.unroute(target);
    await p.tap(p.ui('resources'));
    await p.ui('pack-dialog').waitFor();
    assert.equal(await p.ui('pack-pool-fusion').getAttribute('data-covered'),'6');
    await p.tap(p.ui('pack-rescan'));
    await p.page.waitForFunction(()=>document.querySelector('[data-testid="pack-pool-fusion"]')?.dataset.covered==='7');
    await p.tap(p.ui('pack-close'));
    await p.tap(p.ui('catalog'));
    await p.ui('catalog-search').fill('caocao');
    await imageCheck(p,'[data-key="caocao"] .war-figure','general:caocao');
    result.decodingRecovery=true;
    console.log('Passed corrupt response, preserved other images and live rescan');
  } finally {await p.context.close();}
}
try {
  await play('tenyear','ty_ex__guohuai');
  await play('mobile',skills?'m_ex__guohuai':'m_ex__bulianshi');
  if(fixture)await invalidPixels();
  assert.deepEqual(result.issues,[]);
  result.pass=true;
} finally {
  await browser.close();
  await writeFile(join(out,'report.json'),JSON.stringify(result,null,2)+'\n');
  console.log('Evidence',out,result.pass?'passed':'incomplete');
}
