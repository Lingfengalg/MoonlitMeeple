// SPDX-License-Identifier: GPL-3.0-or-later
// node tests/mobile-effects.mjs
// Synthetic public events and opaque image identifiers only. No files from
// a player's pack, audio, network, browser, timers or running server required.
import assert from 'node:assert/strict';

const keys=new Set();
function include(prefix,part,count=0){
  if(!count)keys.add('mobilefx:'+prefix+'/'+part);
  else for(let i=0;i<count;i++)include(prefix,part+i);
}
const groups={
  combo:{
    images:'5 6 7 blade blade_light dot double firstblood glow ink1 ink2 ink3 ink_spot ink_stroke kill plate_ink quadra quadra_c1 quadra_c2 quadra_c3 quadra_c4 triple zhutianmiedi_1 zhutianmiedi_2 zhutianmiedi_3 zhutianmiedi_4',
    sequences:{blade_flash:7,jushijiejing:6,plate:10,quadra_fire:8,spray:8,tianxiawudi:9,wolongchushan:8,yizhanchengming:6}
  },
  heal:{images:'heal leaves1 leaves2',sequences:{ginseng:10}},
  rescue:{images:'petal1 petal2',sequences:{butterfly:13,rescue:10}},
  mvp:{images:'mvp ribbon',sequences:{ribbon:8,light:8}},
  rampage:{images:'top_light bottom_light char1 char2 char3 char4 sword sword_light',sequences:{bg:8,bgloop:8}},
  violence:{images:'char1 char2 char3 char4 char5 char6 light',sequences:{boom:5,edge:5,fire:20}}
};
for(const [name,{images,sequences}] of Object.entries(groups)){
  for(const i of images.split(' '))include(name,i);
  for(const [part,n] of Object.entries(sequences))include(name,part,n);
}
assert.equal(keys.size,205);

let reduced=false,disabled=false,lobbyCalls=0,manifestCalls=0,nextFrame=0;
const frames=new Map(),links=new Map(),loaded=new Set();
class Element {
  constructor(tag){
    this.tag=tag;this.style={};this.dataset={};this.children=[];this.complete=true;
    this.classList={add(){},toggle(){},contains(){return false;}};
    this.style.removeProperty=()=>{};
    if(tag==='link')this.sheet={};
  }
  append(el){el.parent=this;this.children.push(el);if(el.tag==='link')links.set(el.id,el);}
  setAttribute(name,value){this[name]=value;}
  get isConnected(){return this.top || !!this.parent?.isConnected;}
  closest(s){return disabled && s.includes('data-motion');}
  set src(url){
    assert.match(url,/^\/_local\/art\/[0-9a-f]{64}$/);
    loaded.add(this.dataset.asset);this.url=url;
  }
}
const images=Object.fromEntries([...keys].map((k,i)=>[k,i.toString(16).padStart(64,'0')]));
Object.assign(globalThis,{
  window:{addEventListener(){},dispatchEvent(){}},
  document:{hidden:false,documentElement:new Element('html'),head:new Element('head'),
    getElementById:id=>links.get(id),createElement:name=>new Element(name)},
  matchMedia:()=>({matches:reduced}), BroadcastChannel:undefined,
  requestAnimationFrame:fn=>{frames.set(++nextFrame,fn);return nextFrame;},
  cancelAnimationFrame:id=>frames.delete(id),
  fetch:async (url,options)=>{
    assert.equal(options.headers['X-Moonlit-Art'],'1');
    if(url==='/_local/art/lobby'){
      lobbyCalls++;
      return {ok:true,json:async()=>({v:1,images:{},verified:[],partial:true})};
    }
    assert.equal(url,'/_local/art/manifest');
    manifestCalls++;
    return {ok:true,json:async()=>({v:1,images,verified:[]})};
  }
});
const pack=await import('../web/pack.js');
await pack.ready;
assert.equal(lobbyCalls,1);
assert.equal(manifestCalls,0);
assert.equal(pack.listAssets('mobilefx:').length,0);
await Promise.all([pack.ensureArt(),pack.ensureArt(),pack.ensureArt()]);
assert.equal(lobbyCalls,1);
const {mobileEffect,mobileLayers,createMobileEffects,renderMobileEffect}=await import('../web/mobile-effects.js');
assert.equal(manifestCalls,1);
assert.equal(pack.listAssets('mobilefx:').length,keys.size);

function session(){
  const fx=createMobileEffects();
  let state={code:'test',me:1,players:[{id:1},{id:2},{id:3}],stage:'room',cues:[]};
  let seq=0;
  const update=(cues=[],change={},connected=true)=>{
    const current={...state,stage:'game',
      cues:state.cues.concat(cues.map(c=>({...c,seq:++seq}))).slice(-16),...change};
    const result=fx.observe(state,current,connected);
    state=current;
    return result.map(a=>a.number);
  };
  return {update,skip:()=>{seq+=18;}};
}
const actor=1;
const start={kind:'start'},round={kind:'round'},turn={kind:'turn',actor};
const die={kind:'death',actor:2,targets:[1]};
const hurt=(hpChange,from=2)=>({kind:'damage',actor,amount:9,hpChange,targets:[from]});
const heal=(amount,recoverBy,to=1)=>({kind:'recover',actor:to,amount,recoverBy});

