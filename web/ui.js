// SPDX-License-Identifier: GPL-3.0-or-later
import { icon, emblem, insignia, illustration, portrait, cardPicture } from './art.js';
import { packStatus, openPacks, bitmap, magnify, asset } from './pack.js';
import { createEffects } from './effects.js';
import { soundStatus,quickSound } from './audio-bridge.js';
import { orders,handOrder,gestureIntent,touchDetails,explicitTouchConfirm } from './phone.js';

// Synthetic elements never interpret HTML coming from a room, a card or a skill.
// State objects supplied by the server are treated as immutable.
function n(tag, className, ...children) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  for (const part of children.flat()) {
    if (part == null || part === false) continue;
    if (part instanceof Node) node.append(part);
    else if (typeof part === 'object') {
      for (const [key, value] of Object.entries(part)) {
        if (value !== false && value != null) node.setAttribute(key, value === true ? '' : String(value));
      }
    } else node.append(String(part));
  }
  return node;
}
const div = (c, ...parts) => n('div', c, ...parts);
const span = (c, ...parts) => n('span', c, ...parts);
const string = value => String(value ?? '');
const same = (a, b) => a != null && b != null && string(a) === string(b);
const list = values => Array.isArray(values) ? values : [];
const on = (value, kind) => value ? ' ' + kind : '';
const sel = (selected) => ({ 'aria-pressed': selected ? 'true' : 'false' });
const plain = value => string(value)
  .replace(/<br\s*\/?>/gi, '\n')
  .replace(/<\/?(?:b|i|u|a|span|font|strong|em|img|p)(?:\s[^>]*)?>/gi, '')
  .replace(/&(?:nbsp|emsp);/gi, ' ')
  .replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&amp;/gi, '&');
const keyOf = item => string(item?.key ?? item?.id);
const nick = p => string(p.name) || '第 ' + p.seat + ' 席';
const playerName = p => p?.general?.name || p?.name || '待定';
const playerAt = (s, id) => list(s.players).find(p => same(p.id, id));
const roleName = p => p.role || '未知';
const gSkills = gen => list(gen?.skills);
const pSkills = p => p?.skills == null ? gSkills(p?.general) : list(p.skills);
const modeNames = { role:'身份局', landlord:'斗地主', duo:'欢乐成双', brawl:'1v2 大乱斗' };
const modeName = s => list(s.modes).find(m => m.key === s.mode)?.name || modeNames[s.mode] || '身份局';
const packName = pack => ({tenyear:'十周年', mobile:'手杀',fusion:'手杀＋十周年'})[pack] || '标准武将';
const brand = () => n('img', 'brand', { src:'./moon.svg', width:38, height:38, alt:'' });
const asSuit = card => string(card.suit) + string(card.number);
const cardName = card => (asSuit(card) + ' ' + (card.name || '暗牌')).trim();

function button(action, label, cls = '', glyph, attrs, ...parts) {
  return n('button', 'btn ' + cls, { type:'button', 'data-testid':action }, attrs,
    glyph && icon(glyph), label && span('btn-label', label), ...parts);
}
function small(action, title, glyph, attrs) {
  return button(action, '', 'mini', glyph, { title, 'aria-label':title, ...attrs });
}
function formSelect(id, value, items, attrs) {
  return n('select', '', { 'data-testid':id, name:id, ...attrs }, items.map(([key, name]) =>
    n('option', '', { value:key, selected:same(key, value) }, name)));
}
function field(label, control, cls = '') {
  return n('label', 'field ' + cls, span('field-label', label), control);
}
function step(title, note) {
  return div('step', span('step-jewel'), div('', n('b', '', title), n('p', '', note)));
}
function phaseRail(s) {
  const phases = ['准备', '判定', '摸牌', '出牌', '弃牌', '结束'];
  const current = plain(s.phase).replace('阶段', '');
  const identified = phases.indexOf(current);
  if (identified < 0) {
    const own = playerAt(s,s.me);
    const role = own && roleName(own);
    const reveal = (s.request?.command === 'AskForGeneral' || current === '选将') && role && role !== '未知';
    return span('phase-note', reveal && span('own-role', { 'data-testid':'my-role' }, '你的身份 · ' + role),
      s.mode === 'brawl' && current === '选将' ? '选技' : current || '准备开局');
  }
  return n('ol', 'phase-rail', { 'aria-label':'回合阶段' }, phases.map((phase, i) =>
    n('li', on(i < identified, 'past') + on(phase === current, 'active'),
      { 'aria-current':phase === current ? 'step' : null }, phase)));
}
function soundButton(){
  const mode=soundStatus();
  const [label,title]={
    armed:['声音开','已启用，首次操作后播放，点此关闭声音'],
    off:['声音关','点按启声，播放出牌音效和武将语音'],
    on:['声音开','关闭出牌音效和武将语音'],
    quiet:['音量为零','前往音效面板调节音量'],
    resume:['恢复声音','点击恢复暂停的音效']
  }[mode];
  return button('sound-switch',label,'compact sound-switch','',
    {'aria-label':title,title,'data-sound':mode,...sel(mode==='on'||mode==='armed')});
}
function head(s, valid) {
  const entry = s.stage === 'lobby', atTable = ['game','over'].includes(s.stage);
  const status = {online:'已连接', connecting:'正在连接', offline:'连接已断开'};
  return n('header', 'masthead',
    div('brand-lock', brand(), n(entry ? 'span' : 'h1', 'wordmark', '江月'),
      entry ? n('a','platform-back',{href:'/', 'data-testid':'portal-home', title:'返回桌游大厅'},icon('back'),'大厅') :
        div('room-mark', span('mode', modeName(s)), button('copy', '', 'copy', '', { title:'复制房号', 'aria-label':'复制房号 ' + s.code },
          span('room-code', { 'data-testid':'room-code' }, s.code), icon('copy')))),
    atTable && div('turn-status',
      div('round-tools',span('round', '第 ', n('b', '', s.round || 1), ' 轮'),
        button('discards','弃牌 '+(s.discard??0),'pile-open','cards',{title:'查看弃牌堆顺序'})),
      phaseRail(s)),
    div('tools',
      atTable && div('piles',{'aria-label':'牌堆剩余'},
        span('', { title:'牌堆剩余' }, icon('deck'), s.deck ?? '—')),
      span('connection ' + valid, { 'data-testid':'connection', title:status[valid] }, span('led'), span('conn-text', status[valid])),
      atTable && div('motion-tools',
        button('motion','设置','compact','settings',{ title:'桌布、动效、音效与音乐' }),
        button('skip-motion','跳过','compact','',{ title:'跳过本次演出 · Esc', disabled:true })),
      !entry && button('chat-open','聊天','compact room-chat-launch','',{title:'同桌聊天','aria-label':'房间聊天','aria-expanded':'false'}),
      atTable && button('history', '记录', 'compact history-open', 'history', { title:'查看战报' }),
      entry && button('resources',packStatus(),'compact pack-open','open',{title:'新月杀素材、音效与本机音乐'}),
      entry && button('catalog', '武将图鉴', 'compact', 'history'),
      small('help', '操作说明', 'help'),
      !entry && small('leave', '离开房间', 'leave'),soundButton()));
}

function entryScene(s, draft, allow) {
  const create = !draft.join;
  const modes = list(s.modes).length ? s.modes : [{ key:'role', name:'身份局', size:0 }];
  const modesForInput = modes.map(m => [m.key, m.name]);
  const packs = (list(s.packs).length ? s.packs : ['standard', 'tenyear', 'mobile', 'fusion']).map(key => [key, packName(key)]);
  const mode = modes.find(m => m.key === draft.mode) || modes[0];
  const size = +mode.size || draft.size;
  const user = n('input', '', {
    type:'text', autocomplete:'off', name:'nickname', 'data-testid':'nickname',
    required:true, maxlength:12, placeholder:'请输入昵称', value:draft.name,
  });
  const options = create ? [
    field('玩法', formSelect('mode', mode.key, modesForInput)),
    field('人数', formSelect('size', size, [2,3,4,5,6,7,8].map(v => [v, v + ' 人']), { disabled:+mode.size > 0 })),
    field('人机',formSelect('practice',draft.practice,[['easy','练习陪练'],['normal','原版人机']]),
      mode.key==='role'?'full':''),
    field('武将包', formSelect('pack', draft.pack, packs), ''),
    mode.key === 'role' && field('选将', formSelect('selection', draft.selection, [['random','随机候选'],['free','自由点将']])),
  ] : [
    field('六位房号', n('input', 'join-code', {
      type:'text', inputmode:'numeric', pattern:'[0-9]{6}', maxlength:6, required:true,
      autocomplete:'off', name:'code', 'data-testid':'room-input', placeholder:'000000', value:draft.code,
    }), 'full'),
  ];

  return div('lobby',
    div('ink-title',n('h1','','新月杀',n('small','seal','江月'))),
    n('form', 'hall framed', { 'data-testid':'lobby' },
      div('entry-tabs',{role:'group','aria-label':'入桌方式'},
        button('create-tab','开新桌',on(create,'active'),'',sel(create)),
        button('join-tab','有房号',on(!create,'active'),'',sel(!create))),
      div('entry-fields',field('昵称',user,'full'),options),
      n('p','entry-note',create
        ? (+mode.size ? mode.name+'固定 '+size+' 人。' : '') +
          (draft.practice==='easy'?'开局时空位补陪练，每个出牌阶段最多主动操作一次。':'等朋友入座后再开局，空位由原版人机补齐。')
        : '输入朋友发来的六位数字房号。'),
      n('p','entry-error',{role:'alert',hidden:true}),
      button(create?'create':'join',create?'创建房间':'加入房间','primary broad','',
        {type:'submit',disabled:!allow})));
}

function waitingScene(s, allow) {
  const players = list(s.players);
  const amHost = same(s.host, s.me);
  const host = playerAt(s, s.host);
  const remaining = Math.max(0, s.size - players.length);
  const seats = Array.from({length:s.size}, (_, slot) => {
    const p = players.find(a => same(a.seat, slot + 1)) ?? (players[slot]?.seat == null ? players[slot] : undefined);
    return n('li', 'waiting-seat' + on(!p, 'open') + on(same(p?.id, s.me), 'is-me'),
      span('seat-no', String(slot+1).padStart(2,'0')),
      div('insignia', p ? bitmap(same(s.host,p.id)?'ui:owner':'ui:ready','pack-seat') || emblem(same(s.host,p.id) ? 'crown' : 'helm') : icon('seat')),
      div('waiting-name', n('strong', '', p ? nick(p) : '虚位以待'),
        span('fine', p ? [same(s.host, p.id) ? '房主' : '玩家', same(p.id, s.me) && ' · 你', p.online === false && ' · 离线'] : '开局补人机')));
  });
  return div('waiting',
    n('section', 'waiting-card framed', { 'data-testid':'room' },
      div('chapter', span('rule'), n('h2', '', '等候开局'), span('rule')),
      div('waiting-meta',
        span('', icon('compass'), modeName(s)),
        span('', icon('cards'), packName(s.pack)),span('',s.practice?'练习陪练':'原版人机'),
        s.free && span('', icon('eye'), '自由点将'),
        span('', icon('profile'), players.length, ' / ', s.size, ' 席')),
      n('ol', 'waiting-seats', { 'data-size':s.size }, seats),
      s.mode === 'brawl' && n('p','mode-hint','地主选 3 技，农民各选 2 技。肖像只代表座位。'),
      div('waiting-foot',
        div('waiting-copy', n('strong', '', '房号 ', s.code),
          n('p', '', amHost ? (remaining ? '还可加入 ' + remaining + ' 位玩家，开局后停止入座。' : '所有玩家均已入座。') :
            '等待房主' + (host ? '「' + nick(host) + '」' : '') + '开始游戏。')),
        button('copy', '复制房号', 'outline', 'copy'),
        amHost && button('start', '开始游戏', 'primary', '', {disabled:!allow}, icon('arrow')))));
}

