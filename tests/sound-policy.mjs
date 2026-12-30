// SPDX-License-Identifier: GPL-3.0-or-later
// Run with node tests/sound-policy.mjs. No speaker or network is used.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=name=>readFileSync(new URL('../web/'+name,import.meta.url),'utf8');
const bridge=read('audio-bridge.js'),voice=read('voice.js');
const source=(s,from,to)=>{
  const a=s.indexOf(from),b=s.indexOf(to,a);
  assert(a>=0&&b>a,from);return s.slice(a,b).replaceAll('export ','');
};
let time=0,fetches=0,slow=false,resolveVoice,repairs=0;
const signals=[],window={addEventListener(){},dispatchEvent(){}};
const document={hidden:false,addEventListener(){}};
const perf={now:()=>time};
const ctx={state:'running',addEventListener(){},
  createGain(){return {gain:{value:1},connect(){},disconnect(){}};},
  createBufferSource(){return {connect(node){this.output=node;},disconnect(){},
    start(){signals.push([this.buffer,this.output.gain.value]);},stop(){}};}};
const config={window,document,performance:perf,globalThis:{AudioContext:class{constructor(){return ctx;}}},
  localStorage:{getItem(){return null;}},fetch:()=>{fetches++;throw Error('unexpected fetch');}};
const run=(body,input)=>Function(...Object.keys(input),'"use strict";\n'+body)(...Object.values(input));
const native=run([
  'const lower=v=>String(v||"").toLowerCase(),hasDOM=true,volume=.4,gain=context.createGain();',
  'let enabled=true, current, generation=0,pendingLead=0,warned=false,drawScope="all";gain.gain.value=volume;',
  'const variants=new Map(),lastChoice=new Map(),generalMap=new Map(),damageKinds={};',
  'const decodedClips={get:lookup};',
  source(voice,'const effects=','// User-supplied'),
  source(voice,'const eventNames=','const knownBase='),
  source(voice,'const keyOf=','function simpleKey'),
  source(voice,'function visibleSkill','let rows='),
  source(voice,'export function soundStatus','let intent='),
  source(voice,'export function stopVoice','async function unlock'),
  source(voice,'async function sound(key','export async function previewClip'),
  source(voice,'let activeDraw=','if(hasDOM){'),
  'return {scope:v=>{drawScope=v;},empty:()=>active.clear(),playCue,stopVoice,soundStatus,getVolume:()=>volume,setVoiceEnabled:async v=>{enabled=v;},end:()=>current?.onended()};'
].join('\n'),{...config,context:ctx,mountIssue:'failed',refreshDirectory:()=>repairs++,lookup:k=>slow?new Promise(r=>resolveVoice=()=>r(k)):Promise.resolve(k),active:new Map(['audio:system/draw','audio:system/turn','audio:card/slash'].map(k=>[k,{digest:k}]))});
const mix=run(bridge.replaceAll('export ','').replace("import('./voice.js')","Promise.resolve()")+
  '\nreturn {armVoice,useMixer,quickSound,playCue,deskCue};',config);
