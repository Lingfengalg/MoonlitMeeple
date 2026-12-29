// SPDX-License-Identifier: GPL-3.0-or-later
// Shared test helpers. All network destinations are constructed from a port number.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';

const input = process.argv[2] ?? '8765';
assert(/^\d{1,5}$/.test(input) && Number(input) >= 1024 && Number(input) < 65536,
  'Expected a local port number from 1024 to 65535');
export const port = Number(input);
export const base = 'http://127.0.0.1:' + port;
export const wsOrigin = 'ws://127.0.0.1:' + port;
export const out = fileURLToPath(new URL('../evidence/', import.meta.url));
export const stamp = () => ({url: base, timestamp: new Date().toISOString(), node: process.version});

export async function report(name, data) {
  assert(/^[a-z0-9-]+$/.test(name));
  await mkdir(out, {recursive: true});
  await writeFile(join(out, name + '.json'), JSON.stringify(data, null, 2) + '\n');
}

export async function until(check, message, ms = 10000, interval = 35) {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    const result = await check();
    if (result) return result;
    await pause(interval);
  }
  throw Error('Timed out: ' + message);
}

// Validate the transmitted view, never the private engine object.
export function checkView(state) {
  assert(state && ['lobby', 'room', 'game', 'over'].includes(state.stage), 'Invalid stage');
  if (state.stage === 'lobby') return;
  assert(Array.isArray(state.players), 'Missing player list');
  assert(state.players.some(p => p.id === state.me), 'View has no seat for recipient');
  assert.equal(new Set(state.players.map(p => p.id)).size, state.players.length, 'Duplicate players');
  for (const k of ['token','tokens','seed','draw_pile','drawPile','hands','sessions','requests']) {
    assert(!(k in state), 'Unexpected private field in room state: ' + k);
  }
  if (state.stage !== 'game') return;
  assert(Array.isArray(state.hand), 'The personal hand must be a list');
  const mine = state.players.find(p => p.id === state.me);
  assert.equal(state.hand.length, mine.handCount, 'Own hand count disagrees with player summary');
  for (const p of state.players) {
    if (p.id === state.me) continue;
    for (const k of ['hand','handcards','handCards','player_cards','special_cards','token','request']) {
      assert(!(k in p), 'Unexpected private field in opponent summary: ' + k);
    }
    if (state.mode === 'role' && !p.dead && p.role && p.role !== '主公') {
      assert.equal(p.role, '未知', 'An unrevealed identity reached the wrong seat');
    }
  }
}

export function compareViews(a, b) {
  checkView(a);
  checkView(b);
  assert.equal(a.code, b.code, 'Room code mismatch');
  assert.equal(a.mode, b.mode, 'Room mode mismatch');
  assert(['role','landlord','duo','brawl'].includes(a.mode), 'Unknown game mode');
  if (a.mode !== 'role') {
    const counts = a.mode !== 'duo' ? {地主:1,农民:2} : {冷方:2,暖方:2};
    for (const s of [a,b]) for (const [name,n] of Object.entries(counts)) {
      assert.equal(s.players.filter(p => p.role === name).length, n, 'Incorrect public team assignments');
    }
  }
  assert.notEqual(a.me, b.me, 'Sessions share a player id');
  assert.equal(a.stage, 'game');
  assert.equal(b.stage, 'game');
  assert(a.hand.length && b.hand.length, 'Two hands expected after the deal');
  const ids = new Set(a.hand.map(card => card.id));
  assert(b.hand.every(card => !ids.has(card.id)), 'Same physical card found in two hands');
  const aSelf = a.players.find(p => p.id === a.me);
  const bSelf = b.players.find(p => p.id === b.me);
  assert.equal(aSelf.handCount, b.players.find(p => p.id === a.me).handCount);
  assert.equal(bSelf.handCount, a.players.find(p => p.id === b.me).handCount);
  assert(aSelf.role && bSelf.role && aSelf.role !== '未知' && bSelf.role !== '未知',
    'Missing assigned identity');
}