const kingdomNames = {wei:'魏',shu:'蜀',wu:'吴',qun:'群',jin:'晋',god:'神',wild:'野',ghost:'冥',evil:'evil'};
const kingKey = g=>Object.entries(kingdomNames).find(([k,v])=>g?.kingdom===k||g?.kingdom===v)?.[0]||'unknown';
const roleKey = role=>({主公:'lord',忠臣:'loyalist',反贼:'rebel',内奸:'renegade',未知:'unknown'}[role]||'');
function skillPic(sk){
  const picture=sk?.key&&bitmap('skill:'+sk.key,'pack-small');
  if(picture)return picture;
  const state=switchState(sk);
  const mark=state?(state==='阴'?'switch-yin':'switch'):
    ({quest:'quest',limited:'limit',wake:'wake'})[sk?.buttonKind];
  return mark?(bitmap('skillmark:'+mark,'pack-small')||bitmap('status:'+mark,'pack-small')):null;
}
function originalButton(button,skill){
  const kind=({compulsory:'compulsory',limited:'limited',switch:'switch',wake:'wake',quest:'limited'})[skill.buttonKind]||'normal';
  const prefix='skillbtn:'+kind+'/';
  if(!asset(prefix+'1-normal'))return button;
  button.dataset.skin=kind;
  for(const width of [1,2]){
    for(const [attr,state] of [['idle','normal'],['mute','disabled'],['hot','hover'],['down','down']]){
      const url=asset(prefix+width+'-'+state)||asset(prefix+width+'-normal');
      if(url)button.style.setProperty('--skin-'+width+'-'+attr,'url("'+url+'")');
    }
  }
  return button;
}
// Only public faces projected by the engine are shown. Sorting for display
// never changes a card ID, Lua selection order or the order of pending tricks.
const gearKinds = new Map([
  ['weapon', ['武器','武']], ['armor', ['防具','防']],
  ['offensive_ride', ['进攻坐骑','攻']], ['defensive_ride', ['防御坐骑','御']],
  ['treasure', ['宝物','宝']], ['delayed_trick', ['延时锦囊','判']],
  ['equipment', ['装备','装']],
]);
const gearOrder = [...gearKinds.keys()];
const gearType = c => gearKinds.has(c.subtype) ? c.subtype : 'equipment';
function wornCards(p) {
  return [...list(p.equip)].sort((a,b) => gearOrder.indexOf(gearType(a)) - gearOrder.indexOf(gearType(b)));
}
function gearMeta(c, judge = false) {
  const kind = judge ? 'delayed_trick' : gearType(c);
  const [label, seal] = gearKinds.get(kind);
  let stat = '', detail = '';
  if (kind === 'weapon' && Number.isInteger(c.weaponRange) && c.weaponRange >= 0) {
    stat = '射' + c.weaponRange;
    detail = '武器射程 ' + c.weaponRange;
  } else if (kind === 'offensive_ride' || kind === 'defensive_ride') {
    // The subtype alone does not guarantee a fixed ±1. Match only the
    // unconditional text printed on the installed core's ride cards.
    const attack = kind === 'offensive_ride';
    const rule = attack ? /^装备牌·坐骑坐骑技能：你与其他角色的距离(-[0-9]+)。$/ :
      /^装备牌·坐骑坐骑技能：其他角色与你的距离(\+[0-9]+)。$/;
    const fixed = rule.exec(plain(c.desc).replace(/\s+/g, ''));
    if (fixed) {
      stat = fixed[1];
      detail = (attack ? '至他人距离 ' : '他人至你距离 ') + stat;
    }
  }
  const title = [kind === 'weapon' && detail ? '' : label, cardName(c), detail, c.printedName && '原牌 ' + c.printedName].filter(Boolean).join(' · ');
  return {kind, label, seal, stat, detail, title};
}
function gearPic(c, kind) {
  return bitmap((kind === 'delayed_trick' ? 'judge:' : 'equip:') + c.key, 'pack-gear', null, true)
    || cardPicture(c, true)
    || (kind.endsWith('_ride') && bitmap('equip:horse', 'pack-gear', null, true));
}
function gearFace(c, meta, compact = false) {
  return span('gear-face', { 'data-gear-kind':meta.kind, 'aria-hidden':true },
    span('gear-seal', meta.seal), gearPic(c,meta.kind),
    span('gear-title', c.name || meta.label),
    meta.stat && span('gear-stat', meta.stat),
    !compact && asSuit(c) && span('gear-suit', asSuit(c)));
}
function carried(p) {
  const equipment = wornCards(p), pending = list(p.judge);
  const total = equipment.length + pending.length;
  if (!total) return null;
  const first = equipment[0] || pending[0];
  const second = equipment.length && pending.length ? pending[0] : equipment[1] || pending[1];
  const labels = [...equipment.map(c => gearMeta(c).title), ...pending.map(c => gearMeta(c,true).title)];
  const title = labels.join('；');
  // Tall seats have a second line. Keep pending judgement visible even if
  // there are more weapons or mounts than can fit in a compact seat.
  const mixed = equipment.length > 0 && pending.length > 0;
  const more = (mixed ? equipment.length : total) - 1;
  return button('gear-info','','peer-gear' + on(second,'two-lines'),'',{
    'data-id':p.id, 'data-count':total, 'aria-label':'查看' + playerName(p) + '的装备和判定牌，' + title, title,
  },
    span('gear-line', gearFace(first,gearMeta(first,!equipment.length),true),
      more > 0 && span('gear-more', '+' + more),
      mixed && span('gear-warning', '判' + (pending.length > 1 ? pending.length : ''))),
    second && span('gear-line', gearFace(second,gearMeta(second,mixed || !equipment.length),true),
      total > 2 && span('gear-more', '+' + (total - 2))));
}
function judgeCard(c) {
  const meta = gearMeta(c,true);
  return button('card-info', '', 'worn judge', '', {
    'data-id':c.id, 'data-card':c.id, title:meta.title, 'aria-label':'查看判定牌 ' + meta.title,
  }, gearFace(c,meta));
}
function gearCardDetail(c,judge) {
  const meta = gearMeta(c,judge);
  const subtitle = [meta.kind === 'weapon' && meta.detail ? '' : meta.label,
    meta.detail, c.printedName && '原牌 ' + c.printedName].filter(Boolean).join(' · ');
  return div('gear-item', {'data-gear-kind':meta.kind},
    detailBlock(cardName(c), plain(c.desc), cardPicture(c,true) || gearPic(c,meta.kind) || illustration(c)),
    span('gear-property',subtitle));
}
function gearDetail(p) {
  const equipment = wornCards(p), pending = list(p.judge);
  if (!equipment.length && !pending.length) return null;
  return div('gear-sheet', { 'data-testid':'gear-sheet' },
    equipment.length > 0 && n('h3','minor','装备区',span('pile-count',equipment.length + ' 张')),
    equipment.map(c=>gearCardDetail(c,false)),
    pending.length > 0 && n('h3','minor judge-heading','判定区',span('pile-count',pending.length + ' 张')),
    pending.map(c=>gearCardDetail(c,true)));
}
function faction(g) {
  const raw = string(g?.kingdom);
  const name = kingdomNames[raw] || raw || '待';
  const color = {魏:'blue', 蜀:'red', 吴:'jade', 群:'violet', 晋:'lilac', 神:'gold'}[name] || 'neutral';
  return { name, color };
}
function vitality(hp, max, dying, g) {
  const segments = Math.max(0, Math.min(8, Number(max) || 0));
  return span('vitality' + on(dying || hp <= 1, 'low'), { title:'体力 ' + hp + ' / ' + max },
    segments > 0 && segments <= 6 && span('jade-bars', { 'aria-hidden':true },
      Array.from({length:segments}, (_, i) => n('i', i < +hp ? 'full' : 'spent',
        (i<+hp && g && bitmap('kingdom:'+kingKey(g)+'-magatama','pack-jade')) ||
        bitmap('hp:'+(i<+hp ? Math.max(1,Math.min(3,Math.ceil(+hp))) : 0),'pack-jade')))),
    span('vitality-number', hp ?? '—', '/', max || '—'));
}
function switchState(skill) {
  return ['阳','阴'].includes(skill?.switchState) ? skill.switchState : '';
}
function skillText(skill) {
  const state = switchState(skill);
  return (state ? '当前为「' + state + '」。' : '') + plain(skill.desc || skill.description || '暂无说明');
}
function medallion(g,p) {
  const f = faction(g);
  return span('regalia ' + f.color, { 'aria-hidden':true },
    span('crest-rays'), span('crest-halo'),
    g && (bitmap('kingdom:'+kingKey(g)+'-back','pack-plate') || bitmap('photo:'+kingKey(g),'pack-plate')),
    g ? portrait(g) : bitmap('ui:generalback','pack-plate') || bitmap('general:0','pack-plate'),
    emblem(insignia(g)), span('crest-mist'),
    g && bitmap('ui:border','pack-edge'),
    p && (p.chained||p.linked) && bitmap('ui:chain','pack-chain'),
    p && (p.faceUp===false || p.flipped) && bitmap('ui:turned','pack-turned'),
    p?.dead && bitmap('death:'+roleKey(roleName(p)),'pack-fate'),
    p?.dying && !p.dead && bitmap('death:saveme','pack-fate'),
    span('crest-kingdom', bitmap('kingdom:'+kingKey(g),'pack-crest') || bitmap('frame:'+kingKey(g),'pack-crest') || f.name));
}

const noteLabels = new Map([['loyalist','忠臣'], ['rebel','反贼'], ['renegade','内奸'], ['clear','清除']]);
const mayNote = (s,p) => s.stage === 'game' && s.mode === 'role' && !!p
  && !same(p.id,s.me) && roleName(p) === '未知' && !p.dead;
function privateNotes(p,marks) {
  const mark = marks.get(string(p.id));
  return div('mark-panel',
    div('mark-caption', n('h3','', '身份猜测'), span('fine','仅本页可见，刷新后清除')),
    div('mark-options', Array.from(noteLabels, ([key,label]) =>
      button('role-mark',label,'outline','',{ 'data-id':key, ...sel(mark === key), disabled:key === 'clear' && !mark }))));
}
function actorCard(p, s, allow, self = false, mark) {
  const g = p.general;
  const canTarget = allow && !!s.request && (p.enabled || p.selected);
  const ordinal = p.selected && Number.isInteger(p.targetOrder) && p.targetOrder > 0 ? p.targetOrder : null;
  const token = string(p.id);
  const active = same(s.turn, p.id);
  const unavailable = allow && s.request && !canTarget && !p.dead &&
    list(s.players).some(other => other.enabled || other.selected);
  const teammate = !self && s.mode==='duo' && ['冷方','暖方'].includes(p.role) &&
    p.role===playerAt(s,s.me)?.role;
  const effects = [p.dying && !p.dead && '濒死', p.dead && '阵亡', p.online === false && !p.ai && '离线',
    (p.chained || p.linked) && '连环', (p.faceUp === false || p.flipped) && '翻面', p.shield > 0 && '护甲 ' + p.shield].filter(Boolean);
  const role = roleName(p);
  const guess = mayNote(s,p) && noteLabels.get(mark);
  const gear = !self && carried(p);
  const indicators = list(p.marks).length + list(p.piles).length;
  const count = indicators ? '标记和武将牌区共 ' + indicators + ' 项' : '';
  const playerTitle = [nick(p), playerName(p), role, teammate && '队友',
    unavailable && '当前不可选', ...effects, count].filter(Boolean).join(' · ');
  return div('actor ' + faction(g).color + on(self, ' self') + on(active,' current') + on(p.dead, ' dead') +
      on(p.dying,' dying') + on(canTarget,' eligible') + on(p.selected, ' chosen') + on(gear,'outfitted') + on(unavailable,'unavailable') + on(teammate,'teammate'),
    { 'data-actor':token },
    button('target','', 'portrait', '', {
      'data-id':token, 'aria-label':'选择目标 ' + playerTitle + (ordinal ? ' · 第 ' + ordinal + ' 个目标' : ''), disabled:!canTarget, ...sel(p.selected),
    },
      medallion(g,p),
      span('seat-label', p.seat + '号位'),
      unavailable && !self && span('target-blocked',{'aria-hidden':true},'不可选'),
      span('role' + on(role === '主公', ' lord') + on(guess,' guessed'),
        guess ? { title:'自己的猜测 · ' + guess, 'data-testid':'role-guess' } : null,
        guess ? '猜' + guess[0] : bitmap('role:'+roleKey(role),'pack-role') || (role === '未知' ? '？' : role)),
      active && span('acting',plain(s.phase).replace('阶段','')||'行动中'),
      span('identity',
        span('actor-main', n('strong', string(g?.name).length > 4 ? 'long-name' : '', g?.name || '待选将'), effects.length > 0 && n('em','effect',effects.join(' '))),
        span('actor-vitals', vitality(p.hp, p.maxHp, p.dying), span('card-count', bitmap('ui:hand','pack-hand') || icon('cards'), p.handCount ?? 0))),
      p.selected && span('selected-pin' + on(ordinal,'ordered-target'),
        ordinal ? { 'data-testid':'target-order', title:'第 '+ordinal+' 个目标' } : null, ordinal || icon('check'))),
    button('player-info', '', 'actor-name', '', { title:playerTitle, 'data-id':token, 'aria-label':'查看 ' + playerTitle },
      teammate && span('ally-label','友'), p.ai && (bitmap('state:robot','pack-small')||icon('auto')),
      span('under-seat',{'aria-hidden':true},p.seat,span('seat-suffix','号位')),span('nick', nick(p)), self && span('you', '你'),
      indicators ? span('condition-meter', { title:count, 'data-testid':'condition-count' }, indicators) : icon('info')),
    gear);
}