mix.useMixer(native);mix.armVoice(true);await mix.quickSound();await mix.quickSound();
const state={stage:'game',code:'001234',generation:1,me:1,players:Array.from({length:8},(_,i)=>({id:i+1}))};
const cue=async(kind,seq,actor=1,key='')=>{
  const accepted=mix.playCue({kind,seq,actor,card:key?{key}:null},state);
  await Promise.resolve();await Promise.resolve();return accepted;
};
for(let i=0;i<32;i++){
  time+=1800;
  const actor=i%8+1;
  assert.equal(await cue('turn',3*i+1,actor),false);
  assert.equal(await cue('draw',3*i+2,actor),true);
  assert.equal(await cue('draw',3*i+2,actor),false);
  native.end();
  assert.equal(await cue('draw',3*i+3,actor),false);
  assert.equal(await cue('play',3*i+4,actor,'no_asset'),false);
  assert.equal(mix.deskCue('tap'),false);
}
assert.equal(signals.length,32);
for(const [key,g] of signals){assert.equal(key,'audio:system/draw');assert.equal(g,.48);}
time+=2000;assert.equal(await cue('draw',95,8),false);
assert.equal(await cue('play',100,1,'slash'),true);
time+=2000;assert.equal(await cue('draw',101),false);
native.end();assert.equal(await cue('draw',102),true);
assert.equal(await cue('play',103,1,'slash'),true);native.end();
time+=450;assert.equal(await cue('draw',104),false);
document.hidden=true;time+=2500;assert.equal(await cue('play',105,1,'slash'),false);
document.hidden=false;await mix.quickSound();assert.equal(await cue('draw',106),false);
assert.equal(fetches,0);
assert.deepEqual(signals.slice(-3),[['audio:card/slash',.4],['audio:system/draw',.48],['audio:card/slash',.4]]);
console.log('32 turn changes silent, 32 native draws, no generated sound requests; speech, mute, hidden and replay OK');
await mix.quickSound();
for(const ms of [599,651,1200,3000]){
  time+=2500;slow=true;
  assert.equal(await cue('play',200+ms,1,'slash'),true);
  time+=ms;
  assert.equal(await cue('draw',201+ms),false);
  slow=false;resolveVoice();await new Promise(r=>setImmediate(r));
  assert.deepEqual(signals.at(-1),['audio:card/slash',.4]);native.end();
}
console.log('native lead protected while loading through 3 seconds');

// A running AudioContext is insufficient when the native module has not armed.
async function startup(interrupt){
  const listeners={},listen=(name,fn)=>listeners[name]=fn;
  let finish;
  let first=true,enabled=false,attempts=0,instance;
  const fakeMixer={getVolume:()=>.4,soundStatus:()=>enabled?'on':'off',
    setVoiceEnabled:async v=>{enabled=v;},stopVoice(){},playCue:()=>enabled};
  const page={hidden:false,addEventListener:listen};
  const branch={...config,document:page,window:{addEventListener:listen,dispatchEvent(){}},
    load:async()=>{
      attempts++;
      if(first){
        first=false;
        if(interrupt==='fail')throw Error('offline');
        await new Promise(resolve=>{finish=resolve;});
      }
      instance.useMixer(fakeMixer);
    }
  };
  instance=run(bridge.replaceAll('export ','').replace("import('./voice.js')",'load()')+
    '\nreturn {armVoice,useMixer,soundStatus,playCue};',branch);
  instance.armVoice(true);
  const touch=()=>listeners.pointerdown({isTrusted:true}),flush=()=>new Promise(r=>setImmediate(r));
  touch();touch();
  if(interrupt==='hide'){
    page.hidden=true;listeners.visibilitychange();finish();
  }
  await flush();assert.equal(attempts,1);
  if(interrupt==='hide'){page.hidden=false;listeners.visibilitychange();}
  assert.equal(instance.soundStatus(),'resume');assert(!enabled);
  touch();await flush();assert.equal(instance.soundStatus(),'on');assert(enabled);
  assert.equal(instance.playCue({kind:'turn'},state),false);
  assert.equal(instance.playCue({kind:'draw'},state),true);
}
time+=3000;native.scope('self');
assert.equal(await cue('draw',5400,2),false);
assert.equal(await cue('draw',5401,1),true);native.end();
native.scope('off');time+=3000;
assert.equal(await cue('draw',5402,1),false);
assert.equal(await cue('play',5403,1,'slash'),true);native.end();
native.scope('all');time+=3000;
const count=signals.length;slow=true;
assert.equal(await cue('draw',5404,2),true);time+=721;slow=false;resolveVoice();
await new Promise(r=>setImmediate(r));
assert.equal(signals.length,count);
time+=3000;assert.equal(await cue('draw',5405,2),true);native.end();
console.log('all, self-only, disabled, delayed sample and normal draw recovery OK');
native.empty();
for(const ms of [0,5000,26000]){
  time+=ms;
  assert.equal(await cue('turn',700+ms),false);
  assert.equal(await cue('draw',701+ms),false);
}
assert.equal(repairs,2);
await startup('fail');await startup('hide');
console.log('startup interrupted by visibility or unavailable pack module recovers on next gesture');
