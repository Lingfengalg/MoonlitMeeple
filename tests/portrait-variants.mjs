// SPDX-License-Identifier: GPL-3.0-or-later
// node tests/portrait-variants.mjs. Offline logical coverage and image selection.
// No filesystem media, network requests, player profiles or screenshots.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import roster from '../web/rosters.js';
import {portraitSource,portraitCoverage} from '../web/local-art.js';

const index=JSON.parse(readFileSync(new URL('../web/free-resources.json',import.meta.url),'utf8'));
const ids=new Set(Object.values(index.sources).flatMap(p=>p.entries.map(e=>e.key))
  .filter(key=>/^(general|avatar|dual):/.test(key)));
const heroes=roster.generals, byKey=new Map(heroes.map(g=>[g.key,g]));
const expected={
  tymou__kongrong:'ty__kongrong',tymou__liubiao:'ty_ex__liubiao',tymou__menghuo:'ty_sp__menghuo',
  tymou__weiguan:'weiguan',tymou__wutugu:'ty__wutugu',tystar__dianwei:'tymou__dianwei',
  tystar__liru:'ty_ex__liru',tystar__wangyun:'ty__wangyun',ty_wei__zhurong:'ty_sp__zhurong',
  ty_ex__zhangliang:'zhangliang',m_shi__chenjiao:'chenjiao',m_shi__gaoxiang:'gaoxiang',
  m_shi__wenchou:'tystar__wenchou',m_shi__yanliang:'tystar__yanliang',m_shi__zhangren:'ty__zhangren',
  m_battlefield__lukang:'wm__lukang',m_battlefield__wangjun:'ty__wangjun',m_battlefield__yanghu:'ty__yanghu'
};
const has=key=>ids.has(key);
const coverage=group=>portraitCoverage(group,has);
const mobile=heroes.filter(g=>g.pack==='standard'||roster.mobile.includes(g.pack));
const tenyear=heroes.filter(g=>!roster.mobile.includes(g.pack));
assert.equal(heroes.length,745);
assert.deepEqual(coverage(heroes),{picture:724,avatar:0,alternate:17,fallback:4});
assert.deepEqual(coverage(mobile),{picture:143,avatar:0,alternate:8,fallback:1});
assert.deepEqual(coverage(tenyear),{picture:606,avatar:0,alternate:9,fallback:3});
assert.deepEqual(coverage(heroes.filter(g=>g.pack==='standard')),
  {picture:25,avatar:0,alternate:0,fallback:0});
ids.add('general:weiguan');
assert.deepEqual(coverage(heroes),{picture:724,avatar:0,alternate:18,fallback:3});

for(const [target,source] of Object.entries(expected)){
  const key='general:'+target, real='general:'+source, avatar='avatar:'+target;
  assert(byKey.has(target)&&has(real)&&!has(key));
  assert.equal(target.split('__').at(-1),source.split('__').at(-1));
  const found=portraitSource(key,has);
  assert.equal(found.art,'alternate');assert.equal(found.key,real);
  assert.equal(found.name,byKey.get(source)?.name||'卫瓘');
  assert.equal(portraitSource(key,k=>k===avatar||has(k)).art,'avatar');
  assert.equal(portraitSource(key,k=>k===key||k===avatar||has(k)).key,key);
  assert.equal(portraitSource(key,k=>k===key||k===avatar||has(k),true).key,avatar);
  assert.equal(portraitSource(key,()=>false),null);
}
assert(has('general:luyi')&&has('general:ty_ex__panzhangmazhong'));
assert.equal(byKey.get('luyi').name,'卢弈');
for(const key of ['general:m_shi__lvyi','general:tymou__panzhang','general:dengwantang',
  'general:made_up__wangjun','general:ol__zhangliang','skill:ty_ex__zhangliang','card:ty_ex__zhangliang']){
  assert.equal(portraitSource(key,has),null);
}
assert.equal(portraitSource('general:tymou__weiguan',k=>k==='general:heg__weiguan'),null);

// A minimal in-memory DOM exercises the production mount and display paths.
// The mounted object IDs below are counters, never representations of the artwork.
class Element extends EventTarget {
  constructor(tag){
    super();this.isConnected=true;this.tag=tag;this.dataset={};this.children=[];this.attrs={};
    const classes=new Set();
    this.classList={contains:k=>classes.has(k),toggle:(k,b)=>b?classes.add(k):classes.delete(k)};
    this.style={setProperty(){},removeProperty(){}};
  }
  append(...nodes){this.children.push(...nodes);}
  setAttribute(k,v){this.attrs[k]=v;}
  getAttribute(k){return k==='src'?this.src:this.attrs[k];}
  showModal(){this.open=true;}
  close(){this.open=false;this.dispatchEvent(new Event('close'));}
  remove(){this.removed=true;}
}
globalThis.document={documentElement:new Element('html'),body:new Element('body'),
  createElement:tag=>new Element(tag),createElementNS:(_,tag)=>new Element(tag),getElementById:()=>null};