function cardFace(c) {
  const suit = string(c.suit);
  const red=['♥','♦','红桃','方块'].includes(suit);
  const symbol={'♥':'heart','♦':'diamond','♠':'spade','♣':'club',红桃:'heart',方块:'diamond',黑桃:'spade',梅花:'club'}[suit];
  const digit={A:1,J:11,Q:12,K:13}[c.number] || c.number;
  const art=cardPicture(c) || (!c.key && !c.name ? bitmap('ui:back','pack-card') || bitmap('ui:unknown','pack-card') : null);
  if(art?.dataset&&c.printedName&&c.printedName!==c.name)delete art.dataset.printed;
  return span('paper' + on(red,'crimson') + on(art,'with-ink'),
    art || span('card-art', emblem(illustration(c))),
    span('pip', n('b','', bitmap('number:'+(red?'red':'black')+'/'+digit,'pack-value') || c.number || ''),
      span('',bitmap('suit:'+symbol,'pack-value')||suit)),
    span('card-title' + on(string(c.name).length > 4, ' long'), c.name || '暗牌'),
    span('card-class', c.type || '手牌'),
    c.selected && span('selected-pin', icon('check')));
}
function playCard(c, s, allow, zone = 'hand') {
  const can = allow && !!s.request && (c.enabled || c.selected);
  const id = string(c.id);
  const name = cardName(c);
  const equipment = zone === 'equip';
  const meta = equipment && gearMeta(c);
  const extra = zone === 'extra';
  const exposed = zone==='hand' && list(playerAt(s,s.me)?.piles).some(group=>
    group.name==='明置手牌' && list(group.cards).some(face=>same(face.id,c.id)));
  return div('card-wrap' + on(c.selected, ' chosen') + on(can,' enabled') + on(equipment, ' equipped') + on(extra, ' extra'),
    { 'data-card':id },
    button(equipment ? 'equip' : extra ? 'extra-card' : 'hand-card', '', equipment ? 'worn' : 'hand-face', '', {
      'data-id':id, 'aria-label':meta ? meta.title : name + (c.willDiscard ? ' · 将弃置' : ''), title:meta && meta.title, disabled:!can, ...sel(c.selected),
    }, equipment ? gearFace(c,meta) : cardFace(c)),
    extra && span('extra-label', '额外牌'),
    c.willDiscard && span('discard-flag',{'data-testid':'will-discard'},'将弃'),
    exposed && span('extra-label', {title:'此手牌所有人可见'},'明置'),
    small('card-info', '查看 ' + (meta ? meta.title : name), 'info', { 'data-id':id }));
}
function skillsPane(p, s, allow) {
  const skills = pSkills(p);
  return div('skills', { 'aria-label':'武将技能', 'data-keep':'skills' },
    skills.map(skill => {
      const can = allow && !!s.request && (skill.enabled || skill.selected);
      return div('skill-wrap' + on(skill.selected,' chosen') + on(can, ' enabled'), { 'data-skill':keyOf(skill) },
        originalButton(button('skill', skill.name || skill.key, 'skill', '', {
          'data-id':keyOf(skill), disabled:!can, ...sel(skill.selected),
        }, skillPic(skill), switchState(skill) && span('switch-state', {'data-testid':'switch-state'},switchState(skill))),skill),
        small('skill-info', '查看技能 ' + skill.name, 'info', { 'data-id':keyOf(skill) }));
    }),
    !skills.length && span('muted', '暂无技能'));
}

function rack(s, allow, order) {
  const p = playerAt(s, s.me);
  if (!p) return div('rack');
  const hand = handOrder(list(s.hand),order);
  const equipment = wornCards(p);
  const pending = list(p.judge);
  // A selectable equip is also included in extraCards for older clients.
  // Present exactly one action per card while keeping older snapshots usable.
  const extra = list(s.extraCards).filter(x => !equipment.some(c => same(c.id,x.id) && (c.enabled || c.selected)));
  const group = equipment.length + pending.length > 1;
  const counts = [equipment.length && '装' + equipment.length, pending.length && '判' + pending.length].filter(Boolean).join(' ');
  const orderName=orders.find(([key])=>key===order)?.[1];
  const baseSlots=gearOrder.slice(0,5);
  const slots=baseSlots.flatMap(kind=>{
    const matches=equipment.filter(c=>gearType(c)===kind);
    return matches.length?matches.map(c=>playCard(c,s,allow,'equip')):
      [span('gear-empty',{'aria-hidden':true},gearKinds.get(kind)[0])];
  });
  return n('section', 'rack', { 'aria-label':'我的手牌和技能' },
    actorCard(p, s, allow, true),
    div('hand-zone',
      div('hand-top',
        span('caption', !group && icon('cards'), '手牌 ', hand.length),
        group && button('gear-info',counts,'gear-summary' + on(pending.length,'with-judge'),'',{
          'data-id':p.id, title:'查看全部装备和判定牌', 'aria-label':'查看全部装备和判定牌，' + counts,
        }),
        div('gear-row', { 'data-keep':'gear', 'aria-label':'装备和判定牌' },
          pending.map(judgeCard),slots,
          equipment.filter(c=>!baseSlots.includes(gearType(c))).map(c=>playCard(c,s,allow,'equip'))),
        !!hand.length && button('fan',order==='deal'?'理牌':orderName+'序','fan-button','cards',
          {title:'查看所有手牌并调整排序','aria-label':'理牌，当前按'+orderName+'顺序显示'})),
      div('hand-scroll', { 'data-keep':'hand' },
        div('hand', extra.map(c => playCard(c, s, allow, 'extra')), hand.map(c => playCard(c, s, allow)),
          !hand.length && !extra.length && span('bare-hand', '暂无手牌')))),
    skillsPane(p, s, allow));
}

// These are read-only previews supplied for this seat. They must never enable a
// hidden pile, contribute a target or dispatch a card action.
function actionPreview(preview) {
  const cards=list(preview?.cards);
  if(!cards.length)return null;
  const warning=preview.kind==='discard';
  return div('action-preview'+on(warning,'cost'),{'data-testid':'action-preview'},
    button('preview-info',plain(preview.title)+' · '+cards.length+' 张','preview-title','info'),
    div('preview-strip',{'data-keep':'preview-strip'},cards.map((c,i)=>
      button('preview-card','','preview-face','',{'data-id':i,'aria-label':'查看 '+cardName(c)},
        cardFace(c),span('preview-caption',cardName(c))))));
}
// No guessed opponent, no other hand and no clickable fake cards. The
// result animation uses only the two faces in a later public engine cue.
function sealedPoint(s) {
  const own = list(s.hand).find(c=>c.selected);
  return div('point-wait',{'data-testid':'point-wait','aria-label':'拼点，双方尚未亮牌'},
    span('point-slot',own ? '已选' : '待选'),
    span('point-center',n('b','','拼点'),span('',own ? '仅自己可见' : '各选一张牌')),
    span('point-slot','未亮'));
}
function outcome(s) {
  const visible=list(s.cues);
  const last=visible.findLast(c=>['play','response','turn','wear','unequip','snatch','dismantlement'].includes(c.kind));
  const j=s.judgment;
  const by=id=>playerName(playerAt(s,id)||{});
  const face=(c,title)=>div('evidence-face',{'aria-label':title+' '+(c?cardName(c):'一张暗牌')},
    cardFace(c||{}),span('face-tag',{'aria-hidden':true},title));
  if(j?.card&&(!j.final||!last||j.seq>=last.seq)){
    const text=by(j.actor)+' · '+plain(j.title);
    const change=j.changedBy?by(j.changedBy)+' · '+j.skill:'';
    const detail=j.result||(j.final?'等待判定结果':'判定中');
    const pip=asSuit(j.card);
    const red=['♥','♦','红桃','方块'].includes(j.card.suit);
    return div('evidence judgment'+(j.good===false?' harmful':''),{'data-testid':'judgment',role:'status'},
      div('evidence-faces',j.changedBy&&face(j.initial||j.previous,'原判'),
        j.changedBy&&span('move-arrow','→'),face(j.card,j.final?'终判':j.changedBy?'改判':'判定牌')),
      div('evidence-text',n('strong','',text),
        pip&&span('judged-value'+on(red,'red-suit'),{'data-testid':'judged-value'},pip+' '+(j.card.name||'')),
        j.rule&&span('evidence-rule',j.rule),
        change&&span('evidence-skill',change),n('b','evidence-label',detail)));
  }
  if(!last||!['snatch','dismantlement','wear','unequip'].includes(last.kind))return;
  const owner=list(last.targets)[0];
  const verb={snatch:'顺走',dismantlement:'拆掉',wear:'装备',unequip:'失去装备'}[last.kind];
  const action=by(last.actor)+' '+verb+(owner?' '+by(owner)+' 的'+last.title:'');
  return div('evidence moved-card',{'data-testid':'move-outcome','data-kind':last.kind,role:'status'},
    div('evidence-faces',face(last.card,verb)),
    div('evidence-text',n('strong','',action),
      n('b','evidence-label',last.card?cardName(last.card):'一张暗牌'),
      span('evidence-rule',last.kind==='snatch'?'收入手牌':last.kind==='dismantlement'?'进入弃牌堆':'装备区变化')));
}
function discardSheet(s,rows){
  const cards=list(rows);
  return div('discard-sheet',
    div('pile-head',button('history','战报','compact','history'),span('','按入堆顺序 · 从早到晚')),
    rows==null?n('p','mute','正在查看本局弃牌…'):cards.length?
      div('pile-grid',{'data-testid':'pile-grid'},cards.map((c,i)=>div('pile-item'+on(i===cards.length-1,'latest'),
        {'data-testid':'discard-face','aria-label':(i+1)+' · '+(c?cardName(c):'未公开')},
        span('pile-index',(i+1)+' '+(i===cards.length-1?'最近':!i?'最早':'')),cardFace(c||{})))):
      n('p','mute','弃牌堆里暂时没有牌。'));
}
function recentPlay(c,s,latest) {
  const by = playerAt(s,c.playedBy);
  const who = by && (by.seat+'席 · '+playerName(by));
  const title = who ? who+(c.responded?' 响应 ':' 使用 ')+cardName(c) : cardName(c);
  return button('card-info','','played'+on(latest,'latest'),'',
    { 'data-id':c.id, 'aria-label':'查看 '+(c.playNo?'第 '+c.playNo+' 张 ':'')+title,title },
    c.playNo&&span('play-order',{'data-testid':'play-order'},(latest?'最新 ':'')+c.playNo),
    cardFace(c),by && span('play-source'+on(c.responded,'reply'),
      {'data-testid':'play-source'},(c.responded?'应 · ':'')+playerName(by)));
}

