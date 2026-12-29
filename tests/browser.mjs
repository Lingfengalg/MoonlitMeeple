// SPDX-License-Identifier: GPL-3.0-or-later
// Run only against this project's loopback server, with a fresh browser profile.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { mkdir } from 'node:fs/promises';
import { base, wsOrigin, out, stamp, until, checkView, compareViews, report } from './local.mjs';

const size = Number(process.argv[3] ?? 2);
assert(Number.isInteger(size) && size >= 2 && size <= 8, 'Expected 2–8 seats');
const pack = process.argv[4] ?? 'standard';
assert(['standard','tenyear','mobile','fusion'].includes(pack), 'Expected a registered pack');
const flags = process.argv.slice(5);
const openingOnly = flags.includes('--opening');
const guanxing = flags.includes('--guanxing-mobile') ? 'mobile' :
  (flags.includes('--guanxing-desktop') ? 'desktop' : '');
const kingdom = flags.includes('--kingdom');
const mobileHost = flags.includes('--mobile-host');
const free = flags.includes('--free') || !!guanxing || kingdom;
const scaled = flags.includes('--scaled');
const mode = flags.find(x => !x.startsWith('--')) || 'role';
assert(['role','landlord','duo','brawl'].includes(mode), 'Expected role, landlord, duo or brawl');
assert(!guanxing || openingOnly && size === 2 && pack === 'standard',
  'Guanxing check requires 2 standard --opening');
assert(!mobileHost || openingOnly && !scaled && !free, 'Mobile host check requires a regular --opening');
assert(!kingdom || openingOnly && size === 2 && pack === 'tenyear',
  'Kingdom check requires 2 tenyear --opening');
assert(!free || mode === 'role', 'Free assignment requires role mode');
assert(flags.every(x => ['--opening','--free','--scaled','--kingdom','--mobile-host','--guanxing-mobile','--guanxing-desktop',mode].includes(x)), 'Unknown browser option');
assert(mode === 'role' || size === (mode === 'duo' ? 4 : 3), 'Wrong team size');
const profile = size + '-' + pack + (mode === 'role' ? '' : '-' + mode) + (free ? '-free' : '') + (scaled ? '-scaled' : '') + (guanxing ? '-guanxing-' + guanxing : '') + (kingdom ? '-kingdom' : '') + (mobileHost ? '-mobile-host' : '');
const prefix = openingOnly ? 'opening-' + profile + '-' :
  (profile === '2-standard' ? '' : 'game-' + profile + '-');
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const channel = process.env.BROWSER_CHANNEL;
assert(!channel || ['chrome','msedge'].includes(channel), 'Use installed Chrome or Edge only');
const stats = {
  ...stamp(), size, pack, mode, free, scaled, guanxing, kingdom, mobileHost, openingOnly, actions: {}, requests: {}, pass: false,
  waiting: false, dyingPrompt: false, dyingLog: false, result: false,
  playwright: require('playwright/package.json').version,
  screenshots: [], errors: [], clients: {}
};
await mkdir(out, {recursive:true});
const browser = await chromium.launch({
  headless: true, channel: channel || undefined,
  args: ['--disable-background-networking','--disable-sync','--no-first-run','--mute-audio']
});
stats.chromium = browser.version();

