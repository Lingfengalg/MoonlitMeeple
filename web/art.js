
// SPDX-License-Identifier: GPL-3.0-or-later
import { bitmap, packKey } from './pack.js';
// Inline icons use only application-owned path data. Server text is always a text node.
const NS = 'http://www.w3.org/2000/svg';
const strokes = {
  plus: 'M12 5v14M5 12h14',
  enter: 'M5 12h13m-5-5 5 5-5 5M6 7V4h15v16H6v-3',
  leave: 'M13 5V3H4v18h9v-2M9 12h12m-5-5 5 5-5 5',
  link: 'm9 15 6-6M7 9l-3 3a5 5 0 0 0 7 7l3-3m-4-8 3-3a5 5 0 0 1 7 7l-3 3',
  history: 'M6 4h13v14M6 4a2 2 0 1 0-4 0v14a2 2 0 0 0 2 2h15a2 2 0 0 0 2-2H6V4m4 4h5m-5 4h5',
  check: 'm4 12 5 5L20 6',
  more: 'M6 9l6 6 6-6',
  profile: 'M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21v-2a8 6 0 0 1 16 0v2Z',
  cards: 'M10 6h10v15H10ZM7 18l-3 1L1 5l11-3 .7 2M15 10l2 3-2 3-2-3Z',
  deck: 'M3 8l9-5 9 5-9 5ZM3 12l9 5 9-5M3 16l9 5 9-5',
  eye: 'M2 12Q12-2 22 12 12 26 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
  arrow: 'M3 12h18m-6-6 6 6-6 6',
  auto: 'M8 7V5h8v2M4 8h16v12H4ZM8 13v2m8-2v2M1 11v5m22-5v5',
  small: 'M12 3v18M3 12h18M5 5l14 14M19 5 5 19',
  info: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 11v6m0-10h.01',
  seat: 'M4 19V8m16 11V8m-16 8h16M8 12V4h8v8ZM4 12h16',
  compass: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M8 16l3-6 5-2-2 6Z',
  trophy: 'M7 3h10v7a5 5 0 0 1-10 0ZM7 5H3v3q0 4 5 4M17 5h4v3q0 4-5 4M12 15v5m-5 1h10',
  turn: 'M5 6h13l-3-3m3 3-3 3M19 18H6l3 3m-3-3 3-3',
  cross: 'M9 19v-4H5V9h4V5h6v4h4v6h-4v4Z',
};

// Static masks are unmodified GNOME Project icons. See docs/icons.md.
const adwaita = new Set(['close','copy','help','back','settings','open','redo']);
function icon(key) {
  if (adwaita.has(key)) {
    const glyph = document.createElement('span');
    glyph.className = 'icon gn-symbol gn-' + key;
    glyph.setAttribute('aria-hidden','true');
    return glyph;
  }
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const shape = document.createElementNS(NS, 'path');
  shape.setAttribute('d', strokes[key] || strokes.small);
  svg.append(shape);
  return svg;
}

function emblem(key) {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'emblem');
  svg.setAttribute('viewBox', '0 0 120 120');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const shape = document.createElementNS(NS, 'use');
  shape.setAttribute('href', './symbols.svg#' + key);
  svg.append(shape);
  return svg;
}