{
  const {update}=session();
  assert.deepEqual(update([start,round,turn,hurt(-3),hurt(-4),hurt(-9)]),[1,2,2]);
  assert.deepEqual(update([hurt(-2),hurt(-3,1),hurt(-5,0),hurt(-8,null),hurt(4),
    {kind:'damage',actor,targets:[2],amount:7},{kind:'loss',actor,amount:4}]),[]);
  assert.deepEqual(update(),[]);
  assert.deepEqual(update([die,{kind:'death',actor:3},{kind:'death',actor:1,targets:[3]},die,die,die,die,die]),[3,4,5,6,7,8,9]);
  assert.deepEqual(update([turn,die]),[]);
  assert.deepEqual(update([die]),[4]);
  assert.deepEqual(update([],{stage:'over',winners:[1]}),[10]);
  assert.deepEqual(update([],{stage:'over',winners:[1]}),[]);
  assert.deepEqual(update([],{stage:'room',cues:[]}),[]);
  assert.deepEqual(update([start,turn,die]),[3]);
}
{
  const {update}=session();
  assert.deepEqual(update([start,round,turn,heal(2,1),heal(1,0)]),[11]);
  assert.deepEqual(update([heal(5,0),heal(1,1)]),[11,11]);
  assert.deepEqual(update([heal(2,0),turn,heal(2,1),heal(1,1)]),[11]);
  assert.deepEqual(update([heal(2,2,1),heal(2,2,3),heal(2,3,1),turn]),[]);
  assert.deepEqual(update([heal(1,2,3),heal(1,3,1),heal(1,2,1)]),[12,12,12]);
  assert.deepEqual(update([heal(2,2),round,turn,heal(1,2),heal(5,undefined)]),[]);
  assert.deepEqual(update([heal(2,2)]),[12]);
  assert.deepEqual(update([],{stage:'over',winners:[]}),[]);
}
{
  const {update,skip}=session();
  assert.deepEqual(update([start,round,turn,die],{},false),[]);
  assert.deepEqual(update(),[]);
  assert.deepEqual(update([die]),[4]);
  skip();
  assert.deepEqual(update([die,die,heal(3,0),heal(3,2)]),[]);
  assert.deepEqual(update([turn,die,die,heal(3,0),heal(3,2)]),[4,11]);
  assert.deepEqual(update([round,turn,heal(3,2)]),[12]);
  assert.deepEqual(update([die],{code:'other'}),[]);
}
{
  const {update}=session();
  assert.deepEqual(update([start,turn,hurt(-3),die],{stage:'over',winners:[2]}),[1,3,10]);
  assert.equal(mobileEffect(0),null);
  assert.equal(mobileEffect('3'),null);
  assert.equal(mobileEffect(13),null);
}
console.log('PASS damage net of armor, healing scopes, deaths, rejoin/gaps, winner and rematch boundaries');

function group(){
  const part=new Element('span');
  part.top=true;
  const timing={progress:0};
  return {part,timing,animate(el,frames){
    let last=-1;
    for(const f of frames){
      if(f.offset!==undefined){
        assert(f.offset>=last && f.offset<=1);
        last=f.offset;
      }
      assert(f.opacity>=0 && f.opacity<=1);
      if(el.tag==='img')assert(!/NaN|undefined/.test(f.transform));
    }
    if(el.tag==='img'){
      assert.equal(frames[0].offset,0);
      assert.equal(frames.at(-1).offset,1);
    }
    return {playState:'running',finished:new Promise(()=>{}),effect:{getComputedTiming:()=>timing}};
  }};
}
function tick(){
  const pending=[...frames.values()];frames.clear();
  for(const fn of pending)fn();
}
const descriptions=new Set();
for(let n=1;n<=12;n++){
  const item=mobileEffect(n,15);
  assert.equal(item.number,n);
  assert.equal(item.seq,15);
  assert.equal(item.voice,'audio:skill/mobile_effect'+n);
  assert.equal(item.voiceDelay,n===1?100:n===2?400:0);
  const layers=mobileLayers(n);
  assert(layers.length>0 && layers.length<=17);
  for(const l of layers){
    for(const key of l.keys)descriptions.add(key);
    assert(l.rect.every(Number.isFinite));
  }
  const g=group();
  assert(renderMobileEffect(g,item));
  const stage=g.part.children[0];
  assert.equal(stage.dataset.mobileFx,String(n));
  assert.equal(stage.children.length,layers.length);
  // All layers in a scene share just one frame callback.
  for(let t=0;t<=200;t++){
    assert(frames.size<=1);
    g.timing.progress=t/200;tick();
  }
  assert.equal(frames.size,0);
}
assert.deepEqual(descriptions,keys);
assert.deepEqual(loaded,keys);
assert.equal(links.size,1);
const stopped=group(),item=mobileEffect(1);
assert(renderMobileEffect(stopped,item));
stopped.part.top=false;tick();
assert.equal(frames.size,0);
document.hidden=true;assert(!renderMobileEffect(group(),item));
document.hidden=false;reduced=true;assert(!renderMobileEffect(group(),item));
reduced=false;disabled=true;assert(!renderMobileEffect(group(),item));
disabled=false;assert(!renderMobileEffect(group(),{number:22}));
assert.equal(manifestCalls,1);
console.log('PASS 12 scene plans, 205 explicit image keys, ordered frame delivery, skip, off and reduced motion');