// A visible face is not permission to take it. Choice keys exist only on
// the addressed request and can be renumbered after every confirmed pick.
function offeredRail(s,options) {
  if (s.request?.command!=='AskForAG' || !list(s.offer).length) return null;
  const rest=new Map(options.map(c=>[c.key,c]));
  const rows=s.offer.map(item=>{
    const option=rest.get(item.choiceKey);
    if (!item.takenBy && option?.card && option.card.key===item.card?.key &&
        asSuit(option.card)===asSuit(item.card)) {
      rest.delete(item.choiceKey);
      return option;
    }
    return {fixedOffer:item};
  });
  return rest.size ? null : rows;
}
function offeredFace(s,item,large=false) {
  const owner=playerAt(s,item.takenBy);
  const label=owner ? owner.seat+'席·'+playerName(owner) : large?'不可选':'待取';
  const text=cardName(item.card)+' · '+(owner?'已由'+label+'取走':label);
  return div('offer-slot'+on(large,'card-choice')+on(owner,'taken'),
    {role:'img','aria-label':text,title:text,'data-testid':owner?'offer-taken':'offer-face'},
    cardFace(item.card),span('offer-owner',label));
}
function offerGallery(s) {
  const items=list(s.offer);
  if (!items.length) return null;
  const taken=items.filter(c=>c.takenBy!=null).length;
  return div('offer-gallery',{'data-testid':'offer-gallery'},
    span('offer-heading','亮牌区 · 已取 '+taken+' / '+items.length),
    div('offer-lane',{'data-keep':'offer',tabindex:0,'aria-label':'已亮出的牌'},
      items.map(item=>offeredFace(s,item))));
}

function battlefield(s, allow, marks) {
  const ordered = [...list(s.players)].sort((a, b) => a.seat - b.seat);
  const me = ordered.findIndex(p => same(p.id, s.me));
  const peers = me >= 0 ? ordered.slice(me + 1).concat(ordered.slice(0,me)) : ordered;
  const table = list(s.table);
  const last = list(s.log).slice(-1)[0];
  const turn = playerAt(s, s.turn);
  const recent = table.slice(-5);
  const phase=plain(s.phase).replace('阶段','');
  const preview=actionPreview(s.request?.preview) || (s.request?.pindian && sealedPoint(s)) || offerGallery(s) || outcome(s);
  return div('battlefield', { 'data-peers':peers.length, 'data-mode':s.mode },
    div('seats', peers.map(p => actorCard(p,s,allow,false,marks.get(string(p.id))))),
    div('play-area',
      div('table-mark', { 'aria-hidden':true }, span('orb'), span('dial'), n('i'), n('b')),
      preview || (recent.length ? div('table-cards', { 'aria-label':'处理区' },
        recent.map((c,i) => recentPlay(c,s,i===recent.length-1))) :
        div('turn-label',span('',turn ? playerName(turn) : modeName(s)),n('strong','',phase ? phase+'阶段' : '等待行动'))),
      !preview && last && button('history', plain(last), 'last-log', 'history')));
}

function choiceType(c) {
  return c.general ? 'general' : c.card ? 'card-choice' : 'choice';
}
function choiceButton(c, allow) {
  const type = choiceType(c);
  const g = c.general;
  const label = g?.name || c.name || (c.card && cardName(c.card)) || keyOf(c);
  const attrs = { 'data-id':keyOf(c), disabled:!allow || c.enabled === false, ...sel(c.selected), 'aria-label':label };
  if(c.directSend) Object.assign(attrs,{'data-direct-send':'true','aria-label':label+' · 点选即提交', title:'点选即提交'});
  const order = c.selected && c.order != null ? span('order', c.order) : null;
  const chosen = on(c.selected,' chosen');
  const peek = small('choice-info', '查看 ' + label, 'info', { 'data-id':keyOf(c) });
  if (g) {
    const f = faction(g);
    const hits = g.hp ?? g.maxHp;
    return div('general-choice ' + f.color + chosen, { 'data-choice':keyOf(c) },
      button(type,'','general','',attrs,
        medallion(g), n('strong','general-name', label), vitality(hits, g.maxHp || hits,false,g),
        span('general-skills', gSkills(g).map(sk => span('', skillPic(sk),sk.name))), c.selected && span('selected-pin', icon('check'))),
      order, peek);
  }
  if (c.card) {
    return div('card-choice' + chosen, { 'data-choice':keyOf(c) },
      button(type,'','hand-face','',attrs, cardFace({...c.card, selected:c.selected})), order, peek);
  }
  return div('text-choice' + chosen, { 'data-choice':keyOf(c) },
    button(type, label, 'option', c.selected && 'check', attrs), order, c.desc ? peek : null);
}

function detailBlock(title, text, mark) {
  return div('detail', mark && div('detail-art', mark instanceof Node?magnify(mark,title):emblem(mark)), div('detail-main', n('h3','', title), n('p','', plain(text))));
}
function generalDetail(g) {
  if (!g) return detailBlock('等待选将', '角色还未确定。');
  return div('general-detail', detailBlock(g.name, faction(g).name + ' · 体力 ' + (g.hp ?? g.maxHp ?? '—'), portrait(g)),
    gSkills(g).map(skill => detailBlock(skill.name, skillText(skill),skillPic(skill))));
}
function cardDetail(c) {
  if (gearKinds.has(c.subtype)) return gearCardDetail(c,c.subtype === 'delayed_trick');
  return detailBlock(cardName(c), [c.type, plain(c.desc)].filter(Boolean).join(' · '), cardPicture(c)||illustration(c));
}
function choiceDetail(c) {
  if (c.general) return generalDetail(c.general);
  if (c.card) return c.desc ? div('zone-detail', span('fine', plain(c.desc)),cardDetail(c.card)) : cardDetail(c.card);
  return detailBlock(c.name || keyOf(c), c.directSend ? '点选后立即提交，无需再确认。' : c.desc || '请选择后确认。');
}
// Pile visibility is determined by the viewer-specific server projection.
function pileDetail(pile) {
  const cards = list(pile.cards);
  const count = pile.count ?? cards.length;
  const hidden = count - cards.length;
  return div('pile-detail', { 'data-testid':'player-pile' },
    n('h3','minor',plain(pile.name) || '武将牌区', span('pile-count', count + ' 张')),
    cards.map(cardDetail),
    hidden > 0 && n('p','pile-hidden', (cards.length ? '另有 ' : '') + hidden + ' 张牌不可见'));
}
function playerDetail(p) {
  return div('player-detail',
    detailBlock(playerName(p), [nick(p), roleName(p), p.general && faction(p.general).name,
      '体力 ' + (p.hp ?? '—') + '/' + (p.maxHp ?? '—'), '手牌 ' + (p.handCount ?? 0),
      p.dead && '阵亡', !p.dead && p.dying && '濒死', p.shield > 0 && '护甲 ' + p.shield,
      (p.chained || p.linked) && '连环', (p.faceUp === false || p.flipped) && '翻面'].filter(Boolean).join(' · '), p.general ? portrait(p.general) : insignia()),
    list(p.marks).length > 0 && div('status-marks', { 'data-testid':'player-marks', 'aria-label':'角色标记' },
      list(p.marks).map(mark => span('status-mark', n('b','',plain(mark.name)),
        mark.value != null && string(mark.value) !== '' && span('',plain(mark.value))))),
    gearDetail(p),
    list(p.piles).map(pileDetail),
    pSkills(p).map(skill => detailBlock(skill.name, skillText(skill),skillPic(skill))));
}

function logView(s) {
  const lines = list(s.log);
  return n('ol','transcript',{ 'data-testid':'log', 'data-keep':'log', 'aria-label':'牌局记录' },
    lines.map(text => n('li','',plain(text))),
    !lines.length && n('li','mute','等待开局…'));
}
function initialDetail(s) {
  const p = playerAt(s, s.me);
  const skill = pSkills(p).find(sk => sk.selected);
  const chosen = list(s.request?.choices).find(c => c.selected);
  const card = [...list(s.hand), ...list(p?.equip), ...list(s.extraCards)].find(c => c.selected);
  if (chosen) return choiceDetail(chosen);
  if (skill) return detailBlock(skill.name, skillText(skill),skillPic(skill));
  if (card) return cardDetail(card);
  if (p?.general) return playerDetail(p);
  const first = list(s.request?.choices)[0];
  if (first) return choiceDetail(first);
  return detailBlock('等候选将','点武将、手牌或技能旁的详情图标查看说明。','standard');
}

function rollCall(s) {
  return n('ol','roll-call', {'data-keep':'roster'}, list(s.players).map(p =>
    n('li', on(same(p.id,s.me),'self-end'),
      span('seat-no', p.seat + ' 席'),
      div('roll-name', n('strong','',nick(p)),
        span('fine', same(p.id,s.me) ? '我' : p.ai ? '人机' : p.online === false ? '离线' : '玩家')),
      span('public-role', roleName(p) === '未知' ? '未公开' : roleName(p)))));
}
function journal(s, choosing) {
  if (choosing && list(s.request?.choices).some(c => c.general)) {
    return n('aside','journal',
      div('journal-heading', icon('profile'), n('h2','','在座玩家'), span('rules-label',packName(s.pack))),
      rollCall(s),
      div('journal-heading', icon('history'), n('h2','','战报')),
      logView(s));
  }
  return n('aside', 'journal',
    div('journal-heading', icon('history'), n('h2','', '战报'), span('rules-label', packName(s.pack))),
    logView(s),
    div('journal-heading', icon('eye'), n('h2','', '详情')),
    div('preview', { 'data-preview':'', 'data-keep':'preview' }, initialDetail(s)));
}
function isSeparatePicker(s) {
  const r = s.request;
  if (r?.flight || list(r?.arrange).length) return true;
  if (!r || !list(r.choices).length) return false;
  const p = playerAt(s,s.me);
  if (r.command === 'PlayCard' || list(r.inline).length) return false;
  return ![...list(s.hand), ...list(s.extraCards),...list(s.players),...list(p?.equip),...pSkills(p)].some(i => i.enabled || i.selected);
}

