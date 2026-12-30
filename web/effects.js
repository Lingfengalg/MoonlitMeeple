// SPDX-License-Identifier: GPL-3.0-or-later
// A presentation-only consumer. It never holds the socket, sends commands,
// delays an answer, or interprets a translated game-log line as a game action.
import {frames,asset} from './pack.js';
import {createMobileEffects,renderMobileEffect} from './mobile-effects.js';
import {playCue,stopVoice} from './audio-bridge.js';
const storageKey = 'jiangyue.table.motion.v1';
const modes = new Map([['normal','标准'], ['fast','快速'], ['off','关闭']]);
const palette = {
  snatch:'jade',dismantlement:'fire',wear:'gold',unequip:'grey',
  turn:'gold', draw:'jade', play:'gold', response:'cyan', skill:'violet', pindian:'gold',
  judgeStart:'blue', judgeDraw:'blue', retrial:'violet', judge:'blue', verdict:'jade',
  damage:'fire', loss:'red', recover:'jade', dying:'red', death:'grey', nullified:'grey',
};
const delays = { pindian:2190, draw:620, turn:1020, skill:1170, response:870, play:800, judge:1150,
  judgeDraw:920, retrial:910, verdict:870, damage:890, dying:1240, death:1010 };
const list = value => Array.isArray(value) ? value : [];
const center = rect => ({ x:rect.left + rect.width / 2, y:rect.top + rect.height / 2,
  w:rect.width, h:rect.height });
function box(node) {
  const rect = node?.getBoundingClientRect();
  return rect && rect.width > 0 && rect.height > 0 ? center(rect) : null;
}
const px = value => Math.round(value) + 'px';
function node(name, text) {
  const item = document.createElement('span');
  item.className = 'fx-' + name;
  if (text != null) item.textContent = String(text);
  return item;
}
function at(el, point, width, height) {
  el.style.left = px(point.x);
  el.style.top = px(point.y);
  if (width != null) el.style.width = px(width);
  if (height != null) el.style.height = px(height);
  return el;
}
const shift = (x, y, scale, rotate=0) =>
  'translate3d(' + px(x) + ',' + px(y) + ',0) scale(' + scale + ') rotate(' + rotate + 'deg)';
const frame = (transform, opacity, offset) => ({ transform, opacity, offset });
const still = 'translate3d(0,0,0)';
const curve = 'cubic-bezier(.18,.74,.24,1)';
const tier = { snatch:9,dismantlement:9,wear:7,unequip:6,pindian:9, death:9, dying:9, judge:8, verdict:8, skill:8, retrial:8, response:7, play:7,
  recover:6, damage:6, loss:6, nullified:5, turn:4, judgeDraw:3, judgeStart:2, draw:1 };

// Turn high-frequency broadcasts into a concise visual sequence. All entries
// stay in the server journal even if several effects share the same beat.
export function beats(cues) {
  const result = [];
  for (const cue of list(cues)) {
    if (!cue || !Object.hasOwn(palette, cue.kind)) continue;
    const prev = result.at(-1);
    if (prev?.actor === cue.actor) {
      if (cue.kind === 'judgeDraw' && prev?.kind === 'judgeStart') {
        result[result.length - 1] = { ...cue, title:prev.title };
        continue;
      }
      if (cue.kind === 'judge' && prev?.kind === 'judgeDraw') {
        result[result.length - 1] = { ...cue, title:prev.title };
        continue;
      }
      if (cue.kind === 'verdict' && prev?.kind === 'judge') {
        result[result.length - 1] = { ...prev, verdict:cue.title };
        continue;
      }
      if (cue.kind === 'draw' && prev?.kind === 'draw') {
        result[result.length - 1] = { ...cue, amount:prev.amount+cue.amount };
        continue;
      }
    }
    result.push(cue);
  }
  if (result.length <= 4) return result;
  // Don't let eight opening draws bury the turn cue, or an AI chain create
  // a backlog. Prefer the newest of equally important announcements.
  return result.sort((a,b) => tier[b.kind]-tier[a.kind] || b.seq-a.seq)
    .slice(0,4).sort((a,b) => a.seq-b.seq);
}

