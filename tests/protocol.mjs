// SPDX-License-Identifier: GPL-3.0-or-later
// Black-box regression checks. Run node tests/protocol.mjs [port] with Node 24.
import assert from 'node:assert/strict';
import { request as httpRequest } from 'node:http';
import { base, port, wsOrigin, stamp, until, checkView, compareViews, report } from './local.mjs';

const opts = process.argv.slice(3);
const repeat = opts.includes('--repeat');
const replay = opts.includes('--rematch');
assert(opts.every(x => ['--repeat','--rematch'].includes(x)),
  'Usage: node tests/protocol.mjs [port] [--repeat] [--rematch]');
const stats = { ...stamp(), repeat, replay, checks: [], stateMessages: 0, pass: false };
const peers = new Set();
const ok = label => { stats.checks.push(label); console.log('PASS', label); };

// Host and Origin values below are header test fixtures. TCP always stays on 127.0.0.1.
function status(path, headers = {}, verifyHome = false) {
  return new Promise((resolve, reject) => {
    const req = httpRequest({
      host: '127.0.0.1', port, path, headers, agent: false,
      signal: AbortSignal.timeout(5000),
    });
    req.on('response', res => {
      res.resume();
      try {
        if (verifyHome) {
          assert.equal(res.headers['x-content-type-options'], 'nosniff');
          assert.equal(res.headers['referrer-policy'], 'no-referrer');
          const policy = res.headers['content-security-policy'] || '';
          for (const directive of ["media-src 'none'", "frame-ancestors 'none'", "default-src 'self'"]) {
            assert(policy.includes(directive), 'Missing policy: ' + directive);
          }
        }
        resolve(res.statusCode);
      } catch (err) { reject(err); }
    });
    req.on('upgrade', (res, socket) => { socket.end(); resolve(res.statusCode); });
    req.on('error', reject);
    req.end();
  });
}

async function entry() {
  assert.equal(await status('/', {}, true), 200);
  ok('Home sets same-origin, media and framing restrictions');
  assert([403, 404].includes(await status('/docs/protocol.md')), 'Docs should not be served');
  assert([403, 404].includes(await status('/tests/protocol.mjs')), 'Tests should not be served');
  ok('Home served, non-web project files withheld');
  const invalid = 'other.invalid:' + port;
  const denied = value => assert([400, 403, 421].includes(value), 'Unexpected HTTP status ' + value);
  denied(await status('/', { Host: invalid }));
  ok('Unexpected Host refused');
  const upgrade = {
    Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Version': '13',
    'Sec-WebSocket-Key': 'dGhlIHNhbXBsZSBub25jZQ==',
  };
  denied(await status('/ws', {...upgrade, Origin: 'http://' + invalid}));
  denied(await status('/ws', {...upgrade, Origin: base, Host: invalid}));
  ok('Cross-origin and wrong-host WebSocket handshakes refused');
}