const regalia = [
  [/诸葛亮|诸葛瑾|周瑜|陆逊|荀彧|郭嘉|庞统|贾诩|鲁肃|徐庶|张昭|陈宫|司马懿|法正|钟会|邓艾|姜维|曹冲/, 'fan'],
  [/刘备|刘禅|曹操|曹丕|孙权|孙策|袁绍|董卓|汉献帝|刘协|孙亮|刘表|孙皓|袁术|公孙瓒/, 'crown'],
  [/孙尚香|大乔|小乔|甄姬|貂蝉|蔡文姬|步练师|伏皇后|王异|黄月英|甘夫人/, 'lotus'],
  [/黄忠|夏侯渊|太史慈|丁奉|孙坚|张任|韩当|麴义/, 'bow'],
  [/马超|马岱|庞德|赵云|吕布|马腾|曹纯|曹真|夏侯惇|关平|关索/, 'horse'],
  [/张飞|典韦|张辽|魏延|吕蒙|许褚|华雄|甘宁|凌统|张郃|文丑|颜良|徐晃/, 'helm'],
  [/关羽|关兴|黄盖|张绣|李典|徐盛|于禁|陈到/, 'blade'],
  [/华佗|张仲景|神农|孙思邈/, 'peach'],
  [/张角|张宝|张梁|于吉|左慈|司马徽/, 'lightning'],
];
const badges = ['helm', 'seal', 'standard', 'shield', 'twin', 'horse', 'blade', 'lotus', 'bow', 'coin', 'fan', 'flower'];
// Fallback artwork identifies a general visually. It carries no game mechanics.
function insignia(general) {
  if (!general) return 'standard';
  const name = String(general.name ?? '');
  const entry = regalia.find(([test]) => test.test(name));
  if (entry) return entry[1];
  let slot = 0;
  for (const char of String(general.key || name)) slot = (31 * slot + char.codePointAt(0)) % badges.length;
  return badges[slot];
}

function illustration(card) {
  const name = String(card.name || '');
  if (name.includes('桃园')) return 'flower';
  if (/火攻|火杀|火计|火烧/.test(name)) return 'flame';
  if (/闪电|雷杀/.test(name)) return 'lightning';
  if (name.includes('借刀')) return 'twin';
  if (name.includes('杀')) return 'blade';
  if (name === '闪') return 'shield';
  if (name === '桃') return 'peach';
  if (name.includes('酒')) return 'wine';
  if (/桃园|五谷|丰登/.test(name)) return 'flower';
  if (/决斗|双股/.test(name)) return 'twin';
  if (/甲|盾|八卦|藤|白银狮子/.test(name)) return 'shield';
  if (/连环|铁索/.test(name)) return 'chain';
  if (/弓|弩|万箭|箭|矢/.test(name)) return 'bow';
  if (/扇|无中|无懈/.test(name)) return 'fan';
  if (/桃|药/.test(name)) return 'peach';
  if (/拆桥|剑|刀|矛|斧|戟|枪/.test(name)) return 'blade';
  if (/南蛮|兵粮/.test(name)) return 'standard';
  if (/乐不思蜀|顺手|木牛/.test(name)) return 'coin';
  if (/马|绝影|赤兔|的卢|大宛|紫骍|爪黄|骅骝|白鹄|战车/.test(name)) return 'horse';
  return 'scroll';
}

export { icon, emblem, insignia, illustration };

// The accent, direction and order of the cut-paper layers are presentation data.
// Every variant is assembled from our own anonymous military and court silhouettes.
const figurePresets = {
  曹操: 'banner robe face crown shortbeard blade',
  大乔: 'dress longhair face lady pearls',
  貂蝉: 'dress longhair face lady veil flute',
  甘宁: 'pike mail face knot blade',
  关羽: 'halberd mail face scarf beard',
  郭嘉: 'robe longhair face knot book',
  黄盖: 'banner mail face scarf shortbeard',
  黄月英: 'dress longhair face knot pearls book',
  华佗: 'robe face knot sage-beard book',
  刘备: 'robe face crown beard',
  陆逊: 'banner robe face official blade',
  吕布: 'halberd mail face wings helm',
  吕蒙: 'banner mail face official book',
  马超: 'pike mail face plume helm',
  司马懿: 'robe face official beard feather',
  孙权: 'banner mail face crown shortbeard',
  孙尚香: 'bow mail longhair face lady',
  夏侯惇: 'halberd mail face helm shortbeard',
  许褚: 'halberd mail face knot shortbeard',
  张飞: 'pike mail face knot beard',
  张辽: 'mail face plume helm shortbeard blade',
  赵云: 'pike mail face helm blade',
  甄姬: 'dress longhair face lady flute',
  周瑜: 'banner robe face knot blade',
  诸葛亮: 'robe face scholar beard feather',
};
const officials = ['robe face official book', 'robe face knot shortbeard', 'banner robe face scholar', 'robe face scholar book',
  'robe longhair face knot feather','robe face official shortbeard', 'robe face official beard book'];