function styling(cue) {
  if (cue.kind === 'damage') return ({普通:'red', 冰:'cyan', 火:'fire', 雷:'violet'})[cue.nature] || 'red';
  if ((cue.verdict || cue.title) === '不利') return 'red';
  return palette[cue.kind];
}
function caption(cue, state) {
  const person = list(state.players).find(p => p.id === cue.actor);
  const hero = person?.general?.name || person?.name || '';
  const mine = cue.actor === state.me;
  const amount = cue.amount ?? '';
  switch (cue.kind) {
    case 'turn': return ['第 ' + (state.round || 1) + ' 轮', mine ? '你的回合' : hero + ' · 行动'];
    case 'draw': return ['', '摸牌 +' + amount];
    case 'play': return ['出牌', cue.card?.name];
    case 'response': return ['响应', cue.card?.name];
    case 'wear': case 'unequip': case 'snatch': case 'dismantlement':
      return [hero+' · '+({wear:'装备',unequip:'卸下',snatch:'顺走',dismantlement:'拆掉'})[cue.kind],cue.card?.name||'一张暗牌'];
    case 'skill': return [hero + (cue.gear?' · 装备发动':' · 发动'), cue.title || '技能'];
    case 'judgeStart': return ['判定', cue.title || '开始'];
    case 'judgeDraw': return [cue.title || '初判', '判定牌'];
    case 'retrial': return [cue.title || hero, '改判'];
    case 'judge': return [cue.title || '判定', cue.verdict || '判定结果'];
    case 'verdict': return ['判定', cue.title];
    case 'damage': return [cue.nature && cue.nature !== '普通' ? cue.nature + '属性' : '', '伤害 ' + amount];
    case 'loss': return ['', '失去体力 ' + amount];
    case 'recover': return ['', '回复 ' + amount];
    case 'nullified': return [cue.card?.name, '无效'];
    case 'dying': return [hero, '濒死'];
    case 'death': return [hero, '阵亡'];
    default: return [];
  }
}