class Client {
  state = null;
  token = null;
  errors = 0;
  serial = 0;
  fault = null;
  constructor() {
    this.ws = new WebSocket(wsOrigin + '/ws', {headers: {Origin: base}});
    peers.add(this);
    this.ws.addEventListener('error', () => { this.fault = Error('Test connection failed'); });
    this.ws.addEventListener('message', ({data}) => {
      try {
        const packet = JSON.parse(data);
        switch (packet.type) {
          case 'state':
            checkView(packet.state);
            this.state = packet.state;
            stats.stateMessages++;
            this.serial++;
            break;
          case 'session':
            assert.equal(typeof packet.token, 'string');
            assert(packet.token, 'Missing resume token');
            this.token = packet.token;
            break;
          case 'error':
            this.errors++;
            break;
          default:
            throw Error('Unexpected WebSocket response type');
        }
      } catch (err) { this.fault = err; }
    });
  }
  async open() {
    await this.wait(() => this.ws.readyState === WebSocket.OPEN, 'connection');
    return this;
  }
  wait(condition, what) {
    return until(() => {
      if (this.fault) throw this.fault;
      if (this.ws.readyState === WebSocket.CLOSED) throw Error('Unexpected socket close: ' + what);
      return condition();
    }, what);
  }
  send(message) { this.ws.send(JSON.stringify(message)); }
  async rejected(message, what) {
    const before = this.errors;
    const current = this.state?.request?.id;
    this.send(message);
    await this.wait(() => this.errors > before, what);
    assert.equal(this.state?.request?.id, current, 'Rejected message changed active request');
    ok(what);
  }
  async act(kind, value) {
    const requestId = this.state.request.id;
    const before = this.serial;
    const errors = this.errors;
    this.send({type: 'act', requestId, kind, value});
    await this.wait(() => this.serial > before || this.errors > errors, 'reply to ' + kind);
    assert.equal(this.errors, errors, 'Valid client action refused: ' + kind);
  }
  async close() {
    if (this.ws.readyState < WebSocket.CLOSING) this.ws.close();
    await until(() => this.ws.readyState === WebSocket.CLOSED, 'close', 3000);
    peers.delete(this);
  }
}

async function protocol() {
  const a = await new Client().open();
  let b = await new Client().open();
  await b.rejected({type:'join', name:'测试乙', code:''}, 'Empty room code refused');
  await b.rejected({type:'create', name:'测试乙', size:9}, 'Invalid player count refused');
  await b.rejected({type:'create', name:'测试乙', size:4, mode:'landlord'}, 'Mode size mismatch refused');
  await b.rejected({type:'create', name:'测试乙', size:3, mode:'landlord', free:true},
    'Free assignment in a fixed team mode refused');
  await b.rejected({type:'create', name:'测试乙', size:2, free:'yes'},
    'Non-boolean free assignment refused');
  a.send({type:'create', name:'测试甲', size:4, pack:'standard'});
  await a.wait(() => a.state?.stage === 'room' && a.token, 'create');
  assert.equal(a.state.code.length, 6);
  const code = a.state.code;
  b.send({type:'join', name:'测试乙', code});
  await b.wait(() => b.state?.stage === 'room' && b.token, 'join');
  assert(b.token !== a.token, 'Two distinct session tokens expected');
  await a.wait(() => a.state.players.some(p => p.id === b.state.me), 'two members');
  assert.equal(b.state.code, code);
  assert.equal(a.state.host, a.state.me);
  assert.notEqual(b.state.me, a.state.me);
  ok('Two independent clients joined one room');
  await b.rejected({type:'start'}, 'Guest cannot start room');
  await a.rejected({type:'act', kind:'ok', requestId:1}, 'Game action before start refused');
  assert.equal(a.state.stage, 'room');

  const token = b.token;
  const seat = b.state.me;
  await b.close();
  b = await new Client().open();
  b.send({type:'resume', token});
  await b.wait(() => b.state?.code === code && b.state.stage === 'room', 'resume');
  assert.equal(b.state.me, seat);
  assert.equal(b.state.players.filter(p => p.id === seat).length, 1);
  ok('Fresh connection resumed the same seat without duplication');

  const players = [a, b];
  const beforeStart = players.map(c => c.errors);
  a.send({type:'start'});
  const first = await until(() => {
    for (const [i,p] of players.entries()) {
      if (p.fault) throw p.fault;
      if (p.errors > beforeStart[i]) throw Error('Room start failed. Check the local service log.');
    }
    return players.find(p => p.state?.request);
  }, 'general request');
  const initial = first.state.request;
  const other = players.find(p => p !== first);
  await other.wait(() => other.state?.stage === 'game', 'other seat entered game');
  assert(initial.choices.some(c => c.general), 'First action must offer generals');
  const stale = typeof initial.id === 'number' ? initial.id + 99999 : String(initial.id) + '-old';
  await first.rejected({type:'act', kind:'auto', requestId: stale}, 'Stale request refused');
  await first.rejected({type:'act', kind:'choice', requestId:initial.id, value:'__invalid__'},
    'Choice outside server list refused');

  await first.rejected({type:'act', kind:'pick', requestId:initial.id, value:'zhaoyun'},
    'Free pick refused in random selection mode');
  await other.rejected({type:'act', kind:'auto', requestId:initial.id}, 'Cannot answer for another seat');
  await first.rejected({type:'act', kind:'choice', requestId:initial.id, value:initial.choices[0].key,
    seat:other.state.me}, 'Extra client seat field rejected');

  const dealt = () => players.every(p => p.state?.stage === 'game' && p.state.hand?.length);
  const selected = new Set();
  const candidates = new Map();
  for (let step = 0; step < 18 && !dealt(); step++) {
    const p = await until(() => {
      for (const client of players) if (client.fault) throw client.fault;
      return dealt() ? true : players.find(c => c.state?.request);
    }, 'general selection or deal');
    if (p === true) break;
    const req = p.state.request;
    const general = req.choices?.find(c => c.general && c.enabled !== false && !c.selected);
    if (req.ok && req.choices?.some(c => c.selected)) {
      await p.act('ok');
    } else if (general) {
      selected.add(p.state.me);
      candidates.set(p.state.me, req.choices.map(c => c.key));
      await p.act('choice', general.key);
    } else {
      await p.act('auto');
    }
  }
  assert.equal(selected.size, 2, 'Both clients should choose their own general');
  await until(dealt, 'initial hands');
  compareViews(a.state, b.state);
  assert.equal(a.state.players.filter(p => p.ai).length, 2);
  ok('Both players chose generals and two AI seats joined');
  ok('Private hands, hidden identities and matching public hand counts');
  await first.rejected({type:'act', requestId: initial.id, kind:'ok'}, 'Consumed request refused');
  for (const p of players) if (p.fault) throw p.fault;
  // Compare only in memory. The report must contain neither cards nor tokens.
  const opening = players.map(p => ({
    candidates: candidates.get(p.state.me),
    general: p.state.players.find(q => q.id === p.state.me).general?.key,
    role: p.state.players.find(q => q.id === p.state.me).role,
    hand: p.state.hand.map(c => c.id),
  }));
  for (const p of [b, a]) {
    if (p.ws.readyState === WebSocket.OPEN) p.send({type:'leave'});
    await p.close();
  }
  return JSON.stringify(opening);
}