async function client(label, mobile = false) {
  const viewport = mobile ? { width:390, height:844 } :
    (scaled ? { width:1093, height:614 } : { width:1440, height:900 });
  const dpr = !mobile && scaled ? 1.25 : 1;
  const context = await browser.newContext({
    viewport, locale: 'zh-CN', isMobile: mobile, hasTouch: mobile,
    deviceScaleFactor: dpr, serviceWorkers: 'block', acceptDownloads: false
  });
  const metrics = stats.clients[label] = { viewport, dpr, websockets: 0, resumes: 0, sent: 0, received: 0, requests: 0 };
  await context.route('**/*', route => {
    const req = route.request();
    if (new URL(req.url()).origin !== base || req.resourceType() === 'media') {
      stats.errors.push(label + ': blocked nonlocal or media request');
      return route.abort();
    }
    metrics.requests++;
    return route.continue();
  });
  await context.routeWebSocket(url => url.origin !== wsOrigin, ws => {
    stats.errors.push(label + ': blocked nonlocal WebSocket');
    return ws.close();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  page.on('pageerror', error => stats.errors.push(label + ': ' + error.name));
  page.on('console', msg => {
    if (msg.type() === 'error') stats.errors.push(label + ': browser console error');
  });
  page.on('requestfailed', () => stats.errors.push(label + ': request failed'));
  page.on('response', response => {
    if (response.status() >= 400) stats.errors.push(label + ': HTTP ' + response.status());
  });
  const player = {label, page, context, metrics, state:null, serial:0, fault:null, sentKinds:[]};
  page.on('websocket', socket => {
    if(socket.url()===wsOrigin+'/tables')return;
    assert.equal(socket.url(),wsOrigin+'/ws');
    metrics.websockets++;
    socket.on('framesent', ({payload}) => {
      metrics.sent++;
      const {type,kind} = JSON.parse(payload);
      if (type === 'resume') metrics.resumes++;
      if (type === 'act') player.sentKinds.push(kind);
    });
    socket.on('framereceived', ({payload}) => {
      metrics.received++;
      try {
        const message = JSON.parse(payload);
        if (message.type === 'error') throw Error('Server rejected UI action');
        if (message.type !== 'state') return; // Discard session packets immediately.
        const s = message.state;
        checkView(s);
        player.state = s;
        player.serial++;
        if (s.players?.some(p => p.dying)) stats.dyingPrompt = true;
        if (s.log?.some(line => /濒死|求桃/.test(line))) stats.dyingLog = true;
      } catch (err) { player.fault = err; }
    });
    socket.on('socketerror', () => stats.errors.push(label + ': websocket error'));
  });
  const res = await page.goto(base + '/', { waitUntil: 'domcontentloaded' });
  assert.equal(res?.status(), 200);
  await page.locator('.signal.live').waitFor();
  await page.getByTestId('open-freekill').click();
  await page.locator('#app[data-link="online"]').waitFor();
  const ui = id => page.getByTestId(id);
  const choose = (id, key) => {
    const attr = key === undefined ? '' : '[data-id=' + JSON.stringify(String(key)) + ']';
    return page.locator('[data-testid="' + id + '"]' + attr + ':visible:enabled').first();
  };
  const tap = locator => mobile ? locator.tap() : locator.click();
  return Object.assign(player, {ui, choose, tap});
}

async function shot(client, name) {
  const {page} = client;
  if (mobileHost && !['01-lobby','06-table','06-table-1366','07-table-mobile'].includes(name)) return;
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  const layout = await page.evaluate(() => ({
    width: innerWidth, height: innerHeight, dpr: devicePixelRatio,
    docWidth: document.documentElement.scrollWidth,
    strayText: /(?:^|\n)(?:false|undefined|null)+(?:$|\n)/.test(document.body.innerText),
    offscreenActions: [...document.querySelectorAll('.actions button:enabled')].filter(el => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && (r.x < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1);
    }).map(el => el.dataset.testid),
    media: document.querySelectorAll('audio,video,iframe').length,
    handLayout: [...document.querySelectorAll('.hand-scroll')].map(el => ({
      count:el.querySelectorAll('[data-testid="hand-card"]').length,
      width:el.clientWidth, content:el.scrollWidth
    })),
    handVisible: [...document.querySelectorAll('[data-testid="hand-card"]')].some(el => {
      const r = el.getBoundingClientRect();
      return r.x < innerWidth && r.y < innerHeight && r.right > 0 && r.bottom > 0;
    }),
    brokenImages: [...document.images].filter(img => img.complete && !img.naturalWidth).length,
  }));
  const png = prefix + name + '.png';
  await page.screenshot({path:join(out,png),animations:'disabled',caret:'hide'});
  stats.screenshots.push({png, ...layout});
  assert.equal(layout.dpr, client.metrics.dpr, name + ': wrong device scale');
  if (layout.width >= 1280) for (const row of layout.handLayout) {
    if (row.count === 6 && row.width > 0) {
      assert(row.content <= row.width + 1, name + ': six cards do not fit at this viewport');
      stats.sixCardWidths ??= [];
      if (!stats.sixCardWidths.includes(layout.width)) stats.sixCardWidths.push(layout.width);
    }
  }
  assert.equal(layout.media, 0, name + ': unexpected embedded media');
  assert.equal(layout.strayText, false, name + ': stray rendering text');
  assert.equal(layout.width, page.viewportSize().width, name + ': mobile layout expanded the viewport');
  assert.deepEqual(layout.offscreenActions, [], name + ': actions outside the viewport');
  assert.equal(layout.brokenImages, 0, name + ': broken image');
  assert(layout.docWidth <= layout.width + 1, name + ': page overflows horizontally');
  if (/^0[67]-table/.test(name)) assert(layout.handVisible, name + ': hand is outside the viewport');
  console.log('Saved ' + png + ' (' + layout.width + '×' + layout.height + ')');
}

function healthy(p) {
  if (p.fault) throw p.fault;
  assert.deepEqual(stats.errors, [], 'Browser or asset errors: ' + stats.errors.join(', '));
  return true;
}

const seen = new Set();
async function once(p, name) {
  if (seen.has(name)) return;
  seen.add(name);
  await shot(p, name);
}

async function action(p, control, value) {
  const before = p.serial;
  const targeted = p.state.players.some(t => t.selected);
  const selected = p.state.hand.some(c => c.selected);
  const command = p.state.request.command;
  const requestId = p.state.request.id;
  const locator = p.choose(control, value);
  await p.tap(locator);
  await until(() => healthy(p) && p.serial > before && p.state.request?.id !== requestId,
    control + ' → server state');
  if (control === 'confirm' && selected && targeted && command === 'PlayCard') stats.targetedPlay = true;
  if (control === 'confirm' && selected && /AskFor(Use|Response)Card/.test(command)) stats.respondedWithCard = true;
  stats.actions[control] = (stats.actions[control] || 0) + 1;
  stats.requests[command] = (stats.requests[command] || 0) + 1;
}

// Only click server-enabled controls. No fixture state, direct socket writes or game logic.
// Use the browser's real mouse path. A valid drop selects a card and a target
// with two engine acknowledgements but must not confirm a play on its own.
async function dragToPlayer(p, card) {
  if (p.state.hand.length === 6) await alternateViewport(p,1366,768,'08-hand-1366');
  const input = p.choose('hand-card', card.id);
  const target = p.state.players.find(t => t.id !== p.state.me && !t.dead);
  const windowId = p.state.request.windowId;
  const portrait = p.page.locator('[data-testid="target"][data-id="' + target.id + '"]');
  await input.scrollIntoViewIfNeeded();
  const a = await input.boundingBox(), b = await portrait.boundingBox();
  assert(a && b);
  const mouse = p.page.mouse;
  const start = p.sentKinds.length;
  const aim = async () => {
    await mouse.move(a.x + a.width/2, a.y + a.height/2);
    await mouse.down();
    await mouse.move(b.x + b.width/2, b.y + b.height/2, {steps:12});
    await p.page.locator('svg.aim-line').waitFor();
    await p.page.locator('.actor.aimed[data-actor="' + target.id + '"]').waitFor();
  };
  await aim();
  await p.page.keyboard.press('Escape');
  await mouse.up();
  await p.page.locator('svg.aim-line').waitFor({state:'hidden'});
  assert.equal(p.sentKinds.length, start, 'Escape made a network action');
  await aim();
  await once(p,'08-aim');
  await mouse.up();
  await until(() => healthy(p) && p.state.request?.windowId === windowId &&
    p.state.hand.some(c => c.id === card.id && c.selected) &&
    p.state.players.some(t => t.id === target.id && t.selected),
    'server-approved card and target after drop');
  assert.deepEqual(p.sentKinds.slice(start), ['card','target'], 'Drop must not confirm automatically');
  assert.equal(p.state.request.ok, true);
  await p.choose('confirm').waitFor();
  await once(p,'09-dropped');
  stats.actions.drag = 1;
  stats.requests.PlayCard = (stats.requests.PlayCard || 0) + 2;
  stats.drag = {cancelByEscape:true, targetSelected:true, manualConfirmation:true};
}

async function decide(p) {
  const s = p.state, r = s.request;
  if (mode === 'brawl' && !p.metrics.draft) return draftSkills(p);
  if (r.arrange?.length) {
    if (guanxing && !stats.arranged) return moveBetweenRows(p);
    return action(p, r.ok ? 'confirm' : 'trust');
  }
  if (guanxing && !stats.arranged && p.label !== guanxing && r.command === 'PlayCard') {
    return action(p, 'end');
  }
  const choice = r.choices?.find(c => c.enabled !== false && !c.selected);
  const selectedChoice = r.choices?.some(c => c.selected);
  const selectedCard = s.hand.some(c => c.selected);
  const legal = s.hand.filter(c => c.enabled && !c.selected);
  const target = s.players.find(t => t.enabled && !t.selected && t.id !== s.me);
  const play = r.command === 'PlayCard';
  const response = /AskFor(Use|Response)Card/.test(r.command);
  const dying = s.players.some(t => t.dying);
  if (dying) await once(p, '11-dying');
  if (response) await once(p, '10-response');

  if (r.ok && (selectedCard || selectedChoice || s.players.some(t => t.selected))) {
    return action(p, 'confirm');
  }
  if (choice?.general) {
    await p.ui('general').first().waitFor();
    await once(p, p.label === 'desktop' ? '04-generals' : '05-generals-mobile');
    if (p.label === 'desktop' && !scaled && !seen.has('04-generals-1366')) {
      seen.add('04-generals-1366');
      await alternateViewport(p, 1366, 768, '04-generals-1366');
    }
    return free ? pick(p) : action(p, 'general', choice.key);
  }
  if (selectedCard && target) {
    await once(p, '08-select-card');
    await action(p, 'target', target.id);
    if (p.state.request?.ok) await once(p, '09-select-target');
    return;
  }
  if (choice && (!selectedChoice || !r.ok)) return action(p, choice.card ? 'card-choice' : 'choice', choice.key);
  if (play) {
    if (!selectedCard) {
      const c = legal.find(c => /slash|duel/.test(c.key)) || legal[0];
      if (profile === '2-standard' && p.label === 'desktop' && !stats.drag && c && /slash|duel/.test(c.key)) {
        return dragToPlayer(p, c);
      }
      if (c) return action(p, 'hand-card', c.id);
      return action(p, 'end');
    }
    if (r.ok) return action(p, 'confirm');
    // The user may have only a self target or need a compound selection.
    const self = s.players.find(t => t.enabled && !t.selected && t.id === s.me);
    if (self) return action(p, 'target', self.id);
  }
  if (response && legal.length && !selectedCard) {
    return action(p, 'hand-card', legal[0].id);
  }
  if (r.ok) return action(p, 'confirm');
  if (r.cancel) return action(p, 'cancel');
  return action(p, 'trust');
}

async function alternateViewport(p, width, height, name) {
  const saved = p.page.viewportSize();
  try {
    await p.page.setViewportSize({width, height});
    await shot(p, name);
  } finally { await p.page.setViewportSize(saved); }
}

const catalogEntry = (p,key) => p.page.locator('[data-testid="catalog-item"][data-key="' + key + '"]');
const pickTargets = pack === 'tenyear' ? {
  desktop:['ty_ex__guohuai','界郭淮'], mobile:['ty_ex__zhangchunhua','界张春华']
} : { desktop:['liubei','刘备'], mobile:['zhaoyun','赵云'] };

if(pack==='mobile'||pack==='fusion'){
  pickTargets.desktop=['mobile__simazhao','司马昭'];
  pickTargets.mobile=pack==='mobile'?['m_shi__zhouyu','势周瑜']:['ty_ex__guohuai','界郭淮'];
}
if (guanxing) pickTargets[guanxing] = ['zhugeliang','诸葛亮'];
if (kingdom) {
  pickTargets.desktop = ['godjiangwei','神姜维','kingdom:wei','魏'];
  pickTargets.mobile = ['ty__godcaopi','神曹丕','kingdom:wu','吴'];
}

async function inspectCatalog(p) {
  await p.tap(p.ui('catalog'));
  await p.ui('catalog-dialog').waitFor();
  await p.page.waitForFunction(() => [...document.styleSheets].some(s => s.href?.includes('catalog.css')));
  const count = p.ui('catalog-dialog').locator('.index-count');
  const generals = parseInt(await count.textContent(), 10);
  assert(generals > 0 && Number.isFinite(generals));
  await p.tap(p.ui('catalog-next'));
  assert(await p.ui('catalog-prev').isEnabled(), 'Catalog next page did not activate');
  await p.tap(p.ui('catalog-prev'));
  await once(p,'01-generals-' + p.label);
  await p.tap(p.ui('catalog-cards'));
  const cards = parseInt(await count.textContent(), 10);
  assert(cards > 0 && Number.isFinite(cards));
  await p.ui('catalog-search').fill('slash');
  await p.tap(catalogEntry(p,'slash'));
  await p.ui('catalog-dialog').getByRole('heading',{name:'杀',exact:true}).waitFor();
  await once(p,'01-cards-' + p.label);
  if (await p.ui('catalog-back').isVisible()) await p.tap(p.ui('catalog-back'));
  await p.tap(p.ui('catalog-generals'));
  await p.ui('catalog-search').fill('xushi');
  assert.equal(await catalogEntry(p,'xushi').count(), 0, 'Transformation-only general listed');
  await p.tap(p.ui('catalog-close'));
  await p.ui('catalog-dialog').waitFor({state:'hidden'});
  stats.clients[p.label].catalog = {generals, cards};
}

async function pick(p) {
  assert(p.state.request.free, 'Server has not enabled free assignment');
  const [key,name] = pickTargets[p.label];
  await p.tap(p.ui('pick-general'));
  await p.ui('catalog-dialog').waitFor();
  const available = parseInt(await p.ui('catalog-dialog').locator('.index-count').textContent(), 10);
  const all=stats.clients[p.label].catalog.generals;
  const expected={standard:25,tenyear:618,mobile:all-618+25,fusion:all};
  assert.equal(available,expected[pack]);
  await p.ui('catalog-search').fill(name);
  await p.tap(catalogEntry(p,key));
  await p.ui('catalog-pick').waitFor();
  await once(p,'05-choose-' + p.label);
  await action(p,'catalog-pick');
  await p.ui('catalog-dialog').waitFor({state:'hidden'});
  assert(p.state.request?.choices?.some(c => c.key === key && c.selected), 'Server did not select requested general');
  stats.clients[p.label].chosen = key;
  if (kingdom) {
    const [, ,option,desired] = pickTargets[p.label];
    const opts = p.state.request.kingdoms;
    assert.equal(opts?.[0].key,'kingdom:', 'Missing random kingdom');
    assert(opts.some(c => c.key === option && c.enabled), 'Missing requested kingdom');
    await action(p,'kingdom',option);
    assert(p.state.request?.kingdoms?.some(c => c.key === option && c.selected), 'Kingdom not selected');
    p.metrics.kingdom = desired;
    await once(p,'05-kingdom-' + p.label);
  }
}

// Navigate the active tab away and back. The second browser must actually see
// an offline seat, then an online seat. The credential never leaves the tab.
async function reconnectDuringTurn(p, other) {
  const saved = p.state;
  const selected = saved.hand.filter(c => c.selected).map(c => c.id);
  assert(selected.length);
  const connections = p.metrics.websockets, resumes = p.metrics.resumes;
  const observer = () => other.state?.players?.find(q => q.id === saved.me);
  await p.page.goto('about:blank');
  await until(() => healthy(other) && observer()?.online === false, 'other browser observes disconnect');
  const response = await p.page.goto(base + '/freekill', {waitUntil:'domcontentloaded'});
  assert.equal(response?.status(), 200);
  await p.page.locator('#app[data-stage="game"][data-link="online"]').waitFor();
  await until(() => healthy(p) && healthy(other) && observer()?.online === true &&
    p.state?.stage === 'game' && p.metrics.websockets > connections && p.metrics.resumes > resumes,
    'same tab reconnects to active turn');
  assert.equal(p.state.code, saved.code);
  assert.equal(p.state.me, saved.me);
  assert.equal(p.state.request?.id, saved.request.id, 'Pending request changed on resume');
  assert.deepEqual(p.state.hand.map(c => c.id), saved.hand.map(c => c.id), 'Resumed hand changed');
  assert.deepEqual(p.state.hand.filter(c => c.selected).map(c => c.id), selected, 'Lost pending selection');
  await p.page.locator('[data-testid="hand-card"][aria-pressed="true"]').first().waitFor();
  stats.resumedTurn = {client:p.label, sameSeat:true, sameHand:true, sameSelection:true,
    offlineSeenByPeer:true, originalPrompt:true};
  await once(p, '08-resumed');
}

// This note must remain local to one browser rendering.
async function noteGuess(p, other) {
  const unknown = p.state.players.find(t => t.role === '未知' && t.ai && !t.dead);
  assert(unknown, 'Expected one unrevealed identity');
  const before = p.metrics.sent;
  const nick = p.page.locator('button.actor-name[data-id="' + unknown.id + '"]');
  await p.tap(nick);
  await p.tap(p.choose('role-mark', 'rebel'));
  assert.equal((await p.ui('role-guess').innerText()).trim(), '猜反');
  assert.equal(await other.ui('role-guess').count(), 0, 'Private role note reflected to peer');
  await once(p, '07-guess-' + p.label);
  await p.tap(nick);
  await p.tap(p.choose('role-mark', 'clear'));
  assert.equal(await p.ui('role-guess').count(), 0, 'Role note did not clear');
  assert.equal(p.metrics.sent, before, 'Private role note generated a network action');
  p.metrics.privateNotes = true;
}

// Exercise the real two-zone prompt. Reordering and bounds remain server-owned.
async function moveBetweenRows(p) {
  assert.equal(p.label, guanxing, 'Wrong Guanxing seat');
  const request = () => p.state.request;
  const rows = () => request().arrange;
  const cards = n => request().choices.filter(c => Number(c.zone) === n);
  const chooser = async n => {
    const key = 'row_' + n;
    if (!rows().some(x => x.key === key && x.selected)) await action(p, 'arrange-row', key);
    assert(rows().some(x => x.key === key && x.selected), 'Destination not selected');
  };
  await p.ui('arrange').waitFor();
  assert.equal(rows().length, 2);
  assert.equal(cards(1).length, 2);
  assert.equal(cards(2).length, 0);
  const [first, second] = cards(1).map(c => c.key);
  await once(p, '08-guanxing-start');
  await chooser(2);
  await action(p, 'card-choice', first);
  assert.deepEqual(cards(2).map(c => c.key), [first]);
  assert.equal(await p.page.locator('.arrange-lane[data-zone="2"] [data-testid="card-choice"]').count(), 1);
  await once(p, '09-guanxing-split');
  await chooser(1);
  await action(p, 'card-choice', first);
  assert.deepEqual(cards(1).map(c => c.key), [second, first], 'Moving back did not reorder cards');
  assert.equal(cards(2).length, 0);
  await once(p, '10-guanxing-reordered');
  assert(request().ok, 'Cannot confirm reordered cards');
  const expected = cards(1).map(c => c.card.id);
  const before = new Set(p.state.hand.map(c => c.id));
  await action(p, 'confirm');
  await until(() => healthy(p) && p.state.request?.command === 'PlayCard', 'draw after Guanxing');
  const drawn = p.state.hand.filter(c => !before.has(c.id));
  assert(drawn.length === 2 && drawn.every((c,i) => c.id === expected[i]), 'Draw differs from reordered top');
  await once(p, '11-guanxing-drawn');
  stats.arranged = {actor:p.label, movedDown:true, movedUp:true, reordered:true, confirmed:true, drawOrder:true};
}

async function draftSkills(p) {
  const s = p.state, r = s.request;
  const role = s.players.find(t => t.id === s.me).role;
  assert(['地主','农民'].includes(role), 'Draft role unavailable');
  const count = role === '地主' ? 3 : 2;
  assert.equal(r.command,'CustomDialog');
  assert.equal(r.choices.length, count + 1, 'Wrong skill pool size');
  assert.equal(r.min, count);
  assert.equal(r.max, count);
  assert(r.choices.every(c => !c.general && c.desc), 'Skill descriptions expected');
  const chosen = r.choices.filter(c => c.selected);
  if (chosen.length < count) {
    assert.equal(r.ok, false, 'Incomplete draft allowed');
    const choice = r.choices.find(c => !c.selected && c.enabled);
    assert(choice, 'No selectable skill');
    return action(p, 'choice', choice.key);
  }
  assert(r.ok, 'Draft cannot be submitted');
  assert.equal(chosen.length, count);
  await once(p,'04-skills-' + p.label);
  p.chosenSkills = chosen.map(c => c.name.split(' · ').at(-1));
  p.metrics.draft = {role, available:r.choices.length, chosen:chosen.length};
  return action(p, 'confirm');
}

async function inspectIndicators(p) {
  const player = p.state.players.find(t => t.marks?.length || t.piles?.length);
  if (!player) return;
  const nick = p.page.locator('button.actor-name[data-id="' + player.id + '"]');
  await nick.getByTestId('condition-count').waitFor();
  await p.tap(nick);
  const sheet = p.page.locator('dialog.sheet[open]');
  await sheet.waitFor();
  if (player.marks?.length) {
    await sheet.getByTestId('player-marks').waitFor();
    const text = await sheet.getByTestId('player-marks').innerText();
    assert(player.marks.every(m => text.includes(m.name)), 'Public mark missing');
  }
  if (player.piles?.length) assert.equal(await sheet.getByTestId('player-pile').count(), player.piles.length);
  await once(p,'07-indicators-' + p.label);
  await p.tap(p.choose('close'));
  p.metrics.indicators = {marks:player.marks?.length || 0, piles:player.piles?.length || 0};
}

async function verifyClock(p) {
  const r = p.state.request;
  assert(Number.isFinite(r.remainingMs) && r.remainingMs > 0, 'Missing server deadline');
  assert(r.windowId != null, 'Missing prompt window');
  const clock = p.ui('countdown');
  await clock.waitFor();
  const get = async () => {
    const match = (await clock.innerText()).match(/(\d+):(\d\d)/);
    assert(match, 'Missing visible countdown');
    return Number(match[1])*60 + Number(match[2]);
  };
  const first = await get();
  assert(first > 0 && first <= Math.ceil(r.remainingMs/1000));
  await until(async () => await get() < first, 'countdown tick', 3500, 120);
  assert.equal(p.state.request.id, r.id, 'Prompt changed while only the timer was ticking');
  p.metrics.countdown = true;
}

function selectedByBoth() {
  return mode === 'brawl' ? stats.draftsVerified :
    (stats.actions[free ? 'catalog-pick' : 'general'] || 0) >= 2;
}

async function play() {
  const host = await client(mobileHost ? 'mobile' : 'desktop', mobileHost);
  if (free) await inspectCatalog(host);
  await host.ui('nickname').fill('临川');
  if (mode !== 'role') await host.ui('mode').selectOption(mode);
  if (await host.ui('size').isEnabled()) await host.ui('size').selectOption(String(size));
  assert.equal(await host.ui('size').inputValue(), String(size));
  if (await host.ui('pack').count()) {
    if (await host.ui('pack').isEnabled()) await host.ui('pack').selectOption(pack);
    assert.equal(await host.ui('pack').inputValue(), pack);
  } else assert.equal(pack, 'standard');
  if (free) await host.ui('selection').selectOption('free');
  await shot(host, '01-lobby');
  await host.tap(host.ui('create'));
  await host.ui('room-code').waitFor();
  const code = (await host.ui('room-code').innerText()).trim();
  assert.equal(code.length, 6, 'Expected six-character room code');
  assert.equal(host.state.mode, mode);
  assert.equal(host.state.size, size);
  assert.equal(host.state.pack, pack);
  await shot(host, '02-room');
  const guest = await client(mobileHost ? 'desktop' : 'mobile', !mobileHost);
  if (free) await inspectCatalog(guest);
  await guest.tap(guest.ui('join-tab'));
  await guest.ui('nickname').fill('云渡');
  await guest.ui('room-input').fill(code);
  await guest.tap(guest.ui('join'));
  await guest.ui('room-code').waitFor();
  assert.equal((await guest.ui('room-code').innerText()).trim(), code);
  assert.notEqual(host.context, guest.context);
  await host.page.getByText('云渡', {exact:true}).first().waitFor();
  await guest.page.getByText('临川', {exact:true}).first().waitFor();
  await shot(guest, '03-room-mobile');
  const joined = guest.state.me;
  await guest.page.reload({waitUntil:'domcontentloaded'});
  await guest.ui('room-code').waitFor();
  assert.equal(guest.state.code, code);
  assert.equal(guest.state.me, joined, 'Guest changed seats after page reload');
  stats.reloadedGuest = true;
  await host.tap(host.ui('start'));
  const clients = [host, guest];
  const timeout = Date.now() + 300000;
  for (let step = 0; step < 500 && Date.now() < timeout; step++) {
    const actor = await until(() => {
      clients.forEach(healthy);
      if (clients.every(p => p.state?.stage === 'over')) return 'over';
      return clients.find(p => p.state?.stage === 'game' && p.state.request);
    }, 'game prompt or result', 30000);
    if (actor === 'over') break;
    await actor.page.locator('[data-request="' + actor.state.request.id + '"]').waitFor();
    if ((profile === '2-standard' || mode === 'brawl') && !actor.metrics.countdown) await verifyClock(actor);
    if (!seen.has('06-table') && clients.every(p => p.state?.hand?.length > 0) &&
        await host.ui('hand-card').first().isVisible() && await guest.ui('hand-card').first().isVisible()) {
      compareViews(host.state, guest.state);
      assert.equal(host.state.players.length, size);
      assert.equal(host.state.players.filter(p => p.ai).length, size - 2);
      if (free) for (const p of clients) {
        const chosen = p.state.players.find(t => t.id === p.state.me)?.general?.key;
        const expected=pickTargets[p.label][0];
        assert.equal(p.metrics.chosen,expected,'Initial general was not selected on the server');
        if(expected==='m_shi__zhouyu'&&chosen==='m_shi2__zhouyu'){
          // The first preparation phase can precede the two visible hand rows.
          // mobile/pkg/.../xiongzi.lua changes the form and records the choice.
          for(const observer of clients){
            const seat=observer.state.players.find(t=>t.id===p.state.me);
            assert.equal(seat.general.key,'m_shi2__zhouyu');
            assert(seat.marks.some(m=>m.name==='雄姿'&&['选项一','选项二'].includes(m.value)),
              'The transformed general must have the public Xiongzi choice');
          }
          p.metrics.transformation={skill:'xiongzi',before:expected,after:chosen};
        }else assert.equal(chosen,expected,'Requested general absent after the deal');
        if (kingdom) for (const observer of clients) {
          const visible = observer.state.players.find(t => t.id === p.state.me)?.general?.kingdom;
          assert.equal(visible, p.metrics.kingdom, 'Kingdom differs on the table after selection');
        }
      }
      if (mode === 'brawl') {
        for (const p of clients) {
          const me = p.state.players.find(t => t.id === p.state.me);
          assert(p.chosenSkills?.every(name => me.skills.some(skill => skill.name === name)),
            'Chosen brawl skill missing after the deal');
        }
        stats.draftsVerified = true;
      }
      if (kingdom) stats.kingdomsVerified = true;
      stats.synchronizedHands = true;
      stats.botCount = size - 2;
      await Promise.all(clients.map(p => p.ui('hand-card').first().waitFor()));
      const desk = mobileHost ? guest : host;
      const phone = mobileHost ? host : guest;
      await once(desk, '06-table');
      await once(phone, '07-table-mobile');
      if (!scaled) {
        if (!mobileHost) await alternateViewport(desk, 1280, 720, '06-table-laptop');
        await alternateViewport(desk, 1366, 768, '06-table-1366');
      }
      if (!mobileHost) await alternateViewport(phone, 844, 390, '07-table-landscape');
      for (const p of clients) await inspectIndicators(p);
      if (mode === 'role' && size >= 5) {
        await noteGuess(host, guest);
        await noteGuess(guest, host);
      }
    }
    if (openingOnly && seen.has('06-table') && (!guanxing || stats.arranged)) {
        assert(selectedByBoth(), 'Opening needs a general selection from each browser');
        // Exercise a request arriving while the waiting player is confirming departure.
        const interrupt = guanxing === 'mobile';
        if (interrupt) {
          await host.tap(host.ui('leave').first());
          await host.ui('leave-now').waitFor();
          assert(!host.state.request && guest.state.request, 'Expected the guest to own this turn');
        }
        const order = interrupt ? [guest,host] :
          clients.toSorted((a,b) => Number(!!a.state.request) - Number(!!b.state.request));
        for (const p of order) {
          if (interrupt && p === host) {
            await until(() => healthy(host) && host.state.request, 'request during departure');
            await host.page.locator('[data-request="' + host.state.request.id + '"]').waitFor();
            assert(await host.ui('leave-now').isVisible(), 'New prompt hid departure confirmation');
            stats.leavePreserved = true;
          } else await p.tap(p.ui('leave').first());
          await p.tap(p.ui('leave-now'));
          await p.ui('lobby').waitFor();
          healthy(p);
        }
        stats.returnedToLobby = true;
        return;
    }
    if (!stats.hpFeedback) {
      const deltas = await actor.ui('hp-change').allTextContents();
      if (deltas.length) {
        assert(deltas.every(v => /^[+−][1-9]\d*$/.test(v)), 'Invalid HP change label');
        stats.hpFeedback = true;
      }
    }
    if (!stats.switchFeedback && await actor.ui('switch-state').count()) stats.switchFeedback = true;
    const waiting = clients.find(p => p.state?.stage === 'game' && !p.state.request);
    if (!stats.waiting && waiting && seen.has('06-table')) {
      assert.equal(await waiting.choose('confirm').count(), 0, 'Waiting seat can confirm');
      assert.equal(await waiting.choose('hand-card').count(), 0, 'Waiting seat can act');
      stats.waiting = true;
    }
    if (profile === '2-standard' && !stats.resumedTurn && actor.state.request.command === 'PlayCard' &&
        actor.state.hand.some(card => card.selected)) {
      await reconnectDuringTurn(actor, clients.find(p => p !== actor));
    }
    await decide(actor);
    if (step % 25 === 0) console.log('UI steps:', step + 1, 'round:', actor.state.round);
  }
  assert(!openingOnly, 'Opening checks did not finish within the step/time budget');
  for (const p of clients) {
    healthy(p);
    assert.equal(p.state.stage, 'over', 'Game did not finish before the step/time budget');
    await p.ui('result').waitFor();
    const {websockets, sent, received} = p.metrics;
    assert(websockets > 0 && sent > 0 && received > 0, 'Both clients must exchange frames');
  }
  assert.deepEqual(host.state.winners, guest.state.winners);
  assert(Array.isArray(host.state.winners), 'Missing winner list');
  stats.result = true;
  stats.rounds = host.state.round;
  stats.winnerCount = host.state.winners.length;
  await shot(host, '12-result');
  await shot(guest, '13-result-mobile');
  assert(stats.waiting && seen.has('06-table'), 'Missing synchronized table check');
  assert(selectedByBoth() && stats.actions['hand-card'] && stats.actions.target &&
    stats.actions.confirm, 'Missing general selection or card targeting');
  assert(stats.targetedPlay, 'Missing targeted card confirmation');
  assert(seen.has('10-response'), 'Missing response window');
  if (profile === '2-standard') {
    assert(stats.respondedWithCard, 'Missing card response');
    assert(stats.resumedTurn, 'Missing active turn reconnect');
    assert(stats.drag, 'Missing desktop drag-and-drop gesture');
    assert(clients.every(p => p.metrics.countdown), 'Countdown not checked on both devices');
  }
  assert(stats.dyingPrompt || stats.dyingLog, 'Missing dying state and event log');
  for (const p of [guest, host]) {
    await p.tap(p.ui('result').getByTestId('leave'));
    await p.ui('lobby').waitFor();
    healthy(p);
  }
  stats.returnedToLobby = true;
  assert.deepEqual(stats.errors, []);
}

try {
  await play();
  stats.pass = true;
} finally {
  await browser.close();
  await report(prefix + 'browser-test', stats);
  console.log((openingOnly ? 'Opening only: ' : 'Browser test: ') + (stats.pass ? 'PASS' : 'FAIL'));
}