// Only the engine may change the order of a card or accept a configuration.
// Counts here describe the server's current rows, even while one is over capacity.
function arrangeScene(s, allow) {
  const r = s.request;
  const rows = list(r.arrange);
  const active = rows.find(row => row.selected);
  const lanes = rows.map((row, i) => {
    const zone = i + 1;
    const cards = list(r.choices).filter(card => same(card.zone, zone));
    const name = row.name || '区域 ' + zone;
    const min = Number.isInteger(row.min) ? row.min : 0;
    const max = Number.isInteger(row.max) && row.max >= 0 ? row.max : null;
    const deficit = cards.length < min;
    const excess = max != null && cards.length > max;
    const range = max == null ? '至少 ' + min : max === min ? '需 ' + min : '需 ' + min + '–' + max;
    const label = cards.length + ' 张 · ' + range + ' 张';
    return div('arrange-lane' + on(row.selected, ' destination') + on(deficit || excess, ' outside'),
      { 'data-zone':zone, 'aria-label':name },
      button('arrange-row','','lane-name','', {
        'data-id':keyOf(row), 'aria-label':'移至' + name + '，' + label, ...sel(row.selected),
        disabled:!allow || row.enabled === false,
      },
        span('lane-title', icon(row.selected ? 'check' : 'deck'), n('strong','',name)),
        span('lane-count',label),
        row.selected && span('lane-current', '当前目标')),
      div('arrange-cards', { 'data-keep':'zone-' + zone },
        cards.map((c, j) => {
          const item = choiceButton(c,allow);
          item.querySelector('.order')?.remove();
          const face = item.querySelector('button');
          if (c.enabled === false) face.disabled = true;
          const dest = active ? '，移到' + active.name : '';
          const what = c.card ? cardName(c.card) : (c.name || keyOf(c));
          face.setAttribute('aria-label', name + '第 ' + (j + 1) + ' 张 ' + what + dest);
          item.append(span('lane-order', { 'aria-hidden':true },j + 1));
          return item;
        }),
        !cards.length && span('empty-lane', row.selected ? '点其他区的牌移到这里' : '此区暂无牌')));
  });
  return n('section','arrange', { 'aria-label':'排列卡牌', 'data-testid':'arrange' },
    div('arrange-title', n('h2','','排列卡牌'), button('inspect-board','查看牌桌','compact','eye')),
    n('p','arrange-guide', '先选目标区，再点亮起的牌移动。可排序时，点本区的牌可移至末尾。'),
    div('arrange-lanes', { 'data-keep':'arrange' }, lanes));
}
// The skill's label comes from the native dialog. The portrait only illustrates
// its source and does not change the general or player assigned to this seat.
function skillCandidate(c,allow) {
  const item = choiceButton(c,allow);
  const [owner,...parts] = plain(c.name).split(' · ');
  if (!owner || !parts.length) return item;
  const face = item.querySelector('.btn-label');
  face.replaceChildren(portrait({key:c.ownerKey,name:owner}),n('strong','',parts.join(' · ')),
    span('origin-name',owner));
  item.classList.add('skill-candidate');
  return item;
}
function kiteScene(r,allow) {
  const {zones,steps,score,done,failed}=r.flight;
  const grid=div('kite-grid',{role:'img','aria-label':'御风航路 · 当前高度第 '+steps.at(-1)+' 行','data-testid':'kite-route'});
  for(let y=1;y<=7;y++)for(let x=0;x<=6;x++){
    const zone=zones[x-1], here=steps[x]===y, current=here&&x===steps.length-1;
    const weather=zone?.storm===y?'storm':zone?.star===y?'star':'';
    const symbols={star:'✦',storm:'☁'};
    const title=(weather==='star'?'星星':weather==='storm'?'风暴':'')+' 第 '+x+' 步，第 '+y+' 行';
    grid.append(span('kite-cell '+weather+on(here,'trail')+on(current,'here')+on(x===steps.length,'next'),{title},
      current?span('kite-diamond'):here?'•':symbols[weather]||''));
  }
  return n('section','kite-wrap',{ 'aria-label':'御风 · 引鸢逐星' },
    div('kite-head',n('strong','','御风 · 引鸢逐星'),span('',steps.length-1+' / 6 步'),span('kite-score','✦ '+score+' / 3')),
    grid,
    div('kite-controls',done?span('',failed?'纸鸢落地':'穿过云海'):list(r.choices).map(c=>
      button('choice',({rise:'↗ ',level:'→ ',dive:'↘ '})[c.key]+c.name,'outline','',{'data-id':c.key,disabled:!allow||!c.enabled}))),
    n('small','kite-tip','向右飞六步。✦ 可收集，☁ 会让纸鸢落地。得分与后续效果由服务器结算。'));
}
function picker(s, allow) {
  if(s.request.flight)return kiteScene(s.request,allow);
  if (list(s.request.arrange).length) return arrangeScene(s,allow);
  const r = s.request;
  const options = list(r.choices);
  const generals = options.some(c => c.general);
  const cards = options.some(c => c.card);
  const kingdoms = generals && s.mode === 'role' ? list(r.kingdoms) : [];
  const drafting = s.mode === 'brawl' && r.command === 'CustomDialog' && plain(s.phase) === '选将'
    && options.every(c => !c.card && !c.general && string(c.name).includes(' · '));
  const key = generals ? 'generals' : cards ? 'offer-cards' : drafting ? 'draft-skills' : 'options';
  const preview = options.find(c => c.selected) || options[0];
  const branches = cards && r.command === 'AskForCardsAndChoice' ? options.filter(c => !c.card) : [];
  const offers = offeredRail(s,options);
  const faces = branches.length ? options.filter(c => c.card) : options;
  const source = ['AskForCardChosen','AskForPoxi'].includes(r.command) && faces.some(c => c.card && c.desc);
  return n('section','picker', { 'aria-label':'请选择' },
    div('picker-title' + on(r.free, ' open-catalog'),
      r.free && button('pick-general', '从图鉴点将', 'compact', 'history', { disabled:!allow }),
      div('chapter', span('rule'), n('h2','', generals ? (r.choices[0]?.key?.startsWith('attendant:')?'结党':'点将台') : offers ? '亮牌区' : cards ? '选择牌' : drafting ? '选择出战技能' : '请选择'), span('rule')),
      button('inspect-board', '查看牌桌', 'compact', 'eye')),
    div('pick-rail' + on(branches.length || kingdoms.length, ' has-branches'),
      small('pick-prev', '上一组候选', 'arrow'),
      div('pick-list ' + key + on(source,' sourced'), { 'data-keep':'choices' }, (offers || faces).map(c => {
        if (offers && c.fixedOffer) return offeredFace(s,c.fixedOffer,true);
        const item = drafting ? skillCandidate(c,allow) : choiceButton(c, allow);
        if (source && c.card && c.desc) {
          item.append(span('source-label', {title:plain(c.desc)},plain(c.desc)));
        }
        return item;
      })),
      small('pick-next', '下一组候选', 'arrow'),
      kingdoms.length > 0 && div('branches kingdom-choices', {
        'data-keep':'kingdoms', role:'group', 'aria-label':'选择势力',
      }, span('fine','势力'), kingdoms.map(c => button('kingdom',c.name,'outline','',{
        'data-id':keyOf(c), disabled:!allow || c.enabled === false, ...sel(c.selected),
      }))),
      branches.length > 0 && div('branches', { 'data-keep':'branches', 'aria-label':'可选操作' },
        branches.map(c => choiceButton(c,allow)))),
    div('pick-preview', { 'data-pick-preview':'', 'data-keep':'pick-preview' }, choiceDetail(preview)));
}
function choiceCount(r) {
  if (list(r.arrange).length || !list(r.choices).length || !r.max) return null;
  if (r.command === 'AskForCardsAndChoice') {
    return span('choice-count', '已选 ', r.choices.filter(c => c.card && c.selected).length, ' 张');
  }
  const amount = r.choices.filter(c => c.selected).length;
  if (r.max > r.choices.length) return span('choice-count', '已选 ', amount);
  return span('choice-count', amount, ' / ', r.max);
}
function commandPrompt(r) {
  if (list(r.inline).some(item=>item.directSend)) {
    const enabled = r.inline.some(item=>item.directSend && item.enabled);
    const hint = r.preview?.kind==='show'
      ? (enabled ? '点颜色即送出。' : '先选角色，再点颜色送出。')
      : '点选即提交。';
    return hint + (r.prompt ? ' '+plain(r.prompt) : '');
  }
  if (r.preview?.kind==='discard') return '确定后弃置 '+list(r.preview.cards).length+' 张标记牌。 '+plain(r.prompt);
  if (r.prompt) return plain(r.prompt);
  if (r.command === 'PlayCard') return '选择手牌或技能，再选择目标。';
  if (r.command === 'AskForGeneral') return '请选择武将。';
  return '请响应当前询问。';
}
// Describe the current decision, never select, validate or resolve on behalf of a seat.
function decision(s) {
  const r = s.request;
  if (!r) return { hint:'', stage:'idle', end:false };
  const play = r.command === 'PlayCard';
  const respond = ['AskForUseCard','AskForResponseCard'].includes(r.command);
  const skill = r.command === 'AskForUseActiveSkill' || r.command === 'AskForSkillInvoke';
  const mine = playerAt(s,s.me);
  const cards = [...new Map([...list(s.hand),...list(mine?.equip),...list(s.extraCards)]
    .filter(c=>c.selected).map(c=>[string(c.id),c])).values()];
  const used = mine && pSkills(mine).find(x=>x.selected);
  const targets = list(s.players).filter(p=>p.selected).sort((a,b)=>(a.targetOrder||99)-(b.targetOrder||99));
  const selecting = list(s.players).some(p=>p.enabled && !p.selected);
  const label = p => p.seat + '席·' + playerName(p);
  const to = targets.map(label).join(' → ');
  const end = play && !r.cancel && !cards.length && !used && !targets.length;
  if (r.fallback) return {hint:'',stage:'fallback',end:false};
  if (r.pindian) return {hint:r.ok?'确认后扣置，等候亮牌':'拼点 · 各选一张',stage:'point',end:false};
  if (r.preview || list(r.inline).some(x=>x.directSend) || !(play || respond || skill)) {
    return {hint:'',stage:'choice',end};
  }
  const count = cards.length;
  const name = used ? '〖'+used.name+'〗' : '';
  const cost = count>1 ? count+' 张牌' : count===1 ? '【'+cards[0].name+'】' : '';
  const source = [name,cost].filter(Boolean).join(' · ');
  const subject = [source,to].filter(Boolean).join(' → ');
  let hint = '';
  if (r.ok && subject) hint = '待确认 · '+subject;
  else if (selecting) hint = (subject ? subject+' · ' : '')+(to?'继续选目标':'请选择目标');
  else if (subject) hint = '已选 · '+subject;
  else if (respond) hint = '等待你响应';
  else if (r.command === 'AskForSkillInvoke') hint = '是否发动技能';
  return {hint,stage:respond?'response':skill||used?'skill':r.ok?'ready':selecting?'aim':'play',end};
}

// Request bounds can refer to targets. Only the Lua engine says when to submit.
function discardAction(s) {
  const r=s.request;
  if(plain(s.phase).replace('阶段','')!=='弃牌'||r?.command!=='AskForUseActiveSkill'||r.cancel||r.preview||r.fallback||
     !/^请弃置\s*\d+\s*张牌/.test(plain(r.prompt).trim())) return '';
  const count=list(s.hand).filter(c=>c.selected).length;
  return count ? (r.ok?'弃置 ':'已选 ')+count+' 张' : '选择弃牌';
}
function operation(s, allow, looking) {
  const r = s.request;
  if (!r) {
    const turn = playerAt(s,s.turn);
    return div('operation idle',
      div('prompt', icon('turn'), span('', s.stage === 'over' ? '本局结束' :
        turn ? '等待「' + playerName(turn) + '」行动' : '等待其他玩家…')),
      s.stage === 'over' && button('result-open', '查看结算', 'primary', 'trophy'));
  }
  const row = !isSeparatePicker(s) ? [...list(r.choices), ...list(r.inline)] : [];
  const play = r.command === 'PlayCard';
  const selected = list(r.choices).some(c => c.selected);
  const arranging = list(r.arrange).length > 0;
  const move = decision(s);
  const phase=plain(s.phase).replace('阶段','');
  const label = r.okLabel || discardAction(s) || (r.pindian?'确认拼点':play?'确定出牌':arranging?'确认排列':
    move.stage==='response'?'确认响应':r.command==='AskForSkillInvoke'?'发动技能':'确定');
  return div('operation active', { 'data-request':r.id, 'data-command':r.command, 'data-step':move.stage },
    Number.isFinite(r.remainingMs) && r.durationMs>0 && span('decision-track',{'aria-hidden':true}, n('i','',{'data-testid':'time-left'})),
    row.length > 0 && div('inline-choices', { 'data-keep':'choices' },
      row.map(c => choiceButton(c, allow)),
      r.preview?.cards?.length > 0 && button('preview-info','查看 '+r.preview.cards.length+' 张','compact preview-link','eye')),
    div('prompt', phase && n('i','call-phase',{'aria-hidden':true},phase+'阶段'), span('', { 'data-testid':'prompt' },
        move.hint && n('strong','decision-label',{'data-testid':'intent'},move.hint), commandPrompt(r), r.fallback && !string(r.prompt).includes('代我选择') && '　这项询问请点「代我选择」。'),
      choiceCount(r),
      Number.isFinite(r.remainingMs) && span('countdown', { role:'timer', 'aria-live':'off', 'data-testid':'countdown' })),
    div('actions',
      looking && button('inspect-board', '返回选择', 'outline', 'eye'),
      button('trust', '代我选择', 'delegate','auto', { disabled:!allow, title:'仅由服务端处理当前一次询问' }),
      button('confirm', label, 'primary','', {
        disabled:!allow || !r.ok, 'aria-label':label==='确定'&&selected?'确定选择':label,
      }),
      move.end ? button('end', '结束出牌','outline','',{disabled:!allow}) :
        button('cancel', r.cancelLabel || '取消','outline','',{disabled:!allow || !r.cancel})));
}
function gameScene(s, allow, looking, marks, order) {
  const separate = isSeparatePicker(s);
  const choose = separate && !looking;
  return div('game' + on(choose, ' picking'),
    div('table-area',
      choose ? picker(s,allow) : battlefield(s,allow,marks),
      operation(s,allow,separate && looking),
      !choose && rack(s,allow,order)),
    journal(s,choose));
}