async function freePool() {
  const a = await new Client().open();
  const b = await new Client().open();
  a.send({type:'create', name:'点将甲', size:2, mode:'role', pack:'tenyear', free:true});
  await a.wait(() => a.state?.stage === 'room', 'tenyear free room');
  b.send({type:'join', name:'点将乙', code:a.state.code});
  await b.wait(() => b.state?.stage === 'room', 'join free room');
  a.send({type:'start'});
  const actor = await until(() => [a,b].find(p => p.state?.request?.free), 'first free selection');
  const requestId = actor.state.request.id;
  await actor.rejected({type:'act', kind:'pick', requestId, value:'xushi'},
    'Transformation-only general rejected in free assignment');
  await actor.rejected({type:'act', kind:'pick', requestId, value:'__unknown__'},
    'Unregistered general rejected in free assignment');
  await actor.act('pick','ty_ex__guohuai');
  assert(actor.state.request.choices.some(x => x.key === 'ty_ex__guohuai' && x.selected));
  ok('Eligible tenyear general accepted after two rejected picks');
  for (const p of [b, a]) {
    p.send({type:'leave'});
    await p.close();
  }
}

// All three seats have independent clients. This covers landlord and farmer
// draft limits even when the fixed-seed two-browser layout assigns lord to AI.
async function brawlDraft() {
  const seats = [];
  for (const suffix of ['甲','乙','丙']) {
    const p = await new Client().open();
    const name = '乱斗' + suffix;
    p.send(seats.length ? {type:'join',name,code:seats[0].state.code} :
      {type:'create',name,size:3,mode:'brawl',pack:'standard'});
    await p.wait(() => p.state?.stage === 'room', 'brawl seat');
    seats.push(p);
  }
  seats[0].send({type:'start'});
  await until(() => seats.every(p => p.state?.request), 'simultaneous brawl choices');
  const results = [];
  for (const p of seats) {
    const role = p.state.players.find(q => q.id === p.state.me).role;
    const required = role === '地主' ? 3 : 2;
    const req = p.state.request;
    assert.equal(req.command,'CustomDialog');
    assert.equal(req.choices.length, required+1);
    assert.equal(req.min,required);
    assert.equal(req.max,required);
    await p.rejected({type:'act',kind:'ok',requestId:req.id},'Incomplete brawl draft refused for ' + role);
    const keys = req.choices.map(c => c.key);
    for (const key of keys.slice(0,required)) await p.act('choice',key);
    const full = p.state.request;
    assert(full.ok && full.choices.filter(c => c.selected).length === required);
    await p.rejected({type:'act',kind:'choice',requestId:full.id,value:keys.at(-1)},
      'Excess brawl skill refused for ' + role);
    const chosen = full.choices.filter(c => c.selected).map(c => c.name.split(' · ').at(-1));
    results.push({p,role,chosen});
    await p.act('ok');
  }
  await until(() => seats.every(p => p.state?.hand?.length), 'brawl initial hands');
  assert.equal(results.filter(r => r.role === '地主').length,1);
  assert.equal(results.filter(r => r.role === '农民').length,2);
  for (const {p,chosen} of results) {
    const self = p.state.players.find(q => q.id === p.state.me);
    assert(chosen.every(name => self.skills.some(skill => skill.name === name)),
      'Final brawl skills do not match submitted choices');
  }
  stats.brawlDraft = results.map(r => ({role:r.role,chosen:r.chosen.length}));
  ok('Landlord picked 3 of 4, both farmers picked 2 of 3 and all choices became equipped skills');
  for (const p of seats.toReversed()) {
    p.send({type:'leave'});
    await p.close();
  }
}

