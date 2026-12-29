// SPDX-License-Identifier: GPL-3.0-or-later
// With the existing Playwright test installation: node tests/effects.mjs 8766
// Requires a local --seed 1234 server. No fixture, private engine read or socket send.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { base, wsOrigin, stamp, until, checkView, compareViews } from './local.mjs';
import { beats } from '../web/effects.js';

const proof = fileURLToPath(new URL('../proof/', import.meta.url));
const entry = base + '/index.html';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const channel = process.env.BROWSER_CHANNEL;
assert(!channel || ['chrome','msedge'].includes(channel));
const result = { ...stamp(), pass:false, protocol:'FreeKill', fixture:false, pack:'standard',
  seed:1234, clients:{}, shots:[], checks:[], issues:[], actions:0 };
const verify = name => { result.checks.push(name); console.log('PASS',name); };
const seen = new Set();
const recorded = new Set();
const acceptedKinds = new Set(['start','round','turn','draw','play','response','skill',
  'judgeStart','judgeDraw','judge','verdict','retrial','nullified','damage','loss','recover','dying','death']);
const noMore = (a,n) => a.length <= n;
const readCues = list => Array.isArray(list) ? list : [];

const branch = [
  {seq:1,kind:'judgeStart',actor:1,title:'八卦阵'},
  {seq:2,kind:'judgeDraw',actor:1,card:{key:'peach'}},
  {seq:3,kind:'judge',actor:1,card:{key:'slash'}},
  {seq:4,kind:'verdict',actor:1,title:'不利'}];
const merged = beats(branch);
assert.equal(merged.length,1);
assert.deepEqual(merged[0], { ...branch[2], title:'八卦阵',verdict:'不利' });
assert(!('verdict' in branch[2]));
assert.deepEqual(beats([{kind:'media'},{kind:'constructor'},null]),[]);
const busy = beats([{kind:'turn',seq:1},...Array.from({length:8},(_,i)=>({kind:'draw',seq:2+i,actor:i+1}))]);
assert(busy.length === 4 && busy[0].kind === 'turn');
verify('bounded burst priority and judge merging');

await mkdir(proof, {recursive:true});
const browser = await chromium.launch({headless:true,channel:channel || undefined,
  args:['--disable-background-networking','--disable-sync','--no-first-run','--mute-audio']});