function summary(p) {
  if (!p.stats) return null;
  const fields = [['turn','回合'], ['damage','伤害'], ['damaged','承伤'], ['kill','击杀'], ['draw','摸牌']];
  const known = fields.filter(([key]) => Number.isFinite(p.stats[key]));
  if (!known.length) return null;
  return div('scores', known.map(([key,label]) => span('', label, n('b','',p.stats[key]))));
}
function resultScene(s, allow) {
  const winners = list(s.winners);
  const amHost = same(s.host,s.me);
  const hasWon = p => winners.some(id => same(id,p.id));
  const won = winners.some(id => same(id,s.me));
  return div('results', { 'data-testid':'result' },
    div('result-title', emblem(won ? 'crown' : 'standard'), n('h2', '', winners.length ? won ? '获胜' : '惜败' : '本局结束')),
    n('p', 'result-meta', modeName(s), ' · ', packName(s.pack), ' · ', s.round || 1, ' 轮'),
    n('ol','standings', list(s.players).map(p =>
      n('li',on(hasWon(p), 'victor') + on(same(s.me,p.id), ' self-end'),
        span('seat-no', p.seat + ' 席'), span('rank-name', playerName(p)), span('rank-nick', nick(p)),
        span('end-role', roleName(p)), span('outcome', hasWon(p) ? '胜' : winners.length ? '负' : '—'), summary(p)))),
    !amHost && n('p','entry-note','等待房主再开一局，或离开房间。'),
    div('result-actions',
      button('leave','离开房间','outline','leave'),
      button('close','查看牌桌','outline','eye'),
      amHost && button('rematch','再来一局','primary','redo',{disabled:!allow})));
}
function helpScene() {
  return div('instructions',
    step('创建或加入', '玩家各自在浏览器打开同一会馆，用六位房号加入新月杀。房主开局后，空席由人机补齐。'),
    step('1v2 大乱斗', '地主选 3 个技能，农民各选 2 个技能。肖像只代表座位。'),
    step(packStatus(), '在建房页检查资源或导入授权图片。点角色详情和图鉴中的图片可放大。标为「异版」的是同人物其他版本，找不到可靠图片时显示回退图。'),
    step('选择武将', '点击武将查看技能，选中后点确定。身份局可在建房时选择自由点将，再从图鉴挑选。能指定势力时，选将牌下方会显示势力选项。'),
    step('出牌与响应', '先选亮起的牌或技能，再依提示选择目标，最后点确定。可用鼠标拖牌，或在手机上向上拖牌到角色。引擎判定可选目标后仍需点确定。点击选中项可撤选。撤销选择或退出技能后才会出现「结束出牌」。放弃响应会交回本次响应机会。'),
    step('拼点', '选一张手牌再确认。亮牌前只在自己的手牌区显示选择。双方的公开点数与发起方结果可在战报回看。'),
    step('理牌与长按', '点「理牌」放大手牌，按类别、花色或点数整理。横滑保留滚动，长按手牌、武将和技能可以看详情。排序和身份猜测都只保留到本局结束。'),
    step('牌桌动效', '点顶部的动效调整速度或关闭。点跳过或按 Esc 清除本次演出。判定与改判结果保留在战报，护甲等效果可能让伤害与体力变化不同。'),
    step('查看详情', '点击卡牌、技能旁的详情图标，或点玩家昵称查看状态。桌面端也可悬停预览。手牌区和选将区可以横向滚动。'),
    step('排列卡牌', '观星等询问中，先点区域名，再点亮起的牌移入该区。可排序时，点本区的牌可将它移到末尾。满足各区数量要求后确认。'),
    step('身份猜测', '在身份局点其他玩家的昵称，标记你猜测的身份。标记只在这个页面显示，刷新或开新局时清除。'),
    step('代我选择', '只处理当前一次询问，请留意后续提示。'),
    step('规则与提示', '采用 FreeKill Lua 规则，十周年、手杀均为实验性选项。混选支持两个扩展的已接入武将。声音默认开启，点右上角可随时静音。在音效面板可调音量和记住开关。'));
}

// Only pointer geometry is drawn here. A hovered portrait does not imply eligibility.
function dragCue(parent, x, y) {
  const svg = tag => document.createElementNS('http://www.w3.org/2000/svg',tag);
  const layer = svg('svg');
  layer.setAttribute('class','aim-line');
  layer.setAttribute('aria-hidden','true');
  const line = svg('path');
  const arrow = svg('path');
  const origin = svg('circle');
  origin.setAttribute('cx',x);
  origin.setAttribute('cy',y);
  origin.setAttribute('r',4);
  arrow.setAttribute('d','M0 0-17 7-12 0-17-7Z');
  layer.append(line,origin,arrow);
  parent.append(layer);
  return {
    move(x2,y2) {
      const angle = Math.atan2(y2 - y,x2 - x) * 180 / Math.PI;
      line.setAttribute('d','M' + x + ' ' + y + 'L' + x2 + ' ' + y2);
      arrow.setAttribute('transform','translate(' + x2 + ' ' + y2 + ') rotate(' + angle + ')');
    },
    remove() { layer.remove(); },
  };
}