// Four real seat views allow a direct comparison of buddy hands with their
// owners' private state at the first deal. No cards are written to the report.
async function buddyHands() {
  const players = [];
  for (const suffix of ['甲','乙','丙','丁']) {
    const p = await new Client().open();
    const name = '成双' + suffix;
    p.send(players.length ? {type:'join',name,code:players[0].state.code} :
      {type:'create',name,size:4,mode:'duo',pack:'standard'});
    await p.wait(() => p.state?.stage === 'room', 'duo seat');
    players.push(p);
  }
  players[0].send({type:'start'});
  const dealt = () => players.every(p => p.state?.hand?.length && p.state.round > 0);
  for (let step = 0; step < 20 && !dealt(); step++) {
    const actor = await until(() => {
      for (const p of players) if (p.fault) throw p.fault;
      return dealt() ? 'dealt' : players.find(p => p.state?.request);
    }, 'duo seating or general request');
    if (actor === 'dealt') break;
    if (!dealt()) await actor.act('auto');
  }
  await until(dealt,'duo private hands');
  const hands = new Map(players.map(p => [p.state.me, p.state.hand.map(c => c.id)]));
  let teammates = 0, opponents = 0;
  for (const p of players) {
    const self = p.state.players.find(t => t.id === p.state.me);
    for (const t of p.state.players) {
      if (t.id === self.id) continue;
      const shown = t.piles?.find(s => s.name === '可见手牌')?.cards?.map(c => c.id) || [];
      if (self.role === t.role) {
        assert(JSON.stringify(shown) === JSON.stringify(hands.get(t.id)), 'Buddy hand differs from owner');
        teammates++;
      } else {
        assert.equal(shown.length, 0, 'Opponent received hidden cards');
        opponents++;
      }
    }
  }
  assert.equal(teammates,4);
  assert.equal(opponents,8);
  ok('Four buddy hand views match their owners at the deal');
  ok('Eight opposing seat views withheld hidden cards at the deal');
  for (const p of players.toReversed()) {
    p.send({type:'leave'});
    await p.close();
  }
}