globalThis.window=new EventTarget();
globalThis.localStorage={getItem:()=>null};
globalThis.requestAnimationFrame=fn=>queueMicrotask(fn);
const calls=[];
const mounted=Object.fromEntries([...ids].map((key,i)=>[key,(i+1).toString(16).padStart(64,'0')]));
globalThis.fetch=async(url,options)=>{
  calls.push(url);
  assert.equal(options.mode,'same-origin');
  assert.equal(options.headers['X-Moonlit-Art'],'1');
  assert(['/_local/art/lobby','/_local/art/manifest'].includes(url));
  const partial=url.endsWith('/lobby');
  return {ok:true,json:async()=>({v:1,images:partial?{}:mounted,verified:[],partial})};
};
const pack=await import('../web/pack.js');
const art=await import('../web/art.js');
await pack.ready;
assert.deepEqual(calls,['/_local/art/lobby']);
await Promise.all([pack.ensureArt(),pack.ensureArt(),pack.ensureArt()]);
await pack.prepareCatalog();
const before=JSON.stringify(heroes);
for(const [target,source] of Object.entries(expected)){
  const hero=byKey.get(target);
  const full=art.portrait(hero), thumb=art.portrait(hero,true);
  assert.equal(full.dataset.asset,'general:'+source);
  assert.equal(full.dataset.requestedAsset,'general:'+target);
  assert.equal(full.dataset.art,'alternate');
  assert(full.dataset.origin.includes('同人物其他版本'));
  assert.equal(thumb.loading,'lazy');assert.equal(thumb.fetchPriority,'low');
  assert.equal(thumb.src,full.src);
  assert.equal(full.src,pack.asset('general:'+source));
  assert.equal(pack.asset('general:'+target),'');
  assert.equal(pack.originOf('general:'+target),'');
  assert.equal(pack.bitmap('general:'+target),null);
  assert.equal(pack.listAssets('general:'+target).length,0);
  const zoom=pack.magnify(full,hero.name);
  assert(zoom.attrs['aria-label'].includes('同人物其他版本'));
  zoom.onclick({stopPropagation(){}});
  const dialog=document.body.children.at(-1);
  assert.equal(dialog.children[1].src,full.src);
  assert(dialog.children[2].children[0].includes('同人物其他版本'));
  dialog.close();
}
assert.equal(JSON.stringify(heroes),before);
assert.equal(art.facePicture({name:'张梁'}),null); // ambiguous display name
for(const key of ['m_shi__lvyi','dengwantang','tymou__panzhang']){
  const fallback=art.portrait(byKey.get(key));
  assert.equal(fallback.dataset.art,'fallback');assert.equal(fallback.dataset.asset,undefined);
}
// Simulate one transient failure, a late error on a discarded card and a
// second failure on a still visible card. No network or real assets involved.
const realTimer=globalThis.setTimeout,scheduled=[];
globalThis.setTimeout=(fn,ms)=>{scheduled.push({fn,ms});return scheduled.length;};
const samePortrait=()=>art.portrait(byKey.get('tymou__weiguan'));
const temporary=samePortrait(),replaced=samePortrait(),removed=samePortrait();
removed.isConnected=false;
removed.dispatchEvent(new Event('error'));
assert.equal(scheduled.length,0);
temporary.dispatchEvent(new Event('error'));
replaced.dispatchEvent(new Event('error'));
assert.equal(scheduled.length,1);
assert(scheduled[0].ms>=500);
assert.equal(pack.asset('general:weiguan'),temporary.src);
replaced.isConnected=false;
scheduled.shift().fn();
temporary.dispatchEvent(new Event('load'));
assert.equal(temporary.style.visibility,'');
replaced.dispatchEvent(new Event('error'));
assert.equal(samePortrait().dataset.art,'alternate');
const broken=samePortrait();
broken.dispatchEvent(new Event('error'));
assert.equal(scheduled.length,1);
scheduled.shift().fn();
globalThis.setTimeout=realTimer;
broken.dispatchEvent(new Event('error'));
await Promise.resolve();
assert.equal(art.portrait(byKey.get('tymou__weiguan')).dataset.art,'fallback');
assert.equal(pack.asset('general:weiguan'),'');
assert.deepEqual(calls,['/_local/art/lobby','/_local/art/manifest']);
console.log('PASS: 745 roster entries, 18 reviewed links, exact/thumbnail priority, zoom, identity, delayed recovery, stale nodes and broken-image fallback. Synthetic manifest only.');