// The browser submits intentions only. No local turn, target or card legality is computed.
function mount(root, send) {
  const stage = div('stage');
  const modal = n('dialog', 'sheet framed');
  const note = div('toast', { role:'status', hidden:true });
  const live = div('screen-reader', { role:'status', 'aria-live':'polite' });
  root.replaceChildren(stage,modal,note,live);
  const fx = createEffects(root,stage,modal,cardFace);
  const draft = { name:'', size:5, pack:'standard', mode:'role', code:'', join:false, practice:'easy', selection:'random' };
  const route=globalThis.location?.hash || '';
  const seats=/^#seats-([2-8])$/.exec(route);
  if(seats)draft.size=Number(seats[1]);
  if(route==='#join'){
    draft.join=true;
    try{
      const code=sessionStorage.getItem('jy.fk.join')||'';
      sessionStorage.removeItem('jy.fk.join');
      if(/^[0-9]{6}$/.test(code))draft.code=code;
      draft.name=Array.from(sessionStorage.getItem('jy.alias')||'').slice(0,12).join('');
    }catch{}
  }
  if(seats||draft.join)try{history.replaceState(history.state,'',location.pathname+location.search);}catch{}
  // A private, in-memory notebook. Never add it to a socket message or saved state.
  let scenery='silk';
  try{if(localStorage.getItem('jy.field')==='lake')scenery='lake';}catch{}
  const marks = new Map();
  let s = { stage:'lobby' };
  let link = 'connecting';
  let looking = false;
  let pane = null, returnFocus=null, pileData=null, pileWait='';
  function pileKey(row){
    return [row.code,row.generation||0,row.discardRevision??row.revision].join('/');
  }
  function discards(row){
    if(!['game','over'].includes(s.stage)||pileKey(row)!==pileKey(s))return;
    pileData=row;pileWait='';
    if(pane?.action==='discards')show('discards');
  }
  let timer, pending = false;
  let revision = 0;
  let clockTimer, feedbackTimer, deadline = 0, compareNext = false;
  let drag = null, pendingDrop = null, suppressClick = false, handSort='deal';
  explicitTouchConfirm(stage);
  const cancelLongPress=touchDetails(stage,(action,id)=>{
    if (modal.open||pending||drag?.cue) return;
    clearDrag();
    show(action,id);
  });
  const ready = () => link === 'online';
  const myself = () => playerAt(s,s.me);
  const choices = () => [...list(s.request?.choices), ...list(s.request?.inline)];
  const cards = () => [...list(s.hand), ...list(myself()?.equip), ...list(myself()?.judge), ...list(s.extraCards), ...list(s.table)];
  const match = (items, id) => items.find(x => same(keyOf(x), id));
  const byCard = id => cards().find(c => same(c.id,id));

  function notice(message, delay = 4600) {
    clearTimeout(timer);
    note.textContent = plain(message);
    note.hidden = !message;
    (modal.open ? modal : root).append(note);
    timer = setTimeout(() => { note.hidden = true; }, delay);
  }
  let soundBusy=false;
  function syncSound(){
    const old=stage.querySelector('[data-testid=sound-switch]');
    if(!old)return;
    const next=soundButton();
    for(const name of ['data-sound','aria-label','aria-pressed','title'])
      old.setAttribute(name,next.getAttribute(name));
    old.querySelector('.btn-label').textContent=next.querySelector('.btn-label').textContent;
    old.disabled=soundBusy;
  }
  window.addEventListener('jiangyue-audio-changed',syncSound);
  window.addEventListener('jiangyue-voice-error',()=>notice('有音效未能加载，请在音效面板试听或检查网络。'));
  async function toggleSound(){
    if(soundBusy)return;
    soundBusy=true;
    let panel=false;
    try{
      const status=await quickSound();
      panel=status==='quiet';
      notice({on:'已启用出牌音效与武将语音',armed:'已启用音效',off:'已关闭对局音效',resume:'点按喇叭恢复声音',quiet:'音量为零，请调高效果音量。'}[status],2600);
    }catch{
      panel=true;
      notice('未能开启声音，请检查语音包和网页播放权限。');
    }finally{soundBusy=false;syncSound();}
    if(panel&&!modal.open)openPacks(1).catch(()=>notice('音效面板未能载入，请刷新后重试。'));
  }
  function error(message) {
    clearDrag();
    pendingDrop = null;
    pending = false;
    root.removeAttribute('aria-busy');
    const target=s.stage==='lobby'&&!modal.open&&stage.querySelector('.entry-error');
    if(target){
      target.hidden=false;
      target.textContent=plain(message||'操作未完成，请重试。');
      return;
    }
    notice(message || '操作未完成，请重试。');
  }
  function dispatch(data) {
    if (!ready()) return error('尚未连接到牌桌。');
    if (pending) return;
    pending = true;
    root.setAttribute('aria-busy','true');
    const current = revision;
    try {
      const sent = send(data);
      if (sent?.catch) sent.catch(e => { if (revision === current) error(e.message); });
    } catch (e) { error(e.message); }
  }
  function act(kind, value) {
    if (!s.request || s.stage !== 'game') return;
    const message = { type:'act', requestId:s.request.id, kind };
    if (value !== undefined) message.value = value;
    dispatch(message);
  }
  function clearDrag() {
    const gesture = drag;
    drag = null;
    if (!gesture) return;
    gesture.cue?.remove();
    gesture.actor?.classList.remove('aimed');
    gesture.button.classList.remove('aim-source');
    if (stage.hasPointerCapture(gesture.pointer)) stage.releasePointerCapture(gesture.pointer);
  }
  function sameWindow(gesture) {
    return ready() && !pending && !modal.open && s.stage === 'game'
      && same(gesture.code,s.code) && same(gesture.me,s.me)
      && same(gesture.windowId,s.request?.windowId) && gesture.command === s.request?.command;
  }
  function targetDrop(gesture) {
    if (!sameWindow(gesture)) return;
    const card = list(s.hand).find(c => same(c.id,gesture.cardId));
    if (!card?.selected) return;
    const player = playerAt(s,gesture.targetId);
    if (!player || player.selected) return;
    if (player.enabled) act('target',player.id);
    else notice('这名角色暂时不能选择，请按提示继续。');
  }
  function hitActor(event) {
    const actor = document.elementFromPoint(event.clientX,event.clientY)?.closest('[data-actor]');
    return actor && stage.contains(actor) ? actor : null;
  }
  // Upward swipes and mouse drags can highlight a target, never confirm a play.
  // Target validation always waits for the card's own authoritative update.
  stage.addEventListener('pointerdown',event => {
    if(!event.isPrimary||event.button!==0){clearDrag();return;}
    suppressClick=false;
    clearDrag();
    const button = event.target.closest('[data-testid=hand-card]:enabled');
    if (!button || pending || !ready() || s.request?.windowId == null || modal.open) return;
    drag = { touch:event.pointerType!=='mouse', pointer:event.pointerId, x:event.clientX, y:event.clientY, button,
      cardId:button.dataset.id, code:s.code, me:s.me, command:s.request.command,
      windowId:s.request.windowId, requestId:s.request.id };
  });
  window.addEventListener('pointermove',event => {
    if (!drag || drag.pointer !== event.pointerId) return;
    if (!(event.buttons & 1) || !sameWindow(drag)) return clearDrag();
    if (!drag.cue) {
      const intent=gestureIntent(drag,event);
      if(intent==='wait') return;
      cancelLongPress();
      suppressClick = true;
      if(intent==='scroll') return clearDrag();
      stage.setPointerCapture(event.pointerId);
      drag.button.classList.add('aim-source');
      drag.cue = dragCue(root,drag.x,drag.y);
    }
    const actor = hitActor(event);
    if (drag.actor !== actor) {
      drag.actor?.classList.remove('aimed');
      drag.actor = actor;
      actor?.classList.add('aimed');
    }
    drag.cue.move(event.clientX,event.clientY);
  });
  window.addEventListener('pointerup',event => {
    if (!drag || event.pointerId !== drag.pointer) return;
    const gesture = drag;
    clearDrag();
    if (!gesture.cue || !sameWindow(gesture) || !same(gesture.requestId,s.request.id)) return;
    const actor = hitActor(event);
    if (!actor) return;
    const card = list(s.hand).find(c => same(c.id,gesture.cardId));
    if (!card || !(card.selected || card.enabled)) return;
    const intent = { code:gesture.code, me:gesture.me, command:gesture.command,
      windowId:gesture.windowId, cardId:card.id, targetId:actor.dataset.actor };
    if (card.selected) return targetDrop(intent);
    pendingDrop = intent;
    act('card',card.id);
  }, true);
  window.addEventListener('pointercancel',clearDrag);
  window.addEventListener('blur',() => { clearDrag(); pendingDrop = null; });
  window.addEventListener('keydown',event => {
    if (event.key === 'Escape') { clearDrag(); pendingDrop = null; fx.skip(); }
  });
  stage.addEventListener('click',event => {
    if (suppressClick && event.detail) {
      suppressClick = false;
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  },true);

  function selectedPanel(action,id) {
    if (action==='fan' && s.stage==='game') {
      const hand=handOrder(list(s.hand),handSort);
      if(!hand.length)return;
      const count=hand.filter(c=>c.selected).length;
      return ['理牌 · '+hand.length+' 张'+(count?'　已选 '+count:''),div('fan',
        div('fan-tools',{'aria-label':'手牌显示顺序'},orders.map(([key,text])=>
          button('fan-order',text,'','',{'data-id':key,...sel(handSort===key)}))),
        n('p','fan-guide',s.request?'点击亮牌返回牌桌选择目标。调序只改变自己的画面。':'可以查看或整理手牌。调序只改变自己的画面。'),
        div('fan-grid',hand.map(c=>div('fan-card',
          button('fan-card','','fan-pick','',{'data-id':c.id,'aria-label':cardName(c),
            disabled:!(ready()&&!pending&&s.request&&(c.enabled||c.selected)),...sel(c.selected)},cardFace(c)),
          button('card-info','详情','fan-info','info',{'data-id':c.id,'aria-label':'查看 '+cardName(c)})))) )];
    }
    if (action === 'preview-info' && s.request?.preview) {
      const set=s.request.preview;
      return [plain(set.title),div('preview-list',list(set.cards).map(cardDetail))];
    }
    if (action === 'preview-card') {
      const c=list(s.request?.preview?.cards)[Number(id)];
      if (c) return ['卡牌详情',cardDetail(c)];
    }
    if (action === 'card-info') {
      const c = byCard(id);
      if (c) return ['卡牌详情', cardDetail(c)];
    }
    if (action === 'choice-info') {
      const option = match(choices(),id);
      if (option) return ['选项详情', choiceDetail(option)];
    }
    if (action === 'skill-info') {
      const skill = match(pSkills(myself()),id);
      if (skill) return ['技能详情', detailBlock(skill.name, skillText(skill),skillPic(skill))];
    }
    if (action === 'gear-info') {
      const p = playerAt(s,id);
      const body = p && gearDetail(p);
      if (body) return [playerName(p) + ' · 装备与判定', body];
    }
    if (action === 'player-info') {
      const p = playerAt(s,id);
      if (p) return ['玩家详情',div('player-inspect', mayNote(s,p) && privateNotes(p,marks), playerDetail(p))];
    }
    if (action === 'motion') {
      const {selected,reduced,supported,modes} = fx.options();
      const captions = {normal:'牌面飞出、技能亮起与判定翻牌', fast:'缩短演出，省去连线和粒子', off:'仅看牌桌状态和战报'};
      return ['牌桌设置',div('motion-settings',
        n('p','motion-intro','演出期间仍可操作。点「跳过」或按 Esc 可立即结束本次演出。'),
        modes.map(([key,name]) => button('motion-option',name,'motion-option','',
          {'data-id':key,...sel(selected === key)}, span('motion-description',captions[key]),
          selected === key && icon('check'))),
        asset('ui:game') && div('field-toggle',span('','桌布'),
          button('field','云纹','compact','',{'data-id':'silk',...sel(scenery==='silk')}),
          button('field','原包山水','compact','',{'data-id':'lake',...sel(scenery==='lake')})),
        div('pack-actions',button('help','操作说明','compact'),button('table-sound','语音与音效','compact'),button('table-music','背景音乐','compact')),
        n('p','fine',!supported ? '浏览器未提供动效支持，已自动关闭。' :
          reduced ? '系统已开启减少动态效果。系统设置优先，偏好会为你保留。' : '偏好仅保存在本机浏览器。'))];
    }
    if(action==='discards' && ['game','over'].includes(s.stage)){
      const key=pileKey(s),cached=pileData&&pileKey(pileData)===key;
      if(!cached&&pileWait!==key&&ready()){
        pileWait=key;
        try{send({type:'discards'});}catch{pileWait='';notice('连接恢复后再查看弃牌。');}
      }
      return ['弃牌堆 · '+s.discard+' 张',discardSheet(s,cached?(pileData.cards||[]):null)];
    }
    if (action === 'help') return ['操作说明', helpScene()];
    if (action === 'history') return ['战报 · 牌堆 ' + (s.deck ?? '—') + ' · 弃牌 ' + (s.discard ?? '—'),logView(s)];
    if (action === 'leave') return ['离开房间',div('leave-confirm',
      n('p','', '牌局尚未结束，确定要离开当前房间吗？'),
      div('result-actions',button('close','返回牌桌','outline'), button('leave-now','确定离开','primary')))];
    if (action === 'result' && s.stage === 'over') return ['结算',resultScene(s,ready())];
    return null;
  }
  function hide() {
    pane = null;
    if (modal.open) modal.close();
    if(returnFocus?.isConnected)returnFocus.focus({preventScroll:true});
    returnFocus=null;
    if (modal.contains(note)) root.append(note);
  }
  function show(action,id) {
    const panel = selectedPanel(action,id);
    if (!panel) return hide();
    if(!modal.open)returnFocus=document.activeElement;
    pane = { action,id };
    const oldScroll = modal.querySelector('.sheet-body')?.scrollTop || 0;
    const log = modal.querySelector('.transcript');
    const logPos = log && log.scrollHeight - log.scrollTop - log.clientHeight > 20 ? log.scrollTop : null;
    const [title,body] = panel;
    modal.setAttribute('aria-label',title);
    modal.dataset.pane = action;
    modal.replaceChildren(div('sheet-head', n('h2','',title), small('close','关闭','close')),
      div('sheet-body',body));
    if (!modal.open) modal.showModal();
    else modal.querySelector('.sheet-body').scrollTop = oldScroll;
    if (action === 'history') body.scrollTop = logPos ?? body.scrollHeight;
  }
  function snapshot() {
    const before = new Map();
    for (const box of stage.querySelectorAll('[data-keep]')) {
      before.set(box.dataset.keep, {
        x:box.scrollLeft, y:box.scrollTop,
        end:box.scrollHeight - box.scrollTop - box.clientHeight <= 22,
      });
    }
    const focus = document.activeElement;
    const ref = stage.contains(focus) && focus.hasAttribute('data-testid') ?
      { name:focus.dataset.testid, id:focus.dataset.id, start:focus.selectionStart, end:focus.selectionEnd } : null;
    return () => {
      for (const box of stage.querySelectorAll('[data-keep]')) {
        const old = before.get(box.dataset.keep);
        box.scrollLeft = old?.x ?? 0;
        box.scrollTop = box.dataset.keep === 'log' && (!old || old.end) ? box.scrollHeight : old?.y ?? 0;
      }
      if (ref && !modal.open) {
        const next = Array.from(stage.querySelectorAll('[data-testid]')).find(node =>
          node.dataset.testid === ref.name && node.dataset.id === ref.id);
        next?.focus({ preventScroll:true });
        if (next?.setSelectionRange && ref.start != null) next.setSelectionRange(ref.start,ref.end);
      }
    };
  }
  function syncPicker() {
    const rail = stage.querySelector('.pick-rail');
    if (!rail) return;
    const row = rail.querySelector('.pick-list');
    rail.classList.toggle('scrolling', row.scrollWidth > rail.clientWidth + 2);
    rail.querySelector('[data-testid=pick-prev]').disabled = row.scrollLeft < 1;
    rail.querySelector('[data-testid=pick-next]').disabled = row.scrollLeft + row.clientWidth >= row.scrollWidth - 1;
  }
  // The deadline is a display hint. On expiry wait for the server and send nothing.
  // Recompute from monotonic time so background tab throttling cannot add time.
  function updateClock() {
    clearTimeout(clockTimer);
    const clock = stage.querySelector('[data-testid=countdown]');
    if (!clock) return;
    const ms = deadline - performance.now();
    const track = stage.querySelector('[data-testid=time-left]');
    if (track) {
      track.style.transform = 'scaleX('+Math.max(0,Math.min(1,ms/s.request.durationMs))+')';
      track.classList.toggle('urgent',ms<15000);
    }
    const seconds = Math.max(0,Math.ceil(ms / 1000));
    const value = Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2,'0');
    clock.classList.toggle('urgent', ms > 0 && ms < 15000);
    clock.classList.toggle('elapsed', !seconds);
    const label = seconds ? '剩余 ' + value : '等待引擎';
    if (clock.textContent !== label) clock.textContent = label;
    if (seconds) clockTimer = setTimeout(updateClock, Math.max(18, ms - (seconds - 1) * 1000 + 5));
  }
  function paint() {
    cancelLongPress();
    clearDrag();
    const restore = snapshot();
    root.dataset.stage = s.stage;
    root.dataset.field = scenery;
    root.dataset.link = link;
    const scene = s.stage === 'lobby' ? entryScene(s,draft,ready()) :
      s.stage === 'room' ? waitingScene(s,ready()) : gameScene(s,ready(),looking,marks,handSort);
    stage.replaceChildren(...[head(s,link),scene,
      ['lobby','room'].includes(s.stage) && n('footer', 'foot',
        span('', '凭房号加入'), span('foot-glyph'), span('', '点右上角切换声音')),
      link !== 'online' && s.stage !== 'lobby' && div('link-alert', { role:'status' },
        link === 'connecting' ? '正在连接牌桌…' : '连接已断开，等待重连。')].filter(Boolean));
    updateClock();
    restore();
    syncPicker();
    fx.sync();
    // A response can arrive between pressing and releasing a confirmation button.
    // This particular sheet is static until the room or game stage changes.
    if (pane && pane.action !== 'leave') show(pane.action,pane.id);
  }
  // Adjacent snapshots can cover many events. A number is the net HP change,
  // never an inferred damage source or a claim about which card caused it.
  function boardFeedback(previous) {
    const lines = [];
    const hints = [];
    const fresh = [];
    for (const actor of stage.querySelectorAll('[data-actor]')) {
      const id = actor.dataset.actor;
      const before = playerAt(previous,id);
      const after = playerAt(s,id);
      if (!same(before?.general?.key,after?.general?.key) ||
          !Number.isFinite(before.hp) || !Number.isFinite(after.hp) || before.hp === after.hp) continue;
      const delta = after.hp - before.hp;
      const amount = (delta > 0 ? '+' : '−') + Math.abs(delta);
      const hint = span('hp-change' + on(delta > 0,' gain'), { 'aria-hidden':true, 'data-testid':'hp-change' }, amount);
      actor.querySelector('.portrait').append(hint);
      hints.push(hint);
      lines.push(playerName(after) + '体力' + (delta > 0 ? '增加' : '减少') + Math.abs(delta));
    }
    const before = list(previous.table).at(-1);
    const after = list(s.table).at(-1);
    if (after && (!before || !same(before.id,after.id) || before.key !== after.key ||
                  list(previous.table).length !== list(s.table).length)) {
      const face = stage.querySelector('.played:last-child .paper');
      if (face) fresh.push(face);
    }
    const oldHand = new Map(list(previous.hand).map(c=>[string(c.id),!!c.selected]));
    for (const button of stage.querySelectorAll('[data-testid=hand-card]')) {
      if (!oldHand.has(button.dataset.id)) fresh.push(button);
      else if(!oldHand.get(button.dataset.id)&&button.getAttribute('aria-pressed')==='true')
        button.closest('.card-wrap')?.classList.add('pick-rise');
    }
    for (const item of fresh) item.classList.add('just-arrived');
    if (hints.length || fresh.length) feedbackTimer = setTimeout(() => {
      for (const hint of hints) hint.remove();
      for (const item of fresh) item.classList.remove('just-arrived');
    }, 1350);
    return lines.join('。');
  }
  function render(next) {
    if (!next || !['lobby','room','game','over'].includes(next.stage)) return error('收到无法识别的牌局状态。');
    const previous = s;
    const origins = fx.capture(next);
    clearTimeout(feedbackTimer);
    const stageChanged = next.stage !== s.stage || !same(next.code,s.code) && !!(next.code || s.code);
    const requestChanged = next.request?.id !== s.request?.id;
    if (stageChanged || requestChanged) looking = false;
    if (stageChanged) {marks.clear();handSort='deal';pileWait='';pileData=null;}
    for (const id of marks.keys()) {
      if (!mayNote(next,playerAt(next,id))) marks.delete(id);
    }
    if (stageChanged || (requestChanged && !['history','discards','leave'].includes(pane?.action))) hide();
    s = next;
    deadline = Number.isFinite(s.request?.remainingMs) ? performance.now() + s.request.remainingMs : 0;
    revision++;
    pending = false;
    root.removeAttribute('aria-busy');
    if (stageChanged) {
      note.hidden = true;
      document.title = s.stage === 'lobby' ? '江月 · 牌局' : '江月 · ' + modeName(s) + ' ' + s.code;
    }
    paint();
    if (stageChanged && s.stage === 'over') show('result');
    // Consume once, after the server has marked the card selected and returned
    // the legal targets. Never carry an intent into a new prompt or another seat.
    const intent = pendingDrop;
    pendingDrop = null;
    if (intent && !stageChanged) targetDrop(intent);
    const report = compareNext && !stageChanged && same(s.me,previous.me) && s.stage === 'game' &&
      previous.round > 0 && s.round > 0 ? boardFeedback(previous) : '';
    fx.render(previous,s,compareNext && ready(),origins);
    compareNext = ready();
    const promptChanged = stageChanged || s.request?.prompt !== previous.request?.prompt ||
      decision(s).hint !== decision(previous).hint ||
      (s.request?.windowId != null ? !same(s.request.windowId,previous.request?.windowId) : requestChanged);
    if (promptChanged || report) {
      const text = s.request ? [decision(s).hint,commandPrompt(s.request)].filter(Boolean).join('。') :
        s.stage === 'game' ? '等待其他玩家' : s.stage === 'over' ? '本局结束' : '';
      live.textContent = [report,promptChanged && text].filter(Boolean).join('。');
    }
  }
  function connection(value) {
    if (!['online','connecting','offline'].includes(value)) return;
    if (link === value) return;
    link = value;
    if (link !== 'online') {
      fx.skip();
      compareNext = false;
      pileWait='';pileData=null;
      pendingDrop = null;
      pending = false;
      root.removeAttribute('aria-busy');
    }
    paint();
  }
  async function copyRoom() {
    try {
      await navigator.clipboard.writeText(string(s.code));
      notice('房号已复制');
    } catch {
      const code = stage.querySelector('.room-code');
      if (code) window.getSelection()?.selectAllChildren(code);
      notice('请手动复制房号 ' + s.code);
    }
  }
  function fillDraft(form) {
    const fields = form.elements;
    draft.name = fields.nickname.value;
    if (fields.code) draft.code = fields.code.value;
    if (fields.mode) draft.mode = fields.mode.value;
    if (fields.pack) draft.pack = fields.pack.value;
    if (fields.practice) draft.practice=fields.practice.value;
    if (fields.selection) draft.selection = fields.selection.value;
    if (fields.size && !fields.size.disabled) draft.size = Number(fields.size.value);
  }
  root.addEventListener('input', event => {
    const form = event.target.form;
    if (form) {
      fillDraft(form);
      const last=form.querySelector?.('.entry-error');if(last)last.hidden=true;
    }
  });
  root.addEventListener('change',event => {
    const form = event.target.form;
    if (!form) return;
    fillDraft(form);
    if (['mode','practice'].includes(event.target.name)) paint();
  });
  root.addEventListener('submit',event => {
    event.preventDefault();
    const form = event.target;
    fillDraft(form);
    const name = draft.name.trim();
    if (!name || [...name].length > 12) return error('请输入 1 到 12 个字的昵称。');
    if (draft.join) {
      if (!/^[0-9]{6}$/.test(draft.code)) return error('请输入六位房号。');
      dispatch({ type:'join', code:draft.code, name });
    } else {
      const size = Number(form.elements.size.value);
      const free = draft.mode === 'role' && draft.selection === 'free';
      dispatch({ type:'create', name, size, mode:draft.mode, pack:draft.pack, free, practice:draft.practice==='easy' });
    }
  });
  root.addEventListener('click',event => {
    const b = event.target.closest('button');
    if (!b || b.disabled || b.type === 'submit') return;
    const { testid:action, id } = b.dataset;
    switch (action) {
      case 'create-tab': case 'join-tab':
        draft.join = action === 'join-tab';
        paint();
        if(draft.join)stage.querySelector(draft.name.trim()?'[name=code]':'[name=nickname]')?.focus();
        return;
      case 'copy': return copyRoom();
      case 'sound-switch': return toggleSound();
      case 'motion': fx.skip(); return show('motion');
      case 'motion-option': fx.choose(id); hide(); return;
      case 'field':
        if(id==='lake'||id==='silk'){
          scenery=id;root.dataset.field=id;
          try{localStorage.setItem('jy.field',id);}catch{}
          hide();
        }
        return;
      case 'skip-motion': fx.skip(); return;
      case 'table-sound': case 'table-music':
        hide();
        return openPacks(action==='table-music'?2:1).catch(()=>notice('声音面板未能载入，请刷新后重试。'));
      case 'resources': return openPacks().catch(()=>notice('原包管理器未能载入，请刷新后重试。'));
      case 'catalog': return window.dispatchEvent(new Event('jiangyue-catalog'));
      case 'pick-general': {
        if (!s.request?.free || !ready()) return;
        const requestId = s.request.id;
        const pick = key => {
          if (!same(s.request?.id, requestId) || !s.request?.free) return error('本次点将已经结束。');
          const row = stage.querySelector('.pick-list');
          if (row) {
            // Existing candidates remain in their original slot. New ones are
            // inserted at the start by the server. Preserve that position on repaint.
            const shown = [...row.querySelectorAll('[data-choice]')].find(node => same(node.dataset.choice,key));
            if (!shown) row.scrollLeft = 0;
            else {
              const card = shown.getBoundingClientRect();
              const view = row.getBoundingClientRect();
              row.scrollLeft += card.left - view.left + (card.width - view.width) / 2;
            }
          }
          act('pick', key);
        };
        return window.dispatchEvent(new CustomEvent('jiangyue-catalog', { detail:{ pack:s.pack, pick } }));
      }
      case 'role-mark': {
        const p = pane?.action === 'player-info' && playerAt(s,pane.id);
        if (!mayNote(s,p) || !noteLabels.has(id)) return;
        if (id === 'clear') marks.delete(string(p.id));
        else marks.set(string(p.id),id);
        hide();
        paint();
        live.textContent = id === 'clear' ? '已清除猜测' : '已标记猜测为' + noteLabels.get(id);
        return;
      }
      case 'leave':
        if (s.stage === 'game') return show('leave');
        break;
      case 'start': case 'rematch': return dispatch({type:action});
      case 'pick-prev': case 'pick-next': {
        const list = stage.querySelector('.pick-list');
        if (list) list.scrollBy({ left: (action === 'pick-prev' ? -1 : 1) * list.clientWidth * .8 });
        return;
      }
      case 'inspect-board':
        looking = !looking;
        return paint();
      case 'fan-order':
        if(pane?.action!=='fan'||!orders.some(([k])=>k===id))return;
        handSort=id;
        paint();
        stage.querySelector('.hand-scroll')?.scrollTo({left:0});
        modal.querySelector('.sheet-body')?.scrollTo({top:0});
        return;
      case 'fan-card': {
        const card=list(s.hand).find(c=>same(c.id,id));
        if(pane?.action!=='fan'||!s.request||!card||!(card.enabled||card.selected))return;
        hide();
        const holder=Array.from(stage.querySelectorAll('.hand [data-card]')).find(e=>same(e.dataset.card,id));
        holder?.scrollIntoView({block:'nearest',inline:'nearest'});
        return act('card',card.id);
      }
      case 'hand-card': case 'extra-card': case 'equip': {
        const c = byCard(id);
        if (c) act('card', c.id);
        return;
      }
      case 'target': {
        const target = playerAt(s,id);
        if (target) act('target',target.id);
        return;
      }
      case 'skill': {
        const skill = match(pSkills(myself()), id);
        if (skill) act('skill',skill.key);
        return;
      }
      case 'kingdom': {
        const option = match(list(s.request?.kingdoms),id);
        if (option && option.enabled !== false) act('choice',option.key);
        return;
      }
      case 'arrange-row': {
        const row = match(list(s.request?.arrange),id);
        if (row) act('choice',row.key);
        return;
      }
      case 'choice': case 'general': case 'card-choice': {
        const c = match(choices(), id);
        if (c) act('choice',c.key);
        return;
      }
      case 'confirm': return act('ok');
      case 'cancel': return act('cancel');
      case 'end':
        if (decision(s).end && stage.contains(b) && event.detail <= 1) act('end');
        return;
      case 'trust':
        if (ready() && !pending && s.request) notice('已请求代选一次', 1100);
        return act('auto');
      case 'close': return hide();
      case 'result-open': return show('result');
      case 'leave-now': break;
      default: return show(action,id);
    }
    hide();
    dispatch({type:'leave'});
  });

  function preview(event) {
    if (modal.open || event.pointerType === 'touch') return;
    const item = event.target.closest('[data-card],[data-actor],[data-skill],[data-choice]');
    if (!item || item.contains(event.relatedTarget)) return;
    const d = item.dataset;
    let content;
    if (d.actor) {
      const p = playerAt(s,d.actor);
      if (p) content = playerDetail(p);
    } else if (d.card) {
      const c = byCard(d.card);
      if (c) content = cardDetail(c);
    } else if (d.skill) {
      const skill = match(pSkills(myself()),d.skill);
      if (skill) content = detailBlock(skill.name, skillText(skill),skillPic(skill));
    } else if (d.choice) {
      const choice = match(choices(),d.choice);
      if (choice) content = choiceDetail(choice);
    }
    if (content) {
      const box = stage.querySelector('[data-preview]');
      const pick = stage.querySelector('[data-pick-preview]');
      if (box) { box.replaceChildren(content); box.scrollTop = 0; }
      if (pick && d.choice) { pick.replaceChildren(content.cloneNode(true)); pick.scrollTop = 0; }
    }
  }
  stage.addEventListener('scroll', event => {
    if (event.target.classList?.contains('pick-list')) syncPicker();
  }, true);
  // Give conventional mouse wheels access to each horizontal row. Do not intercept zoom.
  stage.addEventListener('wheel', event => {
    if (event.ctrlKey || event.shiftKey || event.deltaX || !event.deltaY) return;
    const row = event.target.closest('.hand-scroll,.pick-list,.gear-row,.inline-choices,.arrange-cards,.branches');
    if (!row || row.scrollWidth <= row.clientWidth || row.scrollHeight > row.clientHeight + 4) return;
    const speed = event.deltaMode ? 35 : 1;
    const previous = row.scrollLeft;
    row.scrollLeft += event.deltaY * speed;
    if (row.scrollLeft !== previous) event.preventDefault();
  }, { passive:false });
  window.addEventListener('resize',syncPicker);
  window.addEventListener('jiangyue-art-changed',paint);
  document.addEventListener('visibilitychange',updateClock);
  stage.addEventListener('pointerover', preview);
  stage.addEventListener('focusin', preview);
  modal.addEventListener('cancel', event => { event.preventDefault(); hide(); });
  modal.addEventListener('click', event => {
    if (event.target !== modal) return;
    const rect = modal.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right ||
      event.clientY < rect.top || event.clientY > rect.bottom) hide();
  });
  paint();
  return { render, error, connection, discards };
}

export { mount };