// A full game driven exclusively through the published one-prompt AI action.
async function rematch() {
  const a = await new Client().open();
  let b = await new Client().open();
  a.send({type:'create', name:'再战甲', size:2, pack:'standard'});
  await a.wait(() => a.state?.stage === 'room' && a.token, 'create rematch room');
  const code = a.state.code;
  b.send({type:'join', name:'再战乙', code});
  await b.wait(() => b.state?.stage === 'room' && b.token, 'join rematch room');
  await a.wait(() => a.state.players.length === 2, 'both seats present');
  a.send({type:'start'});
  const seats = [a,b];
  const old = new Map();
  const stop = Date.now() + 90000;
  for (let step = 0; step < 500 && Date.now() < stop; step++) {
    const actor = await until(() => {
      for (const p of seats) if (p.fault) throw p.fault;
      return seats.every(p => p.state?.stage === 'over') ? 'over' : seats.find(p => p.state?.request);
    }, 'auto request', 10000, 12);
    if (actor === 'over') break;
    const id = actor.state.me;
    if (!old.has(id)) old.set(id, actor.state.request.id);
    const other = seats.find(s => s !== actor);
    const previous = other.serial;
    await actor.act('auto');
    await other.wait(() => other.serial > previous, 'seat update after auto');
    stats.rematchAutoReplies = step + 1;
  }
  assert(seats.every(s => s.state.stage === 'over'), 'Prior game never finished');
  assert.deepEqual(a.state.winners, b.state.winners);
  assert.equal(old.size, 2);
  ok('Both seats reached the same result before rematch');
  await b.rejected({type:'rematch'}, 'Guest rematch refused');
  const token = b.token, seat = b.state.me;
  await b.close();
  await a.wait(() => a.state.players.some(p => p.id === seat && !p.online), 'disconnected result seat');
  await a.rejected({type:'rematch'}, 'Rematch while guest disconnected refused');
  b = await new Client().open();
  b.send({type:'resume', token});
  await b.wait(() => b.state?.stage === 'over' && b.state.code === code, 'prior results after resume');
  assert.equal(b.state.me, seat);
  assert.deepEqual(a.state.winners, b.state.winners);
  ok('Disconnected guest resumed with results intact');
  a.send({type:'rematch'});
  await until(() => [a,b].every(p => p.state?.stage === 'game') && [a,b].some(p => p.state.request),
    'same-room rematch');
  assert([a,b].every(p => p.state.code === code && old.has(p.state.me)));
  const actor = [a,b].find(p => p.state.request);
  const requestId = old.get(actor.state.me);
  assert.notEqual(actor.state.request.id, requestId, 'Game reused previous request id');
  await actor.rejected({type:'act', requestId, kind:'auto'}, 'Prior game request refused in rematch');
  await actor.act('auto');
  ok('Fresh request accepted in same room after rematch');
  for (const p of [b,a]) {
    p.send({type:'leave'});
    await p.close();
  }
}

try {
  await entry();
  const first = await protocol();
  if (repeat) {
    const second = await protocol();
    assert(first === second, 'Opening differs between two rooms. Start the server with a fixed --seed.');
    ok('Repeated opening matched for candidates, generals, roles and both private hands');
  }
  await freePool();
  await brawlDraft();
  await buddyHands();
  if (replay) await rematch();
  stats.pass = true;
} finally {
  await Promise.allSettled([...peers].map(p => p.close()));
  await report('protocol-test', stats);
  console.log('Protocol test: ' + (stats.pass ? 'PASS' : 'FAIL'));
}
