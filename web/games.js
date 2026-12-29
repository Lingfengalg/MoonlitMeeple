// SPDX-License-Identifier: GPL-3.0-or-later
// This first-party manifest is validated against the engine allowlist at startup.
const raw = await fetch('./games.json');
if (!raw.ok) throw new Error('游戏目录加载失败');
const catalog = await raw.json();
if (catalog.version !== 1) throw new Error('游戏目录版本不匹配');
export const games = catalog.games;
export const seats = ([lo,hi]) => (lo===hi?lo:lo+'–'+hi)+' 人';
export const optionValue = value => typeof value === 'boolean' ? String(Number(value)) : String(value);
export const hostLight = raw.headers.get('X-Moonlit-Mode') === 'light';