export function createEffects(root, stage, modal, cardFace) {
  const layer = node('layer');
  layer.setAttribute('aria-hidden','true');
  root.append(layer);
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)') ?? {matches:false};
  let supported = typeof layer.animate === 'function';
  let selected = 'normal';
  try {
    const old = localStorage.getItem(storageKey);
    if (modes.has(old)) selected = old;
  } catch {}
  let seq = 0;
  const mobile=createMobileEffects();
  const groups = new Set();
  const mode = () => reduced.matches || !supported ? 'off' : selected;
  const speed = () => mode() === 'fast' ? .54 : 1;
  function sync() {
    root.dataset.motion = mode();
    const toggle = stage.querySelector('[data-testid="motion"]');
    if (toggle) {
      toggle.title = '动效设置 · ' + modes.get(mode()) + ' · 音效与音乐';
      toggle.setAttribute('aria-label', toggle.title);
      toggle.dataset.mode = mode();
    }
    const skip = stage.querySelector('[data-testid="skip-motion"]');
    if (skip) skip.disabled = !groups.size;
  }
  function skip(hints = true, stop = true) {
    if (stop) stopVoice();
    for (const group of [...groups]) group.remove();
    if (hints) stage.querySelectorAll('.just-arrived').forEach(item => item.classList.remove('just-arrived'));
    if (hints) stage.querySelectorAll('.hp-change').forEach(item => item.remove());
    sync();
  }
  function choose(value, save = true) {
    if (!modes.has(value)) return;
    selected = value;
    if (save) try { localStorage.setItem(storageKey, value); } catch {}
    skip();
  }
  window.addEventListener('storage', event => {
    if (event.key === storageKey) choose(event.newValue || 'normal', false);
  });
  window.addEventListener('resize', skip);
  window.addEventListener('pagehide', skip);
  document.addEventListener('visibilitychange', () => { if (document.hidden) skip(); });
  reduced.addEventListener?.('change', skip);
  sync();

  // Each short-lived group owns its effects. The parent fade's promise
  // performs cleanup even on a canceled animation. Nothing waits on it.
  function group(cue, delay, length, parent = layer) {
    while (groups.size >= 7) groups.values().next().value.remove();
    const part = node('scene');
    part.dataset.cue = cue.kind;
    if (Number.isSafeInteger(cue.seq)) part.dataset.cueSeq = String(cue.seq);
    part.dataset.tone = styling(cue) || 'gold';
    part.setAttribute('aria-hidden','true');
    parent.append(part);
    const animations = [];
    const g = { part, remove() {
      if (!groups.delete(g)) return;
      part.remove();
      for (const a of animations) a.cancel();
      sync();
    }, animate(el, frames, options = {}) {
      const {start=0, span=1, easing='linear'} = options;
      const a = el.animate(frames, { delay:(delay + length*start)*speed(),
        duration:length*span*speed(), easing, fill:'both' });
      animations.push(a);
      return a;
    }};
    groups.add(g);
    const outer = g.animate(part, [
      {opacity:0,offset:0},{opacity:1,offset:.065},
      {opacity:1,offset:.73},{opacity:0,offset:1},
    ]);
    outer.finished.then(g.remove,g.remove);
    return g;
  }
  function ring(g, actor, kind) {
    const glow = at(node('halo'), actor, actor.w+5, actor.h+5);
    g.part.append(glow);
    g.animate(glow,[frame('scale(.86)',0,0),frame('scale(1.03)',1,.15),
      frame('scale(1)',.8,.54),frame('scale(1.12)',0,1)]);
    if (mode() !== 'normal' || !['damage','loss','skill','recover','dying'].includes(kind)) return;
    const sparks = at(node('sparks'),actor);
    g.part.append(sparks);
    for (let i = 0; i < 8; i++) {
      const spark = node('spark');
      const theta = (i * .25 + .09) * Math.PI;
      const dx = Math.cos(theta)*actor.w, dy = Math.sin(theta)*actor.h;
      sparks.append(spark);
      g.animate(spark, [frame(shift(dx*.17,dy*.17,.3,0),0,0),
        frame(shift(dx*.42,dy*.42,1,60),.98,.22),
        frame(shift(dx*.72,dy*.72,.1,135),0,1)], {span:.71});
    }
  }
  function trail(g, from, to, start) {
    if (!from || !to || mode() === 'fast') return;
    const x = to.x-from.x, y = to.y-from.y;
    const distance = Math.hypot(x,y);
    if (distance < 30) return;
    const beam = at(node('beam'),from,distance);
    beam.style.transform = 'rotate(' + Math.atan2(y,x) + 'rad)';
    const ink = node('stroke');
    beam.append(ink);
    g.part.append(beam);
    g.animate(ink,[frame('scaleX(.01)',0,0),frame('scaleX(1)',.96,.57),
      frame('scaleX(1)',0,1)],{start,span:.48,easing:'ease-out'});
  }
  function badge(g, cue, state, position, important, start = .04) {
    // Allow one caption per seat and one at the center, independent of
    // the flight and damage layers. Keep rapid reactions legible.
    const lane = important ? 'table' : 'seat-' + cue.actor;
    for (const other of groups) {
      if (other !== g && other.lane === lane) {
        if (important) other.remove();
        else other.part.querySelector('.fx-label')?.remove();
      }
    }
    g.lane = lane;
    const [sub, title] = caption(cue,state);
    if (!title) return;
    const wrapper = at(node('label'),position);
    const label = node('inscription');
    if (important) label.classList.add('fx-major');
    if (sub) label.append(node('overline',sub));
    label.append(node('caption',title));
    wrapper.append(label);
    g.part.append(wrapper);
    g.animate(label,[frame(shift(0,9,.78,-3),0,0),frame(shift(0,-1,1.06),1,.21),
      frame(still,1,.4),frame(shift(0,-3,1),1,1)],{start,span:1-start});
  }
  function fly(g, cue, from, to, flip = false) {
    if (!cue.card || !from || !to) return;
    const width = Math.max(44,Math.min(102,to.w));
    const height = Math.max(60,Math.min(147,to.h));
    const paper = at(node('paper'),to,width,height);
    const sleeve = node('sleeve');
    const side = node('front');
    side.append(cardFace(cue.card));
    sleeve.append(side);
    if (flip) sleeve.append(node('back'));
    paper.append(sleeve);
    g.part.append(paper);
    const dx = from.x - to.x, dy = from.y - to.y;
    const frames = flip ? [
      frame('rotateY(180deg) scale(.7)',0,0),
      frame('rotateY(180deg) scale(.96)',1,.17),
      frame('rotateY(-8deg) scale(1.06)',1,.42),
      frame('rotateY(0deg) scale(1)',1,.55),
      frame('rotateY(0deg) scale(1)',1,1),
    ] : [
      frame(shift(dx,dy,.58,dx > 0 ? 17 : -17),0,0),
      frame(shift(dx*.7,dy*.7-13,.86,-5),1,.12),
      frame(shift(dx*.11,dy*.11-19,1.12,4),1,.33),
      frame(still,1,.49),frame(still,0,.69),frame(still,0,1),
    ];
    g.animate(sleeve,frames);
  }
  function draw(g, actor, middle, amount) {
    const n = Math.min(3,Math.max(1,amount));
    const dx = middle.x-actor.x, dy = middle.y-actor.y;
    for (let i=0; i<n; i++) {
      const back = at(node('draw'),actor,28,40);
      g.part.append(back);
      g.animate(back,[frame(shift(dx,dy,.5,18),0,0),
        frame(shift(dx*.78,dy*.78-7,1,-11+i*9),.9,.22),
        frame(shift(0,0,.44,6),0,1)],{start:i*.07,span:.68,easing:'ease-out'});
    }
  }
  // Optional local frame sequences are bounded and tied to the same disposable group.
  // Neither a missing frame nor a decode failure changes a rule or delays a prompt.
  function original(g,cue,state,near,mid,delay) {
    const matches = list(state.players?.find(p=>p.id===cue.actor)?.skills).filter(s=>s.name===cue.title);
    const skill = matches.length===1 ? matches[0] : null;
    const icon = cue.kind==='skill' && skill?.key && asset('skill:'+skill.key.toLowerCase());
    const verdict = cue.verdict || (cue.kind==='verdict' ? cue.title : '');
    const choices = cue.kind==='damage' ? [...(cue.nature==='火'?['fire_damage']:cue.nature==='雷'?['thunder_damage']:[]),'damage']
      : cue.gear ? [cue.gear,'skill/'+cue.gear,'skillInvoke/'+(cue.animation||'special')]
      : cue.kind==='turn' ? ['playing']
      : cue.kind==='skill' ? [
          ...(skill?.key ? ['skill/'+skill.key,skill.key] : []),
          ...(icon ? [] : [...(cue.animation ? ['skillInvoke/'+cue.animation] : []),'skillInvoke/special'])]
      : (cue.kind==='play'||cue.kind==='response')&&cue.card?.key ? [cue.card.key]
      : verdict==='有利' ? ['judgegood'] : verdict==='不利' ? ['judgebad'] : [];
    let urls=[],choice='';
    for(const id of choices){
      const series=frames(id);
      if(series.length){urls=series.slice(0,50);choice=id;break;}
    }
    const specific = !urls.length && icon;
    if(!urls.length && !specific)return;
    const where = cue.kind==='skill'||verdict||cue.kind==='play'||cue.kind==='response' ? mid : near;
    const size = Math.min(260,Math.max(78,where.w*.93),innerWidth*.56);
    const visual = document.createElement('img');
    visual.dataset.frameSet=choice||'icon';visual.className='fx-original';visual.alt='';visual.setAttribute('aria-hidden','true');
    visual.onerror=()=>visual.remove();
    if(cue.animation==='big')visual.classList.add('fx-ultimate');
    at(visual,where,size,size);
    g.part.append(visual);
    if(specific){visual.src=specific;return;}
    const start=performance.now()+delay*speed(), span=(delays[cue.kind]||920)*speed();
    let last=-1;
    const next=now=>{
      if(!visual.isConnected||now-start>span)return;
      const n=Math.min(urls.length-1,Math.max(0,Math.floor((now-start)/span*urls.length)));
      // Do not cancel a slow frame for the next one. Once it loads, jump
      // to the correct time without queuing skipped frames or delaying play.
      if(n!==last && (last===-1||visual.complete)){visual.src=urls[n];last=n;}
      requestAnimationFrame(next);
    };
    next(performance.now());
  }
  // Point fights use the public reveal log and the engine's non-win / win
  // flag. Private hand objects and interim selections cannot reach this path.
  function pointFight(g,cue,state,mid) {
    if (!cue.card || !cue.opponentCard || !cue.targets?.length) return;
    const room = Math.max(36, Math.min(168, mid.h - 8));
    const compact = room < 110 || mid.w < 264;
    const panel = at(node('point'),mid,Math.min(434,mid.w-4),room);
    if (compact) panel.classList.add('short');
    const side = (id,c,index) => {
      const p = list(state.players).find(x=>x.id===id);
      const column = node('participant');
      const tag = node('player',(p?.general?.name || p?.name || '角色')+' · '+c.suit+c.number);
      if (compact) column.append(node('point-name',c.name));
      else {
        const face = node('point-face');
        face.append(cardFace(c));
        column.append(face);
        g.animate(face,[frame('translateY(6px) rotateY(76deg)',0,0),frame(still,1,1)],
          {start:.05+index*.09,span:.16,easing:curve});
      }
      column.append(tag);
      return column;
    };
    const title = node('point-title','拼点');
    const result = node('point-result','发起方'+cue.title);
    title.append(result);
    panel.append(side(cue.actor,cue.card,0),title,side(cue.targets[0],cue.opponentCard,1));
    g.part.append(panel);
    g.animate(result,[frame('scale(1.12)',0,0),frame(still,1,1)],{start:.28,span:.13,easing:curve});
  }
  function deliver(cue, state, middle, cast, starts, delay) {
    const kind = cue.kind;
    const actor = cast.get(cue.actor);
    if (!actor) { playCue(cue,state); return; }
    const g = group(cue,delay,delays[kind] || 920);
    if (kind === 'pindian') return pointFight(g,cue,state,middle);
    if(cue.animation)g.part.dataset.animation=cue.animation;
    try { original(g,cue,state,actor,middle,delay); } catch {}
    const speak=()=>{if(g.part.isConnected)playCue(cue,state);};
    if(delay) setTimeout(speak,Math.round(delay*speed())); else speak();
    const targets = list(cue.targets);
    const lower = actor.y + Math.min(48, actor.h * .25);
    const local = { x:Math.max(53,Math.min(innerWidth-53,actor.x)),y:lower };
    if(['wear','unequip','dismantlement','snatch'].includes(kind)){
      const origin=cast.get(targets[0])||actor;
      const dest=kind==='snatch'||kind==='wear'?actor:middle;
      const card=cue.card?cue:{...cue,card:{}};
      if(kind==='snatch')trail(g,origin,dest,.03);
      fly(g,card,kind==='wear'?middle:origin,dest);
      ring(g,kind==='wear'?actor:origin,kind==='dismantlement'?'damage':'skill');
      badge(g,cue,state,local,false,.22);
      return;
    }
    if(cue.gear){
      const frame=at(node('gear-proc'),actor,actor.w+10,actor.h+10);
      g.part.append(frame);
      g.animate(frame,[frameValue(.88,0),frameValue(1,.15),frameValue(1.1,1)]);
      function frameValue(x,t){return {transform:'scale('+x+')',offset:t,opacity:t===.15?1:0};}
    }
    if (kind === 'play' || kind === 'response') {
      const dest = box(stage.querySelector('.played:last-child')) || middle;
      const source = cue.actor === state.me ? starts.get(cue.seq) || actor : actor;
      fly(g,cue,source,dest);
      for (const id of targets.slice(0,5)) trail(g,actor,cast.get(id),.1);
      badge(g,cue,state,local,false);
      return;
    }
    if (kind === 'draw') {
      if (mode() === 'normal') draw(g,actor,middle,cue.amount);
      badge(g,cue,state,local,false);
      return;
    }
    if (kind === 'turn' || kind === 'skill') {
      const crest = at(node('crest'),middle);
      g.part.append(crest);
      g.animate(crest,[frame('scale(.5) rotate(-16deg)',0,0),frame('scale(1) rotate(0deg)',1,.3),
        frame('scale(1.08) rotate(11deg)',.5,1)]);
      ring(g,actor,kind);
      if (kind === 'skill') for (const id of targets.slice(0,5)) trail(g,actor,cast.get(id),.12);
      badge(g,cue,state,middle,true);
      return;
    }
    if (kind === 'judge' || kind === 'judgeDraw' || kind === 'retrial') {
      const h = Math.max(66,Math.min(134,middle.h*.83));
      const dst = { x:middle.x-49,y:middle.y,w:h*.706,h };
      fly(g,cue,middle,dst,true);
      badge(g,cue,state,{x:middle.x+54,y:middle.y},true,.12);
      return;
    }
    if (kind === 'verdict' || kind === 'judgeStart') {
      if (kind === 'verdict' && cue.card) {
        // The engine sends the verdict after a separate delay. Keep the real
        // final card visible with its seal even when playing at high speed.
        const h = Math.max(66,Math.min(134,middle.h*.83));
        const paper = at(node('paper'),{x:middle.x-49,y:middle.y},h*.706,h);
        paper.append(cardFace(cue.card));
        g.part.append(paper);
        badge(g,cue,state,{x:middle.x+54,y:middle.y},true);
      } else badge(g,cue,state,middle,true);
      return;
    }
    ring(g,actor,kind);
    if (kind === 'damage') {
      trail(g,cast.get(targets[0]),actor,0);
      const cut = at(node('cut'), actor, actor.w*1.35);
      g.part.append(cut);
      g.animate(cut, [frame('rotate(-35deg) scaleX(.06)',0,0),
        frame('rotate(-35deg) scaleX(1)',1,.35),frame('rotate(-35deg) scaleX(1.18)',0,1)], {span:.45});
    }
    badge(g,cue,state,local,false,.09);
  }
  function capture(next) {
    const result = new Map();
    if (mode() === 'off' || document.hidden) return result;
    // Read geometry before the authoritative hand replaces the previous one.
    // A source is used only for our own selected card.
    const own = list(next.cues).filter(c => c.seq>seq && c.actor===next.me && ['play','response'].includes(c.kind));
    if (!own.length) return result;
    const source = box(stage.querySelector('.hand .card-wrap.chosen'));
    if (source && source.x>0 && source.x<innerWidth) result.set(own[0].seq,source);
    return result;
  }
  function accent(item,state,delay,parent=layer){
    if(!item||!framesAvailable(item)||document.hidden)return;
    let scene;
    try{
      scene=group(item,delay,item.length,parent);
      if(!renderMobileEffect(scene,item)){scene.remove();return;}
      const speak=()=>{if(scene.part.isConnected)playCue({...item,actor:state.me},state);};
      setTimeout(speak,Math.round((delay+item.voiceDelay)*speed()));
    }catch{scene?.remove();}
  }
  function framesAvailable(item){
    // No work or extra network request when there is no matching player pack.
    return !!item?.number&&document.documentElement.classList.contains('pack-enabled');
  }
  function render(previous, next, connected, starts) {
    const continuing = connected && previous.code && previous.code === next.code && previous.me === next.me &&
      (previous.stage === 'game' || previous.stage === 'room') && ['game','over'].includes(next.stage);
    const rows = list(next.cues);
    const latest = rows.at(-1)?.seq || 0;
    const fresh = rows.filter(row => row.seq > seq);
    seq = latest;
    let accents=[];
    try{accents=mobile.observe(previous,next,connected);}catch{/* Optional artwork only. */}
    if (!document.hidden && connected && previous.stage==='over' && next.stage==='over' &&
        previous.code===next.code && previous.me===next.me) return;
    if (!continuing || document.hidden) { skip(false); return; }
    // Reduced motion, a small viewport and an open panel only suppress visuals.
    const audioOnly=()=>{
      skip(false,false);
      if(next.stage==='over')return playCue({kind:'result',actor:next.me},next);
      const start=fresh.find(row=>row.kind==='start');
      if(start&&playCue(start,next))return;
      for(const item of beats(fresh).reverse())if(playCue(item,next))break;
    };
    if(mode()==='off')return audioOnly();
    try {
      if (next.stage === 'over') {
        skip();
        if(previous.stage!=='over') playCue({kind:'result',actor:next.me},next);
        const title = modal.querySelector('.result-title');
        if (title && previous.stage !== 'over') {
          accent(accents.at(-1),next,360,modal);
          const groupEnd = group({kind:'result'},0,800,title);
          const glint = node('finish');
          groupEnd.part.append(glint);
          groupEnd.animate(glint,[frame('translateX(-115%)',0,0),frame('translateX(0)',.8,.5),
            frame('translateX(115%)',0,1)]);
        }
        return;
      }
      const middle = box(stage.querySelector('.play-area'));
      if (modal.open || !middle || middle.h<45) return audioOnly();
      const startCue = fresh.find(row=>row.kind==='start');
      if (startCue) playCue(startCue,next);
      const req = next.request;
      const changed = req && (req.windowId ?? req.id) !== (previous.request?.windowId ?? previous.request?.id);
      if (changed && ['AskForResponseCard','AskForUseCard','AskForSkillInvoke','AskForUseActiveSkill'].includes(req.command)) {
        const prompt = stage.querySelector('.operation .prompt');
        if (prompt) {
          const g = group({kind:'prompt'},0,740,prompt);
          g.part.append(node('prompt'));
        }
      }
      if (!fresh.length) return;
      accent(accents.at(-1),next,395);
      const cast = new Map();
      for (const el of stage.querySelectorAll('[data-actor]')) {
        const rect = box(el.querySelector('.portrait'));
        if (rect) cast.set(Number(el.dataset.actor),rect);
      }
      // Opening hands have already landed when the first turn is announced.
      const openTurn = fresh.find(c => c.kind === 'turn' && next.round === 1 && !previous.round);
      const queue = beats(openTurn ? fresh.filter(c => c.seq >= openTurn.seq) : fresh);
      queue.forEach((cue,index) => {
        // Show the most recent comparison once. All pairings stay in the log.
        if (cue.kind==='pindian' && queue.slice(index+1).some(c=>c.kind==='pindian')) return;
        if (cue.kind === 'verdict') {
          const previousJudge = rows.find(c => c.seq===cue.seq-1 && c.actor===cue.actor && c.kind==='judge');
          if (previousJudge?.card) cue = {...cue, card:previousJudge.card};
        }
        deliver(cue,next,middle,cast,starts,index * 125);
      });
    } catch {
      // Loss of optional animation support must never affect the active prompt.
      supported = false;
      root.dataset.motionError = 'render';
      skip();
    } finally { sync(); }
  }
  return { sync, choose, mode, skip, render, capture, options:() => ({
    selected, reduced:reduced.matches, supported, modes:[...modes],
  }) };
}