result.browser = browser.version();
result.playwright = require('playwright/package.json').version;
async function connect(name, mobile) {
  const viewport = mobile ? {width:390,height:844} : {width:1366,height:768};
  const context = await browser.newContext({viewport,isMobile:mobile,hasTouch:mobile,
    serviceWorkers:'block',acceptDownloads:false,reducedMotion:'no-preference',locale:'zh-CN'});
  const metrics = result.clients[name] = {viewport, sent:0, received:0, resumes:0, visuals:{}};
  await context.route('**/*', route => {
    const request = route.request();
    if (new URL(request.url()).origin !== base || request.resourceType() === 'media') {
      result.issues.push('outside or media');
      return route.abort();
    }
    return route.continue();
  });
  await context.routeWebSocket(url => url.origin !== wsOrigin, ws => {
    result.issues.push('outside socket');
    return ws.close();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  const p = {page, mobile, name, metrics, context, state:null, failure:null,
    ui:id=>page.getByTestId(id), tap:el=>mobile ? el.tap() : el.click()};
  page.on('pageerror', e => result.issues.push(name+' JavaScript '+e.name));
  page.on('console', m => { if (m.type()==='error') result.issues.push(name+' console error'); });
  page.on('response', r => { if (r.status()>=400) result.issues.push(name+' HTTP '+r.status()); });
  page.on('requestfailed', () => result.issues.push(name+' network failure'));
  page.on('websocket', ws => {
    ws.on('framesent', ({payload}) => {
      metrics.sent++;
      const {type} = JSON.parse(payload);
      if (type === 'resume') metrics.resumes++;
    });
    ws.on('framereceived', ({payload}) => {
      try {
        const msg = JSON.parse(payload);
        if (msg.type === 'error') throw Error('Game rejected a UI action');
        if (msg.type !== 'state') return;
        metrics.received++;
        const s = p.state = msg.state;
        checkView(s);
        const cues = readCues(s.cues);
        assert(noMore(cues,16));
        for (const c of cues) {
          assert(acceptedKinds.has(c.kind) && Number.isSafeInteger(c.seq));
          assert(!c.card || Object.keys(c.card).every(k => ['key','name','suit','number','type'].includes(k)));
          if (c.kind === 'draw') assert(!c.card);
          seen.add(c.kind);
        }
      } catch(e) { p.failure=e; }
    });
  });
  assert.equal((await page.goto(entry,{waitUntil:'domcontentloaded'})).status(),200);
  await p.ui('lobby').waitFor();
  assert.equal(await p.ui('portal-home').getAttribute('href'),'/');
  return p;
}
function healthy(p) {
  if (p.failure) throw p.failure;
  assert.deepEqual(result.issues,[]);
  return true;
}
async function observe(p) {
  // Observe real DOM groups only, without intercepting game code or WAAPI.
  await p.page.evaluate(() => {
    const observations = {counts:{}, pointerLeaks:0, duplicates:0, maxGroups:0};
    const sequences = new Set();
    window.tableMotionEvidence = observations;
    const observer = new MutationObserver(records => {
      for (const record of records) for (const item of record.addedNodes) {
        if (!item.matches?.('.fx-scene[data-cue]')) continue;
        const key = item.dataset.cue;
        const seq = item.dataset.cueSeq;
        if (seq && sequences.has(seq)) observations.duplicates++;
        if (seq) sequences.add(seq);
        observations.counts[key]=(observations.counts[key]||0)+1;
        if (item.isConnected && getComputedStyle(item).pointerEvents !== 'none') observations.pointerLeaks++;
      }
      observations.maxGroups=Math.max(observations.maxGroups,document.querySelectorAll('.fx-scene').length);
    });
    observer.observe(document.getElementById('app'), {subtree:true, childList:true});
  });
}
async function harvest(p) {
  const observations = await p.page.evaluate(() => window.tableMotionEvidence);
  assert.equal(observations.pointerLeaks,0);
  assert.equal(observations.duplicates,0,'A cue was animated more than once');
  assert.equal(await p.page.locator('#app[data-motion-error]').count(),0,'Animation failed');
  assert(observations.maxGroups <= 7);
  for (const [kind,n] of Object.entries(observations.counts)) {
    p.metrics.visuals[kind] = (p.metrics.visuals[kind]||0) + n;
  }
  p.metrics.maxGroups=Math.max(observations.maxGroups,p.metrics.maxGroups||0);
}
async function capture(p, key) {
  const filename = 'freekill-'+key+'-'+p.name+'.png';
  const active = await p.page.evaluate(() => [...document.querySelectorAll('.fx-scene')].map(el=>el.dataset.cue));
  await p.page.screenshot({path:join(proof,filename),animations:'allow',caret:'hide'});
  result.shots.push({filename,active,viewport:p.page.viewportSize()});
  console.log('Saved',filename,active.join(','));
}
async function layout(p,width,height) {
  await p.page.setViewportSize({width,height});
  const data = await p.page.evaluate(() => {
    const controls = [...document.querySelectorAll('.masthead button:not([hidden])')].map(el=>el.getBoundingClientRect())
      .filter(r=>r.width && r.height);
    return {
      width:innerWidth, docWidth:document.documentElement.scrollWidth,
      outside:controls.filter(r=>r.x< -1 || r.right>innerWidth+1).length,
      overflow:controls.some((a,i)=>controls.slice(i+1).some(b=>Math.min(a.right,b.right)-Math.max(a.left,b.left)>2 &&
        Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>2)),
      media:document.querySelectorAll('audio,video,iframe').length,
      broken:[...document.images].filter(im=>im.complete&&!im.naturalWidth).length,
    };
  });
  assert.equal(data.width,width,'Expanded viewport '+width);
  assert(data.docWidth<=width+1,'Page overflow '+width);
  assert(!data.outside && !data.overflow, 'Header collision '+width);
  assert(!data.media && !data.broken);
  (p.metrics.widths??=[]).push(width);
}
async function move(p,button,key) {
  const old = p.state.request.id;
  const control = key == null ? p.ui(button) :
    p.page.locator('[data-testid="'+button+'"][data-id="'+key+'"]:enabled').first();
  await p.tap(control);
  await until(()=>healthy(p) && p.state?.request?.id!==old,button+' accepted');
  result.actions++;
}
async function pick(p,key) {
  assert(p.state.request.free);
  await p.tap(p.ui('pick-general'));
  await p.ui('catalog-dialog').waitFor();
  await p.ui('catalog-search').fill(key);
  await p.tap(p.page.locator('[data-testid="catalog-item"][data-key="'+key+'"]'));
  await move(p,'catalog-pick');
  assert(p.state.request.choices.some(c=>c.selected && c.key===key));
  await move(p,'confirm');
}
async function setMode(p,value) {
  const sent=p.metrics.sent;
  await p.tap(p.ui('motion'));
  await p.tap(p.page.locator('[data-testid="motion-option"][data-id="'+value+'"]'));
  await p.page.locator('#app[data-motion="'+value+'"]').waitFor();
  assert.equal(sent,p.metrics.sent,'Motion settings submitted an action');
}
async function preferences(p,other) {
  const before = p.state.request.id, sent=p.metrics.sent;
  await until(()=>p.ui('skip-motion').isEnabled(),'skip enabled',2200);
  await p.tap(p.ui('skip-motion'));
  assert.equal(await p.page.locator('.fx-scene').count(),0);
  assert.equal(p.state.request.id,before);
  assert.equal(p.metrics.sent,sent);
  await other.page.keyboard.press('Escape');
  assert.equal(await other.page.locator('.fx-scene').count(),0);
  verify('skip + Escape issue no game commands');
  await p.tap(p.ui('motion'));
  await capture(p,'settings');
  await p.tap(p.ui('close').first());
  await setMode(p,'off');
  await setMode(p,'fast');
  await harvest(p);
  const seat = p.state.me;
  await p.page.reload({waitUntil:'domcontentloaded'});
  await p.page.locator('#app[data-stage="game"][data-link="online"][data-motion="fast"]').waitFor();
  assert.equal(p.state.me,seat);
  assert.equal(p.state.request.id,before);
  assert(p.metrics.resumes>=1);
  assert.equal(await p.page.locator('.fx-scene').count(),0,'Stale effects replayed');
  assert.equal(await other.page.locator('#app').getAttribute('data-motion'),'normal');
  await observe(p);
  await p.page.emulateMedia({reducedMotion:'reduce'});
  await p.page.locator('#app[data-motion="off"]').waitFor();
  verify('stored speed, isolated preferences, resume without replay + reduced motion');
  const phone=p.mobile?p:other;
  const desktop=p.mobile?other:p;
  for (const [w,h] of [[320,740],[375,812],[844,390],[390,844]]) await layout(phone,w,h);
  for (const [w,h] of [[768,700],[1024,720],[1093,614],[1366,768]]) await layout(desktop,w,h);
  verify('8 viewport widths, no header overlap or media');
}
async function tryShot(p) {
  const candidates = await p.page.evaluate(() => [...document.querySelectorAll('.fx-scene')].map(el=>el.dataset.cue));
  const kind = ['judge','verdict','skill','response','damage','dying','play'].find(k=>candidates.includes(k) && !recorded.has(k));
  if (!kind) return;
  const visible = await p.page.waitForFunction(k => {
    const item = [...document.querySelectorAll('.fx-scene')].filter(el=>el.dataset.cue===k).at(-1);
    const a = item?.getAnimations()[0];
    if (!a) return false;
    const phase = a.effect.getComputedTiming().progress;
    return phase != null && phase >= (k === 'judge' ? .5 : .27) && phase<=.69;
  },kind,{timeout:550}).then(()=>true,()=>false);
  if (!visible) return;
  await capture(p,kind);
  recorded.add(kind);
}

async function activeSkillRematch(people) {
  const [host] = people;
  await host.tap(host.ui('result').getByTestId('rematch'));
  await until(()=>people.every(p=>p.state?.stage==='game'),'rematch started');
  for (const key of ['liubei','zhangfei']) {
    const p=await until(()=>people.find(q=>q.state?.request?.command==='AskForGeneral'),'rematch draft');
    await pick(p,key);
  }
  const actor=await until(()=>people.find(q=>q.state?.request?.command==='PlayCard'),'rematch play');
  const observer=people.find(q=>q!==actor);
  await actor.ui('hand-card').first().waitFor();
  await until(()=>observer.state?.hand?.length && actor.state.hand?.length,'both starting hands');
  const last=actor.state.cues.at(-1).seq;
  for (const [control,id] of [['skill','rende'],['hand-card',125],['hand-card',14],['target',observer.state.me]]) {
    await move(actor,control,id);
    assert.equal(actor.state.cues.at(-1).seq,last,'A selection triggered an effect');
    assert.equal(observer.state.cues.at(-1).seq,last,'A private intent leaked to the other view');
  }
  await move(actor,'confirm');
  await until(()=>people.every(q=>q.state?.cues?.some(c=>c.seq>last && c.kind==='skill' && c.title==='仁德')),'public skill');
  await until(()=>observer.state.hand.length===6 && actor.state.hand.length===4,'gift reaches second seat');
  await observer.page.waitForFunction(()=>[...document.querySelectorAll('[data-cue="skill"]')].some(el=>
    el.textContent.includes('仁德') && el.getAnimations()[0]?.effect.getComputedTiming().progress>=.24));
  await capture(observer,'active-skill');
  assert.equal(await observer.page.locator('[data-cue="skill"]').count(),1);
  verify('new round, private selection and confirmed active skill across both views');
  // Exit the short second interaction fixture via the normal confirmation sheet.
  for (const p of [observer,actor]) {
    await p.tap(p.ui('leave').first());
    await p.tap(p.ui('leave-now'));
    await p.ui('lobby').waitFor();
    assert.equal(await p.page.locator('.fx-scene').count(),0);
    healthy(p);
  }
}
async function run() {
  const a = await connect('desktop',false);
  const b = await connect('mobile',true);
  const people = [a,b];
  await a.ui('nickname').fill('江风');
  await a.ui('size').selectOption('2');
  await a.ui('selection').selectOption('free');
  await a.tap(a.ui('create'));
  await a.ui('room-code').waitFor();
  await b.tap(b.ui('join-tab'));
  await b.ui('nickname').fill('雪舟');
  await b.ui('room-input').fill((await a.ui('room-code').innerText()).trim());
  await b.tap(b.ui('join'));
  await b.ui('room-code').waitFor();
  assert.notEqual(a.state.me,b.state.me);
  await observe(a);
  await observe(b);
  await a.tap(a.ui('start'));
  let drafts=0, prefs, reducedCheck;
  for (let step=0;step<300;step++) {
    const p = await until(()=>{
      people.forEach(healthy);
      if (people.every(q=>q.state?.stage==='over')) return 'done';
      return people.find(q=>q.state?.stage==='game'&&q.state.request);
    },'game request',20000,17);
    if (p==='done') break;
    const other=p===a?b:a;
    await p.page.locator('[data-request="'+p.state.request.id+'"]').waitFor();
    if (p.state.request.command==='AskForGeneral') {
      await pick(p,++drafts===1?'liubei':'zhangfei');
      continue;
    }
    if (!prefs) {
      assert.equal(drafts,2);
      await until(()=>people.every(q=>q.state?.hand?.length),'both hands');
      compareViews(a.state,b.state);
      await preferences(p,other);
      prefs=p;
      reducedCheck=p;
    } else if (reducedCheck) {
      assert.equal(await reducedCheck.page.locator('.fx-scene').count(),0);
      assert.deepEqual(await reducedCheck.page.evaluate(()=>window.tableMotionEvidence.counts),{});
      await reducedCheck.page.emulateMedia({reducedMotion:'no-preference'});
      await reducedCheck.page.locator('#app[data-motion="fast"]').waitFor();
      await setMode(reducedCheck,'normal');
      reducedCheck=null;
      verify('system preference suppresses live animations');
    }
    await tryShot(step%2?a:b);
    await move(p,'trust');
  }
  for (const p of people) {
    healthy(p);
    assert.equal(p.state.stage,'over');
    await p.ui('result').waitFor();
    await harvest(p);
    assert(p.metrics.maxGroups>0);
    for (const k of ['play','response','skill','damage','turn','result']) {
      assert(p.metrics.visuals[k],p.name+' missing rendered '+k);
    }
  }
  assert.deepEqual(a.state.winners,b.state.winners);
  assert(a.state.winners.length);
  for (const kind of ['play','response','skill','damage','recover','judge','verdict','dying','death']) {
    assert(seen.has(kind),'Missing server event '+kind);
  }
  assert(a.metrics.visuals.judge || b.metrics.visuals.judge,'Missing judge reveal');
  result.serverKinds=[...seen];
  result.rounds=a.state.round;
  result.winners=a.state.winners;
  await capture(a,'result');
  verify('independent desktop + phone, authoritative events and settlement');
  result.firstGameActions=result.actions;
  await activeSkillRematch(people);
  verify('clean exit to lobby');
  result.pass=true;
}
try { await run(); } finally {
  await browser.close();
  await writeFile(join(proof,'freekill-effects.json'),JSON.stringify(result,null,2)+'\n');
}