const guards = ['pike mail face helm','mail face knot blade','bow mail face plume helm','halberd mail face scarf beard',
  'mail face scarf blade','banner mail face shortbeard helm','pike mail face helm beard','bow mail face knot',
  'pike mail face plume helm blade','banner mail face knot beard','halberd mail face plume helm','mail face knot blade'];
const court = ['dress longhair face lady pearls', 'dress longhair face lady veil', 'dress face knot flute',
  'dress longhair face lady book','dress longhair face knot pearls','dress longhair face lady feather'];
export function cardPicture(card) {
  return bitmap(packKey('card',card),'pack-card');
}
export function facePicture(general,small=false) {
  const key=packKey('general',general);
  const icon=key.replace(/^general:/,'avatar:');
  return bitmap(small?icon:key,'war-figure pack-portrait') || bitmap(small?key:icon,'war-figure pack-portrait');
}
function portrait(general) {
  const art=facePicture(general);
  if(art) return art;
  // Keep missing pictures distinct from real imports. The previous neutral
  // cut-paper artwork is only available before enabling any imported layer.
  if(document.documentElement.classList.contains('pack-enabled')) {
    const icon=emblem(insignia(general));
    icon.setAttribute('class','war-figure pack-no-portrait');
    return icon;
  }
  const name = String(general?.name || '');
  if (!name || /暗将|猪猪侠|菲菲公主|小约翰可汗/.test(name)) return emblem('standard');
  const courtName = /女|夫人|皇后|公主|姬|貂蝉|大乔|小乔|甄|氏|卞玥|华裳|王异|夏侯徽|张春华|孙鲁|孙茹|孙寒华|练师|孙尚香|黄月英|吴国太|来莺儿|吕玲绮|关银屏|祝融|张星彩|鲍三娘|赵襄|张琪瑛|马云騄|辛宪英|胡金定|何太后|诸葛果|孙翎鸾|唐姬|王元|曹金玉|张宁|柏灵筠|羊徽瑜|孙尚香|王悦|王桃|冯妤|邓晚棠/;
  const strategist = /庞统|荀|周瑜|鲁肃|诸葛|陈宫|法正|贾诩|郭嘉|李儒|张昭|钟繇|王允|司马|曹植|曹冲|简雍|马谡|孔融|陈琳|蔡邕|陈登|蒋干|许攸|杨修|沮授|陆逊|钟会|张角|华佗/;
  let index = 0;
  for (const ch of String(general.key || name)) index = (index * 37 + ch.codePointAt(0)) % 104729;
  const regalia = courtName.test(name) ? court : strategist.test(name) ? officials : guards;
  const base = Object.keys(figurePresets).find(key => name.endsWith(key));
  const layers = (base ? figurePresets[base] : regalia[index % regalia.length]).split(' ');
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox','0 0 180 180');
  svg.setAttribute('class','war-figure');
  svg.setAttribute('aria-hidden','true');
  svg.setAttribute('focusable','false');
  svg.setAttribute('color', ['#ae4c3b','#518776','#9c7239','#5387a2','#824c57','#735893','#9f4438'][index % 7]);
  const group = document.createElementNS(NS,'g');
  if (index % 2) group.setAttribute('transform','translate(180 0) scale(-1 1)');
  const inCourtDress = layers.includes('dress') || layers.includes('lady');
  for (const part of layers) {
    const piece = inCourtDress && part === 'face' ? 'court-profile' : part;
    const layer = document.createElementNS(NS,'use');
    layer.setAttribute('href','./warriors.svg#' + piece);
    group.append(layer);
  }
  svg.append(group);
  return svg;
}

export { portrait };
